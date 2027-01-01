import {expectCompactMetricGap} from '../e2e/helpers/hero-comparison';
import {test,expect} from '@playwright/test';

test('live hourly departure forecast follows the cursor without a click',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/ko');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 // The initial loading message is not evidence of an unavailable forecast.
 await expect(page.locator('.k-home')).toHaveAttribute('aria-busy','false');
 const chart=page.locator('.k-trend');
 await expect(chart.locator('.departure-bars, .k-note')).toBeVisible();
 if(await chart.locator('.k-note').isVisible()){
  await expect(chart.locator('.k-note')).toHaveText(/\S/);
  test.skip(true,'Hourly data is unavailable. The chart shows its missing-data message.');
 }
 const bars=chart.locator('.departure-bars button'),tip=chart.locator('.departure-count-tip');
 await expect(bars).toHaveCount(24);
 await page.evaluate(()=>document.fonts.ready.then(()=>{}));
 await bars.first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 for(let hour=0;hour<24;hour++){
  const bar=bars.nth(hour);
  const range=String(hour).padStart(2,'0')+':00–'+String(hour+1).padStart(2,'0')+':00';
  await bar.hover({position:{x:2,y:8}});
  const count=(await bar.getAttribute('aria-label'))?.match(/[\d,]+명/)?.[0];
  expect(count).toBeTruthy();
  await expect(tip).toHaveText(range+' '+count);
 }
 await page.mouse.move(0,0);
 await expect(tip).toBeHidden();
});

for(const width of [390,1440])test(`briefing label removal and peer typography live ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:900});await page.goto('/ko');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.locator('.kt-hero-comparison > table')).toBeVisible();
 await page.locator('.kt-compare-evidence>summary').click();
 const report=page.locator('.focus-report[data-brief-cards=approved]');await expect(report).toBeVisible();
 await expect(report.getByText('계산 기준',{exact:true})).toHaveCount(0);
 await expect(report.locator('.focus-people-metric details')).toHaveCount(0);
 await expect(report.locator('.focus-brief-parts')).toBeVisible();
 await expect(report.locator('.focus-report-basis,.focus-calculation-evidence')).toHaveCount(0);
 await expect(report).not.toContainText('숫자 비교 기준');
 if(width===390)await expectCompactMetricGap(report);
 expect(await page.locator('.kt-home-stories').evaluate(node=>node.lastElementChild?.classList.contains('focus-preparation-brief'))).toBe(true);
 const flow=page.locator('.glance-insights[aria-labelledby="airport-staff-briefing-title"]');
 await expect(flow.locator('.airport-staff-briefing')).toHaveCount(0);
 await expect(flow.getByRole('link',{name:/시간대·터미널 자세히/})).toHaveCount(0);
 await expect(flow.getByTestId('glance-key-upcoming')).toBeVisible();
 await expect(page.locator('.k-countries')).toBeVisible();
 await page.screenshot({path:info.outputPath(`briefing-polish-${width}.png`),fullPage:true});
});
