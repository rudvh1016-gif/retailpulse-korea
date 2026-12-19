import {test,expect,type Page} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import {AIRPORT_SIDES_VERSION} from '../lib/airport-sides';
import {BUSINESS_KEY} from '../lib/business-preferences';

const day='2026-11-01',now=`${day}T13:00:00+09:00`;
const checkKey='koretail-shift-check-v1';
const tabOrder=['overview','briefing','rhythm'];
const tabLabels=['공항한눈에','내 근무 브리핑','출발편 비교'];
const shift={version:1,place:'airport',terminal:'T2',side:'WEST',hours:{open:'07:00',close:'15:00'}};
const shiftHours=Array.from({length:24},(_,hour)=>hour===7?1:hour===8?2:hour===10?1:0);
const historicalDay=(date:string,terminal:'T1'|'T2')=>({day:date,complete:true,sidesVersion:AIRPORT_SIDES_VERSION,total:terminal==='T2'?4:1,hours:terminal==='T2'?shiftHours:Array.from({length:24},(_,hour)=>hour===9?1:0),sides:terminal==='T2'?[2,1,1,0]:[1,0,0,0],groups:{}});
const history=Array.from({length:31},(_,index)=>{const date=`2026-10-${String(index+1).padStart(2,'0')}`;return {T1:historicalDay(date,'T1'),T2:historicalDay(date,'T2')};});
function flightData(date:string){
 const retrievedAt=`${date}T06:00:00+09:00`;
 const row=(physicalFlightId:string,hour:string,gate:string,airportCode:string,terminal='T2')=>({physicalFlightId,flightNumber:physicalFlightId,scheduledAt:`${date}T${hour}:00+09:00`,retrievedAt,direction:'departure',terminal,gate,airportCode,status:'scheduled'});
 return {mode:'live-flights',serviceDateKst:date,generatedAt:now,retrievedAt,truncated:false,basis:'COLLECTED_FLIGHT_RECORDS',flights:[
  row('WEST-JP','07:00','225','NRT'),row('EAST-CN-1','08:00','268','PVG'),row('EAST-CN-2','08:30','270','PEK'),row('CENTRE-US','10:00','250','LAX'),
  row('AFTER-SHIFT','16:00','268','NRT'),row('OTHER-TERMINAL','09:00','26','NRT','T1'),
 ]};
}
async function fixtures(page:Page){
 await page.clock.setFixedTime(new Date(now));await page.emulateMedia({reducedMotion:'reduce'});
 // Every response here is synthetic and limited to the selected date. No live
 // airport service or third-party data is needed to verify the navigation.
 await page.route('**/api/**',route=>route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',route=>{
  const date=new URL(route.request().url()).searchParams.get('date')??day;
  return route.fulfill({json:{...summary,generatedAt:now,todayKst:day,serviceDateKst:date,dayRelation:date===day?'TODAY':date<day?'PAST':'FUTURE',airport:{...summary.airport,serviceDateKst:date}}});
 });
 await page.route('**/api/live/flights*',route=>route.fulfill({json:flightData(new URL(route.request().url()).searchParams.get('date')??day)}));
 await page.route('**/api/live/airport-days*',route=>{
  const date=new URL(route.request().url()).searchParams.get('date')??day;
  return route.fulfill({json:{mode:'airport-days',date,history:history.filter(row=>row.T1.day<date),countryDays:[]}});
 });
 await page.route('**/api/live/glance-week-reference*',route=>{
  const date=new URL(route.request().url()).searchParams.get('date')??day;
  const previousDay=new Date(Date.parse(`${date}T00:00:00Z`)-7*86_400_000).toISOString().slice(0,10);
  return route.fulfill({json:{status:'READY',month:date.slice(0,7),data:{day:date,previousDay,passengers:{all:null,T1:null,T2:null},flights:null,selectedFlights:{all:6,T1:1,T2:5,CONCOURSE:0},...(date===day?{selectedFlightSnapshot:{day:date,retrievedAt:`${date}T06:00:00+09:00`,provisional:true}}:{})}}});
 });
}
async function saveShift(page:Page){
 const settings=page.getByTestId('shift-settings');await expect(settings).toBeVisible();
 // The label-text matcher includes nested options; the accessible combobox
 // name remains the field label, as confirmed by the browser's ARIA snapshot.
 await settings.getByRole('combobox',{name:'터미널',exact:true}).selectOption('T2');
 await settings.getByRole('combobox',{name:'매장 위치 (선택)',exact:true}).selectOption('WEST');
 const industry=settings.getByRole('combobox',{name:'업종',exact:true});
 await expect(industry.locator('option').last()).toHaveAttribute('value','food');
 await industry.selectOption('fashion');
 await settings.getByRole('combobox',{name:'근무 시작',exact:true}).selectOption('07:00');
 await settings.getByRole('combobox',{name:'근무 종료',exact:true}).selectOption('15:00');
 await settings.getByRole('button',{name:'저장하고 보기',exact:true}).click();
 await expect(page.getByTestId('shift-briefing')).toHaveAttribute('data-configured','true');
 await expect(page.getByTestId('shift-count').locator('strong')).toHaveText('4');
}

