import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { historyStores,verifiedInventory } from '../lib/d1-free-reserve';
import { additionalRoles,type AdditionalRole } from '../lib/d1-additional-roles';
import { inspectAdditionalInventory } from '../lib/d1-extra-inventory';

const id=(n:number)=>'01234567-aaaa-abcd-aaaa-'+String(n).padStart(12,'0');
const names=[
  'retailpulse-korea-production','retailpulse-korea-production-overflow',
  ...Object.values(historyStores),'koretail-reserve-qa','retailpulse-korea-preview',
  'retailpulse-korea-a4-verification-primary','retailpulse-korea-a4-verification-overflow','koretail-private',
];

function fixture() {
  const list=names.map((name,i)=>({name,uuid:id(i),file_size:4096}));
  const calls:AdditionalRole[]=[];
  const catalogs:Record<AdditionalRole,string[]>={
    routes:[], official:[], forecast:['a4_pointer','a4_cutover','collector_runs','source_health','airport_congestion'],
    operations:['a4_generation'],transfer:['private_catalog'],
  };
  const inspect=(pin?:string,probe?:(uuid:string,role:AdditionalRole)=>Promise<{bytes:number;tables:string[]}>)=>
    inspectAdditionalInventory(verifiedInventory({success:true,result:list},id(0),id(1)),id(0),id(1),pin,async (uuid,role)=>{
      calls.push(role);
      if(probe)return probe(uuid,role);
      assert.ok(![id(0),id(1),id(2),id(3),id(4)].includes(uuid));
      return {bytes:8192,tables:catalogs[role]};
    });
  return {list,inspect,calls,catalogs};
}
const noNames=(value:unknown)=>assert.doesNotMatch(JSON.stringify(value),/koretail-|retailpulse-korea|01234567|private_catalog|a4_generation|secret/);

test('read-only discovery binds all ten identities and five catalogues to a single explicit approval',async()=>{
  const {inspect,list,calls,catalogs}=fixture();
  const review=await inspect();
  assert.match(review.pin!,/^[a-f0-9]{64}$/);
  assert.equal(review.stores,null);
  assert.ok(review.states.every(row=>row.state==='REVIEW_REQUIRED'));
  assert.deepEqual(calls,[...additionalRoles]);
  noNames(review);
  list.reverse();
  list[0].file_size+=8192;
  for(const names of Object.values(catalogs)) {
    names.reverse();
    names.push('kt_role_history_v1');
  }
  const approved=await inspect(review.pin!);
  assert.equal(approved.pin,review.pin);
  assert.deepEqual(approved.stores,Object.fromEntries(additionalRoles.map((role,i)=>[role,id(i+5)])));
  assert.ok(approved.states.every(row=>row.state==='APPROVED'));
  assert.equal(approved.states.find(row=>row.role==='transfer')?.listedBytes,12288);
  noNames(approved);
});

test('new identity, renamed project store, schema drift and incorrect pin revoke the entire approval',async()=>{
  for(const change of ['history','extra','label','schema','pin']){
    const {inspect,list,catalogs}=fixture();
    const pin=(await inspect()).pin!;
    if(change==='history')list[3].uuid=id(99);
    if(change==='extra')list[5].uuid=id(98);
    if(change==='label')list[5].name='koretail-reserve-renamed';
    if(change==='schema')catalogs.transfer.push('second_schema');
    const result=await inspect(change==='pin'?'0'.repeat(64):pin);
    assert.equal(result.stores,null);
    assert.ok(result.states.every(row=>row.state==='PIN_MISMATCH'));
    noNames(result);
  }
});

test('partial plans, foreign projects and ambiguous assignments receive no SQL',async()=>{
  for(const replacement of ['', 'outside', 'x-koretail', 'koretailx', 'koretail-reserve-2',
    'koretail-users','retailpulse-korea-staging','retailpulse-korea-a4-verification-overflow-copy']){
    const {inspect,list,calls}=fixture();
    if(replacement) list[9].name=replacement;
    else list.pop();
    const result=await inspect();
    assert.equal(result.pin,null,replacement);
    assert.equal(result.stores,null);
    assert.equal(calls.length,0);
    noNames(result);
  }
});

test('unknown probes, swapped fixtures, undeclared new tables or exhausted storage never yield write targets',async()=>{
  for(const damage of ['negative','unknown','overflow','listed','missing','swap','extra','large','throw']){
    const {inspect,list,catalogs}=fixture();
    const pin=(await inspect()).pin!;
    if(damage==='listed')list[9].file_size=418_000_000;
    if(damage==='missing')catalogs.forecast.pop();
    if(damage==='swap')catalogs.operations=['a4_pointer'];
    if(damage==='extra')catalogs.routes.push('another_project');
    if(damage==='large')catalogs.transfer=Array.from({length:33},(_,i)=>'schema_'+i);
    const result=await inspect(pin,async (_,role)=>{
      if(damage==='throw')throw Error('secret');
      return {bytes:damage==='negative'?-1:damage==='unknown'?NaN:damage==='overflow'?418_000_000:4096,tables:catalogs[role]};
    });
    assert.equal(result.stores,null,damage);
    assert.equal(result.pin,null,damage);
    noNames(result);
  }
});

test('the A4 verification reset remains confined to its own tables in both dedicated catalogs',()=>{
  const script=readFileSync(new URL('../scripts/verify-a4-staging.ts',import.meta.url),'utf8');
  const migrations=['drizzle/0036_airport_congestion_cutover.sql','db/a4-overflow-migrations/0000_a4_generation.sql',
    'db/a4-overflow-migrations/0001_a4_retention.sql'].map(file=>readFileSync(file,'utf8'));
  for(const source of [script,...migrations]){
    assert.doesNotMatch(source,/kt_role_history|DROP\s+TABLE|sqlite_(?:master|schema)|writable_schema|method\s*:\s*['"]DELETE/i);
  }
  const reset=script.match(/primary\.execute\(\[([^\]]+)\]\s*\.map\(table=>\(\{sql:`DELETE FROM \$\{table\}`/);
  assert.ok(reset);
  const names=reset[1].split(',').map(name=>name.trim().replaceAll("'",''));
  assert.deepEqual(names.sort(),fixture().catalogs.forecast.sort());
});
