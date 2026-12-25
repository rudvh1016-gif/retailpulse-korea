// Run after node native/iphone/build.mjs. All browser responses are local fixtures.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';
import {SUMMARY_FIXTURE} from '../../../e2e/summary-fixture.ts';
const root=new URL('../generated/Web/',import.meta.url);
const pageHtml=await readFile(new URL('offline.html',root),'utf8');
const script=await readFile(new URL('device.js',root),'utf8');
const labels=['한눈에','공항현황','국가별 흐름','미리 준비','더보기'];
const origin='https://koretaildata.com';
const prefs={configured:true,shift:{open:'07:00',close:'15:00'},place:'T2'};
const template={version:1,title:'검사용',fixed:'열기',choices:['peak','compare'],entries:{'2026-08-31/T2':{request:'다음 조 확인'}}};
const trial={'koretail-worker-preview-preferences-v1':JSON.stringify(prefs),'koretail-writer-team-v1':JSON.stringify(template)};
const summary={...SUMMARY_FIXTURE,readStatus:{status:'COMPLETE'},airport:{...SUMMARY_FIXTURE.airport,transferForecast:[{terminal:'T2',expectedPassengers:98765}]}};
const browser=await (process.argv.includes('--webkit')?webkit:chromium).launch();
try{
 for (const width of [320,375,390,393,430]){
  const page=await browser.newPage({viewport:{width,height:788},locale:'ko-KR',timezoneId:'Asia/Seoul'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-08-31T05:12:00Z'));
  await page.route('**/*',route=>{
   const url=route.request().url();
   if(url===origin+'/api/live/duty-free-exchange')return route.fulfill({json:{mode:'duty-free-exchange'}});
   if(url===origin+'/api/live/summary')return route.fulfill({json:summary});
   if(url===origin+'/record')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>test</title><a class="guide-install" href="/ko/more?install=1">Install</a>'});
   if(url===origin+'/ko')return route.fulfill({contentType:'text/html; charset=utf-8',body:pageHtml});
   return route.abort();
  });
  await page.addInitScript({content:'((trial)=>{'+script+'})('+JSON.stringify(trial)+')'});
  await page.goto(origin+'/record');
  assert.equal(await page.evaluate(()=>window.__KORETAIL_IPHONE__),true);
  assert.equal(await page.locator('.guide-install').isVisible(),false);
  const before=await page.evaluate(()=>({
   guide:localStorage.getItem('koretail:service-guide:entered'),
   status:localStorage.getItem('koretail-analytics-consent-v1'),
   settings:JSON.parse(localStorage.getItem('koretail-business-v1')),
   report:JSON.parse(localStorage.getItem('koretail-report-v1-team')),
  }));
  assert.equal(before.status,'false');
  await page.evaluate(()=>localStorage.setItem('koretail-analytics-consent-v1','true'));
  assert.equal(before.guide,null,'The shared site controls the first-visit guide');
  await page.evaluate(()=>localStorage.setItem('koretail:service-guide:entered','1'));
  assert.equal(before.settings.terminal,'T2');
  assert.deepEqual(before.settings.hours,prefs.shift);
  assert.equal(before.report.entries['2026-08-31/T2/all'].request,'다음 조 확인');
  await page.evaluate(()=>localStorage.removeItem('koretail-report-v1-team'));
  assert.equal(await page.evaluate(()=>fetch('/api/live/duty-free-exchange').then(r=>r.status)),200);
  if(width!==320){
   const current=await page.evaluate(()=>fetch('/api/live/summary').then(res=>res.json()));
   assert.deepEqual(current.airport.transferForecast,summary.airport.transferForecast);
   assert.equal(current.airport.todayExpectedPassengersTotal,47320);
   await page.waitForFunction(()=>localStorage.getItem('koretail-device-forecast-v2'));
   const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('koretail-device-forecast-v2')));
   assert.deepEqual(stored.airport.transferForecast,summary.airport.transferForecast);
   // A same-day copy must retain the original transfer data.
   if(width===375)await page.evaluate(value=>localStorage.setItem('koretail-device-forecast-v2',JSON.stringify(value)),summary);
  }
  if(width===430)await page.clock.setFixedTime(new Date('2026-09-01T05:12:00Z'));
  await page.goto(origin+'/ko');
  await page.locator('.app[data-hydrated=true] .bottom-nav').waitFor({timeout:12000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('koretail-analytics-consent-v1')),'false');
  assert.equal(await page.locator('#wait-settings').isVisible(),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('koretail-report-v1-team')),null);
  assert.equal(await page.evaluate(()=>localStorage.getItem('koretail:service-guide:entered')),'1');
  const status=await page.locator('#root>[role=status]').innerText();
  assert.match(status,[320,430].includes(width)?/저장된 예보가 없습니다/:/저장본/);
  assert.equal(await page.locator('#root>[role=status] a').getAttribute('href'),'/ko');
  if(![320,430].includes(width)){
   await page.locator('.departure-reading').filter({hasText:'17,220'}).first().waitFor({timeout:6000});
   const offline=await page.evaluate(()=>fetch('/api/live/summary').then(r=>r.json()));
   assert.deepEqual(offline.airport.congestion,[]);
   assert.deepEqual(offline.airport.transferForecast,summary.airport.transferForecast);
  }
  const links=page.locator('.bottom-nav a');
  assert.deepEqual(await links.locator('span').allTextContents(),labels);
  for(const i of [1,2,3,4,0]){
   await links.nth(i).click({timeout:8000});
   await page.locator('.bottom-nav a.active').filter({hasText:labels[i]}).waitFor({timeout:6000});
   assert.equal(await links.nth(i).locator('svg').count(),1);
   assert.equal(await page.locator('.install-app-button:visible').count(),0);
   if(i===4){
    assert.equal(await page.locator('input[name=usage-analytics]').count(),0);
    for(const path of ['/privacy/iphone','/support','/iphone-connection'])assert(await page.locator('a[href="'+path+'"]').count());
   }
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  if(width===390){
   for(const selector of ['#airport-insight-tab-rhythm','#kr-launch']){
    let notice;
    page.once('dialog',async dialog=>{notice=dialog.message();await dialog.accept();});
    await page.locator(selector).click({timeout:6000});
    assert.match(notice,/인터넷 연결이 필요/);
    assert.equal(await page.locator('iframe.airport-period-frame,dialog.kr-pop[open]').count(),0);
   }
   await page.clock.setFixedTime(new Date('2026-08-31T15:01:00Z'));
   await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
   for(const path of ['/api/live/summary','/api/live/summary?_day=2026-09-01']){
    assert.equal(await page.evaluate(url=>fetch(url).then(r=>r.status),path),503);
   }
   await page.locator('#root>[role=status]').filter({hasText:'저장된 예보가 없습니다'}).waitFor({timeout:6000});
   await page.locator('.departure-reading').filter({hasText:'17,220'}).first().waitFor({state:'hidden',timeout:6000});
  }
  assert.deepEqual(errors,[]);
  console.log('Five mobile tabs, local settings, draft isolation and daily cache passed at',width);
  await page.close();
 }
}finally{await browser.close();}