async function checkHeader(page:Page){
 await page.evaluate(()=>document.fonts.ready);
 const links=page.locator('.site-header .top-nav a:visible');
 if(page.viewportSize()!.width>=1200)await expect(links).toHaveCount(5);
 const problems=await page.evaluate(()=>{
  const issues:string[]=[];
  const controls=[...document.querySelectorAll<HTMLElement>('.site-header .top-nav a,.site-header .k-header-actions>*,.site-header .topbar>button,.site-header .kt-preferences>summary,.site-header .header-meta>.k-exchange')].filter(n=>n.offsetWidth);
  const boxes=controls.map(n=>n.getBoundingClientRect());
  controls.forEach((n,i)=>{
   const box=boxes[i],label=n.textContent||n.className;
   if(box.left< -1||box.right>innerWidth+1||n.scrollWidth>n.clientWidth+2)issues.push('cut off '+label);
   if(n.closest('.top-nav')){
    const r=document.createRange();r.selectNodeContents(n);
    const lines=[...r.getClientRects()].filter(rect=>rect.width&&rect.height);
    if(new Set(lines.map(rect=>Math.round(rect.top))).size!==1)issues.push('wrap '+label);
   }
   for(const other of boxes.slice(i+1))if(Math.min(box.right,other.right)-Math.max(box.left,other.left)>1&&Math.min(box.bottom,other.bottom)-Math.max(box.top,other.top)>1)issues.push('overlap '+label);
  });
  if(document.documentElement.scrollWidth>innerWidth+1)issues.push('page overflow');
  return issues;
 });
 expect(problems,'header at '+page.viewportSize()!.width).toEqual([]);
}
for(const width of [320,430,701,1440])test(`shift briefing is the second reachable tab and mounts only when opened ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});await fixtures(page);await page.goto(`/ko?date=${day}&terminal=T2`);
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const tabs=page.locator('#airport-glance-tabs [role=tab]');for(const [i,label] of tabLabels.entries())await expect(tabs.nth(i)).toHaveAccessibleName(label);
 expect(await tabs.evaluateAll(nodes=>nodes.map(node=>node.id))).toEqual(tabOrder.map(view=>'airport-insight-tab-'+view));
 await expect(page.getByTestId('shift-briefing')).toHaveCount(0);await expect(page.locator('#airport-insight-overview')).toBeVisible();
 expect(await page.evaluate(key=>localStorage.getItem(key),checkKey)).toBeNull();
 await checkHeader(page);
 const tab=page.locator('#airport-insight-tab-briefing');
 await tab.scrollIntoViewIfNeeded();
 const interior=await tab.evaluate(button=>{
   const box=button.getBoundingClientRect(),caption=button.lastElementChild!.getBoundingClientRect();
   return {inset:box.bottom-caption.bottom,visible:document.elementFromPoint(box.x+box.width/2,box.bottom-2)?.closest('button')===button};
 });
 expect(interior.inset).toBeGreaterThanOrEqual(13);
 expect(interior.visible).toBe(true);
 await tab.click();await expect(tab).toHaveAttribute('aria-selected','true');await expect(tab).toHaveAttribute('aria-controls','airport-insight-briefing');
 expect(new URL(page.url()).searchParams.get('insight')).toBe('briefing');
 const panel=page.locator('#airport-insight-briefing');await expect(panel).toHaveAttribute('role','tabpanel');await expect(panel).toHaveAttribute('aria-labelledby','airport-insight-tab-briefing');await expect(panel).toBeVisible();
 await expect(panel.getByTestId('shift-briefing')).toHaveCount(1);await expect(page.locator('#airport-insight-overview')).toBeHidden();await expect(page.locator('.airport-period-frame')).toHaveCount(0);
 const settings=panel.getByTestId('shift-settings');await expect(settings.getByRole('combobox',{name:'터미널',exact:true})).toHaveValue('T2');await expect(settings.getByRole('combobox',{name:'업종',exact:true})).toHaveValue('');await expect(panel).not.toContainText('명동');
 for(const control of await settings.locator('select,button').all())expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await checkHeader(page);
 if(width===1440)for(const viewport of [821,960,1024,1100,1180,1200,1280,1440]){await page.setViewportSize({width:viewport,height:1000});await checkHeader(page);}
 if(width===320){
  await page.evaluate(()=>document.fonts.ready);
  const brand=page.getByRole('button',{name:'KORETAIL home',exact:true}),word=brand.locator(':scope > span').first();await expect(word).toHaveText('KORETAIL');
  const geometry=await word.evaluate(node=>{
   const range=document.createRange();range.selectNodeContents(node);
   const textRects=[...range.getClientRects()].filter(rect=>rect.width>0&&rect.height>0);
   const button=node.closest('button')!.getBoundingClientRect(),meta=node.closest('.topbar')!.querySelector('.k-header-actions .k-search')!.getBoundingClientRect();
   return {lines:new Set(textRects.map(rect=>Math.round(rect.top))).size,textLeft:Math.min(...textRects.map(rect=>rect.left)),textRight:Math.max(...textRects.map(rect=>rect.right)),buttonLeft:button.left,buttonRight:button.right,metaLeft:meta.left};
  });
  expect(geometry.lines,'KORETAIL stays on one painted text line at 320px').toBe(1);
  expect(geometry.textLeft).toBeGreaterThanOrEqual(geometry.buttonLeft-1);expect(geometry.textRight).toBeLessThanOrEqual(geometry.buttonRight+1);
  expect(geometry.buttonRight,'the brand button does not overlap the adjacent header controls').toBeLessThanOrEqual(geometry.metaLeft+1);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:info.outputPath(`shift-tab-setup-${width}.png`),fullPage:true});
 await page.locator('#airport-insight-tab-overview').click();await expect(page.getByTestId('shift-briefing')).toHaveCount(0);await expect(page.locator('#airport-insight-overview')).toBeVisible();
 expect(await page.evaluate(key=>localStorage.getItem(key),checkKey)).toBeNull();
});

for(const width of [390,1440])test(`saved shift survives refresh and both store sides retain terminal-wide flights ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});await fixtures(page);await page.goto(`/ko?insight=briefing&date=${day}&terminal=T2`);await saveShift(page);
 const scope=page.getByTestId('shift-scope'),destinations=page.getByTestId('shift-destinations');
 await expect(scope).toContainText('T2');await expect(scope).toContainText('서편 근무');await expect(scope).toContainText('07:00–15:00');await expect(scope).toContainText('패션·잡화');
 await expect(destinations).toContainText('중국');await expect(destinations).toContainText('일본');await expect(destinations).toContainText('미국');await expect(destinations).toContainText('승객 국적과 다름');
 await expect(page.getByTestId('shift-briefing')).toContainText('동·서편 모두 포함');
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)??'null'),BUSINESS_KEY)).toEqual(shift);
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('retailpulse-preferences')??'{}').industry)).toBe('fashion');
 await page.reload();await expect(page.locator('#airport-insight-tab-briefing')).toHaveAttribute('aria-selected','true');await expect(page.getByTestId('shift-settings')).toHaveCount(0);await expect(page.getByTestId('shift-count').locator('strong')).toHaveText('4');await expect(scope).toContainText('서편 근무');
 await expect(page.getByTestId('shift-briefing')).toContainText('지난 확인 이후 주요 변화가 없습니다.');
 const details=page.getByTestId('shift-details');await details.locator(':scope > summary').click();await expect(details.locator('.shift-details-content > section').first()).toContainText('서편·중앙 포함');await expect(details.locator('.shift-details-content > section').first()).toContainText('2편');
 await page.getByTestId('shift-briefing').getByRole('button',{name:'설정 변경',exact:true}).click();await page.getByTestId('shift-settings').getByRole('combobox',{name:'매장 위치 (선택)',exact:true}).selectOption('EAST');await page.getByTestId('shift-settings').getByRole('button',{name:'저장하고 보기',exact:true}).click();
 await expect(scope).toContainText('동편 근무');await expect(page.getByTestId('shift-count').locator('strong')).toHaveText('4');await expect(destinations).toContainText('일본');await expect(destinations).toContainText('중국');
 await expect(details.locator('.shift-details-content > section').first()).toContainText('동편·중앙 포함');await expect(details.locator('.shift-details-content > section').first()).toContainText('3편');
 const href=new URL((await page.locator('.shift-detail-link').getAttribute('href'))!,page.url());expect(href.searchParams.get('place')).toBe('airport');expect(href.searchParams.get('terminal')).toBe('T2');expect(href.searchParams.get('side')).toBe('EAST');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:info.outputPath(`shift-tab-saved-${width}.png`),fullPage:true});
 // A different visiting terminal must not overwrite this device's saved store.
 await page.goto(`/ko?insight=briefing&date=${day}&terminal=T1`);await expect(scope).toContainText('T2');await expect(scope).toContainText('동편 근무');await expect(scope).toContainText('패션·잡화');await expect(page.getByTestId('shift-count').locator('strong')).toHaveText('4');
});

