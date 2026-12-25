import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {watchFeature} from '../lib/feature-time';
import {actions,features} from '../lib/feature-catalog';

test('one impression, cumulative foreground seconds, one threshold, capped idle and bfcache return',()=>{
  const events:unknown[]=[];
  let now=0, visible=true;
  const win = new EventTarget(), doc = new EventTarget();
  Object.assign(globalThis,{window:win,document:doc});
  Object.assign(doc,{querySelector:()=>null,querySelectorAll:()=>[],hasFocus:()=>true});
  Object.defineProperty(doc,'visibilityState',{get:()=>visible?'visible':'hidden'});
  const fire=(target:EventTarget,name:string)=>target.dispatchEvent(new Event(name));
  const stop=watchFeature('now',(...args)=>events.push(args),()=>now);
  now=4500;visible=false;fire(doc,'visibilitychange');fire(win,'pagehide');
  now=100000;visible=true;fire(doc,'visibilitychange');fire(win,'pageshow');
  now+=6200;fire(win,'blur');
  now+=50000;fire(win,'focus');
  now+=90000;fire(doc,'keydown');
  now+=3000;stop();stop();fire(win,'focus');
  assert.deepEqual(events,[['now','open'],['now','time',4.5],['now','ten'],['now','time',6.2],['now','time',60],['now','time',3]]);
});
test('dynamically mounted dialog pauses exposure and focus restoration resumes without a second open',()=>{
  let now=0, covered=false;
  const events:unknown[]=[];
  const doc=new EventTarget();
  Object.assign(globalThis,{window:new EventTarget(),document:doc});
  Object.assign(doc,{visibilityState:'visible',hasFocus:()=>true,querySelector:()=>covered?{}:null,querySelectorAll:()=>[]});
  const stop=watchFeature('arrivals',(...args)=>events.push(args),()=>now);
  now=2000;covered=true;doc.dispatchEvent(new Event('focusin'));
  now=11000;doc.dispatchEvent(new Event('scroll'));
  now=15000;covered=false;doc.dispatchEvent(new Event('focusin'));
  now=18000;stop();
  assert.deepEqual(events,[['arrivals','open'],['arrivals','time',2],['arrivals','time',3]]);
});
test('event names meet GA4 constraints',()=>{
  for (const name of [...features.map(key=>'kt_open_'+key),...actions.map(key=>'kt_use_'+key)]) {
    assert.match(name,/^[a-z][a-z_0-9]{0,39}$/);
  }
});
test('new events are never queued, scrubbed by allowlist, and respect separate choices and production gates',()=>{
  const result=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',`
    import assert from 'node:assert/strict';
    globalThis.window={location:new URL('https://koretaildata.com/ko?email=private#private'),navigator:{},sessionStorage:{getItem:()=>null}};
    globalThis.document={createElement:()=>({dataset:{}}),head:{append(){}}};
    const a=await import('./lib/personal-analytics.ts');
    const send=()=>{a.trackFeature('briefing','open');a.trackAction('terminal_t1');a.trackFeature('airport_close','open');a.trackAction('close_daily')};
    send();a.setAnalyticsConsent(true);send();
    a.trackAction('private');a.trackFeature('private','time',5);a.trackFeature('now','private',5);
    for(const value of [NaN,0,-1,Infinity,'private',65])a.trackFeature('now','time',value);
    a.trackFeature('now','time',4.2);
    a.setAnalyticsConsent(true,true);send();
    a.setAnalyticsConsent(true,false);a.trackFeature('briefing','time',15);
    window.navigator.doNotTrack='1';send();window.navigator={};
    window.sessionStorage.getItem=()=>'true';send();window.sessionStorage.getItem=()=>null;
    window.location=new URL('https://koretaildata.com/ko/private');send();
    window.location=new URL('https://preview.example/ko');send();
    window.location=new URL('https://koretaildata.com/ko');a.setAnalyticsConsent(false);send();
    const rows=window.dataLayer.filter(x=>x[0]==='event');
    assert.deepEqual(rows.map(x=>x[1]),['kt_use_terminal_t1','kt_open_airport_close','kt_use_close_daily','kt_time_now','kt_open_briefing','kt_use_terminal_t1','kt_open_airport_close','kt_use_close_daily']);
    assert.equal(rows[3][2].value,4.2);
    assert.ok(!JSON.stringify(rows).includes('private'));
  `],{encoding:'utf8',env:{...process.env,NEXT_PUBLIC_GA4_ENABLED:'true',NEXT_PUBLIC_GA4_MEASUREMENT_ID:'G-TEST1234'}});
  assert.equal(result.status,0,result.stderr);
});

test('the introductory overlay hides the selected feature until dismissed or its script fails',()=>{
  const saved = Object.getOwnPropertyDescriptor(globalThis,'MutationObserver');
  const intro={dataset:{} as {koretailIntro?:string}};
  const doc=new EventTarget();
  Object.assign(globalThis,{window:new EventTarget(),document:doc});
  Object.assign(doc,{documentElement:intro,visibilityState:'visible',hasFocus:()=>true,querySelector:()=>null,querySelectorAll:()=>[]});
  let check=()=>{};
  let observed=false,disconnected=false,now=0;
  class Observer {
    constructor(callback:()=>void) {check=callback;}
    observe(node:unknown,options:MutationObserverInit){
      if(node===intro&&options.attributes&&options.attributeFilter?.includes('data-koretail-intro'))observed=true;
    }
    disconnect(){disconnected=true;}
  }
  Object.defineProperty(globalThis,'MutationObserver',{configurable:true,value:Observer});
  try {
    for(const state of ['complete',undefined]) {
      observed=disconnected=false;
      const events:unknown[]=[];
      intro.dataset.koretailIntro='pending';
      const stop=watchFeature('overview',(...args)=>events.push(args),()=>now);
      try {
        now+=500;
        intro.dataset.koretailIntro='open';check();
        now+=16000;doc.dispatchEvent(new Event('pointerdown'));
        assert.deepEqual(events,[]);
        assert.ok(observed);
        intro.dataset.koretailIntro=state;check();
        now+=4500;
      } finally {stop();}
      assert.ok(disconnected);
      assert.deepEqual(events,[['overview','open'],['overview','time',4.5]]);
    }
  } finally {
    if(saved)Object.defineProperty(globalThis,'MutationObserver',saved);
    else Reflect.deleteProperty(globalThis,'MutationObserver');
  }
});

test('briefing uncovered without focus or input counts once, then counts a genuine reopen',()=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'MutationObserver');
  const doc=new EventTarget(), win=new EventTarget();
  const root={}, cover={parentNode:root};
  let covered=true, now=0;
  const events:unknown[]=[];
  const listeners=new Set<()=>void>();
  class Observer {
    callback:()=>void;
    constructor(callback:()=>void){this.callback=callback;}
    observe(node:unknown,options:MutationObserverInit){
      if(node===root&&options.childList) listeners.add(this.callback);
    }
    disconnect(){listeners.delete(this.callback);}
  }
  Object.assign(globalThis,{document:doc,window:win,MutationObserver:Observer});
  Object.assign(doc,{visibilityState:'visible',hasFocus:()=>true,querySelector:()=>covered?cover:null,querySelectorAll:()=>[]});
  const open=()=>watchFeature('briefing',(...args)=>events.push(args),()=>now);
  const stop=open();
  try {
    assert.deepEqual(events,[]);
    now=12000;covered=false;
    for(const callback of [...listeners]) callback();
    assert.deepEqual(events,[['briefing','open']]);
    assert.equal(listeners.size,0);
    win.dispatchEvent(new Event('focus'));
    now+=2000;stop();
    open()();
    assert.deepEqual(events,[['briefing','open'],['briefing','time',2],['briefing','open']]);
    covered=true;open()();
    assert.equal(listeners.size,0);
  } finally {
    stop();
    if(saved)Object.defineProperty(globalThis,'MutationObserver',saved);
    else Reflect.deleteProperty(globalThis,'MutationObserver');
  }
});
