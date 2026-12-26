import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readCloudflareConfig} from '../scripts/validate-cloudflare-environment.mjs';
import {resolveBindings} from '../scripts/resolve-history-bindings';
import {historyStores} from '../lib/d1-free-reserve';

async function setup(){
  const config=await readCloudflareConfig();
  const current=config.env.production.d1_databases as Array<{database_name:string;database_id:string}>;
  const result=current.map(row=>({name:row.database_name,uuid:row.database_id,file_size:1111}));
  for(const [i,name] of Object.values(historyStores).entries())result.push({name,uuid:'abcd1234-abcd-abcd-abcd-00000000000'+i,file_size:1111});
  return {config,inventory:{success:true,result}};
}
test('production resolves only the two verified historical readers and never alters staging',async()=>{
  const {config,inventory}=await setup();
  const staging=structuredClone(config.env.staging);
  const probed:string[]=[];
  const next=await resolveBindings(config,inventory,async(role,id)=>{probed.push(role);assert.equal(id,inventory.result[probed.length+1].uuid);});
  assert.deepEqual(probed,['flights','passengerForecast']);
  assert.deepEqual(next.env.staging,staging);
  assert.deepEqual(next.env.production.d1_databases.slice(-2).map((row:{binding:string})=>row.binding),
    ['FLIGHTS_HISTORY_DB','PASSENGERS_HISTORY_DB']);
});
test('missing, ambiguous, empty or bad receipts cannot produce a release config',async()=>{
  for(const mode of ['empty','missing','duplicate','wrong','probe']){
    const {config,inventory}=await setup();
    if(mode==='empty')inventory.result[3].file_size=0;
    if(mode==='missing')inventory.result.splice(2,1);
    if(mode==='duplicate')inventory.result[2].uuid=inventory.result[0].uuid;
    if(mode==='wrong')inventory.result[2].uuid=config.env.staging.d1_databases[0].database_id;
    await assert.rejects(resolveBindings(config,inventory,async()=>{if(mode==='probe') throw Error('corrupt');}));
    assert.equal(config.env.production.d1_databases.length,2);
  }
});