test('briefing keyboard history date changes and same-page logo return keep URL and panel aligned',async({page})=>{
 await fixtures(page);await page.goto(`/ko?date=${day}`);await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const overview=page.locator('#airport-insight-tab-overview'),briefing=page.locator('#airport-insight-tab-briefing'),rhythm=page.locator('#airport-insight-tab-rhythm');
 await overview.focus();await page.keyboard.press('ArrowRight');await expect(briefing).toBeFocused();await expect(briefing).toHaveAttribute('aria-selected','true');await expect(page.getByTestId('shift-settings')).toBeVisible();
 await page.keyboard.press('ArrowRight');await expect(rhythm).toBeFocused();await expect(rhythm).toHaveAttribute('aria-selected','true');await expect(page.getByTestId('shift-briefing')).toHaveCount(0);await expect(page.locator('.airport-period-frame')).toHaveCount(1);
 await page.goBack();await expect(briefing).toHaveAttribute('aria-selected','true');await expect(page.locator('.airport-period-frame')).toHaveCount(0);
 await page.goForward();await expect(rhythm).toHaveAttribute('aria-selected','true');await page.goBack();await expect(briefing).toHaveAttribute('aria-selected','true');
 const date=page.locator('#airport-insight-briefing input[type=date]');await expect(date).toHaveValue(day);await date.fill('2026-10-31');
 await expect.poll(()=>new URL(page.url()).searchParams.get('date')).toBe('2026-10-31');expect(new URL(page.url()).searchParams.get('insight')).toBe('briefing');await expect(briefing).toHaveAttribute('aria-selected','true');
 await page.getByRole('button',{name:'KORETAIL home',exact:true}).click();await expect(overview).toHaveAttribute('aria-selected','true');await expect(page.locator('#airport-insight-overview')).toBeVisible();await expect(page.getByTestId('shift-briefing')).toHaveCount(0);expect(new URL(page.url()).searchParams.has('insight')).toBe(false);
});

