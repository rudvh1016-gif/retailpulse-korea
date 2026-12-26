import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {collectAirportCongestion,collectAirportCongestionT2} from '../lib/collector';
import {A4_POINTER_SCHEMA,A4_GENERATION_SCHEMA} from '../lib/a4-overflow-publication';
import {decideCongestionRetry} from '../lib/congestion-retry';

function db(native){
 const writes=[];
 class Statement{
  constructor(sql,args=[]){this.sql=sql;this.args=args;}
  bind(...args){return new Statement(this.sql,args);}
  async first(){return native.prepare(this.sql).get(...this.args)??null;}
  async run(){return this.exec();}
  exec(){
   if(/^\s*SELECT/i.test(this.sql)){native.prepare(this.sql).all(...this.args);return {success:true,meta:{changes:0}};}
   const result=native.prepare(this.sql).run(...this.args);writes.push(this.sql);
   return {success:true,meta:{changes:result.changes,rows_written:result.changes}};
  }
 }
 return {writes,prepare:sql=>new Statement(sql),batch:async statements=>{
  native.exec('BEGIN');try{const results=statements.map(s=>s.exec());native.exec('COMMIT');return results;}
  catch(e){native.exec('ROLLBACK');throw e;}
 }};
}
function setup(){
 const p=new DatabaseSync(':memory:'), s=new DatabaseSync(':memory:');
 for(const file of ['0001_crazy_nekra','0003_minor_network','0006_airport_t2_and_passenger_forecast'])
  p.exec(readFileSync(`drizzle/${file}.sql`,'utf8'));
 p.exec(A4_POINTER_SCHEMA);s.exec(A4_GENERATION_SCHEMA);
 const primary=db(p),overflow=db(s),env={DB:primary,DATA_GO_KR_SERVICE_KEY:'fixture'};
 return {p,s,primary,overflow,env,options:{overflow,routing:{mode:'enabled',schemaReady:true,cutoverAt:new Date(Date.now()-3_600_000).toISOString()}}};
}
const providerKst=(age)=>new Date(Date.now()+9*3_600_000-age).toISOString().slice(0,16).replace(/\D/g,'');
const observed=providerKst(60_000);
const item=(t,zone,patch={})=>({terminalId:t==='T1'?'P01':'P03',gateId:zone,occurtime:observed,waitLength:'12',waitTime:'60+',...patch});
function withProvider(t,handler){
 const fn=t==='T1'?collectAirportCongestion:collectAirportCongestionT2;
 const original=globalThis.fetch;
 return async (f,response,options,maxAttempts)=>{
  let requested=0;
  globalThis.fetch=async req=>{
   requested++;assert.equal(new URL(req).hostname,'apis.data.go.kr');
   return Response.json({response:{header:{resultCode:'00'},body:response}});
  };
  try{return await handler(f,await fn({...f.env,...(maxAttempts?{A4_MAX_ATTEMPTS_PER_REQUEST:1}:{})},options),requested);}
  finally{globalThis.fetch=original;}
 };
}
const count=(native,table)=>native.prepare(`SELECT count(*) n FROM ${table}`).get().n;
for(const t of ['T1','T2'])test(`${t} explicit offline bridge routes a complete capture once; default stays primary`,async()=>{
 const zone=t==='T1'?'1':'DG1_A',response={items:[item(t,zone)],totalCount:1},call=withProvider(t,(f,result,requests)=>{
  assert.equal(requests,1);assert.equal(result.status,'SUCCESS');return result;
 });
 const off=setup(),on=setup();
 await call(off,response,undefined);
 assert.equal(count(off.p,'airport_congestion'),1);assert.equal(count(off.s,'a4_generation'),0);
 await call(on,response,on.options,true);
 assert.equal(count(on.p,'airport_congestion'),0);assert.equal(count(on.s,'a4_generation'),1);
 assert.equal(count(on.p,'collector_runs'),1);
 assert.equal(count(on.p,'source_health'),1);
});
test('partial, mixed-clock, unproven T2 count, or capped retry capture only uses the original sink',async()=>{
 const cases=[
  ['T1',{items:[item('T1','1'),item('T1','2',{waitLength:''})],totalCount:2}],
  ['T1',{items:[item('T1','1'),item('T1','2',{occurtime:providerKst(180_000)})],totalCount:2}],
  ['T2',{items:[item('T2','DG1_A')]}],
  ['T2',{items:[item('T2','DG1_A'),item('T2','UNKNOWN')],totalCount:2}],
  ['T2',{items:[item('T2','DG1_A')],totalCount:21}],
 ];
 for(const [t,response] of cases){
  const f=setup();
  await withProvider(t,(fixture,result,requests)=>{assert.equal(requests,1);assert.ok(['SUCCESS','PARTIAL'].includes(result.status));})(f,response,f.options,true);
  assert.ok(count(f.p,'airport_congestion')>0);assert.equal(count(f.s,'a4_generation'),0);
 }
});
test('ambiguous shard write does not dual-write, advertise health, or request a new provider attempt',async()=>{
 const f=setup();
 f.s.exec("CREATE TRIGGER reject_shard BEFORE INSERT ON a4_generation BEGIN SELECT RAISE(ABORT,'fixture'); END");
 const got=await withProvider('T1',(_,result,requests)=>{assert.equal(requests,1);return result;})(f,{items:[item('T1','1')],totalCount:1},f.options);
 assert.equal(got.status,'ERROR');
 assert.equal(count(f.p,'airport_congestion'),0);
 assert.equal(count(f.p,'source_health'),0);
 assert.equal(count(f.p,'collector_runs'),0);
 assert.deepEqual(decideCongestionRetry(JSON.stringify({source:'airport_congestion',...got})).sources,[]);
});

