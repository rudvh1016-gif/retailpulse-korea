// Exercise the installed debug APK. Only screenshots before interception use store filenames.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const adb = (...args) => execFileSync('adb',args,{encoding:'utf8',timeout:20000}).trim();
const pause = ms=>new Promise(r=>setTimeout(r,ms));
const until = async fn=>{
  for (let i=0;i<70;i++) { const value=await fn(); if(value) return value; await pause(400); }
  throw Error('Timed out: '+fn);
};
const pkg='com.koretaildata.worker.candidate';
const pid=adb('shell','pidof',pkg);
adb('forward','tcp:9222','localabstract:webview_devtools_remote_'+pid);
console.log('Waiting for packaged WebView');
const target=await until(async()=>{
  try {return (await (await fetch('http://127.0.0.1:9222/json',{signal:AbortSignal.timeout(2000)})).json()).find(t=>t.type==='page');} catch {return null;}
});
console.log('Attached to',target.url);
const ws=new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
let seq=0, pending=new Map(), fixture=false, observed=[];
const command=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++seq;
  const timer=setTimeout(()=>{pending.delete(id);reject(Error('DevTools timeout '+method+' '+String(params.expression||'')));},12000);
  pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
  ws.send(JSON.stringify({id,method,params}));
});
ws.onmessage=async event=>{
  const m=JSON.parse(event.data);
  if(m.id){const cb=pending.get(m.id);if(!cb)return;pending.delete(m.id);m.error?cb.reject(Error(m.error.message)):cb.resolve(m.result);}
  if(m.method==='Network.requestWillBeSent' && m.params.request.url.includes('/api/')) observed.push(new URL(m.params.request.url).pathname);
};
const js=async expression=>{
  const r=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description || expression);
  return r.result.value;
};
const click=id=>js('document.getElementById('+JSON.stringify(id)+').click()');
const read=id=>js('document.getElementById('+JSON.stringify(id)+').textContent');
const shot=async name=>{assert(!fixture);
  await js("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))");
  await pause(850);writeFileSync('device-screens/android-'+name+'.png',execFileSync('adb',['exec-out','screencap','-p'],{maxBuffer:16e6}));};