test('Japanese exposes only overview and briefing while locale changes preserve the briefing deep link',async({page})=>{
 await page.setViewportSize({width:390,height:1000});await fixtures(page);await page.goto(`/ja?insight=briefing&date=${day}`);
 const tabs=page.locator('#airport-glance-tabs [role=tab]');await expect(tabs).toHaveCount(2);expect(await tabs.evaluateAll(nodes=>nodes.map(node=>node.id))).toEqual(['airport-insight-tab-overview','airport-insight-tab-briefing']);
 await expect(page.locator('#airport-insight-tab-briefing')).toHaveAttribute('aria-selected','true');await expect(page.locator('#airport-insight-briefing').getByTestId('shift-settings')).toBeVisible();await expect(page.locator('#airport-insight-briefing')).not.toContainText(/[가-힣]/);await expect(page.locator('.airport-period-frame')).toHaveCount(0);
 const language=page.locator('select').filter({has:page.locator('option[value="zh"]')}).first();
 for(const lang of ['en','zh','ko']){
  await language.selectOption(lang);await expect.poll(()=>new URL(page.url()).pathname).toBe('/'+lang);await expect(tabs).toHaveCount(lang==='ko'?3:6);await expect(page.locator('#airport-insight-tab-briefing')).toHaveAttribute('aria-selected','true');await expect(page.locator('#airport-insight-briefing').getByTestId('shift-settings')).toBeVisible();expect(new URL(page.url()).searchParams.get('date')).toBe(day);expect(new URL(page.url()).searchParams.get('insight')).toBe('briefing');if(lang!=='ko')await expect(page.locator('#airport-insight-briefing')).not.toContainText(/[가-힣]/);
 }
 await page.goto(`/ja?insight=rhythm&date=${day}`);await expect(page.locator('#airport-insight-tab-overview')).toHaveAttribute('aria-selected','true');await expect(page.locator('.airport-period-frame')).toHaveCount(0);
});

for(const width of [320,390,1440])test(`shift briefing shows six destinations and FIFO stock guidance ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:1000});await fixtures(page);
 const airports=['NRT','PEK','LAX','HAN','TPE','BKK','SIN','HKG'];
 const template=flightData(day),base=template.flights[0];
 template.flights=airports.flatMap((airportCode,index)=>Array.from({length:8-index},(_,i)=>({...base,physicalFlightId:`${airportCode}-${i}`,flightNumber:`${airportCode}-${i}`,airportCode})));
 await page.route('**/api/live/flights*',route=>route.fulfill({json:template}));
 await page.route('**/api/live/glance-week-reference*',route=>route.fulfill({json:{status:'READY',month:day.slice(0,7),data:{day,previousDay:'2026-10-25',passengers:{all:null,T1:null,T2:null},flights:null,selectedFlights:{all:36,T1:0,T2:36,CONCOURSE:0},selectedFlightSnapshot:{day,retrievedAt:template.retrievedAt,provisional:true}}}}));
 await page.addInitScript(({key,value})=>{
  localStorage.setItem(key,JSON.stringify(value));
  localStorage.setItem('retailpulse-preferences',JSON.stringify({industry:'fashion'}));
 },{key:BUSINESS_KEY,value:shift});
 await page.goto(`/ko?insight=briefing&date=${day}&terminal=T2`);
 const destinations=page.getByTestId('shift-destinations'),rows=destinations.locator(':scope > ul > li');
 await expect(rows).toHaveCount(6);await expect(destinations).toContainText('상위 6곳');
 for(const [index,country] of ['일본','중국','미국','베트남','대만','태국'].entries())await expect(rows.nth(index)).toContainText(country);
 await expect(destinations).not.toContainText('싱가포르');await expect(destinations).not.toContainText('홍콩');
 const shared=page.getByTestId('shift-briefing').getByTestId('share-preview');
 for(const country of ['베트남','대만','태국'])await expect(shared).toContainText(country);
 await expect(shared).not.toContainText('싱가포르');await expect(shared).not.toContainText('홍콩');await expect(shared).toContainText('선입선출');
 const checks=page.getByTestId('shift-store-check-display-stock');await expect(checks.locator('summary')).toContainText('선입선출');
 await checks.locator('summary').click();await expect(checks.locator('ol')).toContainText('먼저 입고된 판매 가능 상품부터 진열·판매');await expect(checks.locator('ol')).toContainText('기존 상품을 먼저 판매할 수 있도록');
 const details=page.getByTestId('shift-details');await details.locator(':scope > summary').click();
 await expect(details).toContainText('싱가포르');await expect(details).toContainText('홍콩');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.screenshot({path:info.outputPath(`shift-six-destinations-fifo-${width}.png`),fullPage:true});
});

test('existing liquor and tobacco preference opens two distinct store checks',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await fixtures(page);
 await page.addInitScript(({key,value})=>{
  localStorage.setItem(key,JSON.stringify(value));
  localStorage.setItem('retailpulse-preferences',JSON.stringify({industry:'liquor'}));
 },{key:BUSINESS_KEY,value:shift});
 await page.goto(`/ko?insight=briefing&date=${day}&terminal=T2`);
 const panel=page.getByTestId('shift-preparation');
 for(const [id,label,detail] of [['product-packing','주류','두 병의 총액'],['tobacco-pack','담배','도착지 세관']]){
  const check=panel.getByTestId('shift-store-check-'+id);
  await expect(check.locator('summary')).toContainText(label);
  await check.locator('summary').click();
  await expect(check.locator('li')).toHaveCount(3);
  await expect(check.locator('ol')).toContainText(detail);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

for(const width of [390,1440])test(`tomorrow shows only comparable terminal forecast and its one advice line ${width}`,async({page})=>{
 await page.setViewportSize({width,height:950});await fixtures(page);
 const tomorrow='2026-11-02';
 let futureReads=0;
 page.on('request',request=>{const url=new URL(request.url());if(url.pathname==='/api/live/summary'&&url.searchParams.get('date')===tomorrow)futureReads++;});
 const bands=[999,300,100,300,150,0].map((expectedPassengers,i)=>({
  expectedPassengers,targetStartAt:`${tomorrow}T${10+i}:00:00+09:00`,targetEndAt:`${tomorrow}T${11+i}:00:00+09:00`,
 }));
 await page.route(`**/api/live/summary?date=${tomorrow}`,route=>route.fulfill({json:{...summary,generatedAt:now,todayKst:day,serviceDateKst:tomorrow,dayRelation:'FUTURE',airport:{...summary.airport,serviceDateKst:tomorrow,forecastCoverage:{all:'PARTIAL',byTerminal:{T1:'PARTIAL',T2:'COMPLETE'}},passengerForecastRetrievedAtByTerminal:{T1:now,T2:now},passengerForecastTimelineByTerminal:{T1:bands,T2:bands}}}}));
 await page.addInitScript(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:BUSINESS_KEY,value:{...shift,hours:{open:'10:30',close:'15:30'}}});
 await page.goto(width===1440?'/ko?insight=briefing&date='+tomorrow:'/ko?insight=briefing');
 const card=page.getByTestId('tomorrow-shift-briefing');
 await expect(card.getByRole('heading',{name:'내일 근무 브리핑',exact:true})).toBeVisible();
 await expect(card).toContainText('11:00–12:00');await expect(card).toContainText('13:00–14:00');
 await expect(card).toContainText('12:00–13:00');await expect(card).not.toContainText('10:00–11:00');await expect(card).not.toContainText('15:00–16:00');await expect(card).toContainText('매장 방문객 예측 아님');
 await expect(card.getByText('한산한 시간에는 재고 확인과 진열 정리를 준비하세요',{exact:true})).toBeVisible();
 await page.getByTestId('shift-briefing').getByRole('button',{name:'설정 변경',exact:true}).click();
 await page.getByTestId('shift-settings').getByRole('combobox',{name:'터미널',exact:true}).selectOption('T1');
 await page.getByTestId('shift-settings').getByRole('button',{name:'저장하고 보기',exact:true}).click();
 await expect(card).toContainText('비교할 공식 예보 없음');
 await expect(card).not.toContainText('재고 확인');
 expect(futureReads).toBe(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

for(const width of [390,1024,1440])test(`shared Korean header holds its typography and line boxes across routes at ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await fixtures(page);
 let reference:unknown;
 for(const path of ['','/airport','/airport-countries','/airport-prepare','/more','/business','/about']){
  await page.goto('/ko'+path+'?date='+day,{waitUntil:'domcontentloaded'});
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await checkHeader(page);
  const metrics=await page.locator('.site-header .topbar').evaluate(header=>{
   const brand=header.querySelector('.brand')!;
   const nav=header.querySelector('.top-nav a:not(.active)');
   const style=getComputedStyle(brand),mark=getComputedStyle(brand,'::before');
   return [style.fontFamily,style.fontWeight,style.fontSize,style.letterSpacing,mark.width,mark.height,header.clientHeight,nav&&getComputedStyle(nav).fontSize];
  });
  reference??=metrics;
  expect(metrics,path).toEqual(reference);
 }
});

