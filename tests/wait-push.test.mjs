import {Miniflare} from './helpers/miniflare.mjs';
import {Response} from 'miniflare';
import {buildSync} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createECDH,randomBytes} from 'node:crypto';
for(const host of ['web.push.apple.com','fcm.googleapis.com'])test('local workerd signs and sends only to the test interceptor, including from a background alarm '+host,async t=>{
const js=buildSync({stdin:{contents:"import {waitRoute} from './worker/wait-alerts';export {WaitAlerts} from './worker/wait-alerts';export default {fetch(req,env){return waitRoute(req,env.WAIT_ALERTS)}}",resolveDir:process.cwd()},format:'esm',bundle:true,platform:'node',write:false,external:['node:*','cloudflare:*']}).outputFiles[0].text;
const origin='https://koretaildata.com';
let count=0;
const mf=new Miniflare({modules:true,script:js,compatibilityDate:'2026-08-24',compatibilityFlags:['nodejs_compat'],durableObjects:{WAIT_ALERTS:{className:'WaitAlerts',useSQLite:true}},d1Databases:['DB'],outboundService:async request=>{
 assert.equal(new URL(request.url).hostname,host);
 assert.ok(request.headers.get('authorization').startsWith('vapid t='));
 assert.ok((await request.arrayBuffer()).byteLength>100);
 count++;return new Response(null,{status:201});
}});
t.after(()=>mf.dispose());
const device={endpoint:'https://'+host+'/test-not-real',keys:{auth:randomBytes(16).toString('base64url'),p256dh:createECDH('prime256v1').generateKeys().toString('base64url')}};
async function run(action,scope='T2'){
 const body=JSON.stringify({device,action,scope});
 const res=await mf.dispatchFetch(origin+'/api/wait-alerts',action?{method:'POST',headers:{origin,'content-type':'application/json','content-length':String(body.length)},body}:{});assert.ok(res.ok);return res.json();
}

 const db=await mf.getD1Database('DB');
 const stamp=new Date().toISOString();
 await db.exec("CREATE TABLE source_health(source_id TEXT PRIMARY KEY,last_event_at TEXT,last_retrieved_at TEXT,status TEXT,consecutive_failures INTEGER); CREATE TABLE airport_congestion(terminal TEXT,zone TEXT,observed_at TEXT,wait_time_minutes INTEGER,wait_time_raw TEXT,retrieved_at TEXT);");
 await db.prepare("INSERT INTO source_health VALUES('INCHEON_DEPARTURE_CONGESTION_T2',?,?,'LIVE',0)").bind(stamp,stamp).run();
 await db.prepare("INSERT INTO airport_congestion VALUES('T2','DG1_A',?,46,'46',?)").bind(stamp,stamp).run();
 assert.equal((await run()).key.length,87);
 assert.equal((await run('start')).scope,'T2');
 assert.equal((await run('status')).scope,'T2');
 assert.equal((await run('test')).accepted,true);
 assert.equal(count,1);
 for(let i=0;i<120&&count<2;i++)await new Promise(r=>setTimeout(r,100));
 assert.equal(count,2);
 assert.equal((await run('stop')).scope,null);
 assert.equal((await run('status')).scope,null);
});
