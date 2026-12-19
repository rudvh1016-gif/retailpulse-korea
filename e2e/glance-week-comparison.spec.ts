import {test,expect,type Page} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};
import passengerStats from './fixtures/airport-focus/passenger-stats.json' with {type:'json'};
import {glanceFlights,type GlanceScope} from '../lib/airport-glance';
// Range.selectNodeContents(row) includes element boxes and the unpainted text
// inside clipped .sr-only spans. Measure each painted text node instead, while
// independently requiring those accessibility spans to remain truly clipped.
function comparisonTextGeometry(node:Element){
 const box=node.closest('td,.focus-core-metric')!.getBoundingClientRect();
 const visible:Array<{text:string;left:number;right:number}>=[];
 const hidden:Array<{text:string;position:string;width:string;height:string;overflow:string;clip:string;ariaHidden:string|null}>=[];
 const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
 for(let text=walker.nextNode();text;text=walker.nextNode()){
  if(!text.textContent?.trim())continue;
  const screenReader=text.parentElement?.closest('.sr-only');
  if(screenReader){
   const style=getComputedStyle(screenReader);
   hidden.push({text:text.textContent,position:style.position,width:style.width,height:style.height,overflow:style.overflow,clip:style.clip,ariaHidden:screenReader.closest('[aria-hidden="true"]')?.getAttribute('aria-hidden')??null});
   continue;
  }
  const range=document.createRange();range.selectNodeContents(text);
  for(const rect of range.getClientRects())if(rect.width>0)visible.push({text:text.textContent,left:rect.left,right:rect.right});
 }
 return {visible,hidden,overflow:visible.filter(rect=>rect.left<box.left-1||rect.right>box.right+1)};
}
const day='2026-10-19';
const selectedFlights=Object.fromEntries((['all','T1','CONCOURSE','T2'] as GlanceScope[]).map(scope=>[scope,glanceFlights(day,flights.flights,scope).total]));
// Synthetic comparison values; source fixtures do not prove historical completion.
const reference={day,previousDay:'2026-10-12',passengers:{all:110000,T1:60000,T2:50000},selectedFlights,flights:{all:selectedFlights.all+10,T1:selectedFlights.T1+2,CONCOURSE:selectedFlights.CONCOURSE+1,T2:selectedFlights.T2+7}};

