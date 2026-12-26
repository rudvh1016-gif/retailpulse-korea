import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

test('home entry, explicit navigation, opt out and standalone: one document, no personal values',()=>{
  const script=`
    import assert from 'node:assert/strict';
    globalThis.window={location:new URL('https://koretaildata.com/ko?key=private'),navigator:{standalone:true},sessionStorage:{getItem:()=>null}};
    globalThis.document={createElement:()=>({dataset:{}}),head:{append(){}}};
    const a=await import('./lib/personal-analytics.ts');
    a.trackAction('t2_ready');
    a.setAnalyticsConsent(true);
    a.trackPageView('/ko');
    a.trackFeature('overview','open');
    a.trackFeature('overview','open');
    a.trackPageView('/ko/airport');
    a.trackAction('nav_home');
    a.trackPageView('/ko');
    a.trackFeature('overview','open');
    a.trackAction('close_t2');
    a.trackAction('t2_ready');
    a.trackAction('t2_private');
    window.navigator.doNotTrack='1';a.trackAction('t2_text');
    window.navigator.doNotTrack='0';a.setAnalyticsConsent(false);a.trackAction('nav_home');
    const rows=window.dataLayer.filter(x=>x[0]==='event');
    const count=n=>rows.filter(r=>r[1]===n).length;
    assert.equal(count('page_view'),3);
    assert.equal(count('kt_use_home_default'),1);
    assert.equal(count('kt_use_nav_home'),1);
    assert.equal(count('kt_use_pwa_open'),1);
    assert.equal(count('kt_use_close_t2'),1);
    assert.equal(count('kt_use_t2_ready'),1);
    assert.equal(count('kt_use_t2_text'),0);
    assert.ok(!JSON.stringify(rows).includes('private'));
  `;
  const result=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',script],
    {encoding:'utf8',env:{...process.env,NEXT_PUBLIC_GA4_ENABLED:'true',NEXT_PUBLIC_GA4_MEASUREMENT_ID:'G-TEST1234'}});
  assert.equal(result.status,0,result.stderr);
});
