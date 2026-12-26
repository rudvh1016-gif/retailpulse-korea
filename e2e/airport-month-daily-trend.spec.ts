import { test, expect } from '@playwright/test';
import { routeSummary, SUMMARY_FIXTURE } from './summary-fixture';
import type { MonthToDate } from '../lib/airport-mtd';

const values = [100_000, 104_000, 98_000, 101_000, 103_000];
const dates = values.map((_, index) => `2026-09-0${index + 1}`);

function fiveDays(missing = false) {
  const summary = structuredClone(SUMMARY_FIXTURE);
  for (const scope of ['all', 'T1', 'T2'] as const) {
    const month = summary.airport.monthToDate[scope] as unknown as MonthToDate;
    const current = month.current;
    const share = scope === 'all' ? 1 : 0.5;
    current.days = dates.map((date, index) => ({ date, total: missing && index === 2 ? null : values[index] * share }));
    current.start = dates[0];
    current.end = dates.at(-1)!;
    current.expectedDays = values.length;
    current.completeDays = missing ? values.length - 1 : values.length;
    current.missingDates = missing ? [dates[2]] : [];
    current.status = missing ? 'PARTIAL' : 'COMPLETE';
    current.total = missing ? null : values.reduce((sum, value) => sum + value * share, 0);
    const previous = month.previous!;
    previous.start = '2026-08-01';
    previous.end = '2026-08-05';
    previous.expectedDays = values.length;
    previous.completeDays = values.length;
    previous.total = 480_000 * share;
    month.change = missing ? null : {
      baselineAt: '2026-08-01 ~ 2026-08-05',
      minPercent: (506_000 - 480_000) / 480_000 * 100,
      maxPercent: (506_000 - 480_000) / 480_000 * 100,
    };
  }
  return summary;
}