test('a first airport visit shows verified rolling departures before saving, with the selected terminal',async({page})=>{
 await page.setViewportSize({width:320,height:930});
 await fixtures(page);
 await page.goto('/ko?insight=briefing&from=airport&terminal=T2&date='+day);
 const card=page.getByTestId('shift-upcoming');
 await expect(card).toContainText('T2 전체');
 await expect(card).toContainText('13:00–14:00');
 await expect(card.locator('.shift-hour strong')).toHaveText(['0편','0편']);
 await expect(card.locator('.shift-window-change')).toHaveText('변동 없음');
 await expect(card.locator('.shift-window-change')).toHaveAttribute('data-direction','same');
 await expect(card.locator('.shift-hour time')).toHaveText(['13:00–14:00','14:00–15:00']);
 await expect(page.getByTestId('shift-settings').getByRole('combobox',{name:'터미널',exact:true})).toHaveValue('T2');
 expect(await page.evaluate(key=>localStorage.getItem(key),BUSINESS_KEY)).toBeNull();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.goto('/ko?insight=briefing&terminal=all&date='+day);
 await expect(card).toContainText('T1 + T2');
 await expect(page.getByTestId('shift-settings').getByRole('combobox',{name:'터미널',exact:true})).toHaveValue('');
 await page.goto('/ko?insight=briefing&terminal=T2&date=2026-10-31');
 await expect(page.getByTestId('shift-settings')).toBeVisible();
 await expect(card).toHaveCount(0);
});

test('mobile shift compares consecutive hours without filling in missing departures at midnight',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await fixtures(page);
 const card=page.getByTestId('shift-upcoming');
 const bands=card.locator('.shift-hour strong');
 const change=card.locator('.shift-window-change');
 for(const [hour,values,delta] of [
  ['07:00',['1편','2편'],'1편 증가'],
  ['08:00',['2편','0편'],'2편 감소'],
  ['22:30',['0편'],null],
 ] as const) {
  await page.clock.setFixedTime(new Date(day+'T'+hour+':00+09:00'));
  await page.goto('/ko?insight=briefing&terminal=T2&date='+day);
  await expect(bands).toHaveText([...values]);
  if(delta) await expect(change).toHaveText(delta);
  else await expect(change).toHaveCount(0);
  const button=page.getByTestId('shift-settings').getByRole('button',{name:'저장하고 보기'});
  await expect(button).toBeVisible();
  const top=await card.boundingBox(),bottom=await button.boundingBox();
  expect(bottom!.y+bottom!.height-top!.y).toBeLessThan(590);
 }
});

