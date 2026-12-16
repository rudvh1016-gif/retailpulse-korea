import {test,expect,type Page} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};
import passengerStats from './fixtures/airport-focus/passenger-stats.json' with {type:'json'};
async function staffBriefingFixtures(page:Page){
 await page.route('**/api/live/summary*',r=>r.fulfill({json:summary}));
 for(const [path,json] of [['flights',flights],['airport-months',months],['airport-passenger-stats',passengerStats]] as const)await page.route(`**/api/live/${path}*`,r=>r.fulfill({json}));
 await page.route('**/api/live/passenger-reference*',r=>r.fulfill({json:{status:'UNAVAILABLE',data:null}}));
}
for(const width of [320,390,701,1024,1440])test(`one airport-flow section joins key metrics and staff details ${width}`,async({page},info)=>{
 test.setTimeout(120000);await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 await staffBriefingFixtures(page);
 await page.goto('/ko?date=2026-10-19',{waitUntil:'domcontentloaded'});
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.locator('.focus-report')).toContainText('단순합계 112,403명');
 const flow=page.getByRole('region',{name:'주목할 공항 흐름',exact:true});
 await expect(page.getByRole('heading',{name:'주목할 공항 흐름',exact:true})).toHaveCount(1);
 await expect(page.getByRole('heading',{name:/오늘 업무에서 먼저 확인|선택일 업무 지표/})).toHaveCount(0);
 for(const metric of ['wait','upcoming','growth'])await expect(flow.getByTestId(`glance-key-${metric}`)).toHaveCount(1);
 await page.locator('#focus-holidays').scrollIntoViewIfNeeded();
 const holiday=page.locator('#focus-holidays li[data-country]:not([data-country="KR"])').first();
 await expect(holiday).toBeVisible();
 await expect(holiday.locator('summary')).not.toContainText('금융기관');

 const basis=holiday.locator('.kt-holiday-detail');
 expect((await basis.locator('summary').boundingBox())!.height).toBeGreaterThanOrEqual(44);
 if(width<=600){
  await expect(page.locator('.k-trend + .glance-insights')).toHaveCount(1);
  await expect(flow.locator('#focus-holidays')).toHaveCount(0);
  await expect(page.locator('.glance-overview-extras #focus-holidays')).toHaveCount(1);
  await expect(flow.locator('.airport-staff-briefing')).toHaveCount(0);
  await expect(flow.getByText(/시간대·터미널 자세히/)).toHaveCount(0);
  expect((await page.locator('.k-countries').boundingBox())!.y).toBeGreaterThan((await flow.boundingBox())!.y);
 }else{
  const briefing=flow.locator('.airport-staff-briefing');await expect(page.locator('.airport-staff-briefing')).toHaveCount(1);await expect(briefing).toContainText('출발 예정편');
  await expect(briefing.locator('.staff-brief-grid>section')).toHaveCount(1);
  await expect(briefing.getByText('품목별 확인',{exact:true})).toHaveCount(0);
  await expect(briefing.locator('.staff-holiday-event')).toHaveCount(0);
  await expect(briefing).not.toContainText('노선·휴일 준비');
  const peerBody=briefing.locator('.staff-brief-grid>section').first().locator(':scope>p').first();
  await expect(peerBody).toHaveCSS('line-height','23.8px');
  await expect(briefing).not.toContainText('선택일 전체 예정편·확인된 게이트 기준 · 승객 수 아님');
  await expect(briefing.locator('.staff-brief-heading')).toContainText('2026-10-19');
  await expect(briefing.locator('.staff-brief-heading')).toContainText('KST 수집');
  expect(await flow.getByTestId('glance-key-growth').evaluate(e=>e.nextElementSibling?.classList.contains('airport-staff-briefing'))).toBe(true);
  expect(await briefing.evaluate(e=>e.nextElementSibling?.classList.contains('glance-overview-extras'))).toBe(true);
  await expect(peerBody).toHaveText(/\.$/);
  const flowBox=await flow.boundingBox(),briefingBox=await briefing.boundingBox();
  expect(briefingBox!.width).toBeCloseTo(flowBox!.width,0);
  await expect(briefing.locator('.staff-brief-heading small')).toHaveCSS('font-size','12px');
  const sourceBox=await briefing.locator('.staff-brief-heading').boundingBox(),timeBox=await briefing.locator('.staff-brief-grid>section').first().boundingBox();
  expect(timeBox!.y-(sourceBox!.y+sourceBox!.height)).toBeGreaterThanOrEqual(4);
  expect(timeBox!.width).toBeCloseTo((await briefing.locator('.staff-brief-grid').boundingBox())!.width,0);
  const labels=briefing.locator('.staff-terminal-label');expect(await labels.count()).toBeGreaterThan(0);
  const colors={T1:'rgb(161, 45, 63)',T2:'rgb(36, 87, 166)',CONCOURSE:'rgb(23, 103, 91)'};
  for(const label of await labels.all()){
   const terminal=await label.getAttribute('data-terminal') as keyof typeof colors;
   await expect(label).toHaveCSS('color',colors[terminal]);await expect(label).toHaveCSS('white-space','nowrap');
   await expect(label.locator('..').locator('..')).toHaveCSS('margin-bottom','12px');
  }
 }
 await expect(basis).not.toHaveAttribute('open','');
 await expect(basis.locator('p').first()).not.toBeVisible();
 await expect(holiday.locator('.event-country-flights')).toHaveAttribute('data-flight-day','2026-10-19');
 await expect(holiday.locator('.event-country-flights')).toHaveAttribute('data-country',await holiday.getAttribute('data-country')??'');
 const dates=await holiday.locator('time').evaluateAll(nodes=>nodes.map(node=>({date:node.getAttribute('datetime'),text:node.textContent})));
 expect(dates.length).toBeGreaterThan(0);expect(dates.length).toBeLessThanOrEqual(2);
 for(const date of dates)expect(date.text).toMatch(/\d{2}\/\d{2}/);
 if(dates.length===2)expect(dates[0].date).not.toBe(dates[1].date);
 await basis.locator('summary').focus();await page.keyboard.press('Enter');
 await expect(basis).toHaveAttribute('open','');await expect(basis.locator('.holiday-area .event-country-flights')).toBeVisible();
 await expect(basis.locator('a,.event-flight-basis,.staff-route-sample')).toHaveCount(0);
 await expect(basis).not.toContainText('공식 일정');
 await page.keyboard.press('Enter');await expect(basis).not.toHaveAttribute('open','');
 const changeBlock=page.locator('.kt-home-stories .focus-selected-country-changes').first();
 await expect(changeBlock).toHaveCSS('border-bottom-width','0px');
 await expect(page.locator('.kt-home-stories .focus-preparation-brief>div:first-child')).toHaveCSS('border-top-width','0px');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:info.outputPath(`navy-home-${width}.png`)});
 await flow.scrollIntoViewIfNeeded();await flow.screenshot({path:info.outputPath(`navy-staff-${width}.png`)});
});

