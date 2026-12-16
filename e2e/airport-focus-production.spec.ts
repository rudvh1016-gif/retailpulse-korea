import {test,expect,type Page} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};
import passengerStats from './fixtures/airport-focus/passenger-stats.json' with {type:'json'};

// The approved priority-country expansion has twelve distinct cards, not six.
// Keep exact identities and one monthly table per card; do not accept duplicates.
const priorityCountries=['일본','중국','베트남','미국','대만','태국','홍콩','싱가포르','필리핀','말레이시아','호주','캐나다'];
async function expectPriorityCountryTables(page:Page){
 const cards=page.locator('#focus-country-trends .focus-trend-grid > article');
 await expect(cards.locator('.focus-trend-top h3')).toHaveText(priorityCountries);
 await expect(cards.locator(':scope > .focus-month-table-details > .focus-month-values > caption')).toHaveText(priorityCountries.map(name=>`${name} 월별 출발 여객과 전월비`));
 for(const card of await cards.all()){
  const disclosure=card.locator(':scope > .focus-month-table-details');
  const table=disclosure.locator(':scope > .focus-month-values');
  await expect(disclosure).toHaveCount(1);await expect(table).toHaveCount(1);
  await expect(disclosure).not.toHaveAttribute('open');await expect(table).not.toBeVisible();
  await disclosure.locator(':scope > summary').click();
  await expect(disclosure).toHaveAttribute('open','');await expect(table).toBeVisible();
  const name=await card.locator('.focus-trend-top h3').innerText();
  const current=passengerStats.current.ROUTE_COUNTRY_PASSENGERS.rows.find(row=>row.label===name&&!row.aggregate);
  expect(current?.departures).not.toBeNull();expect(current).toBeDefined();
  const latest=table.locator('tbody tr').last();
  await expect(latest.locator('th')).toHaveText(passengerStats.month);
  await expect(latest.locator('td').first()).toHaveText(`${new Intl.NumberFormat('ko-KR').format(current!.departures!)}명`);
 }
}

// The captured payload is a selected past day. Undated requests receive clock
// metadata only, not relabelled passenger counts from that past day.
const clockReply={mode:'live-summary',todayKst:summary.todayKst,serviceDateKst:summary.todayKst,generatedAt:summary.generatedAt,dayRelation:'TODAY',areas:{},airport:{},sources:[]};
// Read-only captured fixtures, never production writes or invented live counts.
for(const width of [360,390,430,1440])test(`airport production composition ${width}`,async({page},info)=>{
 test.setTimeout(120000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/live/summary*',route=>route.fulfill({json:new URL(route.request().url()).searchParams.get('date')?summary:clockReply}));
 for(const [path,json] of [['flights',flights],['airport-months',months],['airport-passenger-stats',passengerStats]] as const)await page.route(`**/api/live/${path}*`,route=>route.fulfill({json}));
 await page.goto('/ko?date=2026-10-19',{waitUntil:'domcontentloaded'});
 for(const text of ['단순합계 112,403명','103,124명','9,279명'])await expect(page.locator('.focus-report-lines')).toContainText(text);
 const hero=page.locator('.k-hero');
 await expect(hero.locator('.kt-hero-comparison > table')).toContainText('환승 포함 112,403명');
 await expect(hero.locator('.departure-reading')).toContainText('103,124');
 await expect(hero.locator('.k-metrics')).toContainText('9,279');
 await expect(page.getByText('출근 후 30초 확인',{exact:true})).toHaveCount(0);
 await expect(page.locator('#airport-insight-overview .focus-core-metric')).toHaveCount(0);
 await expect(page.locator('.focus-selected-country-changes')).toContainText('일본행');
 await expect(page.locator('.focus-staff-links,.shift-resources')).toHaveCount(0);
 await expect(page.locator('.airport-focus-operating')).toHaveCSS('padding-left','0px');
 const today=await hero.boundingBox(),future=await page.locator('.focus-preparation-brief').boundingBox();
 expect(future!.y).toBeGreaterThan(today!.y+today!.height);
 const nav=page.locator(width<=820?'.bottom-nav':'.top-nav');await expect(nav.locator('a')).toHaveCount(5);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:info.outputPath(`production-home-${width}.png`)});
 await page.locator('#airport-insight-tab-briefing').click();
 const links=page.locator('.shift-resources a');
 await expect(links).toHaveCount(3);
 await expect(links.first()).toHaveAttribute('href','/ko/airport?date=2026-10-19');
 await expect(links.nth(1)).toHaveAttribute('href','/ko/airport-news');
 await expect(links.last()).toHaveAttribute('href','/ko/airport-prepare#arrival-allowances');
 await nav.getByRole('link',{name:'국가별 흐름',exact:true}).click();await expect(page).toHaveURL(/airport-countries/);
 await expect(page.getByRole('heading',{name:'국가별 흐름',exact:true})).toBeVisible();await page.getByRole('tab',{name:'국가별 출국 여객'}).click();await expect(page.getByTestId('airport-route-passengers')).toBeVisible();
 await expectPriorityCountryTables(page);await page.screenshot({path:info.outputPath(`production-countries-${width}.png`)});
 await nav.getByRole('link',{name:'미리 준비',exact:true}).click();await expect(page).toHaveURL(/airport-prepare/);
 await page.getByRole('link',{name:'도착국 반입 면세한도 확인하기',exact:false}).first().click();await expect(page.locator('#arrival-allowances')).toBeInViewport();await page.screenshot({path:info.outputPath(`production-preparation-${width}.png`)});
 await nav.getByRole('link',{name:'더보기',exact:true}).click();await expect(page.locator('.more-section-links a[href$="/consumption"], .more-section-links a[href$="/myeongdong"]')).toHaveCount(0);expect(errors).toEqual([]);
});
test('unavailable server date keeps the guide accessible without fabricating today',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await page.route('**/api/live/summary*',route=>route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.goto('/ko/airport-prepare',{waitUntil:'domcontentloaded'});await expect(page.getByRole('heading',{name:'국가별 입국 면세 한도',exact:true})).toBeVisible();await expect(page.getByText('공식 기준 날짜를 확인하지 못해 휴일 목록을 표시하지 않았습니다.')).toBeVisible();await expect(page.locator('#arrival-allowances')).toBeVisible();expect(errors).toEqual([]);
});
test('monthly history arriving before the official current date does not crash calendar context',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/api/live/summary*',async route=>{await new Promise(resolve=>setTimeout(resolve,1600));await route.fulfill({json:new URL(route.request().url()).searchParams.get('date')?summary:clockReply});});
 await page.route('**/api/live/airport-passenger-stats*',route=>route.fulfill({json:passengerStats}));
 await page.goto('/ko/airport-countries?mode=passengers&date=2026-10-19',{waitUntil:'domcontentloaded'});
 await expectPriorityCountryTables(page);
 await expect(page.locator('#focus-country-trends')).toContainText('노선 국가별');
 expect(errors).toEqual([]);
});
