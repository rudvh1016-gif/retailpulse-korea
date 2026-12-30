import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {SUMMARY_FIXTURE,routeSummary} from './summary-fixture';
import {tofuCharacters} from './font-glyphs';
import {airportMetarProjection,verifiedStoredMetarAttempt} from '../lib/airport-metar-observation';
const clock='2026-10-09T02:48:00Z';
const proof=JSON.parse(readFileSync(new URL('../docs/reviews/metar-connection-20261009/connection-proof.json',import.meta.url),'utf8'));
const good=verifiedStoredMetarAttempt({status:'OK',retrievedAt:'2026-10-09T02:47:54Z',observation:{...proof.actualObservation,sourceId:'KMA_RKSI_METAR',reportType:'METAR',measurementScope:'GROUND_OBSERVATION',turbulenceRisk:'NOT_INFERRED'}})!;
const snapshot={mode:'airport-metar',storage:'READY',generatedAt:clock,...airportMetarProjection(good,good,clock)};
const flights={mode:'live-flights',serviceDateKst:SUMMARY_FIXTURE.serviceDateKst,flights:[],truncated:false};
const weatherSummary={...SUMMARY_FIXTURE,generatedAt:clock};
for(const lang of ['ko','en','zh','ja'] as const)for(const width of [360,390,430,1280])test(`cancelled airport weather stays absent and halls work ${lang}/${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(clock));await page.emulateMedia({reducedMotion:'reduce'});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.route('**/api/live/summary*',routeSummary(weatherSummary));await page.route('**/api/live/flights*',r=>r.fulfill({json:flights}));
 let reads=0;await page.route('**/api/airport/weather',r=>{reads++;return r.fulfill({json:snapshot});});
 await page.goto(`/${lang}/airport?terminal=T2${lang==='ko'?'#airport-checkpoints-title':''}`);
 const halls=page.locator(lang==='ko'?'#wait-times':'.airport-checkpoints');await expect(halls).toBeVisible();
 await expect(page.getByTestId('airport-weather')).toHaveCount(0);
 await expect(page.locator('.airport-forecast')).toContainText('2,900');
 if(lang==='ko'){
  await expect(page.getByTestId('checkpoint-schematic')).toHaveCount(0);
  const source=halls.locator('.wait-source');
  await source.locator('summary').press('Enter');
  await expect(source.locator('li')).toHaveCount(weatherSummary.airport.congestion.filter(row=>row.terminal==='T2').length);
  await source.locator('summary').press('Space');
  await expect(source).toHaveJSProperty('open',false);
 }else{
 const model=halls.getByTestId('checkpoint-schematic');await model.scrollIntoViewIfNeeded();
 await expect(model).toHaveAttribute('data-terminal','T2');await expect(model.locator('figcaption')).toContainText('T2');
 const toggle=model.locator('summary'),details=model.locator('details');await expect(details).toHaveJSProperty('open',false);
 await toggle.press('Enter');await expect(details).toHaveJSProperty('open',true);
 await expect(model.locator('[data-observation]')).toHaveCount(weatherSummary.airport.congestion.filter(row=>row.terminal==='T2').length);
 await expect(model.locator('[data-observation]').first()).toBeVisible();
 expect(await toggle.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
 await toggle.press('Space');await expect(details).toHaveJSProperty('open',false);await expect(toggle).toBeFocused();
 await expect(model.locator('[data-observation]').first()).toBeHidden();
 }
 expect(await tofuCharacters(halls)).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 expect(reads).toBe(0);expect(errors).toEqual([]);
});
for(const state of ['missing','failed','malformed','stale','zero','unknown'] as const)test(`cancelled weather ${state} is not requested or rendered`,async({page})=>{
 await page.setViewportSize({width:390,height:900});await page.clock.setFixedTime(new Date(clock));
 await page.route('**/api/live/summary*',routeSummary(weatherSummary));await page.route('**/api/live/flights*',r=>r.fulfill({json:flights}));
 let body:Record<string,unknown>=structuredClone(snapshot);
 if(state==='missing')body={...body,observation:null,status:'MISSING'};
 if(state==='malformed')body={...body,observation:{unexpected:true}};
 if(state==='stale')body.status='STALE';
 const observed=body.observation as NonNullable<typeof good.observation>;
 if(state==='zero')observed.measurements.meanWindSpeed!.value=0;
 if(state==='unknown')delete observed.measurements.meanWindSpeed;
 let reads=0;await page.route('**/api/airport/weather',r=>{reads++;return state==='failed'?r.abort('failed'):r.fulfill({json:body});});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/en/airport');
 await expect(page.locator('.airport-checkpoints')).toBeVisible();
 await expect(page.getByTestId('airport-weather')).toHaveCount(0);expect(reads).toBe(0);
 expect(errors).toEqual([]);
});
test('cancelled airport weather is not mounted or polled as time passes',async({page})=>{
 await page.clock.install({time:new Date(clock)});await page.route('**/api/live/summary*',r=>r.fulfill({json:weatherSummary}));await page.route('**/api/live/flights*',r=>r.fulfill({json:flights}));
 let reads=0;await page.route('**/api/airport/weather',r=>{reads++;return r.fulfill({json:snapshot});});await page.goto('/en/airport');
 await expect(page.locator('.airport-checkpoints')).toBeVisible();await expect(page.getByTestId('airport-weather')).toHaveCount(0);
 await page.clock.fastForward(73*60000);await expect(page.getByTestId('airport-weather')).toHaveCount(0);expect(reads).toBe(0);
});
test('wrong device time does not restore cancelled airport weather',async({page})=>{
 await page.clock.install({time:new Date(clock)});await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));await page.route('**/api/live/flights*',r=>r.fulfill({json:flights}));
 let reads=0;await page.route('**/api/airport/weather',r=>{reads++;return r.fulfill({json:snapshot});});await page.goto('/en/airport');
 await expect(page.locator('.airport-checkpoints')).toBeVisible();await expect(page.getByTestId('airport-weather')).toHaveCount(0);
 await page.clock.fastForward(73*60000);await expect(page.getByTestId('airport-weather')).toHaveCount(0);expect(reads).toBe(0);
});
for(const [area,lang,width]of [['myeongdong','ko',390],['hongdae','en',360],['seongsu','zh',430],['itaewon','ja',1280]] as const)test(`retired Seoul model stays absent ${area}/${lang}/${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));await page.goto(`/${lang}/${area}`);
 await expect(page).toHaveURL(new RegExp(`/${lang}$`));
 await expect(page.getByTestId('seoul-flow-models')).toHaveCount(0);
 const airport=page.getByTestId('airport-glance-preview');await expect(airport).toBeVisible();
 expect(await tofuCharacters(airport)).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('only a current RKSI observation appears on the Korean overview with its location and time',async({page})=>{
 await page.clock.install({time:new Date(clock)});
 // routeSummary freezes Date.now(), preventing clock.fastForward from aging a bulletin.
 const day=clock.slice(0,10);
 await page.route('**/api/live/summary*',r=>r.fulfill({json:{...weatherSummary,todayKst:day,serviceDateKst:day,airport:{...weatherSummary.airport,serviceDateKst:day}}}));
 await page.route('**/api/airport/weather',r=>r.fulfill({json:snapshot}));
 await page.goto('/ko?date='+day);
 const weather=page.getByTestId('glance-weather');
 await expect(weather).toHaveAccessibleName(/인천공항 날씨.*11:30 KST 관측.*항공기상청/);
 await expect(weather).toHaveText('22°C');
 await expect(weather.locator('svg')).toHaveCount(2);
 await expect(page.locator('.kt-app-tools').getByTestId('glance-weather')).toBeVisible();
 await expect(weather).toHaveAttribute('href',officialWeather);
 await page.context().route(officialWeather,route=>route.fulfill({body:'RKSI'}));
 const popup=page.waitForEvent('popup');
 await weather.press('Enter');
 const tab=await popup;
 await expect(tab).toHaveURL(officialWeather);
 await tab.close();
 await page.clock.fastForward(91*60_000);
 await expect(weather).toHaveCount(0);
 await expect(page.locator('.glance-weather-entry')).toBeVisible();
});