for(const width of [390,650,1440])test(`home briefing links match the nearby calendar action typography at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});
 await page.emulateMedia({reducedMotion:'reduce'});
 await staffBriefingFixtures(page);
 // This verifies type, not scroll-trigger timing. Deliver the first calendar
 // observer entry as intersecting; other lazy content keeps the native behavior.
 await page.addInitScript(()=>{
  const NativeObserver=window.IntersectionObserver;
  window.IntersectionObserver=class extends NativeObserver {
   constructor(callback: IntersectionObserverCallback,options?:IntersectionObserverInit){
    super((entries,observer)=>callback(entries.map(entry=>entry.target.classList.contains('focus-calendar-deferred')
     ? {target:entry.target,isIntersecting:true} as IntersectionObserverEntry
     : entry),observer),options);
   }
  };
 });
 const date='2026-10-19';
 await page.goto(`/ko?date=${date}`,{waitUntil:'domcontentloaded'});
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const flow=page.getByRole('region',{name:'주목할 공항 흐름',exact:true});
 const holidays=page.locator('#focus-holidays');
 const calendar=holidays.getByRole('button',{name:'30일 일정 보기 ↗',exact:true});
 await expect(holidays).not.toHaveAttribute('aria-busy','true');
 await expect(calendar).toBeVisible();
 if(width<=600){
  await expect(flow.locator('.staff-brief-heading,.staff-brief-grid')).toHaveCount(0);
  await expect(flow.getByTestId('glance-key-upcoming')).toBeVisible();
  return;
 }
 const type=['font-family','font-size','font-weight','line-height','letter-spacing'];
 const calendarType=await calendar.evaluate((el,keys)=>keys.map(key=>getComputedStyle(el).getPropertyValue(key)),type);
 await holidays.locator('.kt-holiday-detail summary').first().click();
 for(const [name,path] of [['시간대·터미널 자세히 ↗','airport']]){
  const link=(path==='airport'?flow:holidays).getByRole('link',{name,exact:true}).first();
  await expect(link).toHaveAttribute('href',`/ko/${path}?date=${date}`);
  for(const [i,property] of type.entries())await expect(link).toHaveCSS(property,calendarType[i]);
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await link.focus();
  await expect(link).toHaveCSS('outline-style','solid');
 }
});

test('the briefing follows the forecast only on phones and stays unique across rotation',async({page})=>{
 await staffBriefingFixtures(page);
 await page.setViewportSize({width:390,height:844});
 await page.goto('/ko?date=2026-10-19',{waitUntil:'domcontentloaded'});
 const phoneFlow=page.locator('.k-trend + .glance-insights');
 const gate=page.locator('.staff-gate-summary').first();
 await expect(phoneFlow).toHaveCount(1);
 await expect(gate).toHaveCount(0);
 for(const width of [844,600]){
  await page.setViewportSize({width,height:844});
  await expect(phoneFlow).toHaveCount(width<=600?1:0);
  await expect(page.locator('#airport-staff-briefing-title')).toHaveCount(1);
  if(width<=600)await expect(gate).toHaveCount(0);
  else await expect(gate).toHaveText(/\.$/);
  await expect(page.locator('#focus-holidays')).toHaveCount(1);
 }
});
