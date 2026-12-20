import { expect, test } from '@playwright/test';
import { SUMMARY_FIXTURE } from './summary-fixture';

test('a full-day airport close leads with terminal movement and loads passengers only on open', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
  const dates = ['2026-08-30', '2026-08-29', '2026-08-23'];
  const airport = (total: number) => ({
    total,
    east: total - 5,
    west: 6,
    countries: { US: 5, JP: total - 5, CN: 0, VN: 0, TW: 0, TH: 0, HK: 0, SG: 0, AU: 0, CA: 0, PH: 0, MY: 0 },
  });
  const days = dates.map((day, i) => ({
    day,
    flights: { T1: airport([18, 21, 18][i]), T2: airport([25, 19, 22][i]) },
  }));
  let hourReads = 0;
  await page.route('**/api/**', (route) => route.fulfill({ json: { status: 'UNAVAILABLE', data: null } }));
  await page.route('**/api/live/summary*', (route) => route.fulfill({ json: SUMMARY_FIXTURE }));
  await page.route('**/api/live/airport-close*', (route) => {
    if (new URL(route.request().url()).searchParams.get('view') === 'hours') {
      hourReads++;
      const hours = dates.map(() => ({ T1: [1, 2, 3, 4, 5, 6], T2: [6, 5, 4, 3, 2, 1] }));
      return route.fulfill({ json: { day: dates[0], days: hours } });
    }
    return route.fulfill({ json: { day: dates[0], waiting: false, days } });
  });
  await page.goto('/ko?terminal=T2&date=2026-08-31');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated', 'true');
  await page.locator('.k-home .k-tabs').getByRole('button', { name: 'T2', exact: true }).click();
  const notice = page.locator('.k-home .ac-notice');
  await expect(notice).toContainText('전일 대비 출발편 6편 증가');
  await expect(notice).toContainText('동편과 중앙 6편 증가');
  await expect(notice).not.toContainText('일본행');
  await expect(notice.locator('.ac-meta')).toContainText('총 25편');
  await expect(notice).not.toContainText('03시부터 조회');
  expect(hourReads).toBe(0);
  await notice.click();
  const dialog = page.locator('dialog.ac-dialog');
  await expect(dialog).toBeVisible();
  const poses = [/^0(?:%|px) 50%$/, '50% 50%', '100% 50%'];
  const mascots = dialog.locator('.ac-topic .ac-art');
  await expect(mascots).toHaveCount(3);
  for (const [i, pose] of poses.entries()) {
    await expect(mascots.nth(i)).toHaveCSS('background-position', pose);
  }
  await page.evaluate(async () => {
    const img = new Image();
    img.src = '/visuals/kori/close-poses.webp';
    await img.decode();
  });
  await expect(dialog.getByText('하루 합계', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '전체', exact: true }).click();
  await expect(dialog.locator('.ac-total')).toContainText('43편');
  for (const mode of ['증감률', '날짜별 수치', '증감 수']) {
    await dialog.getByRole('button', { name: mode, exact: true }).click();
    const changes = dialog.locator('.ac-compare [data-tone], .ac-table [data-tone]');
    for (const [tone,color] of Object.entries({up:'rgb(7, 87, 199)',down:'rgb(189, 36, 59)',flat:'rgb(89, 99, 110)'})) {
      const colors = await changes.evaluateAll((nodes,key) => nodes.filter(n=>n.getAttribute('data-tone')===key).map(n=>getComputedStyle(n).color),tone);
      if (mode !== '날짜별 수치') expect(colors.length).toBeGreaterThan(0);
      expect(colors.every(value=>value===color)).toBe(true);
    }
  }
  await dialog.getByRole('button', { name: '보고 문구 보기' }).click();
  await expect(dialog.locator('.ac-report p').first()).toHaveText('8월 30일(일) 인천공항 전체 출발편 동향 보고');
  await expect(dialog.locator('.ac-report')).toContainText('42명');
  const reportBody = dialog.locator('.ac-report p').nth(1);
  await expect(reportBody).toHaveCSS('font-size', '14px');
  await expect(reportBody).toHaveCSS('font-family', /KORETAIL Report/);
  await expect(reportBody.locator('[data-tone]').first()).toHaveCSS('font-family', /KORETAIL Report/);
  await expect(dialog.locator('.ac-primary')).not.toHaveCSS('font-family', /KORETAIL Report/);
  expect(await page.evaluate(async () =>
    (await document.fonts.load('14px "KORETAIL Report"', '전일 대비 7편 증가')).length,
  )).toBeGreaterThan(0);
  const dividers = dialog.locator('.ac-report .ac-scene[aria-hidden="true"]');
  await expect(dividers).toHaveCount(3);
  for (const [index, topic] of ['routes', 'gates', 'passengers'].entries()) {
    const divider = dividers.nth(index);
    await divider.scrollIntoViewIfNeeded();
    await expect(divider).toHaveCSS('float', 'none');
    await expect(divider).toHaveAttribute('data-reveal', 'shown');
    await expect(divider.locator('.ac-art')).toHaveAttribute('data-art', topic);
    await expect(divider.locator('.ac-art')).toHaveCSS('transform', 'none');
    await expect(divider.locator('.ac-art')).toHaveCSS('opacity', '1');
    await expect(divider.locator('svg')).toHaveCount(0);
    await expect(divider.locator('.ac-art')).toHaveCSS('background-image', /kori\/close-poses\.webp/);
    await expect(divider.locator('.ac-art')).toHaveCSS('background-position', poses[index]);
    expect(await divider.evaluate((el) => {
      const paragraph = el.parentElement!.getBoundingClientRect();
      const image = el.querySelector('.ac-art')!.getBoundingClientRect();
      const text = el.nextElementSibling!.getBoundingClientRect();
      return image.right <= paragraph.right && image.left >= text.right && image.top < text.bottom;
    })).toBe(true);
  }
  await expect(dialog.locator('.ac-lead strong')).toHaveText(['43편', '42명']);
  expect(await reportBody.evaluate(p => [...p.querySelectorAll('[data-tone]')].every(n => getComputedStyle(n).color === getComputedStyle(p).color))).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await dialog.getByRole('button', { name: 'T2', exact: true }).click();
  await expect(dividers).toHaveCount(3);
  await expect(dividers.first().locator('.ac-art')).toHaveCSS('animation-name', 'none');
  await expect(dividers.first()).toHaveCSS('opacity', '1');
  expect(hourReads).toBe(1);
});
