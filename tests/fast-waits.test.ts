import test from 'node:test';
import assert from 'node:assert/strict';
import {FastWaits,publicWaitBatch} from '../worker/fast-waits';
function setup(){
 const memory=new Map<string,unknown>();
 const storage={async get<T>(key:string){return structuredClone(memory.get(key)) as T|undefined;},
 async put(key:string,v:unknown){memory.set(key,structuredClone(v));}};
 const calls:string[]=[];
 const settings={status:200,stamp:'20261231235900',count:1};
 const make=()=>new FastWaits(storage,'test-only',async function(this:unknown,input){
  if(this!==undefined)throw Error('illegal invocation');
  const t2=String(input).includes('CongestionT2');
  calls.push(t2?'T2':'T1');
  return Response.json({response:{header:{resultCode:'00'},body:{totalCount:settings.count,items:[
   {gateId:t2?'DG2_A':'DG2_E',terminalId:t2?'P03':'P01',occurtime:settings.stamp,waitLength:'10',waitTime:'7'}
  ]}}},{status:settings.status});
 });
 return {make,calls,settings};
}
test('browser and alarm share a durable reservation per source, including after restart',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-01T00:00:00+09:00')});
 const {calls,make,settings}=setup(),cache=make();
 const values=await Promise.all(Array.from({length:80},()=>cache.read('T2')));
 assert.equal(values[0].status,'ok');
 const fresh=publicWaitBatch(values[0],Date.now());
 assert.equal(fresh.health.reservedKst,1);
 assert.equal(fresh.health.live,true);
 const old=publicWaitBatch(values[0],Date.now()+360000);
 assert.equal(old.health.live,false);
 assert.equal(old.rows.length,0);
 assert.equal(old.health.observedAt,fresh.health.observedAt);
 assert.equal(values[0].rows[0]?.zone,'DG2_A');
 assert.equal(values[0].rows[0].waitTimeMinutes,7);
 assert.equal((await make().read('T1')).rows[0]?.zone,'DG2_E');
 t.mock.timers.tick(179999);
 await make().read('T2');
 assert.deepEqual(calls,['T2','T1']);
 t.mock.timers.tick(1);
 settings.stamp='20261231235700';
 assert.deepEqual((await cache.read('T2')).rows,values[0].rows);
 settings.stamp='20270101000500';settings.count=2;
 t.mock.timers.tick(180000);
 assert.deepEqual((await cache.read('T2')).rows,values[0].rows);
 settings.count=1;
 t.mock.timers.tick(180000);
 assert.notDeepEqual((await cache.read('T2')).rows,values[0].rows);
});
test('HTTP quota blocks additional requests until KST midnight',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-01T22:00:00+09:00')});
 const {calls,settings,make}=setup();
 settings.status=429;
 await make().read('T1');
 t.mock.timers.tick(3600000);
 await make().read('T1');assert.equal(calls.length,1);
 t.mock.timers.tick(3600000);
 await make().read('T1');assert.equal(calls.length,2);
});
test('constant demand and failures fit daily allocation',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-01T00:00:00+09:00')});
 const {calls,settings,make}=setup();
 settings.status=503;
 for(let i=0;i<1440;i++){
  await make().read('T2');
  t.mock.timers.tick(60000);
 }
 assert.equal(calls.length,480);
 assert.equal(calls.length+96*5,960);
});