test('a temporary building change preserves the saved store and sharing starts with the short handoff',async({page})=>{
 await fixtures(page);
 await page.addInitScript(({key,value})=>{
  localStorage.setItem(key,JSON.stringify(value));
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{
    document.body.dataset.testCopy=text;
  }}});
 },{key:BUSINESS_KEY,value:shift});
 await page.goto('/ko?insight=briefing&from=airport&terminal=T1&date='+day);
 const scope=page.getByTestId('shift-scope'),card=page.getByTestId('shift-briefing');
 await expect(scope).toContainText('T2');
 await card.getByRole('button',{name:'T1로만 보기',exact:true}).click();
 await expect(scope).toContainText('T1');
 await expect(scope).not.toContainText('서편 근무');
 await expect(card.getByTestId('shift-count').locator('strong')).toHaveText('1');
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)??'null'),BUSINESS_KEY)).toEqual(shift);
 await card.getByRole('button',{name:'내 설정 T2로 돌아가기'}).click();
 await expect(scope).toContainText('서편 근무');
 const message=card.getByTestId('handoff-preview');
 await expect(message).toContainText('13:00–14:00  0편 (서편·중앙 0편)');
 await expect(message).toContainText('오늘 주요 목적지');
 await expect(message).toContainText('일본행 2편');
 await card.getByRole('button',{name:'탑승구 변경',exact:true}).click();
 await expect(message).toContainText('교대 전 탑승구 변경 여부 확인');
 await expect(message).not.toContainText(/https?:|브리핑 열기/);
 await expect(message).not.toContainText(/07:00|15:00–|terminal=|side=|매장명/);
 const copy=card.getByRole('button',{name:'문구 복사',exact:true});
 await copy.click();
 await expect.poll(()=>page.evaluate(()=>document.body.dataset.testCopy)).toEqual(await message.innerText());
 await card.getByRole('checkbox',{name:/상세 문구로 공유/}).check();
 await copy.click();
 await expect.poll(()=>page.evaluate(()=>document.body.dataset.testCopy)).toContain('07:00–15:00');
 expect(await page.evaluate(()=>document.body.dataset.testCopy)).toContain('via=team');
 await page.reload();
 await expect(scope).toContainText('T2');
 await expect(message).toBeVisible();
 await expect(card.getByRole('checkbox',{name:/상세 문구로 공유/})).not.toBeChecked();
});

test('custom slots save only the hours on request, keep handoff private and repeat tomorrow',async({page})=>{
 await fixtures(page);
 await page.goto('/ko?insight=briefing&from=airport&terminal=T2&date='+day);
 const settings=page.getByTestId('shift-settings'),key='koretail-shift-hours-v1-오픈';
 await settings.getByRole('button',{name:'오픈',exact:true}).click();
 expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();
 await saveShift(page);
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)??'null'),key)).toEqual(shift.hours);
 await page.getByTestId('shift-details').locator(':scope > summary').click();
 const preview=page.getByTestId('handoff-preview');
 await expect(preview).toBeAttached();
 await expect(preview).not.toContainText('07:00–15:00');
 await page.locator('.quick-editor').getByRole('button',{name:'포장재 수량'}).click();
 await expect(preview).toContainText('포장');
 await page.reload();
 await page.getByTestId('shift-briefing').getByRole('button',{name:'설정 변경',exact:true}).click();
 await settings.getByRole('button',{name:'미들',exact:true}).click();
 await expect(settings.getByRole('combobox',{name:'근무 시작',exact:true})).toHaveValue('');
 await settings.getByRole('button',{name:'오픈',exact:true}).click();
 await expect(settings.getByRole('combobox',{name:'근무 시작',exact:true})).toHaveValue('07:00');
 await settings.getByRole('button',{name:'저장한 오픈 시간 삭제'}).click();
 expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();
 await page.reload();
 await page.getByRole('button',{name:'내일도 같은 시간으로 보기'}).click();
 await expect(page.getByTestId('shift-scope')).toContainText('07:00–15:00');
 await expect(page.getByTestId('shift-upcoming')).toHaveCount(0);
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)??'null'),BUSINESS_KEY)).toEqual(shift);
});

test('departure search keeps its query when switching to now and back and never mixes dates', async({page})=>{
 await fixtures(page);
 for(const date of [day,'2026-10-31','2026-11-02']){
  await page.goto('/ko?terminal=T2&date='+date);
  await page.locator('.app[data-hydrated=true]').waitFor();
  await page.getByRole('button',{name:'항공편 검색',exact:true}).first().click();
  const scope=page.locator('dialog[open]'), search=scope.getByRole('searchbox');
  await expect(search).toBeVisible();
  const now=scope.getByRole('button',{name:'지금부터 출발편 보기'});
  if(date!==day){await expect(now).toHaveCount(0);continue;}
  await search.fill('NRT');
  await expect(scope.locator('.k-flight')).toHaveCount(2);
  await now.focus();await page.keyboard.press('Enter');
  await expect(scope.locator('.k-flight')).toHaveCount(1);
  await expect(scope.locator('.k-flight')).toContainText('16:00');
  await scope.getByRole('button',{name:/이전 출발편도 보기/}).click();
  await expect(search).toHaveValue('NRT');
  await expect(scope.locator('.k-flight')).toHaveCount(2);
 }
});

