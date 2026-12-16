// Exercise the installed debug APK. Only screenshots before interception use store filenames.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const adb = (...args) => execFileSync('adb',args,{encoding:'utf8'}).trim();
const pause = ms=>new Promise(r=>setTimeout(r,ms));
const until = async fn=>{
  for (let i=0;i<70;i++) { const value=await fn(); if(value) return value; await pause(400); }
  throw Error('Timed out: '+fn);
};
const pkg='com.koretaildata.worker.candidate';
const pid=adb('shell','pidof',pkg);
adb('forward','tcp:9222','localabstract:webview_devtools_remote_'+pid);
const target=await until(async()=>{
  try {return (await (await fetch('http://127.0.0.1:9222/json')).json()).find(t=>t.type==='page');} catch {return null;}
});
const ws=new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
let seq=0, pending=new Map(), fixture=false, observed=[];
const command=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++seq; pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));
});
let intercept;
ws.onmessage=async event=>{
  const m=JSON.parse(event.data);
  if(m.id){const cb=pending.get(m.id);pending.delete(m.id);m.error?cb.reject(Error(m.error.message)):cb.resolve(m.result);}
  if(m.method==='Network.requestWillBeSent' && m.params.request.url.includes('/api/')) observed.push(new URL(m.params.request.url).pathname);
  if(m.method==='Fetch.requestPaused') await intercept(m.params);
};
const js=async expression=>{
  const r=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description || expression);
  return r.result.value;
};
const click=id=>js('document.getElementById('+JSON.stringify(id)+').click()');
const read=id=>js('document.getElementById('+JSON.stringify(id)+').textContent');
const shot=name=>{assert(!fixture);writeFileSync('device-screens/android-'+name+'.png',execFileSync('adb',['exec-out','screencap','-p'],{maxBuffer:16e6}));};
async function terminal(id){
  await click('edit'); await js("document.querySelector('#shift-place').value='"+id+"';document.querySelector('#settings').requestSubmit()");
  assert.equal(await read('place-label'),id==='T1'?'제1터미널':'제2터미널');
}
await command('Network.enable');
await until(()=>js("location.pathname.endsWith('service-guide.html') && Array.from(document.links).some(a=>a.getAttribute('aria-label')==='한눈에 열기')"));
shot('intro');
await js("Array.from(document.links).find(a=>a.getAttribute('aria-label')==='한눈에 열기').click()");
await until(()=>js("document.querySelector('#title')?.textContent==='인천공항 한눈에'"));
shot('home');
await js("document.querySelector('[data-tab=guide]').click()");
await until(()=>js("document.querySelector('#guide')?.hidden===false"));
shot('guide');
await js("document.querySelector('[data-tab=work]').click()");
await until(()=>js("!document.getElementById('forecast').hidden"));
await terminal('T1');
await until(async()=>!(await read('peak')).includes('불러오는 중'));
await js("document.getElementById('departures').open=true");
await until(async()=>!(await read('flight-status')).includes('조회 중') && (await read('flight-status')).length);
await js("document.getElementById('departures').scrollIntoView()");await pause(350);shot('flights');
console.log('Live T1:',await read('day-summary'),await read('flight-status'),await read('wait-line'));
await js("document.getElementById('departures').open=false;window.scrollTo(0,0)");shot('t1');
await terminal('T2');await click('shift-briefing');
await until(()=>js("location.hash==='#briefing' && document.title.includes('KORETAIL')"));
await js("window.scrollTo(0,0)");await pause(400);shot('briefing');
console.log('Live T2:',await read('day-summary'),await read('peak'));
adb('shell','input','keyevent','4');await until(()=>js("location.hash==='#work'"));
await click('edit');adb('shell','input','keyevent','4');
await until(()=>js("!document.querySelector('#prefs').open && location.hash==='#work'"));
adb('shell','input','keyevent','223');await pause(1200);adb('shell','input','keyevent','224');
adb('shell','wm','dismiss-keyguard');await until(()=>js("!document.hidden"));
assert.equal(await read('place-label'),'제2터미널');
assert(observed.includes('/api/live/flights'));
adb('shell','cmd','connectivity','airplane-mode','enable');adb('shell','svc','wifi','disable');
assert.equal(adb('shell','settings','get','global','airplane_mode_on'),'1');
await pause(2200);
await js("document.querySelector('#retry').click()");
await until(async()=> (await read('state')).includes('저장본') || (await read('peak')).includes('불러오지 못'));
adb('shell','cmd','connectivity','airplane-mode','disable');adb('shell','svc','wifi','enable');
await until(()=>js('navigator.onLine'));
await js("document.querySelector('#retry').click()");
await until(async()=>!(await read('state')).includes('저장본') && !(await read('peak')).includes('불러오지 못'));
console.log('Emulator radios disabled and restored');
fixture=true;
const day=await js("new Date(Date.now()+9*3600000).toISOString().slice(0,10)");
const now=new Date().toISOString();
const summary={serviceDateKst:day,generatedAt:now,readStatus:{failedGroups:['passengerForecastRows']},
 airport:{serviceDateKst:day,scheduledBriefing:{serviceDateKst:day,basis:'OFFICIAL_DEPARTURE_SCHEDULE',capped:false,
 scheduled:[{terminal:'T2',flights:17,retrievedAt:now}]},congestion:[]}};
let mode='slow', requests=0;
intercept=async ({requestId,request})=>{
  requests++;
  const current=mode; if(current==='slow')await pause(1800);
  if(current==='offline'){await command('Fetch.failRequest',{requestId,errorReason:'InternetDisconnected'});return;}
  await command('Fetch.fulfillRequest',{requestId,responseCode:200,
    responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify(summary)).toString('base64')});
};
await command('Fetch.enable',{patterns:[{urlPattern:'*/api/live/summary*'}]});
await js("window.dispatchEvent(new Event('online'))");
await until(()=>requests>0);
assert((await read('peak')).length>0);
await until(async()=>(await read('day-summary')).includes('17편'));
assert(!(await read('peak')).includes('0명'));
await terminal('T1');assert((await read('day-summary')).includes('미확인'));await terminal('T2');
mode='offline';await js("window.dispatchEvent(new Event('online'))");
await until(async()=>(await read('state')).includes('저장본'));
assert((await read('day-summary')).includes('17편'));
await js("document.querySelector('[data-day=\"1\"]').click()");
await until(async()=>(await read('peak')).includes('불러오지 못'));
assert(!(await read('day-summary')).includes('17편'));
mode='online';await js("document.querySelector('[data-day=\"0\"]').click()");
await until(async()=>(await read('day-summary')).includes('17편') && !(await read('state')).includes('저장본'));
console.log('PASS: installed WebView T1/T2, briefing, Back, sleep/wake, delayed/partial/failed/recovered responses. Request paths:', [...new Set(observed)]);
await command('Fetch.disable');ws.close();
