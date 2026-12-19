// Run after node native/iphone/build.mjs. All browser responses are local fixtures.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';
import {SUMMARY_FIXTURE} from '../../../e2e/summary-fixture.ts';
const root=new URL('../generated/Web/',import.meta.url);
const pageHtml=await readFile(new URL('offline.html',root),'utf8');
const script=await readFile(new URL('device.js',root),'utf8');
assert(Buffer.byteLength(pageHtml)<4_500_000,'The offline view must not bundle the web font library');
assert(!/data:font\/woff2|\.woff2\b/.test(pageHtml),'Use system fonts in the offline view');
const labels=['한눈에','공항현황','국가별 흐름','미리 준비','더보기'];
const origin='https://koretaildata.com';
const userAgent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 KORETAILStaff/1.0';
const prefs={configured:true,shift:{open:'07:00',close:'15:00'},place:'T2'};
const template={version:1,title:'검사용',fixed:'열기',choices:['peak','compare'],entries:{'2026-08-31/T2':{request:'다음 조 확인'}}};
const trial={'koretail-worker-preview-preferences-v1':JSON.stringify(prefs),'koretail-writer-team-v1':JSON.stringify(template)};
const browser=await (process.env.ENGINE==='webkit'?webkit:chromium).launch();
try{
 for (const width of [320,375,393,430]){
  const page=await browser.newPage({userAgent,viewport:{width,height:788},locale:'ko-KR',timezoneId:'Asia/Seoul'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-08-31T05:12:00Z'));
  await page.route('**/*',route=>{
   const url=route.request().url();
   if(url===origin+'/api/live/summary'||url===origin+'/api/live/summary?_day=2026-08-31')return route.fulfill({json:{...SUMMARY_FIXTURE,readStatus:{status:'COMPLETE'}}});
   if(url===origin+'/record')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>test</title>'});
   if(url===origin+'/ko?entry=glance')return route.fulfill({contentType:'text/html; charset=utf-8',body:pageHtml});
   return route.abort();
  });
  await page.addInitScript({content:'((trial)=>{'+script+'})('+JSON.stringify(trial)+')'});
  await page.goto(origin+'/record');
  const before=await page.evaluate(()=>({
   guide:localStorage.getItem('koretail:service-guide:entered'),
   status:localStorage.getItem('koretail-analytics-consent-v1'),
   settings:JSON.parse(localStorage.getItem('koretail-business-v1')),
   report:JSON.parse(localStorage.getItem('koretail-report-v1-team')),
  }));
  assert.equal(before.status,'false');
  assert.equal(before.guide,null,'The shared site controls the first-visit guide');
  await page.evaluate(()=>{
   localStorage.setItem('koretail:service-guide:entered','1');
   localStorage.setItem('koretail-analytics-consent-v1','true');
  });
  assert.equal(before.settings.terminal,'T2');
  assert.deepEqual(before.settings.hours,prefs.shift);
  assert.equal(before.report.entries['2026-08-31/T2/all'].request,'다음 조 확인');
  await page.evaluate(()=>localStorage.removeItem('koretail-report-v1-team'));
  if(width!==320){
   await page.evaluate(({width,fixture})=>{
    const poisoned=width===375?'{invalid':JSON.stringify({...fixture,readStatus:{status:'COMPLETE'},generatedAt:'2026-08-31T05:13:00Z'});
    localStorage.setItem('koretail-device-forecast-v2',poisoned);
    return fetch('/api/live/summary'+(width===393?'?_day=2026-08-31':'')).then(res=>res.text());
   },{width,fixture:SUMMARY_FIXTURE});
   await page.waitForFunction(expected=>{
    try{return JSON.parse(localStorage.getItem('koretail-device-forecast-v2')).generatedAt===expected;}catch{return false;}
   },SUMMARY_FIXTURE.generatedAt,{timeout:4000});
   assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('koretail-device-forecast-v2')).airport.congestion),[]);
  }
  if(width===430)await page.clock.setFixedTime(new Date('2026-09-01T05:12:00Z'));
  await page.goto(origin+'/ko?entry=glance');
  assert.equal(await page.evaluate(()=>localStorage.getItem('koretail-analytics-consent-v1')),'false');
  await page.locator('.app[data-hydrated=true] .bottom-nav').waitFor({timeout:12000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('koretail-report-v1-team')),null);
  assert.equal(await page.evaluate(()=>localStorage.getItem('koretail:service-guide:entered')),'1');
  const status=await page.locator('#root>[role=status]').innerText();
  assert.match(status,[320,430].includes(width)?/저장된 예보가 없습니다/:/저장본 14:10 KST/);
  if(width===375||width===393){
   const restored=await page.evaluate(()=>fetch('/api/live/summary').then(r=>r.json()));
   assert.equal(restored.generatedAt,SUMMARY_FIXTURE.generatedAt);
   assert.deepEqual(restored.airport.passengerForecastTimeline,SUMMARY_FIXTURE.airport.passengerForecastTimeline);
   assert.deepEqual(restored.airport.congestion,[]);
  }
  const links=page.locator('.bottom-nav a');
  assert.deepEqual(await links.locator('span').allTextContents(),labels);
  for(const i of [1,2,3,4,0]){
   await links.nth(i).click({timeout:8000});
   await page.locator('.bottom-nav a.active').filter({hasText:labels[i]}).waitFor({timeout:6000});
   assert.equal(await links.nth(i).locator('svg').count(),1);
   if(i===4){
    await page.getByTestId('staff-analytics-off').waitFor({timeout:6000});
    assert.equal(await page.locator('input[name="usage-analytics"],.install-app-button').count(),0);
   }
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  if(width===393){
   await page.clock.setFixedTime(new Date('2026-08-31T15:00:00Z'));
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await page.locator('#root>[role=status]').filter({hasText:'저장된 예보가 없습니다'}).waitFor({timeout:3000});
  }
  if(width>=393)assert.equal(await page.evaluate(()=>localStorage.getItem('koretail-device-forecast-v2')),null);
  assert.equal(await page.evaluate(()=>fetch('/api/live/summary?_day=2026-08-30').then(res=>res.status)),503);
  assert.deepEqual(errors,[]);
  console.log('Five mobile tabs, local settings, draft isolation and daily cache passed at',width);
  await page.close();
 }
 for(const [lang,button] of [['ko','다시 연결'],['en','Reconnect'],['ja','再接続'],['zh','重新连接']]){
  const page=await browser.newPage({userAgent,viewport:{width:320,height:640},locale:lang});
  await page.route('**/*',route=>route.request().url()===origin+'/'+lang?
   route.fulfill({contentType:'text/html; charset=utf-8',body:pageHtml}):route.abort());
  await page.goto(origin+'/'+lang);
  const link=page.locator('#root>[role=status] a');
  await link.waitFor({timeout:7000});
  assert.equal((await page.locator('html').getAttribute('lang')).split('-')[0],lang);
  assert.equal(await link.innerText(),button);
  assert.equal(await link.getAttribute('href'),'/'+lang+'?entry=glance');
  assert((await link.boundingBox()).height>=44);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.close();
 }
 console.log('All four localized reconnect actions fit at 320 points.');
}finally{await browser.close();}