test('reports share exactly the preview, save on request, keep the two formats separate and erase them',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await fixtures(page);
 await page.addInitScript(()=>{
   Object.defineProperty(navigator,'clipboard',{value:{writeText:(value:string)=>{Reflect.set(window,'copiedValue',value);return Promise.resolve();}}});
   Object.defineProperty(navigator,'share',{value:async({text}:{text:string})=>{Reflect.set(window,'sharedValue',text);}});
 });
 await page.goto('/ko?insight=briefing&from=airport&terminal=T2&date='+day);
 await saveShift(page);
 const details=page.getByTestId('shift-details');
 const openReport=async()=>{
  if(!await details.evaluate(d=>(d as HTMLDetailsElement).open))await details.locator(':scope > summary').click();
  await page.getByRole('button',{name:'본사 보고',exact:true}).click();
 };
 await openReport();
 const area=page.getByTestId('prep-share'), preview=area.getByTestId('report-preview');
 await area.getByLabel('매번 사용할 문구').fill('교대 전 확인 기준');
 await area.getByLabel('현장 상황').fill('포장 자재 확인');
 const storage=()=>page.evaluate(()=>localStorage.getItem('koretail-report-v1-office'));
 expect(await storage()).toBeNull();
 await area.getByRole('button',{name:'이 기기에 저장'}).click();
 await area.getByLabel('완료한 조치').fill('진열대 정리 완료');
 await area.getByRole('button',{name:/추가 입고 가능/}).click();
 await expect(preview).toContainText('진열대 정리 완료');
 await expect(preview).toContainText('추가 입고');
 await expect(preview).not.toContainText('07:00–15:00');
 await area.getByLabel('근무시간·업종 공개').check();
 await expect(preview).toContainText('07:00–15:00');
 await area.getByLabel('근무시간·업종 공개').uncheck();
 expect(await storage()).toContain('진열대 정리 완료');
 await area.getByRole('button',{name:'문구 복사'}).click();
 expect(await page.evaluate(()=>Reflect.get(window,'copiedValue'))).toEqual(await preview.textContent());
 await area.getByRole('button',{name:'공유하기'}).click();
 expect(await page.evaluate(()=>Reflect.get(window,'sharedValue'))).toEqual(await preview.textContent());
 const download=page.waitForEvent('download');
 await area.getByRole('button',{name:'이미지 저장'}).click();
 expect((await download).suggestedFilename()).toMatch(/\.png$/);
 await area.getByRole('button',{name:'교대 인계',exact:true}).click();
 await expect(preview).not.toContainText('진열대 정리 완료');
 await expect(preview.getByRole('link')).toHaveAttribute('href','https://koretaildata.com/ko?insight=briefing&via=team');
 await expect(preview).not.toContainText('https://');
 await area.getByRole('button',{name:'문구 복사'}).click();
 expect(await page.evaluate(()=>Reflect.get(window,'copiedValue'))).toMatch(/\n\n오늘 브리핑 열기 · 받는 분 설정 기준\nhttps:\/\/koretaildata\.com\/ko\?insight=briefing&via=team$/);
 await expect(preview.locator('.preview-time').first()).toHaveCSS('white-space','nowrap');
 await expect(preview).toContainText('전체 출발 예정');
 await expect(preview).toContainText('인천국제공항공사 운항자료 수집');
 await area.getByLabel('현장 상황').fill('인계 전용');
 await area.getByRole('button',{name:'이 기기에 저장'}).click();
 await page.reload();
 await openReport();
 await expect(preview).toContainText('진열대 정리 완료');
 await expect(preview).not.toContainText('인계 전용');
 await area.getByRole('button',{name:'이 양식 삭제'}).click();
 await area.getByRole('button',{name:'모두 삭제'}).click();
 expect(await storage()).toBeNull();
 await area.getByRole('button',{name:'교대 인계',exact:true}).click();
 await expect(preview).toContainText('인계 전용');
 await area.getByRole('button',{name:'간단 전달',exact:true}).click();
 const short=area.getByTestId('handoff-preview');
 await expect(short).not.toContainText(/인계 전용|via=team/);
 const quick=area.locator('.quick-editor');
 await quick.getByRole('button',{name:'진열대 빈자리'}).click();
 await quick.getByRole('button',{name:'포장재 수량'}).click();
 await quick.getByRole('button',{name:'근무 중 출발편'}).click();
 await quick.locator('textarea').fill('재입고 시 진열 부탁드려요');
 await expect(short).toContainText('재입고 시 진열 부탁드려요');
 await expect(short).toContainText('교대 전 포장재·쇼핑백 수량 확인');
 await area.getByRole('button',{name:'교대 인계',exact:true}).click();
 await expect(preview).not.toContainText('재입고 시 진열 부탁드려요');
 await area.getByRole('button',{name:'간단 전달',exact:true}).click();
 await expect(short).toContainText('재입고 시 진열 부탁드려요');
 expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('재입고 시 진열 부탁드려요');
 await page.setViewportSize({width:390,height:1450});
 await area.evaluate(el=>el.scrollIntoView({block:'center'}));
 await area.screenshot({path:test.info().outputPath('quick.png')});
 await expect(short).toContainText('교대 전 진열대 빈자리 확인');
 await area.getByRole('button',{name:'공유하기'}).click();
 expect(await page.evaluate(()=>Reflect.get(window,'sharedValue'))).toEqual(await short.textContent());
 await page.setViewportSize({width:320,height:720});
 const actions=area.locator('.prep-share-actions button');
 await expect(actions).toHaveCount(3);
 const layout=await actions.evaluateAll(nodes=>nodes.map(node=>({
  top:node.getBoundingClientRect().top,height:node.clientHeight,fits:node.scrollWidth<=node.clientWidth,
 })));
 expect(layout.every(row=>row.top===layout[0].top&&row.height>=44&&row.fits)).toBe(true);
});

