import {expect, type Locator, type Page} from '@playwright/test';

export async function expectCompactMetricGap(report:Locator){
  // Read both positions in the same frame while live data arrives.
  const people=report.locator('.focus-people-metric'),label=report.locator('.focus-flight-metric>.focus-metric-label');
  await expect(people).toBeVisible();
  await expect(label).toBeVisible();
  const gap=await report.evaluate(root=>{
   const people=root.querySelector('.focus-people-metric')!.getBoundingClientRect();
   const label=root.querySelector('.focus-flight-metric>.focus-metric-label')!.getBoundingClientRect();
   return label.top-people.bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(32);
}

export async function verifyHomeComparison(page:Page){
 const hero=page.locator('.k-hero'),table=hero.locator('.kt-hero-comparison > table');
 await expect(table).toBeVisible();
 await expect(table.locator('thead')).toContainText('환승 포함 112,403명');
 await expect(hero.locator('.departure-reading')).toContainText('103,124');
 await expect(table.locator('tbody th')).toHaveText(['지난주 같은 요일',/전월 (수집일 |일)평균/]);
 await expect(table.locator('tbody td')).toHaveCount(4);
 await expect(page.locator('#airport-insight-overview .focus-report-lines')).toHaveCount(0);
 const details=hero.locator('.kt-compare-evidence'),button=details.locator(':scope > summary');
 await expect(details).not.toHaveAttribute('open','');
 await button.focus();await page.keyboard.press('Enter');
 await expect(details.locator('.focus-passenger-parts')).toContainText('103,124명 + 환승 9,279명');
 await expect(details.locator('.focus-flight-metric')).toBeVisible();
 await expect(details.locator('.focus-week-comparison')).toHaveCount(2);
 expect(await details.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
 await button.focus();await page.keyboard.press('Space');await expect(details).not.toHaveAttribute('open','');
 expect(await table.locator('th,td').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1))).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
}