for (const width of [320, 390, 430]) {
  test(`five daily values and dates read together at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/live/summary**', routeSummary(fiveDays()));
    await page.goto('/ko/airport');
    const month = page.getByTestId('airport-mtd');
    const heading = month.locator('xpath=preceding-sibling::h3[1]');
    await expect(heading).toHaveText('월별 출국장 예상 승객');
    await expect(month).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    expect((await heading.boundingBox())!.y + (await heading.boundingBox())!.height).toBeLessThanOrEqual((await month.boundingBox())!.y);
    const chart = month.locator('.airport-month-chart');
    const comparison = month.locator('.airport-month-compare-wide');
    await expect(comparison).toBeVisible();
    await expect(month.locator('.airport-month-compare-model')).not.toBeVisible();
    await expect(comparison.locator('b')).toHaveText(['480,000명', '506,000명']);
    const fills = comparison.locator('.airport-month-compare-track span');
    await expect(fills).toHaveCount(2);
    const lengths = await fills.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
    expect(lengths[0] / lengths[1]).toBeCloseTo(480_000 / 506_000, 3);
    expect((await comparison.boundingBox())!.width).toBeGreaterThanOrEqual((await month.boundingBox())!.width * .9);
    await expect(chart).toHaveAttribute('data-short-series', 'true');
    await expect(chart.locator('.airport-month-value-labels span')).toHaveText(['100,000', '104,000', '98,000', '101,000', '103,000']);
    await expect(chart.locator('.airport-month-ticks span')).toHaveText(['9/1', '9/2', '9/3', '9/4', '9/5']);
    await expect(chart.locator('.airport-month-baseline')).toHaveCount(1);
    await expect(chart.locator('.airport-month-bar')).toHaveCount(5);
    await expect(chart.locator('polyline, .airport-month-run')).toHaveCount(0);
    expect(await month.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await month.screenshot({ path: `test-results/month-daily-trend-${width}.png` });
    if (width === 390) await month.locator('..').screenshot({ path: 'test-results/month-heading-390.png' });
    const buttons = chart.locator('.airport-month-picks button');
    await buttons.first().focus();
    await page.keyboard.press('Enter');
    await expect(buttons.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(chart.locator('.airport-month-readout')).toContainText('100,000');
    if (width === 390) await month.screenshot({ path: 'test-results/month-daily-trend-390-focus.png' });
  });
}

test('a missing day is a gap rather than a zero and stops the running total', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.route('**/api/live/summary**', routeSummary(fiveDays(true)));
  await page.goto('/ko/airport');
  const chart = page.getByTestId('airport-mtd').locator('.airport-month-chart');
  await expect(chart.locator('.airport-month-bar')).toHaveCount(4);
  await expect(chart.locator('.airport-month-value-labels span[data-date="2026-09-03"]')).toHaveText('—');
  const missing = chart.locator('.airport-month-picks button').nth(2);
  await missing.focus();
  await page.keyboard.press('Enter');
  await expect(missing).toHaveAttribute('aria-pressed', 'true');
  await expect(chart.locator('.airport-month-readout')).not.toContainText('0명');
});

for (const width of [821, 1280, 1600]) {
  test(`desktop monthly comparison uses the card width with consistent totals at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.route('**/api/live/summary**',routeSummary(fiveDays()));
    await page.goto('/ko/airport');
    const month=page.getByTestId('airport-mtd');
    const comparison=month.locator('.airport-month-compare-wide');
    await expect(comparison).toBeVisible();
    await expect(month.locator('.airport-month-compare-model')).not.toBeVisible();
    await expect(comparison.locator('b')).toHaveText(['480,000명','506,000명']);
    await expect(month.locator('.airport-mtd-total')).toHaveText('506,000명');
    const geometry=await month.evaluate(element=>{
      const bounds=(selector:string)=>element.querySelector(selector)!.getBoundingClientRect();
      const head=bounds('.airport-mtd-head'),total=bounds('.airport-mtd-total'),bars=bounds('.airport-month-compare-wide'),chart=bounds('.airport-month-chart');
      return {headX:head.x,totalX:total.x,barsX:bars.x,barsWidth:bars.width,width:element.clientWidth,chartTop:chart.top,barsBottom:bars.bottom,overflow:element.scrollWidth>element.clientWidth+1};
    });
    expect(geometry.totalX).toBe(geometry.headX);
    expect(geometry.barsX).toBeGreaterThan(geometry.totalX);
    expect(geometry.barsWidth).toBeGreaterThan(geometry.width*.45);
    expect(geometry.chartTop).toBeGreaterThanOrEqual(geometry.barsBottom);
    expect(geometry.overflow).toBe(false);
    await expect(comparison.locator('b').first()).toHaveCSS('font-size','16px');
    const bars=comparison.locator('.airport-month-compare-track span');
    const ratios=await bars.evaluateAll(elements=>elements.map(element=>parseFloat((element as HTMLElement).style.width)));
    expect(ratios[0]/ratios[1]).toBeCloseTo(480_000/506_000,5);
    await month.screenshot({path:`test-results/month-desktop-${width}.png`,style:'header, .bottom-nav, .airport-context-nav {visibility:hidden !important;}'});
  });
}

test('a longer month keeps every bar and uses the selected readout instead of crowded labels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.route('**/api/live/summary**', routeSummary(SUMMARY_FIXTURE));
  await page.goto('/ko/airport');
  const chart = page.getByTestId('airport-mtd').locator('.airport-month-chart');
  await expect(chart).toHaveAttribute('data-short-series', 'false');
  await expect(chart.locator('.airport-month-bar')).toHaveCount(13);
  await expect(chart.locator('.airport-month-value-labels')).toHaveCount(0);
  await expect(chart.locator('.airport-month-readout')).toContainText('3,600');
});

