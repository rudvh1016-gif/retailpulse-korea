import assert from 'node:assert/strict';
import test from 'node:test';
import {observeWait,waitMessage} from '../lib/wait-episode';
import {parseDevice,knownProvider} from '../worker/wait-webpush';
import {waitRoute} from '../worker/wait-alerts';

const now=Date.now();
const rows=(at:number,raw:string)=>['1A','1B','1C','1D','2A','2B','2C','2D'].map((key,i)=>({
 terminal:'T2',zone:'DG'+key[0]+'_'+key[1],observedAt:new Date(at).toISOString(),freshness:'LIVE',collectionStatus:'LIVE' as const,
 waitTimeRaw:i?'10':raw,waitTimeMinutes:i?10:/^\d+$/.test(raw)?Number(raw):null,
}));
test('strict threshold, terminal scope, lower bound and a recovered episode',()=>{
 assert.equal(observeWait('T2',rows(now,'45'),now),undefined);
 assert.equal(observeWait('T1',rows(now,'46'),now),undefined);
 const high=observeWait('T2',rows(now,'46'),now)!;
 assert.equal(high.zone,'1A');
 assert.match(waitMessage('T2',high),/46분/);
 const still=observeWait('T2',rows(now+1,'60+'),now+1,high)!;
 assert.equal(still.start,high.start);
 assert.match(waitMessage('T2',still),/60분 이상/);
 assert.equal(observeWait('T2',rows(now+2,'10').slice(1),now+2,still),still);
 assert.equal(observeWait('T2',rows(now+2,'45'),now+2,still),undefined);
 const again=observeWait('T2',rows(now+3,'46'),now+3)!;
 assert.notEqual(again.start,high.start);
 const east={...rows(now,'46')[0],terminal:'T1',zone:'DG2_E'};
 assert.equal(observeWait('T1',[east],now)?.zone,'2E');
});
test('rejects stale, failed, future, unknown, conflicting and closed observations',()=>{
 for(const raw of ['closed','운영 종료','45+','--','0'])assert.equal(observeWait('T2',rows(now,raw),now),undefined);
 for(const at of [now+1,now-1200001])assert.equal(observeWait('T2',rows(at,'80'),now),undefined);
 assert.equal(observeWait('T2',rows(now,'49').map(r=>({...r,collectionStatus:'FAILED'})),now),undefined);
 assert.equal(observeWait('T2',[...rows(now,'50'),...rows(now,'20')],now),undefined);
});
test('restricts provider, device keys and write origin before storage',async()=>{
 for(const url of ['https://web.push.apple.com.example.com/a','http://fcm.googleapis.com/aaa','https://example.com','https://user@web.push.apple.com/long-test','https://web.push.apple.com:8040/long-test'])assert.ok(!knownProvider(url));
 assert.equal(parseDevice({endpoint:'https://web.push.apple.com/long-test',keys:{auth:'',p256dh:''}}),undefined);
 const ns={idFromName:()=>{throw Error('unexpected storage access');},get:()=>{throw Error('no access');}};
 const url='https://koretaildata.com/api/wait-alerts';
 assert.equal((await waitRoute(new Request(url,{method:'POST'}),ns)).status,403);
 assert.equal((await waitRoute(new Request(url,{method:'POST',headers:{origin:new URL(url).origin,'content-type':'application/json','content-length':'4097'}}),ns)).status,413);
});

test('a 15-minute-old high cannot trigger or replay an alert despite LIVE metadata',()=>{
 const high=rows(now,'59');
 assert.equal(observeWait('T2',high,now+6*60000)?.wait,'59분');
 assert.equal(observeWait('T2',high,now+6*60000+1),undefined);
 assert.equal(observeWait('T2',high,now+15*60000),undefined);
});
