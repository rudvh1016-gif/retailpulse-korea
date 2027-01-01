import {test,expect} from '@playwright/test';
import {glanceDestinationIncrease,glanceFlights} from '../lib/airport-glance';
import type {FlightsPayload} from '../app/flights-client';

const insightLabels=['공항한눈에','내 근무 브리핑','출발편 비교'];

for(const width of [390,1440]){
 test(`new airport store defaults live ${width}`,async({page},testInfo)=>{
  await page.setViewportSize({width,height:900});
  await page.goto('/ko/business');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  const view=page.locator('.business-view'),prep=view.getByTestId('business-prep'),guide=view.getByTestId('industry-guide');
  await expect(view).toBeVisible();
  await expect(prep).toHaveAttribute('data-place','airport');
  await expect(prep.getByTestId('prep-place')).toHaveText('인천공항 T1');
  await expect(prep.getByTestId('prep-industry')).toHaveText('업종 선택 전');
  await expect(view.locator('.area-tabs').getByRole('tab',{name:'인천공항',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(guide).toHaveAttribute('id','airport-industry-guide');
  await expect(guide.getByTestId('industry-unselected')).toBeVisible();
  await expect(guide.locator('button[aria-pressed="true"]')).toHaveCount(0);
  await expect(guide.locator('.operating-checklist')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await testInfo.attach(`new-airport-store-${width}.png`,{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
 });

 test(`approved airport glance and menu live ${width}`,async({page},testInfo)=>{
  await page.setViewportSize({width,height:900});
  await page.goto('/ko/airport-glance');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  const glance=page.getByTestId('airport-glance-preview');
  await expect(glance).toBeVisible();
  await expect(glance.locator('.glance-header')).toHaveCount(0);
  await expect(page.locator('.airport-insight-shell > .glance-heading')).toContainText('인천공항 한눈에');
  await expect(page.locator('.airport-insight-shell > .glance-heading')).not.toContainText('공개 반영 전');
  const nav=page.locator(width<1000?'.bottom-nav':'.top-nav'),names=['한눈에','공항현황','국가별 흐름','미리 준비','더보기'];
  const paths=['/ko','/ko/airport','/ko/airport-countries','/ko/airport-prepare','/ko/more'];

  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href',new URL('/ko',page.url()).href);
  await expect(nav).toBeVisible();
  await expect(nav.locator('a')).toHaveText(names);
  // Date/terminal selections may add query parameters; the approved destinations
  // must remain exact, rather than letting a partial href match the wrong screen.
  expect(await nav.locator('a').evaluateAll(links=>links.map(link=>new URL((link as HTMLAnchorElement).href).pathname))).toEqual(paths);
  await expect(nav.locator('a').first()).toHaveAttribute('aria-current','page');

  const insightTabs=page.locator('#airport-glance-tabs'),briefingTab=insightTabs.getByRole('tab',{name:'내 근무 브리핑',exact:true});
  await expect(insightTabs.getByRole('tab')).toHaveCount(insightLabels.length);
  for(const [i,label] of insightLabels.entries())await expect(insightTabs.getByRole('tab').nth(i)).toHaveAccessibleName(label);
  await briefingTab.click();
  await expect(page).toHaveURL(url=>url.pathname==='/ko/airport-glance'&&url.searchParams.get('insight')==='briefing');
  await expect(briefingTab).toHaveAttribute('aria-selected','true');
  await expect(briefingTab).toHaveAttribute('aria-controls','airport-insight-briefing');
  const briefingPanel=page.locator('#airport-insight-briefing'),briefing=briefingPanel.getByTestId('shift-briefing');
  await expect(briefingPanel).toBeVisible();
  await expect(briefingPanel).toHaveAttribute('aria-labelledby','airport-insight-tab-briefing');
  await expect(briefing).toHaveAttribute('data-configured','false');
  await expect(briefing.getByTestId('shift-settings')).toBeVisible();
  await expect(briefing.getByRole('combobox',{name:'업종',exact:true})).toHaveValue('');
  await expect(glance).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await testInfo.attach(`approved-shift-briefing-${width}.png`,{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
  // The query is also a direct entry: refreshing must keep the same panel.
  const flightsResponse=page.waitForResponse(response=>{
   const url=new URL(response.url());
   return url.origin===new URL(page.url()).origin && url.pathname==='/api/live/flights' &&
    url.searchParams.has('_day') && url.searchParams.get('date')===url.searchParams.get('_day') && response.ok();
  }).then(response=>response.json() as Promise<FlightsPayload>);
  await page.reload();
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(briefingTab).toHaveAttribute('aria-selected','true');
  await expect(briefing.getByTestId('shift-settings')).toBeVisible();
  await insightTabs.getByRole('tab',{name:'공항한눈에',exact:true}).click();
  await expect(page).toHaveURL(url=>url.pathname==='/ko/airport-glance'&&!url.searchParams.has('insight'));
  await expect(glance).toBeVisible();

  await expect(page.locator('.k-home .k-tabs').getByRole('button',{name:'탑승동',exact:true})).toBeVisible();
  await page.locator('.k-home .k-tabs').getByRole('button',{name:'탑승동',exact:true}).click();
  await expect(page.getByTestId('glance-shared-processing')).toContainText('탑승동도 T1에서 출국수속');
  await expect(page.locator('.kt-destination-detail, .glance-destinations')).toHaveCount(0);
  await page.locator('.k-countries .k-link').click();
  const detail=page.locator('.k-sheet[open] .k-country-more');
  await expect(detail).toBeVisible();
  await expect(detail).toHaveAttribute('href',/building=CONCOURSE/);
  const target=new URL((await detail.getAttribute('href'))!,page.url());
  expect(target.pathname).toBe('/ko/airport-countries');
  expect(target.searchParams.get('building')).toBe('CONCOURSE');
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await expect(glance.locator('.kt-map, .glance-art-frame')).toHaveCount(0);
  await expect(page.locator('.install-app-button')).toHaveCount(0);
  await expect(glance.getByTestId('glance-future-zones')).toBeVisible();
  const growth=glance.getByTestId('glance-future-countries');
  // The compact concourse view hides an empty comparison. Use the same
  // public response and displayed KST minute, with no extra data request.
  const payload=await flightsResponse;
  const day=payload.serviceDateKst!;
  expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(payload.truncated).toBe(false);
  expect(Number.isFinite(Date.parse(payload.retrievedAt??''))).toBe(true);
  const departures=glanceFlights(day,payload.flights,'CONCOURSE').departures;
  expect(departures.length).toBeGreaterThan(0);
  const period=glance.getByTestId('glance-zone-period').locator('b');
  await expect(period).toHaveText(/\d\d:\d\d\s*~/);
  const start=(await period.innerText()).match(/(\d\d:\d\d)\s*~/)![1].replace(/^24:/,'00:');
  // Scheduled times have minute precision. A departure on the minute
  // boundary has already passed once the live clock ticks into the minute.
  const now=Date.parse(day+'T'+start+':00.001+09:00');
  const increase=glanceDestinationIncrease(day,departures,now,1,true);
  expect(increase.status).not.toBe('UNAVAILABLE');
  const expected=increase.status==='READY'?increase.rows.filter(row=>row.country!=='KR'&&row.delta>0).slice(0,3):[];
  await expect(growth).toHaveCount(expected.length?1:0);
  if(expected.length){
   await expect(growth.getByRole('heading')).toHaveText('출발편이 늘어나는 나라');
   const countries=growth.locator('.glance-destination-growth > [data-country]');
   await expect(countries).toHaveCount(expected.length);
   expect(await countries.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-country')))).toEqual(expected.map(row=>row.country));
   expect(await growth.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await testInfo.attach(`approved-release-${width}.png`,{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
  // T2 differs from the new-reader default, so this catches lost airport context.
  await page.locator('.k-home .k-tabs').getByRole('button',{name:'T2',exact:true}).click();
  const businessQuery={place:'airport',terminal:'T2'},moreNav=nav.locator('a').last();
  const moreUrl=new URL((await moreNav.getAttribute('href'))!,page.url());
  expect(moreUrl.pathname).toBe('/ko/more');
  expect(Object.fromEntries(moreUrl.searchParams)).toEqual(businessQuery);
  await moreNav.click();
  await expect(page).toHaveURL(url=>url.pathname==='/ko/more');
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(businessQuery);
  const more=page.locator('.more-section-links');
  await expect(more.locator('a')).toHaveText(['한눈에','공항현황','국가별 흐름','미리 준비','매장','소개']);
  expect(await more.locator('a').evaluateAll(links=>links.map(link=>new URL((link as HTMLAnchorElement).href).pathname)))
    .toEqual(['/ko','/ko/airport','/ko/airport-countries','/ko/airport-prepare','/ko/business','/ko/about']);
  const business=more.getByRole('link').filter({hasText:/^매장$/});
  // Keep exact visible copy and link semantics; CSS chevrons can enter the accessible name.
  await expect(business).toBeVisible();
  await expect(business).toHaveText('매장');
  const businessUrl=new URL((await business.getAttribute('href'))!,page.url());
  expect(businessUrl.pathname).toBe('/ko/business');
  expect(Object.fromEntries(businessUrl.searchParams)).toEqual(businessQuery);
  await business.click();
  await expect(page).toHaveURL(url=>url.pathname==='/ko/business');
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(businessQuery);
  await expect(page.locator('.business-view')).toBeVisible();
  const prep=page.getByTestId('business-prep');
  await expect(prep).toHaveAttribute('data-place','airport');
  await expect(prep.getByTestId('prep-place')).toHaveText('인천공항 T2');
  await expect(prep.getByTestId('prep-industry')).toHaveText('업종 선택 전');
  await page.goBack();await expect(more).toBeVisible();
  await page.goBack();await expect(glance).toBeVisible();
 });
}
