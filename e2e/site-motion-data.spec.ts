import {expect,test,type Page} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};

async function fixtures(page:Page) {
  await page.route('**/api/live/summary*',route=>route.fulfill({json:summary}));
  await page.route('**/api/live/flights*',route=>route.fulfill({json:flights}));
  await page.route('**/api/live/airport-months*',route=>route.fulfill({json:months}));
}

for (const width of [390,1280]) {
  test(`home keeps labels and controls still while the bars and illustration enter at ${width}`,async({page})=>{
    await fixtures(page);
    await page.setViewportSize({width,height:844});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto('/ko?date=2026-10-19');
    const bars=page.locator('.departure-bars button');
    await expect(bars).toHaveCount(24);
    const hour=bars.nth(7);
    const label=await hour.getAttribute('aria-label');
    expect(label).toBeTruthy();
    await expect(hour).toHaveCSS('animation-name','none');
    await expect(hour.locator('i')).toHaveCSS('animation-name','chart-fill-vertical');
    await expect(page.locator('.k-mascot')).toHaveCSS('animation-name','kt-art-in');
    await hour.focus();
    await hour.press('ArrowRight');
    await expect(bars.nth(8)).toBeFocused();
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(page.locator('.k-mascot')).toHaveCSS('animation-name','none');
    await expect(hour.locator('i')).toHaveCSS('animation-name','none');
    await expect(hour).toHaveAttribute('aria-label',label!);
    await expect.poll(()=>hour.locator('i').evaluate(el=>el.getAnimations().length)).toBe(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
}

for (const lang of ['ko','en','zh']) {
  test(`country tabs load passenger sources only on demand and retain the panel (${lang})`,async({page})=>{
    const requests:string[]=[];
    await fixtures(page);
    await page.route(/\/api\/(airport\/calendar|live\/airport-passenger-stats)\b/,route=>{
      requests.push(new URL(route.request().url()).pathname);
      return route.fulfill({status:503,json:{status:'UNAVAILABLE'}});
    });
    await page.goto('/'+lang+'/airport-countries?date=2026-10-19');
    await expect(page.getByTestId('map-zone-countries')).toBeVisible();
    expect(requests).toEqual([]);
    const panel=page.locator('#country-flow-passengers');
    const passengerTab=page.locator('#country-flow-tab-passengers');
    await passengerTab.click();
    await expect(panel).toBeVisible();
    await expect.poll(()=>Array.from(new Set(requests)).sort()).toEqual(['/api/airport/calendar','/api/live/airport-passenger-stats']);
    const content=panel.locator('.airport-focus-shell');
    await content.evaluate(el=>el.setAttribute('data-retained','yes'));
    await page.locator('#country-flow-tab-zones').click();
    await expect(panel).toBeHidden();
    await passengerTab.click();
    await expect(content).toHaveAttribute('data-retained','yes');
  });
}

test('preparation has its own calendar without country-statistics reads',async({page})=>{
  const stats:string[]=[];
  await fixtures(page);
  page.on('request',request=>{if(request.url().includes('/api/live/airport-passenger-stats')) stats.push(request.url());});
  await page.route('**/api/live/summary*',route=>route.fulfill({json:{...summary,todayKst:summary.serviceDateKst}}));
  await page.goto('/ko/airport-prepare');
  const calendar=page.locator('.preparation-month-grid');
  await expect(calendar).toBeVisible();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expect(calendar.locator('tbody')).toHaveCSS('animation-name','kt-surface-in');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(calendar.locator('tbody')).toHaveCSS('animation-name','none');
  expect(stats).toEqual([]);
});
