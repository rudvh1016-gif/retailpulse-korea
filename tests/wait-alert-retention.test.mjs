import test from 'node:test';
import assert from 'node:assert/strict';
import {WaitAlerts} from '../worker/wait-alerts.ts';

test('expired web alert counters leave memory without resetting other clients or creating alarms',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100000});
 const storage={sql:{exec:()=>({toArray:()=>[]})},get:async()=>({publicKey:'test'})};
 const server=new WaitAlerts({storage,blockConcurrencyWhile:fn=>fn()},{});
 const attempt=ip=>server.fetch(new Request('https://example.org/',{method:'POST',headers:{'cf-connecting-ip':ip},body:'{}'}));
 for(let n=0;n<50;n++)assert.equal((await attempt('192.0.2.1')).status,400);
 assert.equal((await attempt('192.0.2.1')).status,429);
 t.mock.timers.tick(30000);
 await attempt('192.0.2.2');
 assert.equal(server.recent.size,2);
 t.mock.timers.tick(30000);
 await server.fetch(new Request('https://example.org/'));
 assert.equal(server.recent.size,1);
 assert.equal((await attempt('192.0.2.1')).status,400);
 assert.equal(server.recent.size,2);
 t.mock.timers.tick(60000);
 await server.fetch(new Request('https://example.org/'));
 assert.equal(server.recent.size,0);
});
