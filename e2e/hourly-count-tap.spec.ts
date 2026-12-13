import {expect, test} from '@playwright/test';
import {routeSummary, SUMMARY_FIXTURE} from './summary-fixture';

const midnight = Date.parse('2026-08-31T00:00:00+09:00');
const at = (hour: number) => new Date(midnight + hour * 3600000).toISOString();
const timeline = Array.from({length:24}, (_, hour) => ({
  targetStartAt: at(hour), targetEndAt: at(hour + 1),
  expectedPassengers: hour === 0 ? 0 : hour === 7 ? 8691 : 1000 + hour,
}));
const data = {...SUMMARY_FIXTURE, airport: {...SUMMARY_FIXTURE.airport, passengerForecastTimeline: timeline}};

test.use({hasTouch:true,viewport:{width:360,height:850}});
test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(new Date(data.generatedAt));
  await page.route('**/api/live/summary*',routeSummary(data));
});

test('each home column shows its own hourly count on touch, including zero and peak',async ({page}) => {
  await page.goto('/ko');
  const bars = page.locator('.departure-bars button');
  const tip = page.locator('.departure-count-tip');
  await expect(bars).toHaveCount(24);
  await bars.first().evaluate(el=>el.scrollIntoView({block:'center'}));
  for (const [i,band] of timeline.entries()) {
    await bars.nth(i).tap();
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(String(i).padStart(2,'0')+':00–'+String(i+1).padStart(2,'0')+':00');
    await expect(tip).toContainText(band.expectedPassengers.toLocaleString('ko-KR')+'명');
    const box = await tip.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  }
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('airport hourly count remains visible after the finger lifts and changes with the next tap',async ({page}) => {
  await page.goto('/ko/airport');
  const figure = page.locator('.airport-hero .airport-flow');
  const bars = figure.locator('.airport-flow-band');
  const tip = figure.locator('.airport-flow-tip');
  await expect(bars).toHaveCount(24);
  await figure.evaluate(el=>el.scrollIntoView({block:'center'}));
  for (const i of [0,7,15,23]) {
    await bars.nth(i).tap();
    await expect(tip.locator('.strong')).toHaveText(timeline[i].expectedPassengers.toLocaleString('ko-KR')+'명');
  }
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});