const officialWeather='https://amo.kma.go.kr/weather/airport.do?icaoCode=RKSI';
for(const [width,state] of [[320,'missing'],[360,'failed'],[390,'stale'],[430,'malformed'],[1280,'missing']] as const){
 test(`glance always offers official RKSI weather above tabs when ${state} at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:800});
  await page.clock.setFixedTime(new Date(clock));
  await page.route('**/api/live/summary*',routeSummary(weatherSummary));
  let reads=0;
  await page.route('**/api/airport/weather',route=>{
   reads++;
   const json=state==='missing'?{...snapshot,status:'MISSING',observation:null}:state==='stale'?{...snapshot,status:'STALE'}:{...snapshot,station:'RKSS'};
   return state==='failed'?route.abort():route.fulfill({json});
  });
  const external:string[]=[];
  page.on('request',req=>{if(req.url().startsWith('https://amo.kma.go.kr/'))external.push(req.url());});
  await page.goto('/ko');
  const entry=page.locator('.kt-app-tools').getByRole('link',{name:/인천공항 날씨/});
  await expect(entry).toBeVisible();
  await expect(entry).toHaveText(state==='stale'?'22°C11:30 관측':'확인 중');
  await expect(entry).toHaveAttribute('data-weather',state==='stale'?'previous':'missing');
  await expect(entry).toHaveAttribute('href',officialWeather);
  await expect(entry).toHaveAttribute('rel',/noreferrer/);
  await expect(entry).toHaveAttribute('target','_blank');
  await expect.poll(()=>reads).toBe(1);
  await expect(page.getByTestId('glance-weather')).toHaveCount(0);
  const box=(await entry.boundingBox())!,tabs=(await page.locator('.airport-insight-tab-nav').boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.y+box.height).toBeLessThanOrEqual(tabs.y+1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(external).toEqual([]);
 });
}

for(const width of [320,390,430])test(`glance weather and terminal controls reflow at 200% text on ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.clock.setFixedTime(new Date(clock));
 await page.route('**/api/live/summary*',routeSummary(weatherSummary));
 await page.route('**/api/live/flights*',r=>r.fulfill({json:flights}));
 await page.route('**/api/airport/weather',r=>r.fulfill({json:snapshot}));
 await page.goto('/ko');
 await expect(page.getByTestId('glance-weather')).toBeVisible();
 await page.evaluate(async()=>{document.documentElement.style.fontSize='200%';await document.fonts.ready;});
 const boxes=await page.evaluate(()=>{
  const rect=(s:string)=>document.querySelector(s)!.getBoundingClientRect();
  return {
   guide:rect('.kt-guide-link').right,weather:rect('.glance-weather-entry').left,
   title:rect('.glance-heading h1').bottom,date:rect('.k-date').top,
   terminals:[...document.querySelectorAll('.k-tabs button')].map(el=>el.scrollWidth-el.clientWidth),
   logo:rect('.k-hero .k-mascot').bottom,count:rect('.k-forecast :is(.departure-reading,.k-empty-count)').top,
   width:document.documentElement.scrollWidth,
  };
 });
 expect(boxes.guide).toBeLessThanOrEqual(boxes.weather);
 expect(boxes.title).toBeLessThanOrEqual(boxes.date+1);
 expect(boxes.terminals).toHaveLength(4);
 expect(Math.max(...boxes.terminals)).toBeLessThanOrEqual(1);
 expect(boxes.logo).toBeLessThanOrEqual(boxes.count);
 expect(boxes.width).toBeLessThanOrEqual(width+1);
});