for(const width of [320,390,1440])test(`exact collected periods and emphasized weekday remain readable at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});await fixtures(page);
 const observedDays=Array.from({length:22},(_,i)=>({date:`2026-09-${String(i+9).padStart(2,'0')}`,departures:90000,transfers:10000}));
 const baseline={month:'2026-09',start:'2026-09-01',end:'2026-09-30',status:'PARTIAL',expectedDays:30,completeDays:22,mean:null,missingDates:Array.from({length:8},(_,i)=>`2026-09-0${i+1}`),observedDays};
 await page.route('**/api/live/passenger-reference*',route=>route.fulfill({json:{status:'READY',month:'2026-09',data:{all:baseline,T1:baseline,T2:baseline}}}));
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();
 const report=page.locator('.focus-report'),basis=report.locator('.focus-passenger-comparison .focus-comparison-basis');
 await expect(basis.locator('strong')).toHaveText('9/9 ~ 9/30 (수집 22일)');
 await expect(basis).not.toContainText('MTD');
 await expect(report.locator('.focus-report-basis,.focus-calculation-evidence')).toHaveCount(0);
 await expect(report.locator('.focus-preparation-brief>.focus-planning-basis')).toHaveCount(0);
 await expect(report.locator('.focus-preparation-brief .focus-planning-link')).toHaveCount(0);
 for(const row of await report.locator('.focus-week-basis').all()){
  await expect(row.locator('strong')).toHaveText('지난주 같은 요일');await expect(row).not.toContainText('공항 전체');
 }
 for(const row of await report.locator('.focus-core-metric :is(.focus-week-basis,.focus-comparison-basis,.daily-comparison-basis)').all()){
  const geometry=await row.evaluate(comparisonTextGeometry);expect(geometry.overflow).toEqual([]);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/comparison-period-${width}.png`,fullPage:false});
});
async function fixtures(page:Page){
 await page.route('**/api/live/summary*',route=>route.fulfill({json:summary}));
 for(const [path,json] of [['flights',flights],['airport-months',months],['airport-passenger-stats',passengerStats]] as const)await page.route(`**/api/live/${path}*`,route=>route.fulfill({json}));
 await page.route('**/api/live/glance-week-reference*',route=>route.fulfill({json:{status:'READY',month:'2026-10',data:reference}}));
 await page.route('**/api/live/passenger-reference*',route=>route.fulfill({json:{status:'READY',month:'2026-09',data:null}}));
 await page.route('**/api/airport/calendar*',route=>route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/airport-days*',route=>route.fulfill({json:{mode:'airport-days',date:day,history:[],countryDays:[]}}));
}
for(const width of [320,390,1440])test(`two comparison baselines stay separate and readable at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});await fixtures(page);
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();
 const report=page.locator('.focus-report'),people=report.locator('.focus-week-comparison[data-kind=people]'),flight=report.locator('.focus-week-comparison[data-kind=flights]');
 await expect(page.locator('.kt-hero-comparison > table tbody td').first()).toContainText('+2,403명');await expect(people).toContainText('2026/10/12 · 지난주 같은 요일');
 await expect(page.locator('.kt-hero-comparison > table tbody td').nth(1)).toContainText('△ 10편');await expect(page.locator('.kt-hero-comparison > table tbody td').nth(1).locator('[data-direction=down]')).toHaveCSS('color','rgb(179, 43, 68)');
 await expect(flight).not.toContainText('편/일');await expect(people).not.toContainText('명/일');
 await expect(report.locator('.focus-passenger-comparison .focus-comparison-basis')).toBeVisible();
 await expect(report.locator('.focus-flight-comparison .daily-comparison-basis')).toBeVisible();
 await expect(flight.locator('.focus-week-basis')).toHaveCSS('font-size',width===320?'11px':width===390?'12px':'14px');
 await expect(report.locator('.focus-week-change,.focus-comparison-change,.daily-comparison-change')).toHaveCount(0);
 if(width<=600){
  const lines=report.locator('.focus-core-metric :is(.focus-week-basis,.focus-comparison-basis,.daily-comparison-basis)');
  await expect(lines).toHaveCount(4);
  await page.evaluate(()=>document.fonts.ready);
  for(const line of await lines.all()){
   expect(await line.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().height<=parseFloat(getComputedStyle(e).lineHeight)+1),await line.innerText()).toBe(true);
  }
 }
 const comparisonRows=page.locator('.kt-hero-comparison > table tbody td');
 await expect(comparisonRows).toHaveCount(4);
 for(const [index,row] of (await comparisonRows.all()).entries()){
  if(index===2){
   await expect(row.locator('[aria-label="비교 자료 없음"]')).toHaveText('—');
  }else await expect(row.locator('[data-direction]')).toHaveAccessibleName(/증가|감소|0/);
  const geometry=await row.evaluate(comparisonTextGeometry);
  expect(geometry.visible.length).toBeGreaterThan(0);
  expect(geometry.overflow,'every painted text fragment must remain inside its metric column').toEqual([]);
 }
 const boxes=await report.locator('.focus-core-metric').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};}));
 expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].bottom);expect(boxes[1].left).toBeCloseTo(boxes[0].left,0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/glance-week-${width}-all.png`,fullPage:false});
 await page.getByRole('button',{name:'T1',exact:true}).first().click();
 await expect(page.locator('.kt-hero-comparison > table tbody td').nth(1)).toContainText('△ 2편');await expect(flight).toContainText('T1 본관');await expect(people).toContainText('T1 공통(탑승동 포함)');
 await page.screenshot({path:`test-results/glance-week-${width}-T1.png`,fullPage:false});
});
test('incomplete/mismatched day is unavailable rather than a fabricated zero',async({page})=>{
 await fixtures(page);await page.route('**/api/live/glance-week-reference*',route=>route.fulfill({json:{status:'READY',month:'2026-10',data:{...reference,passengers:{all:null,T1:null,T2:null},selectedFlights:null}}}));
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();
 await expect(page.locator('.focus-week-comparison')).toHaveCount(2);
 for(const row of await page.locator('.focus-week-comparison').all()){await expect(row).toContainText('① 비교 불가');await expect(row.locator('.change-rate')).toHaveCount(0);await expect(row).toContainText('2026/10/12');}
});