for(const lang of ['ko','en','zh','ja'])test('quick handoff controls are localized and notes stay private '+lang,async({page})=>{
 await page.setViewportSize({width:320,height:844});
 await fixtures(page);
 await page.addInitScript(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:BUSINESS_KEY,value:shift});
 await page.goto('/'+lang+'?insight=briefing&terminal=T2&date='+day);
 const area=page.getByTestId('prep-share'),editor=area.locator('.quick-editor'),preview=area.getByTestId('handoff-preview');
 await expect(preview).toContainText('13:00–14:00');
 await expect(editor.locator('fieldset')).toHaveCount(2);
 if(lang!=='ko')await expect(editor).not.toContainText(/[가-힣]/);
 await expect(preview).not.toContainText('07:00–15:00');
 const fields=editor.locator('button[aria-pressed=true]');
 while(await fields.count())await fields.first().click();
 await expect(area.locator('.prep-share-actions button').first()).toBeDisabled();
 await editor.locator('textarea').fill('A&B <check>\nFollow up');
 await expect(preview).toContainText('A&B <check>');
 await expect(preview).not.toContainText('KST');
 await editor.locator('input').check();
 await expect(preview.locator('a')).toHaveAttribute('href','https://koretaildata.com/'+lang+'?insight=briefing&via=team');
 expect(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await page.reload();
 await expect(editor.locator('textarea')).toHaveValue('');
});

test('staff visit applies only the requested shift preset, removes the fragment and keeps the saved website settings',async({page})=>{
 await fixtures(page);
 await page.setViewportSize({width:360,height:800});
 const saved={...shift,terminal:'T1'};
 await page.addInitScript(({key,saved})=>{
   if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(saved));
   localStorage.setItem('koretail-shift-hours-v1-마감',JSON.stringify({open:'15:00',close:'21:00'}));
 },{key:BUSINESS_KEY,saved});
 await page.goto('/ko?insight=briefing&source=staff-app#staff=T2.close');
 const staff=page.locator('[data-staff-visit]'),scope=page.getByTestId('shift-scope');
 await expect(staff).toContainText('T2 · 마감');
 await expect(scope).toContainText('15:00–21:00');
 await expect(scope).toContainText('T2');
 await expect(scope).not.toContainText('서편');
 await expect(page).not.toHaveURL(/#staff=/);
 await expect(page.locator('#airport-insight-tab-briefing small')).toBeHidden();
 await expect(page.getByTestId('shift-briefing')).not.toContainText('저장한 근무 기준');
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),BUSINESS_KEY)).toEqual(saved);
 expect(await page.evaluate(key=>localStorage.getItem(key),checkKey)).toBeNull();
 await page.reload();
 await expect(staff).toHaveCount(0);
 await expect(scope).toContainText('T1');
 await expect(scope).toContainText('07:00–15:00');
});

for (const lang of ['ko','en','ja','zh']) test('staff visit never guesses missing shift hours or saves browser settings '+lang,async({page})=>{
 await fixtures(page);
 await page.setViewportSize({width:320,height:720});
 await page.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{value:'Mobile KORETAILStaff/1.0'}));
 await page.goto('/'+lang+'?insight=briefing#staff=pier.mid');
 const form=page.getByTestId('shift-settings');
 await expect(page.locator('[data-staff-visit]')).toContainText('T1');
 await expect(form.locator('select[id$="-terminal"]')).toBeDisabled();
 await expect(form.locator('select[id$="-open"]')).toHaveValue('');
 await form.locator('select[id$="-open"]').selectOption('07:00');
 await form.locator('select[id$="-close"]').selectOption('15:00');
 await form.locator('button[type="submit"]').click();
 await expect(page.getByTestId('shift-scope')).toContainText('07:00–15:00');
 await expect(page.locator('[data-staff-visit]')).toContainText('T1');
 expect(await page.evaluate(key=>localStorage.getItem(key),BUSINESS_KEY)).toBeNull();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('staff visit shows previous unscoped notes only after explicit import, never on another shift',async({page})=>{
 await fixtures(page);
 await page.addInitScript(({key,saved,day})=>{
   if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(saved));
   localStorage.setItem('koretail-report-v1-team',JSON.stringify({version:1,title:'인계',fixed:'일반 양식',topics:[],
     entries:{[day+'/T2/WEST']:{situation:'이전 조의 메모'}}}));
 },{key:BUSINESS_KEY,saved:shift,day});
 await page.goto('/ko?insight=briefing&date='+day);
 await page.getByTestId('shift-details').locator(':scope > summary').click();
 await page.getByRole('button',{name:'교대 인계',exact:true}).click();
 const report=page.getByTestId('report-preview');
 await expect(report).toContainText('일반 양식');
 await expect(report).not.toContainText('이전 조의 메모');
 await page.getByRole('button',{name:'같은 날짜·구역의 이전 메모 가져오기'}).click();
 await expect(report).toContainText('이전 조의 메모');
 await page.getByRole('button',{name:'설정 변경',exact:true}).click();
 const settings=page.getByTestId('shift-settings');
 await settings.locator('select[id$="-open"]').selectOption('15:00');
 await settings.locator('select[id$="-close"]').selectOption('21:00');
 await settings.locator('button[type="submit"]').click();
 await page.getByRole('button',{name:'교대 인계',exact:true}).click();
 await expect(report).not.toContainText('이전 조의 메모');
});

for (const lang of ['ko','en','ja','zh']) test('staff visit ignores previous opt-in and displays the actual analytics policy '+lang,async({page})=>{
 await fixtures(page);
 await page.addInitScript(()=>{
   Object.defineProperty(navigator,'userAgent',{value:'Mobile KORETAILStaff/1.0'});
   localStorage.setItem('koretail-analytics-consent-v1','true');
   localStorage.setItem('koretail-shift-analytics-choice-v1','true');
 });
 await page.goto('/'+lang+'/more');
 await expect(page.getByTestId('staff-analytics-off')).toBeVisible();
 await expect(page.locator('[name="usage-analytics"],[name="briefing-analytics"]')).toHaveCount(0);
});