for (const count of [22, 31]) {
  for (const width of [320, 390, 430, 1024, 1280, 1920]) {
    test(`${count} daily bars keep compact horizontal gaps at ${width}px`, async ({ page }) => {
      const summary = structuredClone(SUMMARY_FIXTURE);
      for (const scope of ['all', 'T1', 'T2'] as const) {
        const month = summary.airport.monthToDate[scope] as unknown as MonthToDate;
        const days = Array.from({ length: count }, (_, index) => ({ date: `2026-10-${String(index + 1).padStart(2, '0')}`, total: 40_000 + index * 100 }));
        month.current = { ...month.current, days, start: days[0].date, end: days.at(-1)!.date, expectedDays: count, completeDays: count, missingDates: [], status: 'COMPLETE', total: days.reduce((sum, day) => sum + day.total, 0) };
      }
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.route('**/api/live/summary**', routeSummary(summary));
      await page.goto('/ko/airport');
      const chart = page.getByTestId('airport-mtd').locator('.airport-month-chart');
      const bars = chart.locator('.airport-month-bar');
      const buttons = chart.locator('.airport-month-picks button');
      await expect(bars).toHaveCount(count);
      await expect(buttons).toHaveCount(count);
      const plot = (await chart.locator('.airport-month-plot').boundingBox())!;
      const ticks = (await chart.locator('.airport-month-ticks').boundingBox())!;
      const figure = (await chart.boundingBox())!;
      const pitch = 44;
      const touchSizes = await buttons.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
      expect(Math.min(...touchSizes)).toBeGreaterThanOrEqual(pitch - .1);
      expect(plot.width).toBeCloseTo(Math.max(figure.width, count * pitch), 0);
      expect((await chart.locator('.airport-month-scroll').boundingBox())!.width).toBeCloseTo(figure.width,0);
      expect(ticks.width).toBeCloseTo(plot.width, 0);
      const first = (await bars.first().boundingBox())!;
      const second = (await bars.nth(1).boundingBox())!;
      expect(second.x - first.x).toBeGreaterThanOrEqual(pitch-.1);
      expect(first.width).toBeCloseTo((second.x - first.x) * .36, 1);
      expect(first.width).toBeGreaterThan(5.5);
      expect(first.width).toBeLessThan(second.x-first.x);
      await expect(bars.first()).toHaveAttribute('data-value','40000');
      await buttons.nth(1).hover();
      await expect(chart.locator('.month-chart-tip')).toContainText('40,100');
      await expect(bars.nth(1)).toHaveCSS('fill','rgb(7, 76, 201)');
      await expect(chart.locator('.airport-month-readout')).toContainText('40,100');
      const targets = await buttons.evaluateAll(elements => elements.map(element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right }; }));
      for (let index = 1; index < targets.length; index++) expect(targets[index].left).toBeGreaterThanOrEqual(targets[index - 1].right - .1);
      await buttons.first().click();
      await expect(buttons.first()).toHaveAttribute('aria-pressed', 'true');
      await expect(chart.locator('.airport-month-readout')).toContainText('40,000');
      await buttons.last().focus();
      await expect(buttons.last()).toBeFocused();
      await page.keyboard.press('Enter');
      // Focusing a distant day scrolls the rail under a stationary mouse.
      // This is pointer entry, not a deliberate pointer move or selection.
      if (width === 430) {
        await buttons.nth(count - 2).dispatchEvent('pointerover', {pointerType:'mouse'});
        await expect(buttons.last()).toBeFocused();
      }
      await expect(buttons.last()).toHaveAttribute('aria-pressed', 'true');
      await expect(chart.locator('.airport-month-readout')).toContainText((40_000 + (count - 1) * 100).toLocaleString('ko-KR'));
      const labels = await chart.locator('.airport-month-ticks span').evaluateAll(elements => elements.map(element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right }; }));
      for (let index = 1; index < labels.length; index++) expect(labels[index].left).toBeGreaterThan(labels[index - 1].right);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await chart.screenshot({ path: `test-results/daily-bar-spacing-${count}-${width}.png` });
    });
  }
}

test('the Korean phone chart opens on the KST date even with a later forecast', async ({page})=>{
  const summary = fiveDays();
  Object.assign(summary,{todayKst:'2026-09-04',serviceDateKst:'2026-09-04',generatedAt:'2026-09-04T10:00:00+09:00'});
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(new Date(summary.generatedAt));
  await page.route('**/api/live/summary**',routeSummary(summary));
  await page.goto('/ko/airport');
  const chart=page.getByTestId('airport-mtd').locator('.airport-month-chart');
  const today=chart.locator('button[aria-current="date"]');
  await expect(today).toHaveAttribute('aria-pressed','true');
  await expect(today).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(chart.locator('.month-chart-tip')).toContainText('오늘 9/4 101,000명');
  await expect(chart.locator('.airport-month-readout small')).toContainText('403,000명');
  expect((await chart.boundingBox())!.height).toBeLessThan(250);
  await chart.locator('.airport-month-picks button').first().click();
  await expect(chart.locator('.month-chart-tip')).toContainText('9/1 100,000명');
  await expect(today).toHaveAttribute('aria-pressed','false');
});