for(const width of [320,390,1440])test(`witnessed today schedule and honest passenger heading at ${width}px`,async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-19T01:00:00Z'));await page.setViewportSize({width,height:1000});await fixtures(page);
 await page.route('**/api/live/glance-week-reference*',route=>route.fulfill({json:{status:'READY',month:'2026-10',data:{...reference,selectedFlightSnapshot:{day,retrievedAt:'2026-10-19T04:42:00+09:00',provisional:true}}}}));
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();
 const report=page.locator('.focus-report'),flight=report.locator('.focus-week-comparison[data-kind=flights]');
 await expect(report.locator('.focus-figures-title')).toHaveText('출국객 수 (환승객 포함)');await expect(report.locator('.focus-passenger-total')).toContainText('112,403');
 await expect(page.locator('.kt-hero-comparison > table tbody td').nth(1)).toContainText('△ 10편');await expect(flight.locator('.focus-week-snapshot')).toHaveCount(0);
 await expect(flight).not.toContainText('편/일');await expect(page.locator('.kt-hero-comparison > table tbody td').nth(1).locator('[data-direction=down]')).toHaveCSS('color','rgb(179, 43, 68)');
 const parts=report.locator('.focus-passenger-parts');await expect(parts).toContainText('출국 103,124명 + 환승 9,279명');await expect(parts).toHaveCSS('font-size','14px');
 const bounds=await parts.evaluate(node=>{const b=node.getBoundingClientRect();return {height:b.height,overflow:node.scrollWidth>node.clientWidth,pieces:[...node.children].map(n=>{const r=n.getBoundingClientRect();return r.left>=b.left-1&&r.right<=b.right+1;})};});
 expect(bounds.overflow).toBe(false);expect(bounds.pieces.every(Boolean)).toBe(true);if(width===390)expect(bounds.height).toBeLessThanOrEqual(36);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:`test-results/glance-today-${width}.png`,fullPage:false});
});
test('an already-open glance rechecks its week witness after the shared flights read recovers',async({page})=>{
 await page.clock.install({time:new Date('2026-10-19T01:00:00Z')});await fixtures(page);let recovered=false,weekReads=0;
 await page.route('**/api/live/glance-week-reference*',route=>{weekReads++;return route.fulfill({json:{status:'READY',month:'2026-10',data:{...reference,selectedFlights:recovered?reference.selectedFlights:null,...(recovered?{selectedFlightSnapshot:{day,retrievedAt:'2026-10-19T04:42:00+09:00',provisional:true}}:{})}}});});
 await page.route('**/api/live/flights*',route=>route.fulfill({json:{...flights,generatedAt:recovered?'2026-10-19T01:02:00Z':'2026-10-19T01:00:00Z'}}));
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();const flight=page.locator('.focus-week-comparison[data-kind=flights]');
 await expect(flight).toContainText('① 비교 불가');const before=weekReads;recovered=true;await page.clock.fastForward(121_000);
 await expect(page.locator('.kt-hero-comparison > table tbody td').nth(1)).toContainText('△ 10편');await expect(flight.locator('.focus-week-snapshot')).toHaveCount(0);expect(weekReads).toBeGreaterThan(before);
});
test('a held schedule cannot borrow a current collected-scan witness even when its count coincides',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-19T01:00:00Z'));await fixtures(page);
 await page.route('**/api/live/flights*',route=>route.fulfill({json:{...flights,basis:'OFFICIAL_DEPARTURE_SCHEDULE'}}));
 await page.route('**/api/live/glance-week-reference*',route=>route.fulfill({json:{status:'READY',month:'2026-10',data:{...reference,selectedFlightSnapshot:{day,retrievedAt:'2026-10-19T04:42:00+09:00',provisional:true}}}}));
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();const row=page.locator('.focus-week-comparison[data-kind=flights]');
 await expect(row).toContainText('① 비교 불가');await expect(row.locator('.focus-week-snapshot')).toHaveCount(0);await expect(row.locator('.change-rate')).toHaveCount(0);
});