async function tap(selector){
  const {x,y}=await js("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()");
  await command('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
async function terminal(id){
  await click('edit'); await js("document.querySelector('#shift-place').value='"+id+"';document.querySelector('#settings').requestSubmit()");
  assert.equal(await read('place-label'),id==='T1'?'제1터미널':'제2터미널');
}
await command('Network.enable');
await until(()=>js("location.pathname.endsWith('service-guide.html') && Array.from(document.links).some(a=>a.getAttribute('aria-label')==='한눈에 열기')"));
await shot('intro');console.log('Captured first launch');
await tap('a[aria-label="한눈에 열기"]');
await until(()=>js("document.querySelector('#title')?.textContent==='인천공항 한눈에'"));
await shot('home');console.log('Entered worker home');
await tap('[data-tab=guide]');
await until(()=>js("document.querySelector('#guide')?.hidden===false"));
await shot('guide');
await tap('[data-tab=work]');
await until(()=>js("!document.getElementById('forecast').hidden"));
await terminal('T1');
await until(async()=>!(await read('peak')).includes('불러오는 중'));
await js("document.getElementById('departures').open=true");
await until(async()=>!(await read('flight-status')).includes('조회 중') && (await read('flight-status')).length);
await js("document.getElementById('departures').scrollIntoView()");await pause(350);await shot('flights');
console.log('Live T1:',await read('day-summary'),await read('flight-status'),await read('wait-line'));
await js("document.getElementById('departures').open=false;window.scrollTo(0,0)");await shot('t1');
await terminal('T2');await tap('#shift-briefing');
await until(()=>js("location.hash==='#briefing' && document.title.includes('KORETAIL')"));
await js("window.scrollTo(0,0)");await pause(400);await shot('briefing');
console.log('Live T2:',await read('day-summary'),await read('peak'));
adb('shell','input','keyevent','4');
console.log('After Back',adb('shell','dumpsys','activity','activities').split('\n').filter(l=>l.includes('topResumedActivity')).slice(-1));
await until(()=>js("location.hash==='#work'"));
await click('edit');adb('shell','input','keyevent','4');
await until(()=>js("!document.querySelector('#prefs').open && location.hash==='#work'"));
console.log('Back navigation passed');
adb('shell','input','keyevent','223');await pause(1200);adb('shell','input','keyevent','224');
adb('shell','wm','dismiss-keyguard');await until(()=>js("!document.hidden"));
assert.equal(await read('place-label'),'제2터미널');
assert(observed.includes('/api/live/flights'));
adb('shell','cmd','connectivity','airplane-mode','enable');adb('shell','svc','wifi','disable');
adb('shell','svc','data','disable');
assert.equal(adb('shell','settings','get','global','airplane_mode_on'),'1');
await until(()=>js('navigator.onLine===false') || /Active default network:\s*(none|-1)/i.test(adb('shell','dumpsys','connectivity')));
console.log('Offline transport confirmed');
await js("document.querySelector('#retry').click()");
await until(async()=> (await read('state')).includes('저장본') || (await read('peak')).includes('불러오지 못'));
adb('shell','cmd','connectivity','airplane-mode','disable');adb('shell','svc','wifi','enable');adb('shell','svc','data','enable');
await until(()=>js('navigator.onLine'));
await js("document.querySelector('#retry').click()");
await until(async()=>!(await read('state')).includes('저장본') && !(await read('peak')).includes('불러오지 못'));
console.log('Emulator radios disabled and restored');
fixture=true;console.log('Starting fault injection');
const day=await js("new Date(Date.now()+9*3600000).toISOString().slice(0,10)");
const now=new Date().toISOString();
const summary={serviceDateKst:day,generatedAt:now,readStatus:{failedGroups:['passengerForecastRows']},
 airport:{serviceDateKst:day,scheduledBriefing:{serviceDateKst:day,basis:'OFFICIAL_DEPARTURE_SCHEDULE',capped:false,
 scheduled:[{terminal:'T2',flights:17,retrievedAt:now}]},congestion:[]}};
// Inject faults at the reader's fetch boundary after real device requests and radio checks.
await js(`window.testMode='slow';window.testRequests=0;
  const originalFetch=window.fetch.bind(window);
  window.fetch=async (path,options)=>{
    if(!String(path).includes('/api/live/summary'))return originalFetch(path,options);
    window.testRequests++;
    if(window.testMode==='slow')await new Promise(r=>setTimeout(r,1800));
    if(window.testMode==='offline')throw new TypeError('Network unavailable');
    return new Response(JSON.stringify(${JSON.stringify(summary)}),{headers:{'Content-Type':'application/json'}});
  };`);
await js("window.dispatchEvent(new Event('online'))");
await until(()=>js("window.testRequests>0"));
assert((await read('peak')).length>0);
await until(async()=>(await read('day-summary')).includes('17편'));
assert(!(await read('peak')).includes('0명'));
await terminal('T1');assert((await read('day-summary')).includes('미확인'));await terminal('T2');
await js("window.testMode='offline'");await js("window.dispatchEvent(new Event('online'))");
await until(async()=>(await read('state')).includes('저장본'));
assert((await read('day-summary')).includes('17편'));
await js("document.querySelector('[data-day=\"1\"]').click()");
await until(async()=>(await read('peak')).includes('불러오지 못'));
assert(!(await read('day-summary')).includes('17편'));
await js("window.testMode='online'");await js("document.querySelector('[data-day=\"0\"]').click()");
await until(async()=>(await read('day-summary')).includes('17편') && !(await read('state')).includes('저장본'));
console.log('PASS: installed WebView T1/T2, briefing, Back, sleep/wake, delayed/partial/failed/recovered responses. Request paths:', [...new Set(observed)]);
ws.close();
