import { showDateChoices } from './date-selection';
import {test,expect} from '@playwright/test';import {SUMMARY_FIXTURE,routeSummary} from './summary-fixture';import {rangeChange} from '../lib/period-comparison';import {buildAirportFlightMonth} from '../lib/airport-monthly-flights';
const cases=[['ko',320],['ko',390],['ko',430],['ko',600],['ko',601],['ko',1280],['en',390],['zh',390],['ja',390]] as const;
for(const [lang,width] of cases)test(`mobile airport detail reading ${lang} ${width}`,async({page},info)=>{
 const summary=structuredClone(SUMMARY_FIXTURE),a=summary.airport;a.todayExpectedPassengersByTerminal.T1=800;a.departuresTrackedTodayByTerminal.T1=120;Object.assign(a,{periodComparisons:{T1:{7:{passengers:rangeChange(800,800,1000,1000,'2026-08-24T09:00:00+09:00'),flightRecords:rangeChange(120,120,100,100,'2026-08-24T09:00:00+09:00')}}}});
 await page.clock.setFixedTime(new Date('2026-08-31T02:00:00Z'));await page.setViewportSize({width,height:950});await page.emulateMedia({reducedMotion:'reduce'});await page.route('**/api/live/summary*',routeSummary(summary));await page.route('**/api/live/flights*',r=>r.fulfill({json:{mode:'live-flights',flights:[],truncated:false}}));
 await page.route('**/api/live/airport-months*',r=>r.fulfill({json:{status:'READY',month:'2026-08',months:['2026-08','2026-07'],data:{months:[buildAirportFlightMonth('2026-08','2026-08-31',[],new Set()),buildAirportFlightMonth('2026-07','2026-08-31',[],new Set())]}}}));await page.goto(`/${lang}/airport?terminal=T1`);await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const view=page.locator('.airport-view'),days=view.locator('.date-nav-shortcuts button'),terminal=view.locator('#airport-data-flow button').nth(1),departure=view.locator('.airport-context-nav button').first();await expect(terminal).toHaveAttribute('aria-selected','true');
 await showDateChoices(page);
  await view.locator('.date-nav').screenshot({path:info.outputPath('date-menu.png')});const mobile=view.locator('.airport-comparison-mobile'),people=mobile.locator('[data-kind="people"][data-days="7"]'),flights=mobile.locator('[data-kind="flights"][data-days="7"]');
 if(lang==='ko'){
  await expect(mobile.locator('.kt-weekday > li')).toHaveCount(2);
  await expect(mobile.locator('.kt-current')).toHaveText(['800명','120편']);
  if(width<=600){
   const cards=mobile.locator('.kt-weekday > li');
   const [left,right]=await cards.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
   expect(left.top).toBeCloseTo(right.top,0);
   expect(left.right).toBeLessThan(right.left);
   expect(Math.max(left.height,right.height)).toBeLessThan(210);
  }
  await expect(people.locator('small')).toHaveText('1,000명');
  await expect(flights.locator('small')).toHaveText('100편');
  const channels=(el:Element)=>getComputedStyle(el).color.match(/\d+/g)!.map(Number);
  const [downRed,downGreen,downBlue]=await people.locator('[data-direction=down]').evaluate(channels);
  const [upRed,upGreen,upBlue]=await flights.locator('[data-direction=up]').evaluate(channels);
  expect(downRed).toBeGreaterThan(Math.max(downGreen,downBlue)+60);
  expect(upBlue).toBeGreaterThan(Math.max(upRed,upGreen)+60);
 }
 if(width<=600){await expect(mobile).toBeVisible();await expect(people).toContainText(({ko:'△ 20%',en:'down 20%',zh:'减少20%',ja:'20%減少'})[lang]);await expect(flights).toContainText(({ko:'+20편',en:'up 20 flights (20%)',zh:'增加20班（20%）',ja:'20便増加（20%）'})[lang]);if(lang!=='ko')await expect(people.locator('small')).toContainText('800');await expect(people.locator('small')).toContainText('1,000');if(lang==='ko')await expect(flights.locator('time')).toHaveAttribute('datetime','2026-08-24');else await expect(flights.locator('small')).toContainText('2026-08-24');await expect(view.locator('.airport-summary-details')).not.toBeVisible();await expect(view.locator('[data-testid="map-counting-basis"]')).not.toBeVisible();await expect(page.locator('.focus-country-jump')).not.toBeVisible();await expect(view.locator('.methodology-details').first()).toHaveCSS('border-top-width','0px');await expect(view.locator('.airport-today>.airport-current-brief')).toHaveCSS('border-bottom-width','0px');await expect(view.locator('.airport-composition')).toHaveCSS('border-top-width',lang==='ko'?'1px':'0px');}
 else{if(lang==='ko')await expect(mobile).toBeVisible();else await expect(mobile).not.toBeVisible();await expect(view.locator('.airport-summary-details')).toBeVisible();await expect(page.locator('.focus-country-jump')).toBeVisible();}
 for(const index of [0,2,1]){await days.nth(index).click();await expect(days.nth(index)).toHaveAttribute('aria-pressed','true');await expect(terminal).toHaveAttribute('aria-selected','true');await expect(departure).toHaveAttribute('aria-current','page');}
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);if(width<=600)await mobile.scrollIntoViewIfNeeded();else await view.locator('.date-nav').scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('mobile-reading.png')});
});