test('airport collection outage shows the confirmed schedule and baseline without an incomplete-day delta',async({page})=>{
 const retrievedAt='2026-10-18T02:28:59Z';
 await page.clock.setFixedTime(new Date('2026-10-19T01:00:00Z'));
 await page.setViewportSize({width:390,height:900});
 await fixtures(page);
 await page.route('**/api/live/summary*',route=>route.fulfill({json:{
  ...summary,todayKst:day,dayRelation:'TODAY',sources:[{sourceId:'INCHEON_FLIGHT_DETAIL',status:'ERROR',retrievedAt}],
  airport:{...summary.airport,congestion:[],scheduledBriefing:{
   serviceDateKst:day,basis:'OFFICIAL_DEPARTURE_SCHEDULE',capped:false,
   ranking:{all:{totalFlights:547,retrievedAt}},scheduled:[{terminal:'T2',flights:257,retrievedAt}],
  }},
 }}));
 await page.route('**/api/live/glance-week-reference*',route=>route.fulfill({json:{
  status:'READY',month:'2026-10',data:{...reference,selectedFlights:null,flights:{...reference.flights,T2:258}},
 }}));
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();
 await page.getByRole('button',{name:'T2',exact:true}).first().click();
 const flight=page.locator('.focus-flight-metric');
 await expect(flight.locator('.focus-metric-label')).toHaveText('공식 사전 출발 일정');
 await expect(flight.locator('.focus-metric-total')).toHaveText('257편');
 await expect(flight.locator('.focus-week-comparison')).toContainText('① 258편');
 await expect(flight.locator('.focus-week-basis')).toHaveAttribute('data-comparison-state','reference');
 await expect(flight.locator('.change-rate')).toHaveCount(0);
 await expect(flight).not.toContainText('비교 불가');
 await expect(page.getByTestId('glance-key-wait')).toContainText('인천공항 공식 안내 보기');
 await expect(page.getByTestId('glance-key-wait')).toHaveAttribute('href','https://www.airport.kr/ap_ko/6652/subview.do');
 await expect(page.getByTestId('glance-key-upcoming')).toContainText('수집된 출발편 기준');
 await expect(page.getByTestId('glance-key-growth')).toContainText('전월비 일평균 가장 늘어난 목적지');
 await expect(page.getByText('오늘 출발편의 비교 기준을 확인하지 못했습니다.',{exact:true})).toHaveCount(0);
});


test('comparison geometry guard catches visible overflow and keeps clipped spoken counts separate',async({page})=>{
 await page.setContent('<style>.focus-core-metric{width:80px}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}</style><div class="focus-core-metric"><p id="fits">① <span aria-hidden="true">+2명</span><span class="sr-only">증가 2명이라는 스크린리더 전용 긴 발화문구</span></p><p id="overflows"><span style="white-space:nowrap">VISIBLE_TEXT_MUST_NOT_ESCAPE_THE_COLUMN</span></p><p id="unclipped"><span class="sr-only" style="clip:auto">incorrectly exposed spoken count</span></p></div>');
 const fits=await page.locator('#fits').evaluate(comparisonTextGeometry);
 expect(fits.overflow).toEqual([]);expect(fits.hidden).toHaveLength(1);
 expect(fits.hidden[0]).toMatchObject({clip:'rect(0px, 0px, 0px, 0px)',ariaHidden:null});
 expect((await page.locator('#overflows').evaluate(comparisonTextGeometry)).overflow.length).toBeGreaterThan(0);
 expect((await page.locator('#unclipped').evaluate(comparisonTextGeometry)).hidden[0].clip).not.toBe('rect(0px, 0px, 0px, 0px)');
});

