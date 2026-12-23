import {test,expect} from '@playwright/test';
import {routeSummary,SUMMARY_FIXTURE} from './summary-fixture';
const labels={ko:['한눈에','공항현황','국가별 흐름','미리 준비','더보기'],en:['Airport glance','Airport','Country trends','Prepare ahead','More'],zh:['机场一览','机场','国家趋势','提前准备','更多'],ja:['空港一覧','空港','国別の動向','事前準備','その他']} as const;
for(const [lang,width] of [['ko',360],['ko',390],['ko',430],['ko',1440],['en',390],['zh',390],['ja',390]] as const)test(`approved release navigation ${lang} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:'reduce'});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 await page.route('**/api/live/flights*',r=>r.fulfill({json:{status:'OK',flights:[],serviceDate:'2026-10-12',truncated:false,retrievedAt:'2026-10-12T00:00:00Z'}}));
 await page.route('**/api/live/airport-months*',r=>r.fulfill({json:{status:'UNAVAILABLE',data:null}}));
 await page.goto(`/${lang}/airport-glance`);await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');await expect(page.getByTestId('airport-glance-preview')).toBeVisible();await expect(page.locator('main')).toHaveCount(1);await expect(page.locator('.glance-header')).toHaveCount(0);
 const nav=page.locator(width<1000?'.bottom-nav':'.top-nav');await expect(nav).toBeVisible();const expected=[...labels[lang]] as string[];await expect(nav.locator('a')).toHaveCount(expected.length);for(let i=0;i<expected.length;i++){if(width<1000)await expect(nav.locator('a').nth(i)).toHaveAttribute('aria-label',expected[i]);else await expect(nav.locator('a').nth(i)).toHaveText(expected[i]);}
 await expect(nav.locator('a').first()).toHaveAttribute('aria-current','page');await expect(page.locator('.glance-heading')).not.toContainText('공개 반영 전');
 if(lang==='ko'){await page.locator('.k-home .k-tabs').getByRole('button',{name:'탑승동',exact:true}).click();await expect(page.locator('.glance-detail-link').first()).toHaveAttribute('href',/building=CONCOURSE/);}
 await nav.locator('a').last().click();await expect(page).toHaveURL(new RegExp(`/${lang}/more`));await expect(page.locator(`.more-section-links a[href^="/${lang}/business"]`)).toBeVisible();await page.goBack();await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);expect(errors).toEqual([]);
});

for(const width of [320,390,1440])test(`airport glance keeps shared date URL and history ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));await page.goto('/ko/airport-glance?date=2026-10-01');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const day=page.locator('.k-date');
 await expect(day).toHaveAttribute('data-day','2026-10-01');
 await day.click();const picker=page.locator('dialog[open] input[type=date]');
 await expect(picker).toHaveValue('2026-10-01');
 const layout=await picker.evaluate(input=>{
   const sheet=input.closest('dialog')!;
   const field=input.getBoundingClientRect();
   const row=sheet.querySelector('.k-option')!.getBoundingClientRect();
   return {offset:Math.max(Math.abs(field.left-row.left),Math.abs(field.right-row.right)),overflow:sheet.scrollWidth-sheet.clientWidth};
 });
 expect(layout.offset).toBeLessThanOrEqual(1);
 expect(layout.overflow).toBe(0);
 await picker.fill('2026-10-02');await expect(page).toHaveURL(/date=2026-10-02/);
 await expect(day).toHaveAttribute('data-day','2026-10-02');
 await page.goBack();await expect(day).toHaveAttribute('data-day','2026-10-01');
 await page.goForward();await expect(day).toHaveAttribute('data-day','2026-10-02');
 const nav=page.locator(width<1000?'.bottom-nav':'.top-nav');await nav.locator(`a[href="/ko/airport?date=2026-10-02"]`).click();await expect(page).toHaveURL(/airport\?date=2026-10-02/);await nav.locator(`a[href="/ko?date=2026-10-02"]`).click();await expect(day).toHaveAttribute('data-day','2026-10-02');
 const input=page.locator('.glance-controls input[type=date]');
 await page.getByLabel('Language',{exact:true}).selectOption('en');await expect(input).toHaveValue('2026-10-02');await expect(page).toHaveURL(/en\?date=2026-10-02/);
 await nav.locator('a').last().click();await page.locator('.more-section-links a[href^="/en/business"]').click();await expect(page).toHaveURL(/en\/business\?date=2026-10-02/);await nav.locator(`a[href="/en?date=2026-10-02"]`).click();await expect(input).toHaveValue('2026-10-02');
 await page.locator('.glance-controls').getByRole('button',{name:'Today',exact:true}).click();await expect(page).not.toHaveURL(/date=/);await expect(input).toHaveValue(SUMMARY_FIXTURE.serviceDateKst);
});

for(const lang of ['ko','en','zh','ja'])test(`retired area normalizes before More and airport business ${lang}`,async({page})=>{
 await page.setViewportSize({width:390,height:900});await page.route('**/api/live/summary*',routeSummary(SUMMARY_FIXTURE));
 await page.goto(`/${lang}/hongdae?date=2026-10-01`);
 await expect(page).toHaveURL(new RegExp(`/${lang}\\?date=2026-10-01$`));
 await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
 const nav=page.locator('.bottom-nav');await nav.locator('a').last().click();
 await expect(page.locator('.more-section-links a[href*="hongdae"]')).toHaveCount(0);
 await page.locator(`.more-section-links a[href^="/${lang}/business"]`).click();
 await expect(page.getByTestId('business-prep')).toHaveAttribute('data-place','airport');
 await expect(page.locator('.business-view .area-tabs button')).toHaveCount(1);
 await expect(page.locator('.business-view .area-tabs button')).toHaveText({ko:'인천공항',en:'Incheon Airport',zh:'仁川机场',ja:'仁川空港'}[lang]!);
 await page.goBack();await expect(page).toHaveURL(new RegExp(`/${lang}/more`));
 await page.goBack();await expect(page.getByTestId('airport-glance-preview')).toBeVisible();
});
