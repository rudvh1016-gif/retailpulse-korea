import {test,expect} from '@playwright/test';
import {SUMMARY_FIXTURE,routeSummary} from './summary-fixture';

test('one moved model follows time filters and exposes exact gate evidence without filling gaps',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 const flights=['291','252','215','999'].map((gate,i)=>({physicalFlightId:`placement-${i}`,flightNumber:`TEST${i}`,terminal:'T2',gate,direction:'departure',scheduledAt:'2026-08-31T09:10:00+09:00',retrievedAt:'2026-08-31T03:00:00Z',status:'scheduled',airportCode:'NRT'}));
 await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));let reads=0;
 await page.route('**/api/live/flights*',r=>{reads++;return r.fulfill({json:{mode:'live-flights',basis:'COLLECTED_FLIGHT_RECORDS',flights,truncated:false,retrievedAt:'2026-08-31T03:00:00Z'}});});
 await page.goto('/ko/airport?terminal=T2');
 const model=page.getByTestId('airport-concept-model');await expect(model).toHaveCount(1);
 await expect(page.locator('.airport-flow img')).toHaveCount(0);
 await expect(page.getByTestId('airport-departure-overview').getByTestId('airport-concept-model')).toHaveCount(0);
 const order=await page.evaluate(()=>{const chart=document.querySelector('.airport-hero .airport-flow')!;const model=document.querySelector('[data-testid=airport-concept-model]')!;return {chartBottom:chart.getBoundingClientRect().bottom,modelTop:model.getBoundingClientRect().top};});
 expect(order.modelTop).toBeGreaterThanOrEqual(order.chartBottom);await expect(page.getByRole('link',{name:'국가별 출발 구역 보기 ↗'})).toBeVisible();
 await expect(model.getByTestId('model-unverified-gate-numbers')).toContainText('T2 999');
 const register=model.getByTestId('gate-region-register');
 await expect(register.locator('.gate-region-columns [data-side=EAST]')).toContainText('253–270, 273–291');
 await register.locator('summary').focus();await page.keyboard.press('Enter');
 const gate=register.locator('li[data-gate="291"]');await expect(gate).toHaveAttribute('data-side','EAST');await expect(gate).toHaveAttribute('data-basis','OFFICIAL_MAP_MIDPOINT');
 await expect(register.locator('li[data-gate="271"]')).toHaveCount(0);
 await expect(register.locator('li[data-gate="272"]')).toHaveCount(0);
 await register.locator('summary').focus();await page.keyboard.press('Enter');
 await expect(page.getByTestId('departure-map-section')).toHaveCount(0);
 const map=page.getByTestId('departure-map');await map.locator('[data-preset=CUSTOM]').click();await map.getByTestId('map-from').selectOption('10');await map.getByTestId('map-to').selectOption('11');
 await expect(model.locator('.airport-concept-counts [data-side=EAST]')).toContainText('0편');
 await expect(model.getByTestId('model-unverified-gate-numbers')).toHaveCount(0);
 await expect(register.locator('.gate-region-columns [data-side=EAST]')).toContainText('291');
 expect(reads).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

