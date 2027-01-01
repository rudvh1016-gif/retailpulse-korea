import {bankFxObservation,recentFxFixture} from './duty-free-recent-fixture';
import {test,expect} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};
import passengerStats from './fixtures/airport-focus/passenger-stats.json' with {type:'json'};
import {kstExchangeDate} from '../lib/duty-free-exchange';
const date='2026-10-19',at='2026-10-19T02:00:00Z';
const datedSummary={...summary,generatedAt:at,todayKst:date,serviceDateKst:date,airport:{...summary.airport,serviceDateKst:date}};
const rate=(day:string,value:number)=>bankFxObservation(day,value,day<'2026-10-19'?'2026-10-18T02:00:00Z':at,'2026-10-16');
for(const lang of ['ko','en','zh','ja'] as const)for(const width of [320,1440])test(`${lang} ${width}: charcoal topic hierarchy and immediate dated rates with explicit graph control`,async({page})=>{
 await page.setViewportSize({width,height:1000});await page.clock.setFixedTime(new Date(at));await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:datedSummary}));
 for(const [path,json] of [['flights',flights],['airport-months',months],['airport-passenger-stats',passengerStats]] as const)await page.route(`**/api/live/${path}*`,r=>r.fulfill({json}));
 await page.route('**/api/airport/calendar*',r=>r.fulfill({json:{status:'PARTIAL',events:[{id:'heading-fixture',country:'TH',name:'Heading test event',kind:'public_holiday',scope:'national',start:date,end:date,status:'verified',verifiedAt:'2026-10-18',sourceURL:'https://example.test/heading'}],calendarReplacementScopes:[],sources:[],checkedAt:null}}));
 const current=rate(date,1400.67);
 await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:{mode:'duty-free-exchange',collectionMode:'AUTOMATED',generatedAt:at,todayKst:date,sources:[{vendor:current.vendor,observation:current,observations:[rate('2026-10-18',1432.87),current,rate('2026-10-20',1456.12)],lastAttemptAt:at,lastAttemptStatus:'SUCCESS',errorCode:null,nextAttemptAt:null}]}}));
 let monthlyReads=0;await page.route('**/api/live/duty-free-exchange/recent',r=>{monthlyReads++;return r.fulfill({json:recentFxFixture(date,[null,null,null,null,null,null,1400.67])});});
 expect(kstExchangeDate(Date.parse(at))).toBe(date);expect(datedSummary.todayKst).toBe(date);
 await page.goto(`/${lang}?date=${date}`);
 if(lang==='ko')await page.locator('.kt-compare-evidence>summary').click();
 const bands=page.locator(lang==='ko'?'.kt-home-stories h3.focus-brief-band':'.focus-report h3.focus-brief-band');await expect(bands).toHaveCount(3);
 await expect(page.locator('.focus-today-title')).toHaveCount(0);if(lang==='ko'){
  await expect(page.locator('.focus-report-date')).toHaveCount(0);
  await expect(page.locator('.kt-hero-comparison > table')).toContainText('지난주 같은 요일');
 }else await expect(page.locator('.focus-report-date')).toContainText(date);
 await expect(page.locator('.focus-preparation-brief [data-line-icon="month"]')).toHaveCount(0);
 for(const band of await bands.all()){
  await expect(band).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(band).toHaveCSS('border-top-width','0px');await expect(band).toHaveCSS('padding-left','0px');await expect(band).toHaveCSS('font-size',lang==='ko'?(width<=600?'17px':'18px'):'16px');await expect(band).toHaveCSS('font-weight',lang==='ko'?'590':'600');
  await expect(band.locator('svg.ui-line-icon')).toHaveCount(0);
 }
 await expect(page.locator('.focus-passenger-total')).toHaveCSS('font-size',lang==='ko'?'23px':(width===320?'20px':'28px'));
 for(const sentence of await page.locator('.focus-selected-country-changes:not([aria-label])>p').all())expect((await sentence.innerText()).trim()).not.toMatch(/\.$/);
 const flow=page.locator('.glance-insights[aria-labelledby="airport-staff-briefing-title"]');await expect(flow.locator('.airport-flow-item-title')).toHaveCount(lang==='ko'?3:4);
 for(const heading of await flow.locator('.airport-flow-item-title').all()){await expect(heading.locator('.ui-line-icon')).toHaveCount(0);await expect(heading).toHaveCSS('font-size',width<=600?'14px':'16px');await expect(heading).toHaveCSS('font-weight',lang==='ko'?'590':lang==='zh'||lang==='ja'?'600':'700');}
 for(const metric of await flow.locator(':scope > a > strong').all()){const wait=await metric.evaluate(el=>el.parentElement?.getAttribute('data-testid')==='glance-key-wait');await expect(metric).toHaveCSS('font-size',lang==='ko'?(width<=600?'17px':'19px'):width<=600?(wait?'21px':'19px'):'20px');await expect(metric).toHaveCSS('font-weight',lang==='ko'?'720':width<=600?(wait?'700':'650'):'650');}
 const content=flow.locator('.staff-brief-grid');
 for(const node of await content.locator('p:visible,h4:visible').all()){await expect(node).toHaveCSS('font-size','14px');await expect(node).toHaveCSS('font-weight',lang==='ko'?(await node.evaluate(n=>n.tagName==='H4')?'590':'420'):'400');}
 for(const node of await flow.locator(':scope > a > small,.staff-brief-grid small:visible').all()){
  if(lang==='ko'&&await node.evaluate(el=>el.matches('.glance-insights>a>small'))){
   await expect(node).toHaveCSS('font-size','13px');await expect(node).toHaveCSS('font-weight','420');continue;
  }
  await expect(node).toHaveCSS('font-size',width<=600&&await node.evaluate(el=>el.matches('.glance-insights>a>small,.staff-brief-grid>section>small'))?'11px':'12px');await expect(node).toHaveCSS('font-weight',lang==='ko'?'420':'400');}
 if(lang==='ko')await page.locator('#focus-holidays').scrollIntoViewIfNeeded();
 const routeDetails=lang==='ko'?page.locator('#focus-holidays .kt-holiday-detail').first():content.locator('.staff-route-details');await expect(routeDetails).toBeVisible();await expect(routeDetails).not.toHaveAttribute('open','');await routeDetails.locator('summary').focus();await page.keyboard.press('Enter');await expect(routeDetails).toHaveAttribute('open','');
 if(width>600)for(const node of await flow.locator('.staff-brief-grid b:visible,.staff-brief-grid strong:visible').all())await expect(node).toHaveCSS('font-weight','400');
 else for(const node of await flow.locator('.staff-brief-grid b:visible,.staff-brief-grid strong:visible').all())await expect(node).toHaveCSS('font-weight','650');
 for(const control of await content.locator('summary:visible').all()){const basis=await control.evaluate(node=>node.matches('.staff-route-details>summary'));await expect(control).toHaveCSS('font-size',basis?'12px':'14px');await expect(control).toHaveCSS('font-weight',lang==='ko'?'500':'600');}
 expect((await routeDetails.locator('summary').boundingBox())!.height).toBeGreaterThanOrEqual(44);
 for(const paragraph of await routeDetails.locator('p:visible').all()){if(lang==='ko')expect(await paragraph.evaluate(n=>parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(14);else{await expect(paragraph).toHaveCSS('font-size','14px');await expect(paragraph).toHaveCSS('font-weight','400');}}
 await routeDetails.locator('summary').focus();await page.keyboard.press('Space');await expect(routeDetails).not.toHaveAttribute('open','');
 const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
 if(width===320){
  const brand=page.locator('.topbar .brand>span:first-child'),rateValue=strip.locator('.duty-free-rate-sources>summary .duty-free-rate-value');
  await expect(brand).toBeVisible();await expect(brand).toHaveText('KORETAIL');
  await expect(rateValue).toBeVisible();await expect(rateValue).toHaveText(lang==='ko'?'1,400.67원':'1,400.67 KRW');
  await page.evaluate(async()=>{await document.fonts.ready;});
  // Language and installation now open from Settings. The amount lives in
  // the far-right column, below the controls on a narrow screen.
  const settings = page.locator('.topbar .k-header-actions button.k-round');
  await expect(settings).toBeVisible();
  const bounds=await rateValue.evaluate(node=>{
   const range=document.createRange();range.selectNodeContents(node);
   const strip=node.closest('.airport-duty-free-exchange')!.getBoundingClientRect(),settings=document.querySelector('.topbar .k-header-actions button.k-round')!.getBoundingClientRect();
   return {rects:[...range.getClientRects()].filter(rect=>rect.width>0&&rect.height>0).map(rect=>({left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom})),strip:{left:strip.left,right:strip.right,top:strip.top,bottom:strip.bottom},settingsBottom:settings.bottom,viewport:innerWidth};
  });
  expect(bounds.rects.length,'the complete rate value has visible text bounds').toBeGreaterThan(0);
  for(const rect of bounds.rects){
   expect(rect.left,'rate value stays inside the exchange strip').toBeGreaterThanOrEqual(bounds.strip.left-1);
   expect(rect.right,'rate value stays inside the exchange strip').toBeLessThanOrEqual(bounds.strip.right+1);
   expect(rect.top).toBeGreaterThanOrEqual(bounds.strip.top-1);expect(rect.bottom).toBeLessThanOrEqual(bounds.strip.bottom+1);
   expect(rect.top,'rate value does not overlap settings').toBeGreaterThanOrEqual(bounds.settingsBottom-1);
   expect(rect.right,'rate value stays on screen').toBeLessThanOrEqual(bounds.viewport);
  }
  // The amount and the trailing KRW unit may use separate font runs.
  expect(Math.max(...bounds.rects.map(rect=>rect.right)),'rate value stays at the right edge').toBeGreaterThan(bounds.viewport-55);
  await settings.click();
  await page.locator('dialog[open] .k-option').last().click();
  await expect(page.locator('.language-control select')).toBeFocused();
  const valueTops=bounds.rects.map(rect=>rect.top);expect(Math.max(...valueTops)-Math.min(...valueTops),'number and currency remain on one line').toBeLessThan(1);
  expect(await brand.evaluate(node=>{const range=document.createRange();range.selectNodeContents(node);return [...range.getClientRects()].filter(rect=>rect.width>0&&rect.height>0).length;}),'KORETAIL remains on one line').toBe(1);
 }
 await strip.locator('.duty-free-rate-sources>summary').click();
 const todayRow=strip.locator('[data-rate-day="today"]');await expect(todayRow).toBeVisible();await expect(todayRow).toContainText('1,400.67');await expect(todayRow.locator('.duty-free-publication time')).toHaveAttribute('datetime','2026-10-16');await expect(todayRow.locator('button')).toHaveCount(0);
 await expect(strip.locator('[data-rate-day="previous"],[data-rate-day="next"]')).toHaveCount(0);
 const toggle=strip.locator('.duty-free-monthly-toggle');await expect(toggle).toHaveAttribute('aria-expanded','false');expect(monthlyReads).toBe(0);expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await toggle.focus();await page.keyboard.press('Enter');await expect(toggle).toHaveAttribute('aria-expanded','true');await expect(strip.locator('.duty-free-monthly-chart circle')).toHaveCount(1);await expect(strip.getByTestId('duty-free-shop-history')).toHaveCount(0);await strip.getByRole('slider').focus();await page.keyboard.press('End');await expect(strip.locator('.duty-free-month-readout')).toContainText('1,400.67');
 await toggle.focus();await page.keyboard.press('Space');await expect(toggle).toHaveAttribute('aria-expanded','false');await expect(strip.locator('.duty-free-monthly-chart')).toHaveCount(0);await expect(toggle).toBeFocused();
 await page.keyboard.press('Enter');await expect(strip.locator('.duty-free-monthly-chart')).toBeVisible();expect(monthlyReads).toBe(2);
 expect(await strip.locator('.duty-free-rate-detail').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await expect(page.locator('.glance-stage .k-waits .home-checkpoint-details')).toHaveCount(1);await expect(page.locator('#focus-country-trends')).toHaveCount(0);
 await page.goto(`/${lang}/airport-countries?mode=passengers&date=${date}`);await expect(page.getByTestId('monthly-airport-scope')).toHaveCount(1);
 const countryTitle=page.locator((lang!=='ja')?'.airport-country-insights>h1':'.focus-detail>h1');await expect(countryTitle).toHaveText(({ko:'국가별 흐름',en:'Route-country trends',zh:'国家趋势',ja:'T1 + T2 路線国別の推移'} as const)[lang]);
 const countryScope=page.getByTestId('monthly-airport-scope');await expect(countryScope.locator('small')).toBeVisible();if(lang!=='ja')await expect(page.locator('.airport-country-insights>.country-tabs')).toBeVisible();else expect(await countryScope.evaluate(node=>node.previousElementSibling?.tagName)).toBe('H1');
 expect(await countryTitle.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.goto(`/${lang}/airport?date=${date}`);const model=page.getByTestId('airport-concept-model');await expect(model).toBeVisible();
 await expect(page.getByTestId('departure-map').getByTestId('map-flights')).toHaveCount(0);
 const register=model.getByTestId('gate-region-register');await expect(register).not.toHaveAttribute('open','');await expect(model.getByTestId('model-source-evidence')).toBeHidden();await register.locator(':scope > summary').focus();await page.keyboard.press('Enter');await expect(model.getByTestId('model-source-evidence')).toBeVisible();await expect(register.getByRole('link',{name:/./}).last()).toHaveAttribute('href','https://www.airport.kr/geomap/ap_ko/view.do');await page.keyboard.press('Space');await expect(register).not.toHaveAttribute('open','');
 await expect(model.getByTestId('model-unverified-share')).toBeVisible();
 await page.getByRole('button',{name:({ko:'항공편',en:'FLIGHTS',zh:'航班',ja:'フライト'} as const)[lang],exact:true}).click();const board=page.locator('.flight-board');await expect(board).toBeVisible();await expect(board.getByRole('searchbox')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
for(const lang of ['ko','en','zh','ja'] as const)test(`${lang}: empty or failed graph never fabricates exchange observations`,async({page})=>{
 await page.setViewportSize({width:360,height:900});await page.clock.setFixedTime(new Date(at));
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));await page.route('**/api/live/summary*',r=>r.fulfill({json:datedSummary}));
 const current=rate(date,1400.67);await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:{mode:'duty-free-exchange',collectionMode:'AUTOMATED',generatedAt:at,todayKst:date,sources:[{vendor:current.vendor,observation:current,lastAttemptAt:at,lastAttemptStatus:'SUCCESS',errorCode:null,nextAttemptAt:null}]}}));
 let failed=false;await page.route('**/api/live/duty-free-exchange/recent',r=>failed?r.fulfill({status:503,json:{status:'UNAVAILABLE'}}):r.fulfill({json:recentFxFixture(date,Array(7).fill(null))}));
 for(const failure of [false,true]){
  failed=failure;await page.goto(`/${lang}/airport`);const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await strip.locator('.duty-free-rate-sources>summary').click();
  const toggle=strip.locator('.duty-free-monthly-toggle');await toggle.focus();await page.keyboard.press('Enter');
  await expect(strip.locator('.duty-free-monthly [role="status"]')).toHaveText(failure?({ko:'최근 환율 조회 실패',en:'Recent rates could not be loaded',zh:'近期汇率读取失败',ja:'直近の為替を取得できません'} as const)[lang]:({ko:'자료 없음',en:'No data',zh:'暂无数据',ja:'データなし'} as const)[lang]);
  await expect(strip.locator('.duty-free-monthly-chart circle')).toHaveCount(0);if(failure)await expect(strip.locator('.duty-free-monthly-chart')).toHaveCount(0);else await expect(strip.locator('.duty-free-monthly-chart')).not.toContainText('0.00');
  await expect(strip.locator('[data-rate-day="previous"],[data-rate-day="next"]')).toHaveCount(0);
  await expect(strip.locator('[data-rate-day="today"]')).toContainText('1,400.67');
  await toggle.focus();await page.keyboard.press('Space');await expect(toggle).toHaveAttribute('aria-expanded','false');
 }
});
