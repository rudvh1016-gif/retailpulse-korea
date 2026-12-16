import { test, expect, type Page } from '@playwright/test';
import { SUMMARY_FIXTURE, routeSummary } from './summary-fixture';
import { tofuCharacters } from './font-glyphs';
import { airportSides } from '../lib/airport-sides-summary';
import { dailyFlightProfile } from '../lib/airport-day-profile';
import { terminalDay } from '../lib/airport-day-compare';

// SUMMARY_FIXTURE is Monday 2026-08-31, 14:10 KST (today). Mocked records, not production data.
const DATE = '2026-08-31';
let seq = 0;
const flight = (day: string, gate: string, time: string, airportCode = '도쿄/나리타') => ({
  physicalFlightId: `D${++seq}`, flightNumber: `KE${seq}`, airlineCode: '대한항공', airportCode, direction: 'departure',
  terminal: 'T2', gate, checkinCounter: null, status: 'scheduled', scheduledAt: `${day}T${time}:00+09:00`, retrievedAt: `${day}T00:00:00Z`,
});
const many = (day: string, n: number, gate: string, hour: string, dest?: string) => Array.from({ length: n }, (_, i) => flight(day, gate, `${hour}:${String(i).padStart(2, '0')}`, dest));
const TODAY_ROWS = [...many(DATE, 20, '274', '09'), ...many(DATE, 10, '231', '14'), ...many(DATE, 6, '231', '15', '상하이/푸동')];
const shift = (days: number) => new Date(Date.UTC(2026, 7, 31) - days * 86_400_000).toISOString().slice(0, 10);
const HISTORY = [7, 14, 21, 28].map((back, index) => {
  const day = shift(back);
  const rows = [...many(day, 10 + index, '274', '09'), ...many(day, 10, '231', '14')];
  const profile = dailyFlightProfile(rows, day, true);
  return { T1: terminalDay(profile, 'T1'), T2: terminalDay(profile, 'T2') };
});
// A Tuesday shaped like today: the closest "similar day".
{
  const day = shift(6);
  const profile = dailyFlightProfile([...many(day, 20, '274', '09'), ...many(day, 10, '231', '14'), ...many(day, 6, '231', '15', '상하이/푸동')], day, true);
  HISTORY.push({ T1: terminalDay(profile, 'T1'), T2: terminalDay(profile, 'T2') });
}

async function open(page: Page, { lang = 'ko', width = 390, history = HISTORY as unknown[] | null, truncated = false, selected = false } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((stored) => localStorage.setItem('koretail-business-v1', stored), JSON.stringify({ version: 1, place: 'airport', terminal: 'T2', side: null, hours: null }));
  const summary = { ...SUMMARY_FIXTURE, dayRelation:selected?'PAST':'TODAY', airport: { ...SUMMARY_FIXTURE.airport, sides: airportSides(DATE, 'TODAY', [], TODAY_ROWS, [], false, false) } };
  await page.route('**/api/live/summary*', routeSummary(summary));
  await page.route('**/api/live/usual*', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  const requests: string[] = [];
  await page.route('**/api/live/flights*', (route) => {
    requests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mode: 'live-flights', basis: 'COLLECTED_FLIGHT_RECORDS', flights: TODAY_ROWS, truncated, retrievedAt: '2026-08-31T05:00:00Z' }) });
  });
  await page.route('**/api/live/airport-days*', (route) => {
    requests.push(route.request().url());
    return history ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mode: 'airport-days', date: DATE, rowsRead: history.length, withoutProfile: 0, history }) })
      : route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ mode: 'degraded', history: [] }) });
  });
  await page.goto(`/${lang}/business`);
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated', 'true');
  const section = page.getByTestId('business-prep').getByTestId('day-radar-section');
  await section.scrollIntoViewIfNeeded();
  return { section, requests };
}

test('what is different today: same-weekday range, the fixed rule, and its evidence', async ({ page }) => {
  const { section, requests } = await open(page);
  const radar = section.getByTestId('day-radar');
  await expect(radar).toBeVisible();
  const items = radar.getByTestId('radar-items').locator('li');
  await expect(items.first()).toHaveAttribute('data-kind', 'WEEKDAY_TOTAL');
  await expect(items.first()).toHaveText('T2 출발편 수 · 과거 같은 요일 4일 20편–23편 · 오늘 36편, 13편 많음');
  await expect(items).toHaveCount(3);
  await expect(radar.getByTestId('radar-items')).not.toContainText('고객');
  await radar.locator('details').first().locator('summary').click();
  await expect(radar.getByTestId('radar-days')).toContainText('2026-08-24');
  // One flights read, shared with the map; one history read.
  expect(requests.filter((url) => url.includes('/api/live/flights'))).toHaveLength(1);
  expect(requests.filter((url) => url.includes('/api/live/airport-days'))).toHaveLength(1);
  await section.locator('xpath=ancestor::*[@data-testid="airport-sides"]').getByTestId('departure-map-section').locator('summary').click();
  await expect(page.getByTestId('departure-map')).toBeVisible();
  expect(requests.filter((url) => url.includes('/api/live/flights')), 'the map reuses the same flights read').toHaveLength(1);
});

