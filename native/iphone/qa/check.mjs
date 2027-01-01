// Run after node native/iphone/build.mjs. All browser responses are local fixtures.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';
import {SUMMARY_FIXTURE} from '../../../e2e/summary-fixture.ts';
import {DUTY_FREE_CACHE_KEY,dutyFreeSources} from '../../../lib/duty-free-exchange.ts';
const root=new URL('../generated/Web/',import.meta.url);
const pageHtml=await readFile(new URL('offline.html',root),'utf8');
const script=await readFile(new URL('device.js',root),'utf8');
const labels=['한눈에','공항현황','국가별 흐름','미리 준비','더보기'];
const origin='https://koretaildata.com';
const prefs={configured:true,shift:{open:'07:00',close:'15:00'},place:'T2'};
const template={version:1,title:'검사용',fixed:'열기',choices:['peak','compare'],entries:{'2026-08-31/T2':{request:'다음 조 확인'}}};
const trial={'koretail-worker-preview-preferences-v1':JSON.stringify(prefs),'koretail-writer-team-v1':JSON.stringify(template)};
const day=SUMMARY_FIXTURE.todayKst,at=SUMMARY_FIXTURE.generatedAt;
const transferForecast=[{terminal:'T2',serviceDate:day,expectedTransferPassengers:10485,retrievedAt:at}];
const summary={...SUMMARY_FIXTURE,readStatus:{status:'COMPLETE'},airport:{...SUMMARY_FIXTURE.airport,transferForecast}};
const observation={vendor:'koreaexim',serviceDateKst:day,currency:'USD',krwPerUnit:1332.1,verifiedAt:at,sourceUrl:dutyFreeSources.koreaexim,scope:'DUTY_FREE_REFERENCE',verified:true,dateEvidence:'PREVIOUS_PUBLICATION',publicationDateKst:new Date(Date.parse(day)-86400000).toISOString().slice(0,10)};
const rate={mode:'duty-free-exchange',collectionMode:'AUTOMATED',generatedAt:at,todayKst:day,sources:[{vendor:'koreaexim',observation,lastAttemptAt:at,lastAttemptStatus:'SUCCESS',errorCode:null,nextAttemptAt:null}]};
const browser=await (process.argv.includes('--webkit')?webkit:chromium).launch();
try{
 // A streaming response must reach the live reader before its body finishes.
 // A later malformed "success" must not replace the last usable offline copy.
 const stream=await browser.newPage();
 await stream.clock.setFixedTime(new Date('2026-08-31T05:12:00Z'));
 await stream.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<title>summary stream</title>'}));
 await stream.goto(origin+'/stream');
 await stream.evaluate(()=>{
  window.fetch=async()=>new Response(new ReadableStream({start(controller){
   window.finishBody=value=>{
    controller.enqueue(new TextEncoder().encode(JSON.stringify(value)));
    controller.close();
   };
  }}),{headers:{'content-type':'application/json','x-test':'unchanged'}});
 });
 await stream.addScriptTag({content:'((trial)=>{'+script+'})({})'});
 const early=await stream.evaluate(async value=>{
  const request=fetch('/api/live/summary');
  const headers=await Promise.race([request.then(response=>response.headers.get('x-test')),
    new Promise(resolve=>setTimeout(()=>resolve('blocked'),150))]);
  window.finishBody(value);
  const body=await (await request).json();
  return {headers,forecast:body.airport.transferForecast};
 },summary);
 await stream.waitForFunction(()=>localStorage.getItem('koretail-device-forecast-v2'),null,{timeout:3000});
 await stream.evaluate(async value=>{
  const request=fetch('/api/live/summary');
  window.finishBody({...value,generatedAt:'2026-08-31T05:11:00Z',airport:{...value.airport,transferForecast:'invalid'}});
  await (await request).json();
 },summary);
 // A valid refresh between those two timestamps must still be accepted.
 const newer={...summary,generatedAt:'2026-08-31T05:10:30Z'};
 await stream.evaluate(async value=>{
  const request=fetch('/api/live/summary');
  window.finishBody(value);
  await (await request).json();
 },newer);
 await stream.waitForFunction(at=>JSON.parse(localStorage.getItem('koretail-device-forecast-v2'))?.generatedAt===at,newer.generatedAt,{timeout:3000});
 assert.deepEqual(await stream.evaluate(()=>JSON.parse(localStorage.getItem('koretail-device-forecast-v2'))),newer);
 assert.equal(early.headers,'unchanged','offline caching blocked the live response headers');
 assert.deepEqual(early.forecast,summary.airport.transferForecast);
 await stream.close();
 for (const width of [320,375,390,393,430]){
  const page=await browser.newPage({viewport:{width,height:788},locale:'ko-KR',timezoneId:'Asia/Seoul'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-08-31T05:12:00Z'));
  await page.route('**/*',route=>{
   const url=route.request().url();
   if(url===origin+'/api/live/duty-free-exchange')return route.fulfill({json:rate});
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
  const onlineRate=await page.evaluate(()=>fetch('/api/live/duty-free-exchange').then(r=>r.json()));
  assert.deepEqual(onlineRate,rate);
  if(width===390)await page.evaluate(([key,value])=>localStorage.setItem(key,JSON.stringify(value)),[DUTY_FREE_CACHE_KEY,onlineRate]);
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
  if(width===390)await page.getByTestId('duty-free-rate').filter({hasText:'1,332.10'}).first().waitFor({timeout:6000});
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
   if(i===1&&width===390)await page.getByTestId('transfer-forecast').filter({hasText:'10,485'}).first().waitFor({timeout:6000});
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