for(const reason of ['exact scan','non-LIVE health','a different collection generation','an unverified truncation flag'])test(`the flight card respects ${reason} when retained rows differ`,async({page})=>{
 const retrievedAt='2026-10-19T00:45:00.000Z',exact=reason==='exact scan';
 await page.clock.setFixedTime(new Date('2026-10-19T01:00:00Z'));await fixtures(page);
 await page.route('**/api/live/summary*',route=>route.fulfill({json:{...summary,dayRelation:'TODAY',sources:[{
  sourceId:'INCHEON_FLIGHT_DETAIL',status:reason==='non-LIVE health'?'ERROR':'LIVE',
  retrievedAt:reason==='a different collection generation'?'2026-10-19T00:46:00.000Z':retrievedAt}]}}));
 if(reason==='an unverified truncation flag')await page.route('**/api/live/flights*',route=>route.fulfill({json:{...flights,truncated:undefined}}));
 await page.route('**/api/live/glance-week-reference*',route=>route.fulfill({json:{status:'READY',month:'2026-10',data:{
  ...reference,selectedFlights:exact?null:selectedFlights,selectedCardSnapshot:{day,retrievedAt,provisional:true,totals:{...selectedFlights,all:selectedFlights.all-1,T2:selectedFlights.T2-1}}}}}));
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();
 const flight=page.locator('.focus-flight-metric');
 await page.getByRole('button',{name:'T2',exact:true}).first().click();
 if(exact){
  await expect(flight.locator('.focus-metric-total')).toHaveText(`${selectedFlights.T2-1}편`);
  await expect(flight.locator('.focus-metric-total')).toHaveAttribute('title','최근 전체 수집 기준 · 잠정 출발 예정편');
  await expect(page.locator('.kt-hero-comparison > table tbody td').nth(1)).toContainText('△ 8편');
 }else{
  await expect(flight.locator('.focus-week-change')).toHaveText('① 비교 불가');
  await expect(flight.locator('.focus-metric-total')).not.toHaveAttribute('title',/최근 전체 수집/);
 }
});

for(const when of ['16:59','17:00'] as const) {
 test(`tomorrow transfer status uses KST at ${when} for T1 and T2 without publishing a partial total`,async({page})=>{
  await fixtures(page);
  const now=new Date(`2026-10-18T${when}:00+09:00`);
  await page.clock.setFixedTime(now);
  await page.route('**/api/live/summary*',route=>route.fulfill({json:{...summary,todayKst:'2026-10-18',dayRelation:'FUTURE',generatedAt:now.toISOString(),airport:{...summary.airport,transferForecast:[]}}}));
  await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();
  const status=page.getByTestId('tomorrow-transfer-status');
  await expect(status).toBeVisible();
  for(const terminal of ['T1','T2']){
   await page.getByRole('button',{name:terminal,exact:true}).first().click();
   await expect(page.getByRole('button',{name:terminal,exact:true}).first()).toHaveAttribute('aria-pressed','true');
   await expect(status).toContainText(when==='16:59'?'오늘 17시 공식 갱신 예정':'아직 수집되지 않음');
   await expect(page.locator('.focus-passenger-total')).toHaveText('확인 중');
   await expect(page.locator('.focus-passenger-parts').first()).not.toContainText('환승 0명');
   if(when==='17:00')await expect(status.getByRole('link',{name:'공항 원문 보기'})).toHaveAttribute('href','https://www.airport.kr/ap_ko/883/subview.do');
  }
 });
}