test('days like today: numbers, not a similarity score, and the table opens', async ({ page }) => {
  const { section } = await open(page);
  const similar = section.getByTestId('similar-days').locator(':scope > li');
  await expect(similar.first()).toHaveAttribute('data-day', '2026-08-25');
  const header=similar.first().locator('.similar-date');
  await expect(header.locator('time[datetime="2026-08-25"]')).toContainText('8월 25일');
  await expect(header.locator('.similar-calendar')).toHaveCSS('width','32px');
  await expect(header.locator('.similar-calendar svg[aria-hidden="true"]')).toBeVisible();
  await expect(header.locator('.similar-calendar')).toHaveText('');
  await expect(similar.first().locator('.kt-fact-heading span')).toHaveText(['항목','그날','오늘','증감']);
  await expect(similar.first().locator('.kt-current')).toHaveText('36편');
  await expect(section.getByTestId('similar-scope')).toContainText('2026-08-03 ~ 2026-08-25');
  await expect(section.getByTestId('similar-scope')).toContainText('같은 요일만 고른 것은 아닙니다');
  await expect(similar.first()).not.toContainText('두드러진 차이 없음');
  await expect(similar.first().locator('.similar-highlights > li')).toHaveCount(5);
  const rows=similar.first().locator('.similar-highlights > li');
  await expect(rows.first().locator(':scope > span').first()).toHaveText('출발편');
  await expect(rows.first().locator('.change-rate')).toContainText('0편');
  await expect(rows.nth(2).locator(':scope > span')).toHaveText(['일본행','83%','83%','0%p']);
  await expect(similar.first().getByTestId('similar-destination-note')).toHaveCount(0);
  await similar.first().getByTestId('similar-open').click();
  await expect(similar.first()).toContainText('그날 기록에서 가장 많은 출발 시간대: 09 ~ 10시 20편');
  await expect(similar.first().getByTestId('similar-table')).toBeVisible();
  await expect(similar.first().getByTestId('similar-destination-note')).toBeVisible();
  await expect(similar.first().getByTestId('similar-hours')).toBeVisible();
});

test('desktop similar calendar stays beside its date and selected-day facts remain explicit',async({page})=>{
  const {section}=await open(page,{width:1440,selected:true});
  const card=section.getByTestId('similar-days').locator(':scope > li').first();
  await expect(card.locator('.kt-fact-heading')).toContainText('선택일');
  await expect(card.locator('.similar-highlights > li').first().locator('span').nth(2)).toHaveText('36편');
  const bounds=await card.evaluate(n=>[n.clientWidth,n.querySelector('ul')!.clientWidth]);
  expect(bounds[1]).toBeGreaterThan(bounds[0]*.78);
  await expect(card.locator('.similar-highlights')).not.toContainText('오늘');
  // Read both rectangles in one animation frame.
  const geometry=await card.evaluate(node=>{
    const icon=node.querySelector('.similar-calendar')!.getBoundingClientRect();
    const date=node.querySelector('.similar-date > strong')!.getBoundingClientRect();
    return {width:icon.width,height:icon.height,gap:date.x-icon.right,offset:Math.abs(icon.y+icon.height/2-date.y-date.height/2)};
  });
  expect(geometry.width).toBe(36);
  expect(geometry.height).toBe(36);
  expect(geometry.offset).toBeLessThanOrEqual(1);
  expect(geometry.gap).toBeGreaterThanOrEqual(7);
  expect(geometry.gap).toBeLessThanOrEqual(9);
  await card.screenshot({path:'test-results/similar-card-desktop.png'});
});

test('no stored history: says so, never "about usual"', async ({ page }) => {
  const { section } = await open(page, { history: [] });
  await expect(section.getByTestId('radar-no-history')).toBeVisible();
  await expect(section.getByTestId('similar-none')).toBeVisible();
  await expect(section.getByTestId('day-radar')).not.toContainText('평소');
});

test('history that cannot be read says it could not compare', async ({ page }) => {
  const { section } = await open(page, { history: null });
  await expect(section.getByTestId('radar-failed')).toBeVisible();
});

test('partial flight data is not described as a day with no departures', async ({ page }) => {
  const { section } = await open(page, { truncated: true });
  await expect(section.getByTestId('radar-incomplete')).toBeVisible();
  await expect(section.getByTestId('radar-no-current')).toHaveCount(0);
});

test('unavailable side data is disclosed without calling it no difference', async ({ page }) => {
  const differentTable = HISTORY.map((entry) => ({ ...entry, T2: { ...entry.T2, sidesVersion: 'older-gate-table' } }));
  const { section } = await open(page, { history: differentTable, width: 320 });
  const first = section.getByTestId('similar-days').locator('li').first();
  await first.getByTestId('similar-open').click();
  await expect(first.getByTestId('similar-missing')).toContainText('자료가 없어 비교에서 제외');
  await expect(first.getByTestId('similar-missing')).toContainText('동편 비중');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

for (const [lang, width] of [['ko', 320], ['ko', 390], ['ko', 430], ['en', 390], ['zh', 390], ['ja', 390]] as const) {
  test(`the comparison fits and has no missing glyph: ${lang} at ${width}px`, async ({ page }) => {
    const { section } = await open(page, { lang, width });
    await expect(section.getByTestId('day-radar')).toBeVisible();
    await section.getByTestId('similar-open').first().click();
    for (const details of await section.locator('details').all()) await details.locator('summary').click();
    expect(await tofuCharacters(section)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await section.screenshot({ path: `test-results/day-radar-${lang}-${width}.png` });
  });
}