for(const width of [320,390,1280])test('one horizontal row selects only real gates and assigned flights '+width,async({page})=>{
 const day='2026-08-31';
 const flights=['208','215','248','249','291'].map((gate,i)=>({
   physicalFlightId:'gate-'+gate,flightNumber:'KE'+gate,terminal:'T2',gate,direction:'departure',
   scheduledAt:day+'T09:1'+i+':00+09:00',retrievedAt:day+'T03:00:00Z',status:'scheduled',airportCode:'NRT'
 }));
 await page.setViewportSize({width,height:880});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{}}));
 await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 await page.route('**/api/live/flights*',r=>r.fulfill({json:{mode:'live-flights',basis:'COLLECTED_FLIGHT_RECORDS',serviceDateKst:day,generatedAt:SUMMARY_FIXTURE.generatedAt,flights,truncated:false,retrievedAt:day+'T03:00:00Z'}}));
 await page.goto('/ko?terminal=T2');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.locator('.kt-gates')).toHaveJSProperty('open',true);
 await expect(page.locator('.kt-gates')).toHaveCSS('border-top-width','0px');
 const picker=page.locator('.kt-picker'),numbers=picker.locator('.kt-numbers');
 const output=picker.locator('.kt-schedule');
 await expect(picker.locator('.kt-sides')).toContainText('208~248번');
 await expect(output).toContainText('KE208');
 await expect(numbers.getByText('228',{exact:true})).toHaveCount(0);
 expect(await numbers.evaluate(row=>row.scrollWidth>row.clientWidth && row.clientHeight<58)).toBe(true);
 await numbers.getByText('208',{exact:true}).press('End');
 await expect(output).toContainText('KE248');
 await expect(output).not.toContainText('KE208');
 await expect.poll(()=>numbers.evaluate(row=>row.scrollLeft)).toBeGreaterThan(0);
 await picker.getByRole('button',{name:'이전 탑승구'}).click();
 await expect(output).toContainText('247번');
 await expect(output).not.toContainText('KE248');
 await picker.getByRole('button',{name:/중앙/}).click();
 await expect(output).toContainText('KE249');
 await picker.getByRole('button',{name:/동편/}).click();
 await expect(numbers.getByText('271',{exact:true})).toHaveCount(0);
 await numbers.getByText('291',{exact:true}).click();
 await expect(output).toContainText('KE291');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

for(const width of [390,1440])test('first assigned gate, explicit empty choice and later trip stay in separate windows '+width,async({page})=>{
 const day='2026-08-31';
 const flights=[['215','09:20'],['215','14:20'],['217','10:20'],['216','10:40'],['250','11:30']].map(([gate,time],i)=>({
   physicalFlightId:'assignment-'+i,flightNumber:'KE'+i,terminal:'T2',gate,direction:'departure',
   scheduledAt:day+'T'+time+':00+09:00',retrievedAt:day+'T00:00:00Z',status:'scheduled',airportCode:'NRT'
 }));
 await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:'reduce'});
 await page.clock.setFixedTime(new Date(day+'T10:09:00+09:00'));
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{}}));
 await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 let reads=0;
 await page.route('**/api/live/flights*',r=>{reads++;return r.fulfill({json:{mode:'live-flights',basis:'COLLECTED_FLIGHT_RECORDS',serviceDateKst:day,generatedAt:SUMMARY_FIXTURE.generatedAt,flights,truncated:false,retrievedAt:day+'T00:00:00Z'}});});
 await page.goto('/ko/airport?terminal=T2');
 const map=page.getByTestId('departure-map'),model=page.getByTestId('airport-concept-model');
 await map.locator('[data-preset=CUSTOM]').click();
 const from=map.getByTestId('map-from'),to=map.getByTestId('map-to');
 await from.selectOption('10');await to.selectOption('11');
 const picker=model.locator('.kt-picker'),output=picker.locator('.kt-schedule');
 await expect(output).toContainText('217번 탑승구');await expect(output).toContainText('KE2');
 await expect(model.locator('.airport-concept-counts [data-side=WEST]')).toContainText('2편');
 await picker.getByRole('button',{name:'215번 탑승구',exact:true}).click();
 await expect(output).toContainText('이 시간대 출발편 없음');
 await expect(output.locator('.kt-next-flight')).toContainText('다음 출발 14:20');
 await expect(output).not.toContainText('09:20');
 await expect(model.locator('.airport-concept-counts [data-side=WEST]')).toContainText('2편');
 await output.getByRole('button',{name:/217번/}).click();
 await expect(output).toContainText('KE2');
 await to.selectOption('12');await from.selectOption('11');
 await expect(output).toContainText('250번 탑승구');await expect(output).toContainText('KE4');
 expect(reads).toBe(1);
});
