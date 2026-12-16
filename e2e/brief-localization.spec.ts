import {test,expect} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};
import passengerStats from './fixtures/airport-focus/passenger-stats.json' with {type:'json'};
// Synthetic, complete forecast pairs: never a claim about stored production data.
const sampleReference=(factor:number)=>({month:'2026-09',start:'2026-09-01',end:'2026-09-30',expectedDays:30,completeDays:22,mean:null,status:'PARTIAL',
 missingDates:Array.from({length:8},(_,i)=>`2026-09-${i+23}`),
 observedDays:Array.from({length:22},(_,i)=>({date:`2026-09-${String(i+1).padStart(2,'0')}`,departures:50000*factor,transfers:10000*factor}))});
for(const lang of ['en','zh','ko'])for(const width of [390,1440])test(`${lang} full 30-second brief ${width}`,async({page},info)=>{
 test.setTimeout(120000);await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/live/summary*',r=>r.fulfill({json:summary}));
 for(const [path,json] of [['flights',flights],['airport-months',months],['airport-passenger-stats',passengerStats]] as const)await page.route(`**/api/live/${path}*`,r=>r.fulfill({json}));
 await page.route('**/api/airport/calendar*',r=>r.fulfill({json:{status:'UNAVAILABLE',events:[],sources:[],replacementScopes:[]}}));
 await page.route('**/api/live/passenger-reference*',r=>r.fulfill({json:{status:'READY',month:'2026-09',data:{all:sampleReference(2),T1:sampleReference(1),T2:sampleReference(1)}}}));
 await page.goto(`/${lang}?date=2026-10-19`,{waitUntil:'domcontentloaded'});
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 if(lang==='ko')await page.locator('.kt-compare-evidence>summary').click();
 const brief=page.locator('.focus-report'),planning=lang==='ko'?page.locator('.kt-home-stories'):brief;await expect(brief).toContainText('112,403');
 if(lang==='ko')await expect(page.locator('.kt-hero-comparison > table')).toContainText('환승 포함 112,403명');
 else await expect(brief).toContainText(lang==='en'?'30-second work briefing':'上班后30秒速览');
 await expect(planning).toContainText(lang==='en'?'Next week':lang==='zh'?'下周':'다음 주');
 await expect(planning).not.toContainText(lang==='en'?'Next month':lang==='zh'?'下月':'다음 달');
 await expect(planning.locator('.focus-preparation-brief > div')).toHaveCount(1);
 const comparison=brief.locator('.focus-passenger-comparison');
 await expect(comparison).toContainText('120,000');
 if(lang==='ko'){
  const change=page.locator('.kt-hero-comparison > table tbody tr:last-child td').first();
  await expect(change).toContainText('△ 7,597명');
  await expect(change).not.toContainText('%');
  await expect(page.locator('.kt-rates tbody tr:last-child td').first()).toContainText('△ 6.3%');
  await expect(comparison).not.toContainText('7,597');
 }else for(const value of ['7,597','△ 6%'])await expect(comparison).toContainText(value);
 if(lang==='ko'){await expect(brief.locator('.focus-report-basis,.focus-calculation-evidence,.focus-passenger-calculation')).toHaveCount(0);await expect(brief).not.toContainText('2,640,000');}else{
 for(const value of ['2,640,000','22','30','8'])await expect(comparison).toContainText(value);
 await expect(comparison).toContainText(lang==='en'?'Not a full-month average':'非全月平均值');
 const calculation=comparison.locator('.focus-passenger-calculation'),toggle=calculation.locator('summary');
 await expect(calculation).not.toHaveAttribute('open','');
 await expect(calculation.locator('.focus-observed-days-basis')).not.toBeVisible();
 expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await toggle.focus();await page.keyboard.press('Enter');await expect(calculation).toHaveAttribute('open','');
 await expect(calculation.locator('.focus-observed-days-basis')).toBeVisible();
 await page.keyboard.press('Space');await expect(calculation).not.toHaveAttribute('open','');
 }
 const dates=planning.locator('.focus-preparation-brief time.focus-event-date');
 await expect(dates.first()).toBeVisible();
 for(const date of await dates.all()){
  const civil=await date.getAttribute('datetime');
  const weekday=new Intl.DateTimeFormat(lang,{weekday:'long',timeZone:'Asia/Seoul'}).format(new Date(`${civil}T12:00:00+09:00`));
  await expect(date.locator('.focus-event-weekday')).toHaveText(`(${weekday})`);
  expect(await date.evaluate(el=>parseFloat(getComputedStyle(el.querySelector('small')!).fontSize)<parseFloat(getComputedStyle(el).fontSize))).toBe(true);
 }
 for(const detail of await planning.locator('details').all()){await detail.locator('summary').click();await expect(detail).toHaveAttribute('open','');}
 if(lang!=='ko'){await expect(brief).toContainText('2026-09-23');await expect(brief).toContainText('2026-09-30');}else await expect(brief).not.toContainText('2026-09-23');
 if(lang!=='ko')expect(await brief.textContent()).not.toMatch(/[가-힣]/);
 await expect(brief.locator('.focus-people-metric > .focus-metric-label')).toHaveText(lang==='ko'?'예상 인원 · 단순합계':lang==='en'?'Forecast people · arithmetic sum':'预计人数 · 简单合计');
 await expect(brief.locator('.focus-passenger-total')).toHaveText(lang==='ko'?'112,403명':lang==='en'?'112,403 people':'112,403人');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 expect(await brief.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 // Match the existing locale cascades in globals.css; Chinese already uses Noto Sans SC.
 const font=await brief.evaluate(el=>getComputedStyle(el).fontFamily);
 expect(font).toBe(lang==='zh'?'"Noto Sans SC Variable", system-ui, sans-serif':'"KORETAIL Sans Variable", system-ui, sans-serif');
 await brief.screenshot({path:info.outputPath(`brief-${lang}-${width}.png`)});
 for(const detail of await planning.locator('details').all()){await detail.locator('summary').click();await expect(detail).not.toHaveAttribute('open','');}
});

