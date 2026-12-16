import { showDateChoices } from '../e2e/date-selection';
import { expectAirportOnly } from '../e2e/airport-only-fixture';
import { test, expect } from '@playwright/test';
import {expectHeadline,expectSelectedForecast} from './passenger-closure-assertions';
import { PREFERENCE_KEY } from '../lib/personal-briefing';
import { passengerCopy } from '../lib/passenger-copy';
/**
 * 2026-09-14: the arithmetic sum LEADS the brief when it can be formed.
 *
 * The departure hall's own figure is one of the sum's two operands and now
 * lives inside the drawn formula. That is the whole point of the change, so
 * this checks the new arrangement rather than the old one: headline = sum,
 * operands = formula. When no transfer forecast exists the sum cannot be
 * formed and the hall figure leads again, labelled as itself.
 */
for(const width of [390,1280]) test(`production Seoul and airport truth closure ${width}px`, async({page})=>{
  test.setTimeout(180000);
  await page.setViewportSize({width,height:900});
  await page.addInitScript(key=>localStorage.setItem(key,JSON.stringify({version:1,role:'manager',location:'myeongdong',selectedLocations:['myeongdong','hongdae','seongsu','itaewon','airport'],terminal:'all',selectedTerminals:['all'],interests:['passengers','weather','events','crowding'],day:'today',selectedDays:['today','tomorrow','yesterday'],analytics:false})),PREFERENCE_KEY);
  await page.goto('/ko');
  await expect(page.getByTestId('airport-glance-preview')).toBeVisible();

  await expect(page.getByTestId('personal-briefing')).toHaveCount(0);
  for(const area of ['myeongdong','hongdae','seongsu','itaewon']){
    await page.goto('/ko/'+area);
    await expectAirportOnly(page,'ko');
    await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:`production-visual-results/closure-${area}-${width}.png`,fullPage:false});
  }
  await page.goto('/ko/airport');
  await expectHeadline(page.locator('.airport-current-brief'));
  await page.screenshot({path:`production-visual-results/closure-airport-home-${width}.png`,fullPage:false});
  await page.goto('/ko/airport');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  for(const terminal of ['T1','T2']) {
    await page.locator('#airport-data-flow').getByRole('tab',{name:terminal,exact:true}).click();
    await expect(page.locator('#airport-data-flow').getByRole('tab',{name:terminal,exact:true})).toHaveAttribute('aria-selected','true');
    await expectHeadline(page.locator('.airport-current-brief'));
    await page.screenshot({path:`production-visual-results/closure-${terminal}-${width}.png`,fullPage:false});
  }
  const selectedResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/live/summary' && Boolean(url.searchParams.get('date')) && response.ok();
  });
  await showDateChoices(page);
  await page.locator('.airport-date-reserved .date-nav-shortcuts button').last().click();
  const selected = await (await selectedResponse).json();
  await expectSelectedForecast(page.locator('.airport-current-brief'),selected);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.locator('.airport-current-brief')).not.toContainText('전체 공식 예상 출국객');
  await page.screenshot({path:`production-visual-results/closure-tomorrow-${width}.png`,fullPage:false});
  for(const path of ['/ko/more','/ko/about']) {
    await page.goto(path);
    const definitions = page.locator('.usage-key');
    const hall = definitions.locator('div').filter({hasText:'출국장 예상 승객'});
    const combined = definitions.locator('div').filter({hasText:'환승 포함'});
    await expect(hall.getByText('환승객을 제외한 예상 인원입니다. 출국장 예고에는 내·외국인 구분이 없습니다.')).toBeVisible();
    await expect(combined.getByText('출국장 예고와 별도 환승 예고의 단순 합계입니다.')).toBeVisible();
    await expect(combined.getByText(passengerCopy.noSum.ko)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('공항 승객에는 내국인과 환승객 등이 포함');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});