test('same observed timestamp does not advance shard-backed source health retrieval',async()=>{
 const f=setup(),response={items:[item('T2','DG1_A')],totalCount:1};
 const collect=withProvider('T2',(_,result,requests)=>{assert.equal(requests,1);return result;});
 assert.equal((await collect(f,response,f.options)).status,'SUCCESS');
 const getHealth=()=>f.p.prepare('SELECT last_retrieved_at,updated_at FROM source_health').get();
 const previous=getHealth();
 assert.equal((await collect(f,response,f.options)).status,'SKIPPED_NO_NEW_PUBLICATION');
 assert.deepEqual(getHealth(),previous);
 assert.equal(count(f.p,'collector_runs'),1);
 assert.equal(count(f.p,'airport_congestion'),0);
 assert.equal(count(f.s,'a4_generation'),1);
});

for (const terminal of ['T1','T2']) for (const shard of [false,true]) {
 test(terminal+' failed connections retain the actual prior '+(shard?'shard snapshot':'primary rows')+' and report an error',async t=>{
  const f=setup(), options=shard?f.options:undefined;
  const collect=terminal==='T1'?collectAirportCongestion:collectAirportCongestionT2;
  const saved=globalThis.fetch;
  t.after(()=>{globalThis.fetch=saved;f.p.close();f.s.close();});
  const outage=()=>{globalThis.fetch=async()=>{throw new TypeError('private',{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}});};};
  const env={...f.env,A4_STOP_ON_INITIAL_CONNECT_TIMEOUT:true};
  outage();
  assert.equal((await collect({...env,DB:undefined})).lastGoodPreserved,false);
  await withProvider(terminal,(_,result)=>assert.equal(result.status,'SUCCESS'))(f,
    {items:[item(terminal,terminal==='T1'?'1':'DG1_A')],totalCount:1},options);
  const snapshot=()=>[f.p.prepare('SELECT * FROM airport_congestion').all(),
    f.p.prepare('SELECT * FROM a4_pointer').all(), f.s.prepare('SELECT * FROM a4_generation').all(),
    f.p.prepare('SELECT last_event_at,last_retrieved_at FROM source_health').all()];
  const before=snapshot();
  for (const retry of [false,true]){
    const result=await collect(retry?{...f.env,A4_MAX_ATTEMPTS_PER_REQUEST:1}:env,options);
    assert.equal(result.lastGoodPreserved,true);
    assert.equal(result.providerRequests,1);
    assert.equal(result.sourceHealth,'ERROR');
    assert.equal(result.status,'ERROR');
    assert.deepEqual(snapshot(),before);
  }
  if(shard) f.p.exec('DELETE FROM collector_runs');
  else f.p.exec('DELETE FROM airport_congestion');
  const missing=await collect(env,options);
  if(shard)assert.match(missing.detail,/retainedSnapshot=UNVERIFIED/);
  else assert.equal(missing.lastGoodPreserved,false,'metadata alone is not a usable observation');
 });
}

test('90-day operational log retention preserves both published receipts even after prolonged provider downtime',async()=>{
 const {pruneOperationalHistory}=await import('../lib/collector');
 const f=setup(), {p}=f;
 p.exec(readFileSync('drizzle/0002_reflective_martin_li.sql','utf8'));
 for(const [terminal,letter] of [['T1','a'],['T2','b']]){
   const digest=letter.repeat(64);
   p.prepare('INSERT INTO a4_pointer VALUES(?,?,?,?)').run(terminal,'2025-01-01T00:00:00Z',digest,1);
   p.prepare('INSERT INTO collector_runs(run_id,source_id,started_at,status) VALUES(?,?,?,?)')
    .run('a4-overflow-v1:'+digest,terminal,'2025-01-01T00:00:00Z','SUCCESS');
 }
 const insert=p.prepare('INSERT INTO collector_runs(run_id,source_id,started_at,status) VALUES(?,?,?,?)');
 for(let i=0;i<120;i++)insert.run('expired'+i,'job'+i,'2025-02-01T00:00:00Z','ERROR');
 insert.run('keep','recent','2026-12-14T00:00:00Z','SUCCESS');
 await pruneOperationalHistory(f.primary,new Date('2026-12-16T00:00:00Z'));
 assert.equal(p.prepare("SELECT COUNT(*) n FROM collector_runs WHERE run_id LIKE 'a4-overflow-v1:%'").get().n,2);
 assert.equal(p.prepare("SELECT COUNT(*) n FROM collector_runs WHERE run_id LIKE 'expired%'").get().n,20);
 assert.equal(p.prepare("SELECT COUNT(*) n FROM collector_runs WHERE run_id='keep'").get().n,1);
 p.close();f.s.close();
});