test('tomorrow verified zero and positive transfers stay numeric by terminal',async({page})=>{
 await fixtures(page);
 const now=new Date('2026-10-18T18:00:00+09:00');
 await page.clock.setFixedTime(now);
 const rows=summary.airport.transferForecast.map(row=>({...row,expectedTransferPassengers:row.terminal==='T1'?0:15}));
 await page.route('**/api/live/summary*',route=>route.fulfill({json:{...summary,todayKst:'2026-10-18',dayRelation:'FUTURE',generatedAt:now.toISOString(),airport:{...summary.airport,transferForecast:rows}}}));
 await page.goto(`/ko?date=${day}`,{waitUntil:'domcontentloaded'});await page.locator('.kt-compare-evidence>summary').click();
 await expect(page.locator('.focus-passenger-parts').first()).toContainText('환승 15명');
 for(const terminal of ['T1','T2']){
  await page.getByRole('button',{name:terminal,exact:true}).first().click();
  await expect(page.getByRole('button',{name:terminal,exact:true}).first()).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.focus-passenger-parts').first()).toContainText(terminal==='T1'?'환승 0명':'환승 15명');
  await expect(page.getByTestId('tomorrow-transfer-status')).toHaveCount(0);
  await expect(page.locator('.focus-passenger-total')).not.toHaveText('확인 중');
 }
});

for(const fixed of [false,true])test('KST midnight hands advance totals to the verified scan without a reload '+(fixed?'pinned':'today'),async({page})=>{
 const previous='2026-10-18';
 const priorAt='2026-10-18T02:28:59.000Z', liveAt='2026-10-18T15:00:03.000Z';
 await page.clock.install({time:new Date('2026-10-18T14:59:45Z')});
 await page.setViewportSize({width:390,height:844});
 await fixtures(page);
 let current=false,done=false;
 const schedule={serviceDateKst:day,basis:'OFFICIAL_DEPARTURE_SCHEDULE',capped:false,
   ranking:{all:{totalFlights:578,retrievedAt:priorAt}},scheduled:[
     {terminal:'T2',flights:267,retrievedAt:priorAt},{terminal:'CONCOURSE',flights:223,retrievedAt:priorAt},
     {terminal:'T1',flights:88,retrievedAt:priorAt}]};
 await page.route('**/api/live/summary*',route=>{
   const selected=current||fixed?day:previous;
   return route.fulfill({json:{...summary,serviceDateKst:selected,todayKst:current?day:previous,
     generatedAt:current?(done?liveAt:'2026-10-18T15:00:00.000Z'):'2026-10-18T14:59:45.000Z',
     dayRelation:!current&&fixed?'FUTURE':'TODAY',airport:{...summary.airport,serviceDateKst:selected,scheduledBriefing:schedule},
     sources:[{sourceId:'INCHEON_FLIGHT_DETAIL',status:'LIVE',retrievedAt:done?liveAt:priorAt}]}});
 });
 await page.route('**/api/live/flights*',route=>route.fulfill({json:{...flights,serviceDateKst:current||fixed?day:previous,
   basis:done?'COLLECTED_FLIGHT_RECORDS':'OFFICIAL_DEPARTURE_SCHEDULE',
   retrievedAt:done?liveAt:priorAt,generatedAt:done?liveAt:priorAt}}));
 await page.route('**/api/live/glance-week-reference*',route=>route.fulfill({json:{
   status:'READY',month:'2026-10',data:{...reference,selectedFlights:null,flights:{...reference.flights,T2:261},
     ...(done?{selectedCardSnapshot:{day,retrievedAt:liveAt,totals:{all:579,T1:88,CONCOURSE:223,T2:268},provisional:true}}:{})}}}));
 await page.goto('/ko'+(fixed?'?date='+day:''),{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'T2',exact:true}).first().click();
 const counter=page.locator('.k-metrics button').first();
 current=true;
 await page.clock.fastForward(17000);
 await expect(counter).toHaveAttribute('data-flight-basis','schedule');
 await expect(counter).toContainText('출발 예정267편');
 const weekly=page.locator('.kt-hero-comparison > table tbody td').nth(1);
 await expect(weekly).toHaveText('261편');
 await expect(page.locator('.kt-hero-comparison > table tbody td').nth(3)).toHaveText(/[0-9]편/);
 await expect(page.locator('.kt-departure-basis')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 done=true;
 await page.clock.fastForward(310000);
 await expect(counter).toHaveAttribute('data-flight-basis','verified');
 await expect(counter).toContainText('268편');
 await expect(weekly).toHaveText('+7편');
 await expect(page.locator('.kt-departure-basis')).toHaveCount(0);
});
