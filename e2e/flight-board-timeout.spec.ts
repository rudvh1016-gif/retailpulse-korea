import {test,expect} from '@playwright/test';
import {FLIGHT_ROWS,SUMMARY_FIXTURE,routeSummary} from './summary-fixture';

test('opening flight search after departures reuses the completed airport map read',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 const reads:string[]=[];
 await page.route('**/api/live/flights*',route=>{
  reads.push(route.request().url());
  return route.fulfill({json:{mode:'live-flights',serviceDateKst:SUMMARY_FIXTURE.serviceDateKst,
   flights:FLIGHT_ROWS.map(row=>({...row,physicalFlightId:row.flightNumber})),truncated:false}});
 });
 await page.goto('/ko/airport');
 await expect(page.getByTestId('departure-map')).toBeVisible();
 await page.locator('.airport-context-nav').getByRole('button',{name:'항공편',exact:true}).click();
 await expect(page.locator('.flight-rows')).toContainText(FLIGHT_ROWS[0].flightNumber);
 expect(reads).toHaveLength(1);
});

test('older WebViews load the flight tab and leaving it cancels its pending download',async({page})=>{
 await page.addInitScript(()=>{
  for(const method of ['any','timeout'])Object.defineProperty(AbortSignal,method,{value:undefined,configurable:true});
  Object.defineProperty(AbortSignal.prototype,'throwIfAborted',{value:undefined,configurable:true});
  const original=window.fetch;
  window.fetch=(input,init)=>{
   const url=new URL(input instanceof Request?input.url:String(input),location.href);
   if(url.pathname==='/api/live/flights'&&!url.searchParams.has('_day')){
    document.documentElement.dataset.boardRead='started';
    init?.signal?.addEventListener('abort',()=>{document.documentElement.dataset.boardRead='cancelled';},{once:true});
   }
   return original(input,init);
  };
 });
 await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/api/live/flights*',async route=>{await held;await route.abort().catch(()=>{});});
 try {
  await page.goto('/en/airport');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  const nav=page.locator('.airport-context-nav');
  await nav.getByRole('button',{name:'FLIGHTS',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-board-read','started');
  await nav.getByRole('button',{name:'ARRIVALS',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-board-read','cancelled');
 } finally {release();}
});

test('a stalled flight board request ends as a failed load, not zero flights',async({page})=>{
 await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/api/live/flights*',async route=>{await held;await route.abort().catch(()=>{});});
 try {
  await page.goto('/en/airport');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await page.locator('.airport-context-nav').getByRole('button',{name:'FLIGHTS',exact:true}).click();
  const board=page.locator('.flight-board');await expect(board).toContainText('Loading, please wait.');
  await expect(board).toContainText('Could not load data. Please refresh shortly.',{timeout:20000});
  await expect(board).not.toContainText('Loading, please wait.');
  await expect(board).not.toContainText('No flight record is stored for this date.');
 } finally {release();}
});
