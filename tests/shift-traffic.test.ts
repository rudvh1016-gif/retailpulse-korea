import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {isShiftShortcut} from '../lib/update-notice-preference';
import {classifyEntry,campaignFields} from '../lib/shift-traffic';

const base = 'https://koretaildata.com/ko?insight=briefing';
test('entry labels do not include the query, a domain suffix, or a guessed messenger',()=>{
  for (const tag of ['kakao','team','qr']) assert.equal(classifyEntry(base+'&via='+tag,''),tag);
  for (const tag of ['team&via=team','KAKAO','team2','private','__proto__','']) {
    assert.equal(classifyEntry(base+'&via='+tag,'https://www.google.com'),'unknown');
  }
  for (const source of ['', 'bad', 'https://search.naver.com.invalid/', 'https://www.google.com:1234/','https://www.google.com@bad.example','http://search.naver.com']) {
    assert.equal(classifyEntry(base,source),'unknown');
  }
  assert.equal(classifyEntry(base,base+'/airport'),'internal');
  assert.equal(classifyEntry(base,'https://m.search.naver.com/q?query=private'),'naver');
  assert.equal(classifyEntry(base,'https://www.google.co.kr/search?q=private'),'google');
  assert.deepEqual(campaignFields('internal'),{});
  assert.deepEqual(campaignFields('unknown'),{});
  assert.equal(campaignFields('naver').campaign_medium,'organic');
});
function run(script:string) {
  const result=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',script],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
}
test('one attribution on a safe page, independent shift events, no private text or opt-out traffic',()=>run(`
  import assert from 'node:assert/strict';
  process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID='G-TEST1234';
  process.env.NEXT_PUBLIC_GA4_ENABLED='true';
  globalThis.window={location:new URL('https://koretaildata.com/ko?insight=briefing&via=kakao&email=private#private')};
  globalThis.document={referrer:'https://search.naver.com/?q=private',createElement:()=>({dataset:{}}),head:{append:()=>{}}};
  const a=await import('./lib/personal-analytics.ts');
  a.setAnalyticsConsent(false);a.trackPageView('/ko');a.trackPersonalEvent('shift_open');
  assert.equal(window.dataLayer,undefined);
  a.setAnalyticsConsent(true);a.trackPageView('/ko');a.trackPageView('/ko');a.trackPageView('/ko/airport');
  for (const name of ['shift_open','shift_result','shift_visible_3s']) a.trackPersonalEvent(name,{time:'private',role:'private'});
  const data=window.dataLayer.map(x=>Array.from(x));
  assert.equal(data.find(x=>x[0]==='config')[2].campaign_source,'kakao');
  assert.deepEqual(data.filter(x=>x[0]==='event').map(x=>x[1]),['page_view','entry_kakao_link','page_view','shift_open','shift_result','shift_visible_3s']);
  assert.ok(!JSON.stringify(data).includes('private'));
  assert.ok(!JSON.stringify(data).includes('insight='));
  const n=window.dataLayer.length;
  a.setAnalyticsConsent(false);a.trackPersonalEvent('shift_seller_opt_in');
  assert.equal(window.dataLayer.length,n+1);
  assert.equal(window.dataLayer.at(-1)[0],'consent');
`));
test('only a continuous half-visible result counts, hidden time and stale callbacks never count',()=>run(`
  import assert from 'node:assert/strict';
  const {watchShiftNumber}=await import('./lib/shift-visibility.ts');
  let active, timer, changed, toggled, overlay=false, n=0;
  globalThis.document={visibilityState:'visible',querySelector:()=>overlay?{}:null,
    addEventListener:(name,cb)=>{if(name==='visibilitychange')changed=cb;else toggled=cb},
    removeEventListener:(name)=>{if(name==='visibilitychange')changed=undefined;else toggled=undefined}};
  globalThis.IntersectionObserver=class {constructor(cb){active=q=>cb([{isIntersecting:q>0,intersectionRatio:q}]);}observe(){}disconnect(){}};
  globalThis.setTimeout=(fn,ms)=>{assert.equal(ms,3000);timer=fn;return 7};
  globalThis.clearTimeout=()=>timer=undefined;
  const node={isConnected:true};
  const stop=watchShiftNumber(node,()=>n++);
  active(.49);assert.equal(timer,undefined);active(.5);assert.ok(timer);
  active(.1);assert.equal(timer,undefined);active(1);
  overlay=true;toggled({target:{tagName:'DIALOG'}});assert.equal(timer,undefined);
  overlay=false;toggled({target:{tagName:'DIALOG'}});active(1);assert.ok(timer);
  const old=active;
  document.visibilityState='hidden';changed();assert.equal(timer,undefined);
  document.visibilityState='visible';changed();old(1);assert.equal(timer,undefined);
  active(1);timer();active(1);assert.equal(timer,undefined);assert.equal(n,1);stop();
  const cancel=watchShiftNumber(node,()=>n++);
  active(1);cancel();assert.equal(timer,undefined);assert.equal(n,1);
`));
test('device storage failures cannot be reported as a durable save',()=>run(`
  import assert from 'node:assert/strict';
  globalThis.window={location:{href:'https://koretaildata.com/ko?insight=briefing'},localStorage:{setItem(){throw Error('blocked')}},dispatchEvent:()=>{}};
  const {saveBusinessPreferences}=await import('./app/business-preferences.ts');
  const value={version:1,place:'airport',terminal:'T2',side:'EAST',hours:{open:'06:30',close:'15:30'}};
  assert.equal(saveBusinessPreferences(value),false);
  let writes=0;
  window.localStorage.setItem=()=>{writes++};
  assert.equal(saveBusinessPreferences(value),true);assert.equal(writes,1);
`));

test('skip automatic product news only for an explicit briefing shortcut',()=>{
 for(const lang of ['ko','en','ja','zh']) {
   for(const tag of ['via=qr','via=kakao','via=team','from=airport']) {
     assert.equal(isShiftShortcut('/'+lang,'?insight=briefing&'+tag),true);
   }
 }
 for(const tag of ['','?via=qr','?insight=briefing','?insight=briefing&via=unknown','?insight=briefing&via=qr&via=team','?insight=briefing&insight=overview&via=qr']) {
   assert.equal(isShiftShortcut('/ko',tag),false);
 }
 assert.equal(isShiftShortcut('/ko/airport','?insight=briefing&via=qr'),false);
});