for(const [condition,value] of [['clear',22],['cloudy',17],['rain',0],['snow',-2],['mixed',1]] as const){
 test('compact RKSI '+condition+' has one linked temperature and two icons',async({page})=>{
  await page.clock.setFixedTime(new Date(clock));
  await page.route('**/api/live/summary*',routeSummary(weatherSummary));
  const observation={...good.observation!,condition,measurements:{airTemperature:{unit:'Cel',value}}};
  await page.route('**/api/airport/weather',r=>r.fulfill({json:{...snapshot,observation}}));
  await page.goto('/ko');
  const card=page.getByTestId('glance-weather');
  await expect(card).toHaveAttribute('href',officialWeather);
  await expect(card).toHaveAttribute('data-condition',condition);
  await expect(card).toHaveText(value+'°C');
  await expect(card.locator('svg')).toHaveCount(2);
 });
}
test('hourly airport forecast is labelled and cannot masquerade as a current observation',async({page})=>{
 await page.clock.install({time:new Date(clock)});
 await page.route('**/api/live/summary*',r=>r.fulfill({json:weatherSummary}));
 const forecast={issuedAt:'2026-10-09T08:00:00+09:00',targetAt:'2026-10-09T11:00:00+09:00',temperature:17,condition:'cloudy'};
 await page.route('**/api/airport/weather',r=>r.fulfill({json:{...snapshot,status:'MISSING',observation:null,forecast}}));
 await page.goto('/ko');
 await expect(page.getByTestId('glance-forecast')).toHaveText('17°C예보');
 await expect(page.getByTestId('glance-weather')).toHaveCount(0);
 await page.clock.fastForward(15*60000);
 await expect(page.locator('.glance-weather-entry')).toHaveText('확인 중');
 await expect(page.getByTestId('glance-forecast')).toHaveCount(0);
});
