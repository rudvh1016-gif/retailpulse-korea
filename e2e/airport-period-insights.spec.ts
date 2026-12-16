import { showDateChoices } from './date-selection';
import {test,expect,type Page} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};
import calendarSeed from '../data/airport-focus-preview/calendar-context.json' with {type:'json'};
import calendarManual from '../data/official-calendar/priority-country-multiyear.json' with {type:'json'};
const calendar={events:[...calendarSeed.events.filter(e=>e.country!=='CN'),...calendarManual.events],sources:[],calendarCoverage:[{country:'CN',year:2026,scope:'national',verifiedAt:calendarManual.checkedOn}]};
const dates=Array.from({length:48},(_,i)=>new Date(Date.UTC(2026,8,i+1)).toISOString().slice(0,10));
const hour=(n:number,day:string)=>Array.from({length:24},(_,h)=>h===(day<'2026-10-01'?8:9)?n:0);
for(const [label,path,heading] of [['공항한눈에','/ko','인천공항 한눈에'],['공항현황','/ko/airport','인천공항'],['국가별 흐름','/ko/airport-countries','국가별 흐름'],['미리 준비','/ko/airport-prepare','국가별 입국 면세 한도']] as const)test(`인천공항 이용 방법 링크 이동: ${label}`,async({page})=>{
 await page.goto('/ko/more');
 await expect(async()=>{await page.getByRole('button',{name:'인천공항 이용 방법'}).click();await expect(page.getByTestId('airport-usage-guide')).toHaveAttribute('open','',{timeout:500});}).toPass();
 await page.getByTestId('airport-usage-guide').getByRole('link',{name:label,exact:true}).click();
 await expect.poll(()=>new URL(page.url()).pathname).toBe(path);
 await expect(page.getByRole('heading',{name:heading,exact:true}).first()).toBeVisible();
});
async function records(page:Page){
 await page.route('**/api/airport/calendar',r=>r.fulfill({json:calendar}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:summary}));
 await page.route('**/api/live/flights*',r=>r.fulfill({json:flights}));
 await page.route('**/api/live/airport-months*',r=>r.fulfill({json:months}));
 const countryDays=dates.flatMap(date=>['JP','CN'].filter(country=>country!=='CN'||date!=='2026-10-07').map(country=>({country,scope:'ALL',date,complete:true,value:country==='JP'?(date>='2026-09-21'&&date<='2026-09-23'?160:150):100})));
 await page.route('**/api/live/airport-days*',r=>r.fulfill({json:{mode:'airport-days',date:new URL(r.request().url()).searchParams.get('date'),history:dates.map(day=>({T1:{day,total:300,hours:hour(300,day),complete:true},T2:{day,total:250,hours:hour(250,day),complete:true}})),countryDays,countryDaysByTerminal:{T1:countryDays.map(row=>({...row,scope:'T1',value:row.value-40})),T2:countryDays.map(row=>({...row,scope:'T2',value:40}))}}}));
}
for(const width of [320,1440])test(`country comparison switches actual terminal records and shows flags ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await records(page);await page.goto('/ko/airport-countries?mode=flights&date=2026-10-19');
 const frame=page.frameLocator('.airport-period-frame'),scope=frame.getByRole('group',{name:'터미널 선택'});
 await expect(scope.getByRole('button',{name:'전체'})).toHaveAttribute('aria-pressed','true');
 await expect(frame.locator('.country-pairs .country-flag').first()).toBeVisible();
 await scope.getByRole('button',{name:'T2'}).click();
 await expect(scope.getByRole('button',{name:'T2'})).toHaveAttribute('aria-pressed','true');
 await expect(frame.locator('#boundary')).toContainText('T2');
 await expect(frame.locator('.country-pairs').first()).toContainText('40');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
for(const width of [320,360,390,430,1440])test(`airport period comparison preserves the glance and supports two ranges ${width}`,async({page})=>{
 await page.setViewportSize({width,height:950});await records(page);
 // The existing country-trend widgets also read this endpoint in the parent.
 // Count only additional requests from the new analysis document.
 let historyRequests=0;page.on('request',r=>{if(r.url().includes('/api/live/airport-days')&&r.frame().parentFrame())historyRequests++;});
 await page.goto('/ko?date=2026-10-19');
 await expect(page.getByRole('heading',{name:'인천공항 한눈에',exact:true})).toBeVisible();
 await expect(page.locator('.k-home .kt-hero-comparison > table')).toBeVisible();
 await expect(page.locator('.airport-period-frame')).toHaveCount(0);expect(historyRequests).toBe(0);
 await expect(async()=>{const tab=page.getByRole('tab',{name:'출발편 비교',exact:true});await tab.click();await expect(tab).toHaveAttribute('aria-selected','true',{timeout:500});}).toPass();
 const frame=page.frameLocator('.airport-period-frame');
 const slots=frame.locator('#bands .time-slot');
 await expect(slots).toHaveCount(4);
 if(width<=600){
  const presets=frame.locator('.presets button:visible');
  await expect(presets).toHaveCount(6);
  expect(await presets.allInnerTexts()).toEqual(['당일','1주','2주','4주','6주','월 비교']);
  expect(await presets.evaluateAll(nodes=>new Set(nodes.map(n=>n.getBoundingClientRect().top)).size)).toBe(1);
  expect(await presets.evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1))).toBe(true);
  await expect(frame.locator('#month-preset')).toHaveAttribute('aria-pressed','true');
  for(const selector of ['#section-intro','.work-context','#boundary','#hourly-detail','#evidence','.source-line']){
   await expect(frame.locator(selector)).toBeHidden();
  }
  await expect(page.locator('.site-footer')).toBeHidden();
  await expect(page.locator('.bottom-nav')).toBeVisible();
  await expect.poll(()=>frame.locator('#bands').evaluate(n=>document.body.getBoundingClientRect().bottom-n.getBoundingClientRect().bottom)).toBeLessThan(5);
  await frame.getByRole('button',{name:'최근 2주',exact:true}).click();
  await expect(frame.locator('[data-weeks="2"]')).toHaveAttribute('aria-pressed','true');
  await expect(frame.locator('#month-preset')).toHaveAttribute('aria-pressed','false');
  for(const measure of ['share','count']){
   await frame.locator('[data-measure="'+measure+'"]').click();
   expect(await slots.evaluateAll(nodes=>nodes.every(n=>n.clientHeight<100&&n.scrollWidth<=n.clientWidth+1))).toBe(true);
  }
  await frame.locator('#month-preset').click();
  await expect(frame.locator('#month-preset')).toHaveAttribute('aria-pressed','true');
 }else{
  await expect(frame.getByText('기준 기간과 비교 기간의 시간대별 출발편 비중입니다.')).toBeVisible();
  await expect(frame.locator('#takeaway')).toContainText('하루 평균 출발편');
  await expect(frame.locator('#boundary')).toContainText('출발 예정 시각 기준');
  await expect(page.locator('.site-footer')).toBeVisible();
  await frame.locator('#hourly-detail summary').click();
  await expect(frame.locator('#hourly-table tbody tr')).toHaveCount(24);
  await expect(frame.locator('#hourly-table .increase').first()).toHaveCSS('color','rgb(7, 93, 228)');
  await expect(frame.locator('#hourly-table .decrease').first()).toHaveCSS('color','rgb(200, 39, 65)');
 }
 await frame.getByLabel('기준 기간 시작일').fill('2026-09-12');await frame.getByLabel('기준 기간 종료일').fill('2026-09-18');
 await frame.getByLabel('비교 기간 시작일').fill('2026-10-01');await frame.getByLabel('비교 기간 종료일').fill('2026-10-30');
 await frame.getByRole('button',{name:'기간 적용',exact:true}).click();
 await expect(frame.locator('#comparison-caption')).toContainText('기준 7/7일 · 비교 18/30일 포함');
 await expect(page).toHaveURL(/aStart=2026-09-12/);
 await expect(frame.locator('.presets button[aria-pressed=true]')).toHaveCount(0);
 await expect(frame.locator('.series.current')).toHaveCSS('stroke','rgb(36, 73, 103)');
 await expect(frame.locator('.series.before')).toHaveCount(1);
 for(const [key,name] of [['weekday','요일별 출발편'],['terminal','터미널별 출발편'],['holiday','연휴 전후 출발편']]){
  await page.locator('.comparison-view select').selectOption(key);await expect(frame.locator('#section-title')).toHaveText(name);
  await expect(frame.getByLabel('기준 기간 시작일')).toHaveValue('2026-09-12');
  if(name==='요일별 출발편'){
   await expect(page.locator('.site-footer')).toBeVisible();
   await expect(frame.locator('#takeaway')).toBeVisible();
   await expect(frame.locator('#takeaway')).toContainText('출발편이 가장 많은 요일');
   await expect(frame.locator('#boundary')).toContainText(/요일 \d+일 평균 · 휴일·계절 영향 미분리/);
  }
 }
 expect(historyRequests).toBe(1);
 await frame.getByRole('button',{name:/일본 09\/21.*09\/23/ }).click();
 await expect(frame.locator('.holiday-value')).toHaveText(['150편','160편']);
 await expect(frame.locator('#takeaway')).toContainText('포함일수');
 await expect(frame.locator('#boundary')).toHaveText('관측 차이 · 연휴 효과·매출 예측 아님');
 await expect(frame.locator('#holiday-calendar-context')).toContainText('경로의 날');
 await frame.getByRole('button',{name:'같은 기간 국가별 항공편 →',exact:true}).click();
 await expect(page).toHaveURL(/airport-countries\?mode=flights/);
 await expect(page.getByRole('tab',{name:'국가별 항공편',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.frameLocator('.airport-period-frame').getByLabel('비교 기간 시작일')).toHaveValue('2026-09-21');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
test('unavailable analysis can retry without substituting old embedded records',async({page})=>{
 await page.route('**/api/live/airport-days*',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.goto('/ko?insight=rhythm&date=2026-10-19');const frame=page.frameLocator('.airport-period-frame');
 await expect(frame.getByRole('button',{name:'다시 불러오기'})).toBeVisible();await expect(frame.locator('#panel')).toBeHidden();
 await records(page);await frame.getByRole('button',{name:'다시 불러오기'}).click();await expect(frame.locator('#panel')).toBeVisible();
});
for(const width of [360,1440])test(`airport navigation has clear aligned selections ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await records(page);await page.goto('/ko/airport');
 const terminals=page.locator('#airport-data-flow');
 await expect(terminals.getByRole('tab',{name:'T2',exact:true})).toBeVisible();
 await expect(async()=>{const tab=terminals.getByRole('tab',{name:'T2',exact:true});await tab.click();await expect(tab).toHaveAttribute('aria-selected','true',{timeout:500});}).toPass();
 const selected=terminals.getByRole('tab',{name:'T2',exact:true});
 await expect(selected).toHaveCSS('border-bottom','2px solid rgb(7, 93, 228)');
 await expect(selected.locator('.terminal-choice-check')).toBeHidden();
 const nav=page.locator('.airport-context-nav');await nav.getByRole('button',{name:'항공편',exact:true}).click();
 await expect(nav.getByRole('button',{name:'항공편',exact:true})).toHaveAttribute('aria-current','page');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
test('당일 비교 uses an explicitly provisional snapshot and one chosen baseline day',async({page})=>{
 let chunks=0;page.on('request',request=>{if(/\/airport-period\/today-[a-f0-9]+\.js/.test(request.url()))chunks++;});
 await page.clock.setFixedTime(new Date('2026-10-19T12:00:00+09:00'));await records(page);
 await page.goto('/ko?insight=rhythm&date=2026-10-19');const frame=page.frameLocator('.airport-period-frame');
 await expect(frame.locator('#panel')).toBeVisible();expect(chunks).toBe(0);
 await frame.getByRole('button',{name:'당일 비교',exact:true}).click();await expect.poll(()=>chunks).toBe(1);
 await expect(frame.locator('#comparison-caption')).toContainText('당일 미확정');
 await expect(frame.locator('#today-preset')).toHaveAttribute('aria-pressed','true');
 await expect(frame.getByLabel('비교 기간 시작일')).toHaveValue('2026-10-19');
 await frame.getByLabel('오늘과 비교할 날짜').fill('2026-10-05');
 await expect(frame.getByLabel('기준 기간 시작일')).toHaveValue('2026-10-05');
 await expect(frame.getByLabel('기준 기간 종료일')).toHaveValue('2026-10-05');
});
test('당일 비교 refuses truncated data',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-19T12:00:00+09:00'));await records(page);
 await page.route('**/api/live/flights*',r=>r.fulfill({json:{...flights,truncated:true}}));
 await page.goto('/ko?insight=rhythm&date=2026-10-19');const frame=page.frameLocator('.airport-period-frame');
 await frame.getByRole('button',{name:'당일 비교',exact:true}).click();
 await expect(frame.locator('#range-error')).toContainText('오늘 항공편을 확인하지 못했습니다');
});
test('항공사 이전은 정확한 전후 날짜를 넣고 빈 과거 자료를 0으로 취급하지 않는다',async({page})=>{
 await records(page);
 await page.route('**/api/live/airport-days*',r=>new URL(r.request().url()).searchParams.get('date')==='2026-02-11'?r.fulfill({json:{mode:'airport-days',date:'2026-02-11',history:[],countryDays:[]}}):r.fallback());
 await page.goto('/ko?insight=terminal&date=2026-10-19');const frame=page.frameLocator('.airport-period-frame');
 await frame.getByRole('button',{name:'아시아나 · 2026/01/14'}).click();
 await expect(frame.getByLabel('기준 기간 시작일')).toHaveValue('2025-12-17');
 await expect(frame.getByLabel('비교 기간 종료일')).toHaveValue('2026-02-10');
 await expect(frame.locator('#finding-title')).toHaveText('양쪽 기간의 기록이 필요합니다');
 await expect(frame.getByRole('link',{name:'이전 공지 확인 ↗'})).toBeVisible();
});
for(const width of [360,1440])test(`CN holiday overlap and independent flight coverage stay visible ${width}`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:1100});await records(page);
 await page.goto('/airport-period/frame.html?date=2026-10-19&view=holiday');
 await page.locator('[data-holiday="CN"]').filter({hasText:'10/01'}).click();
 const context=page.locator('#holiday-calendar-context'),before=context.locator('[data-period="previous"]'),after=context.locator('[data-period="current"]');
 await expect(before).toContainText('중추절');await expect(before).toContainText('2026-09-25 ~ 2026-09-27');
 await expect(before).toContainText('항공편 수집 7/7일');await expect(after).toContainText('항공편 수집 6/7일');
 await expect(before).toContainText('한국 출발지 참고');await expect(before).toContainText('추석');
 await expect(context).not.toContainText('경로의 날');await expect(context).toContainText('회색: 기준 · 파랑: 비교 (휴일 여부와 무관)');
 await expect(page.locator('#context-note')).toContainText('수집일 부족');
 await expect(before.getByRole('link',{name:'공식 출처'})).toHaveAttribute('href',/beijing.gov.cn/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:testInfo.outputPath(`holiday-overlap-${width}.png`),fullPage:true});
});
test('failed calendar leaves flights visible and says unknown, never no holidays',async({page})=>{
 await records(page);await page.route('**/api/airport/calendar',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.goto('/airport-period/frame.html?date=2026-10-19&view=holiday');
 await expect(page.locator('.holiday-value')).toHaveCount(2);
 await expect(page.locator('#holiday-calendar-context')).toContainText('자료 미확인');
 await expect(page.locator('#holiday-suggestions')).toContainText('연휴 추천 미확인 · 날짜 직접 선택');
 await expect(page.locator('#holiday-calendar-context')).not.toContainText('조정 휴무 없음');
});
test('More explains airport roles with compact type and notice links match the release',async({page})=>{
 await page.goto('/ko/more');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');const guide=page.locator('.site-usage-guide');
 await expect(guide.locator('h2')).toHaveText('이용 안내');
 await expect(guide.locator('p').first()).toHaveCSS('font-size','15px');
 const airportGuideButton=page.locator('.more-section-links').getByRole('button',{name:'인천공항 이용 방법'});
 await expect(airportGuideButton).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await expect(airportGuideButton).toHaveCSS('border-bottom-width','1px');
 await airportGuideButton.click();
 await expect(guide.locator('#airport-usage-guide')).toHaveAttribute('open','');
 for(const name of ['공항한눈에','공항현황','국가별 흐름','미리 준비'])await expect(guide.getByRole('link',{name,exact:true})).toBeVisible();
 await guide.getByText('활용 예시',{exact:true}).click();
 await expect(guide).toContainText('판매사원·식음료 매장 근무자');await expect(guide).toContainText('영업관리자·현장 관리자');
 await guide.getByText('집계 기준 보기',{exact:true}).click();await expect(guide).toContainText('+는 신장, △는 역신장');
});
test('소개 prioritizes airport staff and explains change symbols',async({page})=>{
 await page.goto('/ko/about');
 const guide=page.locator('.site-usage-guide');
 await expect(guide.getByRole('heading',{name:'이용 안내'})).toBeVisible();
 await expect(guide).toContainText('근무할 터미널과 시간을 선택하면');
 await guide.getByText('집계 기준 보기',{exact:true}).click();
 await expect(guide).toContainText('+는 신장, △는 역신장');
 await expect(guide).toContainText('목적지 국가는 승객 국적이 아닙니다');
});

for(const width of [320,390,1440])test(`mobile airport controls and country heading remain compact ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(summary.generatedAt));await records(page);
 // Return the requested service date rather than relabelling the captured past day as today.
 await page.route('**/api/live/summary*',r=>{const date=new URL(r.request().url()).searchParams.get('date')??summary.todayKst;return r.fulfill({json:{...summary,serviceDateKst:date,dayRelation:date===summary.todayKst?'TODAY':date<summary.todayKst?'PAST':'FUTURE',airport:{...summary.airport,serviceDateKst:date}}});});
 await page.goto('/ko/airport');
 const terminal=page.locator('#airport-data-flow > button');
 const nav=page.locator('.airport-context-nav > button');
 await showDateChoices(page);
 const days=page.locator('.airport-date-reserved .date-nav-shortcuts > button');
 await expect(terminal).toHaveCount(4);await expect(nav).toHaveCount(5);await expect(days).toHaveCount(3);
 if(width<=600){
  // Terminal labels and segmented information controls are both centered.
  for(const button of await terminal.all()){
   expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(52);
   await expect(button).toHaveCSS('text-align','center');
  }
  for(const button of await nav.all()){
   expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
   await expect(button).toHaveCSS('text-align','center');
  }
  await expect(terminal.first().locator('.terminal-choice-title')).toHaveCSS('font-size',width<=365?'14px':'15px');
  await expect(nav.first()).toHaveCSS('font-size','14px');
  for(const button of await days.all()){
   expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(56);
   await expect(button).toHaveCSS('text-align','center');
  }
  await expect(days.first()).toHaveCSS('font-size','13px');
 }
 await days.last().click();await expect(days.last()).toHaveAttribute('aria-pressed','true');
 await page.goto('/ko/airport-countries?date=2026-10-19');
 const heading=page.getByTestId('daily-country-heading');await expect(heading).toBeVisible();
 if(width<=600){
  const lines=await heading.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);return new Set(Array.from(range.getClientRects(),rect=>Math.round(rect.top))).size});
  expect(lines).toBe(1);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await heading.screenshot({path:info.outputPath(`country-heading-${width}.png`)});
});

// Owner mobile alignment regression: these widths straddle both phone gutters.
for(const width of [320,360,365,390,430,600,700])test(`phone overview uses one date and one full width terminal row ${width}`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});await records(page);
 await page.goto('/ko?date=2026-10-19');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const report=page.locator('.k-hero'),tabs=page.locator('.airport-insight-tabs:not(.country-tabs)');
 await expect(report).toBeVisible();
 await expect(page.locator('.glance-controls')).toHaveCount(0);
 const date=page.locator('.k-home .k-date');
 await expect(date).toHaveAttribute('data-day','2026-10-19');
 const terminalRow=page.locator('.k-home .k-tabs'),terminalButtons=terminalRow.locator('button');
 await expect(terminalButtons).toHaveCount(4);
 const row=(await terminalRow.boundingBox())!, day=(await date.boundingBox())!, card=(await report.boundingBox())!;
 expect(day.y+day.height).toBeLessThanOrEqual(row.y+1);
 expect(day.x+day.width).toBeLessThanOrEqual(width-12);
 expect(Math.abs(card.x-row.x)).toBeLessThanOrEqual(4);
 expect(Math.abs(width-card.x*2-card.width)).toBeLessThanOrEqual(1);
 expect(await report.locator('.departure-reading,.k-empty-count').first().evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(24);
 const boxes=await terminalButtons.evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,width:b.width,height:b.height};}));
 for(const box of boxes){expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);expect(box.top).toBe(boxes[0].top);}
 expect(boxes[0].left).toBeCloseTo(row.x,1);
 for(let i=1;i<boxes.length;i++)expect(boxes[i].left-boxes[i-1].right).toBeCloseTo(0,1);
 expect(boxes[3].right).toBeCloseTo(row.x+row.width,1);
 for(const button of await terminalButtons.all())expect(await button.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await terminalButtons.last().click();await expect(terminalButtons.last()).toHaveAttribute('aria-pressed','true');
 await terminalButtons.first().click();await expect(terminalButtons.first()).toHaveAttribute('aria-pressed','true');
 await tabs.getByRole('tab').first().focus();await page.keyboard.press('End');await expect(tabs.getByRole('tab').last()).toBeFocused();await page.keyboard.press('Home');await expect(report).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:testInfo.outputPath(`phone-alignment-${width}.png`),fullPage:true});
});
for(const width of [320,360,390,430,700])test(`country phone tabs remain one reachable row ${width}`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:1000});await records(page);await page.goto('/ko/airport-countries?mode=zones&date=2026-10-19');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const tabs=page.locator('.country-tabs'),buttons=tabs.getByRole('tab');await expect(buttons).toHaveCount(3);
 const boxes=await buttons.evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(node);return {y:b.y,width:b.width,height:b.height,textHeight:range.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(node).lineHeight)};}));
 for(const box of boxes){expect(box.y).toBe(boxes[0].y);expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);expect(box.textHeight).toBeLessThanOrEqual(box.lineHeight+1);}
 await buttons.first().focus();await page.keyboard.press('End');await expect(buttons.last()).toBeFocused();await expect(buttons.last()).toHaveAttribute('aria-selected','true');
 await expect.poll(async()=>{const last=(await buttons.last().boundingBox())!,strip=(await tabs.boundingBox())!;return Math.max(strip.x-last.x,last.x+last.width-strip.x-strip.width);}).toBeLessThanOrEqual(1);
 await page.keyboard.press('Home');await expect(buttons.first()).toHaveAttribute('aria-selected','true');
 await buttons.nth(1).click();await expect(buttons.nth(1)).toHaveAttribute('aria-selected','true');await buttons.first().click();await expect(buttons.first()).toHaveAttribute('aria-selected','true');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:testInfo.outputPath(`country-phone-row-${width}.png`),fullPage:true});
});
for(const lang of ['en','zh','ja'])test(`localized phone glance uses the same card text edge ${lang}`,async({page})=>{
 await page.setViewportSize({width:390,height:1000});await records(page);await page.goto(`/${lang}?date=2026-10-19`);await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.locator('.focus-report')).toBeVisible();
 const edges=await page.evaluate(()=>{const report=document.querySelector('.focus-report')!,style=getComputedStyle(report);return {date:document.querySelector('.glance-date-control')!.getBoundingClientRect().x,heading:document.querySelector('.glance-heading h1')!.getBoundingClientRect().x,report:report.getBoundingClientRect().x+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth)};});
 expect(Math.abs(edges.date-edges.report)).toBeLessThanOrEqual(1.5);expect(Math.abs(edges.heading-edges.report)).toBeLessThanOrEqual(1.5);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
for(const width of [320,360,390,600])test(`airport phone terminal and date rows start at the left edge ${width}`,async({page})=>{
 await page.setViewportSize({width,height:1000});await records(page);await page.goto('/ko/airport?date=2026-10-19');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await showDateChoices(page);
  const dateButtons=page.locator('.airport-date-reserved .date-nav-shortcuts > button');await expect(dateButtons).toHaveCount(3);
 const rows=await page.evaluate(()=>['#airport-data-flow','.airport-date-reserved .date-nav-shortcuts'].map(selector=>{const el=document.querySelector(selector)!,rect=el.getBoundingClientRect(),parent=el.parentElement!.getBoundingClientRect();return {left:rect.left,parentLeft:parent.left,width:rect.width,parentWidth:parent.width};}));
 for(const row of rows){expect(Math.abs(row.left-row.parentLeft)).toBeLessThanOrEqual(1.5);expect(row.width).toBeLessThanOrEqual(row.parentWidth+1);}
 for(const button of await dateButtons.all())expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await dateButtons.last().click();await expect(dateButtons.last()).toHaveAttribute('aria-pressed','true');await dateButtons.first().click();await expect(dateButtons.first()).toHaveAttribute('aria-pressed','true');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
for(const width of [701,1024,1440])test(`desktop keeps deployed airport gutters and country grid ${width}`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:1000});await records(page);await page.goto('/ko?date=2026-10-19');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.locator('.airport-insight-shell')).toHaveCSS('padding-left','24px');
 await expect(page.locator('.airport-insight-tabs:not(.country-tabs)')).toHaveCSS('display','grid');
 const controls=page.locator('.k-home .k-tabs');
 await expect(page.locator('.glance-controls')).toHaveCount(0);
 await expect(controls.locator('button')).toHaveCount(4);
 await expect(controls).toHaveCSS('gap',width<=820?'0px':'15px');
 await page.screenshot({path:testInfo.outputPath(`desktop-glance-unchanged-${width}.png`),fullPage:true});
 await page.goto('/ko/airport-countries?date=2026-10-19');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');await expect(page.locator('.country-tabs')).toHaveCSS('display','grid');
 const columns=await page.locator('.country-tabs').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').map(Number.parseFloat));expect(columns).toHaveLength(3);expect(Math.max(...columns)-Math.min(...columns)).toBeLessThanOrEqual(1);
 await page.screenshot({path:testInfo.outputPath(`desktop-country-unchanged-${width}.png`),fullPage:true});
});

for(const width of [320,390,430,700,701,1440])test(`glance shows all three menus with keyboard navigation ${width}`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:1000});await records(page);await page.goto('/ko?date=2026-10-19');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const strip=page.locator('#airport-glance-tabs'),tabs=strip.getByRole('tab');
 await expect(tabs).toHaveCount(3);await expect(strip).toHaveCSS('display','grid');
 await expect(page.locator('.airport-insight-scroll:visible')).toHaveCount(0);
 expect(await strip.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&[...n.querySelectorAll('button')].every(b=>b.scrollWidth<=b.clientWidth+1&&b.offsetHeight>=44&&b.offsetTop===(n.querySelector('button') as HTMLElement).offsetTop))).toBe(true);
 await tabs.first().focus();
 for(const [key,i] of [['ArrowRight',1],['End',2],['Home',0]] as const){
  await page.keyboard.press(key);await expect(tabs.nth(i)).toBeFocused();await expect(tabs.nth(i)).toHaveAttribute('aria-selected','true');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 }
 await page.goBack();await expect(tabs.last()).toHaveAttribute('aria-selected','true');
 await page.screenshot({path:testInfo.outputPath(`glance-navigation-${width}.png`)});
});
for(const width of [390,1440])test(`empty comparison copy stays small without shrinking headings ${width}`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:1000});await records(page);await page.route('**/api/live/airport-months*',r=>r.fulfill({json:{...months,months:[],data:{...months.data,months:[]}}}));
 await page.goto('/ko?date=2026-10-19');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const copy=page.locator('.focus-country-change-empty');await expect(copy).toHaveText('표시할 비교 항목이 없습니다.');await expect(copy).toHaveCSS('font-size','12px');
 expect(await copy.evaluate(node=>parseFloat(getComputedStyle(node.previousElementSibling!).fontSize))).toBeGreaterThan(12);
 await page.screenshot({path:testInfo.outputPath(`empty-comparison-copy-${width}.png`),fullPage:true});
});

test('a repeated frame ready message cannot overwrite unsaved dates',async({page})=>{
 await records(page);
 await page.goto('/ko?date=2026-10-19&insight=rhythm');
 const frame=page.frameLocator('.airport-period-frame');
 const first=frame.getByLabel('기준 기간 시작일');
 await expect(frame.locator('#takeaway')).toHaveText('하루 평균 출발편 0편');
 await first.fill('2026-09-12');
 await page.locator('.airport-period-frame').evaluate(async element=>{
  const win=(element as HTMLIFrameElement).contentWindow!;
  // Use the same sender, origin and view as the parent acknowledgement.
  await new Promise<void>(done=>{
   const ready=(e:MessageEvent)=>{if(e.data?.type==='koretail-insights-view'){win.removeEventListener('message',ready);done();}};
   win.addEventListener('message',ready);
   win.postMessage({type:'koretail-insights-view',view:'rhythm'},location.origin);
  });
 });
 await expect(first).toHaveValue('2026-09-12');
});

test('missing country days explain the exclusion and show the last complete day',async({page})=>{
 await records(page);
 await page.route('**/api/live/airport-days*',r=>r.fulfill({json:{
  mode:'airport-days',date:new URL(r.request().url()).searchParams.get('date'),history:[],
  countryDays:dates.map(date=>({country:'JP',scope:'ALL',date,complete:date<'2026-10-01',value:date<'2026-10-01'?150:null})),
 }}));
 await page.goto('/ko/airport-countries?mode=flights&date=2026-10-19');
 const frame=page.frameLocator('.airport-period-frame');
 await expect(frame.locator('#chart-title')).toHaveText('최근 집계일 · 2026-09-30');
 await expect(frame.locator('.country-gap')).toContainText('목적지와 터미널');
 await expect(frame.locator('#finding-title')).toHaveText('선택한 두 기간을 비교할 수 없습니다');
});

for(const reduced of [false,true])test('comparison cards wait for scroll, stagger once and respect reduced motion '+reduced,async({page})=>{
 await page.setViewportSize({width:1440,height:760});
 await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
 await records(page);
 await page.addInitScript(()=>{
   const original=Element.prototype.animate;
   Element.prototype.animate=function(keyframes,options){
     if(this.matches('.time-slot')&&typeof options==='object'){
       this.setAttribute('data-reveals',String(1+Number(this.getAttribute('data-reveals'))));
       this.setAttribute('data-motion',[options.delay,options.duration].join('/'));
     }
     return original.call(this,keyframes,options);
   };
 });
 await page.goto('/ko?date=2026-10-19&insight=rhythm');
 const cards=page.frameLocator('.airport-period-frame').locator('#bands .time-slot');
 await expect(cards).toHaveCount(4);
 await expect(cards.first()).not.toBeInViewport();
 await expect(cards.first()).not.toHaveAttribute('data-reveals','1');
 await cards.first().scrollIntoViewIfNeeded();
 await expect(cards.first()).toBeInViewport({ratio:.2});
 if(!reduced){
   for(let i=0;i<4;i++)await expect(cards.nth(i)).toHaveAttribute('data-motion',i*180+'/760');
   await expect.poll(()=>cards.last().evaluate(n=>n.getAnimations().length)).toBe(0);
 }
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
 await expect(cards.first()).not.toBeInViewport();
 await cards.last().scrollIntoViewIfNeeded();
 await expect(cards.last()).toBeInViewport({ratio:.2});
 await cards.last().evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 expect(await cards.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-reveals')))).toEqual(Array(4).fill(reduced?null:'1'));
});
