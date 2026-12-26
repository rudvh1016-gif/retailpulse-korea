import { test, expect } from '@playwright/test';
import observations from '../config/duty-free-exchange-observations.json' with {type:'json'};
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};

for (const iphone of [true, false]) test(iphone ? 'iPhone retains the verified exchange rate, calculator and transfer totals' : 'Web clients retain rates and transfer comparisons', async ({page}) => {
  test.setTimeout(110_000);
  const requests: string[] = [], hydration: string[] = [];
  await page.setViewportSize({width: iphone ? 320 : 390, height: 870});
  if (iphone) await page.addInitScript(() => { Object.defineProperty(window, '__KORETAIL_IPHONE__', {value: true}); });
  page.on('pageerror', error => { if (/hydrat|Minified React error #418/i.test(error.message)) hydration.push(error.message); });
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/live/summary') return route.fulfill({json: summary});
    if (path === '/api/live/flights') return route.fulfill({json: flights});
    if (path === '/api/live/airport-months') return route.fulfill({json: months});
    if (/^\/api\/live\/(duty-free-exchange|passenger-reference)/.test(path)) requests.push(path);
    if (path==='/api/live/duty-free-exchange') return route.fulfill({json:{
      mode:'duty-free-exchange',collectionMode:'AUTOMATED',generatedAt:'2026-10-08T03:00:00Z',todayKst:'2026-10-08',
      sources:observations.observations.filter(row=>row.vendor==='shilla').map(observation=>({vendor:'shilla',observation,lastAttemptAt:observation.verifiedAt,lastAttemptStatus:'SUCCESS',errorCode:null,nextAttemptAt:null})),
    }});
    return route.fulfill({status:503,json:{status:'UNAVAILABLE'}});
  });
  await page.clock.setFixedTime(new Date('2026-10-08T03:00:00Z'));
  const day = summary.serviceDateKst;
  await page.goto('/ko?date='+day,{waitUntil:'domcontentloaded'});
  await expect(page.locator('.k-forecast .departure-reading')).toContainText('103,124',{timeout:55_000});
  await expect(page.locator('.k-metrics')).toContainText('출발편');
  await expect(page.locator('.k-metrics button')).toHaveCount(3);
  await expect(page.locator('.airport-duty-free-exchange')).toHaveCount(1);
  await expect(page.locator('.kt-hero-comparison > table thead th')).toHaveCount(3);
  await page.locator('.kt-compare-evidence>summary').click();
  await expect(page.locator('.focus-flight-metric')).toBeVisible();
  await expect(page.locator('.focus-people-metric')).toHaveCount(1);
  await expect(page.locator('.kt-hero-comparison')).toContainText('112,403');
  await expect(page.locator('.k-metrics')).toContainText('9,279');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.locator('#kr-launch').first().click();
  await expect(page.locator('.kr-pop[open] [data-work=store]')).toBeVisible();
  await expect(page.locator('.kr-pop[open] [data-work=brief]')).toHaveCount(1);
  await page.goto('/ko/airport?date='+day,{waitUntil:'domcontentloaded'});
  await expect(page.locator('.airport-current-brief').first()).toContainText('103,124',{timeout:55_000});
  await expect(page.locator('.transfer-forecast')).toHaveCount(1);
  await expect(page.locator('[data-testid=airport-sum-total]')).toHaveCount(1);
  await expect(page.getByTestId('duty-free-rate')).toHaveText('1 USD = 1,343.40원');
  expect(requests).toContain('/api/live/duty-free-exchange');
  expect(hydration).toEqual([]);
});
