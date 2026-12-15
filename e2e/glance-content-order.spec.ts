import {test,expect} from '@playwright/test';
import {SUMMARY_FIXTURE,routeSummary} from './summary-fixture';

for(const lang of ['ko','en','zh','ja'])for(const width of [320,1440])test(`${lang} wait panel appears once, never after the final overview section at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{}}));
 await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${lang}?terminal=T2`,{waitUntil:'domcontentloaded'});
 const top=page.locator('.glance-stage .k-home .k-waits');
 await expect(top).toHaveCount(1);
 await expect(top.locator('.k-heading')).toBeVisible();
 await expect(top.locator('.k-link')).toHaveAttribute('href',/airport\?terminal=T2&date=.*#airport-checkpoints-title$/);
 await expect(top.locator('details.kt-diagrams')).toHaveCount(1);
 await expect(top.locator('details.kt-diagrams')).not.toHaveAttribute('open','');
 await expect(page.locator('.home-checkpoint-waits,#home-checkpoint-waits-title,.kt-compact,.kt-terminal,.kt-wait-list')).toHaveCount(0);
 await expect(page.locator('.glance-preview > .glance-future + footer')).toHaveCount(1);
 await expect(page.getByRole('heading',{name:'현재 출국장',exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
