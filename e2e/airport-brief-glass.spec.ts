import {test,expect} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};
import flights from './fixtures/airport-focus/flights.json' with {type:'json'};
import months from './fixtures/airport-focus/months.json' with {type:'json'};
import passengerStats from './fixtures/airport-focus/passenger-stats.json' with {type:'json'};

for(const width of [390,1440])test(`number-first today/week report stays opaque and bounded on white ${width}`,async({page})=>{
 await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/live/summary*',r=>r.fulfill({json:summary}));
 for(const [path,json] of [['flights',flights],['airport-months',months],['airport-passenger-stats',passengerStats]] as const)await page.route(`**/api/live/${path}*`,r=>r.fulfill({json}));
 await page.route('**/api/live/passenger-reference*',r=>r.fulfill({json:{status:'UNAVAILABLE',data:null}}));
 await page.goto('/ko?date=2026-10-19',{waitUntil:'domcontentloaded'});
 await page.locator('.kt-compare-evidence>summary').click();
 const stories=page.locator('.kt-home-stories');
 const report=page.locator('.airport-focus-shell .focus-report');
 await expect(report).toHaveCount(1);await expect(report).toContainText('단순합계 112,403명');
 await expect(report).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(report).toHaveCSS('background-image','none');await expect(report).toHaveCSS('backdrop-filter','none');
 await expect(report).toHaveCSS('box-shadow','none');
 await expect(report.locator('.focus-people-metric')).toBeVisible();
 await expect(report.locator('.focus-people-metric > .focus-metric-label')).toHaveText('예상 인원 · 단순합계');
 await expect(report.locator('.focus-passenger-total')).toHaveText('112,403명');
 for(const selector of ['body','.airport-focus-shell'])await expect(page.locator(selector).first()).toHaveCSS('background-color','rgb(255, 255, 255)');
 const appPaint=await page.locator('.app').first().evaluate(node=>{const css=getComputedStyle(node);return {background:css.backgroundColor,image:css.backgroundImage,blur:css.backdropFilter};});
 expect(['rgb(255, 255, 255)','rgba(0, 0, 0, 0)']).toContain(appPaint.background);expect(appPaint.image).toBe('none');expect(appPaint.blur).toBe('none');
 const bounds=await report.boundingBox();expect(bounds).not.toBeNull();
 for(const child of [report.locator('.focus-report-lines')]){
  const box=await child.boundingBox();expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(bounds!.x);expect(box!.y).toBeGreaterThanOrEqual(bounds!.y);
  expect(box!.x+box!.width).toBeLessThanOrEqual(bounds!.x+bounds!.width+1);expect(box!.y+box!.height).toBeLessThanOrEqual(bounds!.y+bounds!.height+1);
 }
 await expect(stories.locator('.focus-event-country img')).toHaveCount(2);
 for(const flag of await stories.locator('.focus-event-country img').all()){
  await expect(flag).toHaveAttribute('width','24');await expect(flag).toHaveAttribute('height','24');await expect(flag).toHaveAttribute('alt','');
 }
 const nextWeek=stories.locator('.focus-preparation-brief>div');await expect(nextWeek).toHaveCount(1);
 await expect(nextWeek.locator('h3')).toContainText('다음 주');await expect(nextWeek.locator('time').first()).toBeVisible();
 await expect(report.locator('[data-line-icon="month"],.focus-country-month-trend')).toHaveCount(0);
 for(const evidence of await nextWeek.locator('.focus-event-details').all()){
  await expect(evidence).not.toHaveAttribute('open','');await evidence.locator('summary').click();
  await expect(evidence.locator('a')).toHaveCount(0);await evidence.locator('summary').click();await expect(evidence).not.toHaveAttribute('open','');
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('dark ranking edges and toolbar share a canvas even on light devices',async({page})=>{
 await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
 await page.addInitScript(()=>localStorage.setItem('koretail:appearance:v1','dark'));
 await page.route('**/api/**',route=>route.fulfill({json:{status:'UNAVAILABLE'}}));
 for(const [path,json] of [['summary',summary],['flights',flights],['airport-months',months],['airport-passenger-stats',passengerStats]] as const)
  await page.route(`**/api/live/${path}*`,r=>r.fulfill({json}));
 await page.setViewportSize({width:390,height:844});
 await page.goto('/ko?date=2026-10-19',{waitUntil:'domcontentloaded'});
 await page.locator('.kt-compare-evidence>summary').click();
 const ranking=page.locator('.glance-ranking').first();
 await expect(ranking).toBeVisible();
 const canvas=await page.locator('html').evaluate(el=>getComputedStyle(el).backgroundColor);
 await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content','#222326');
 const contrast=await page.evaluate(()=>{
  const css=getComputedStyle(document.documentElement);
  const luminance=(token:string)=>{
   const hex=css.getPropertyValue('--kt-'+token).trim();
   const channels=hex.slice(1).match(/../g)!.map(pair=>parseInt(pair,16)/255);
   return .05+channels.reduce((v,c,i)=>v+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4),0);
  };
  return {text:Math.min(...['surface','card','page','fill','sky','mint','sand'].flatMap(bg=>
   ['text','dim','red','link'].map(fg=>luminance(fg)/luminance(bg)))),
   card:luminance('card')/luminance('surface'),selected:luminance('focus')/luminance('selected')};
 });
 expect(contrast.text).toBeGreaterThanOrEqual(4.5);
 expect(contrast.card).toBeGreaterThanOrEqual(1.25);
 expect(contrast.selected).toBeGreaterThanOrEqual(3);
 for(const width of [390,320,1280]){
  await page.setViewportSize({width,height:844});
  for(const selector of ['body','.page-shell','.glance-stage','.site-header'])await expect(page.locator(selector).first()).toHaveCSS('background-color',canvas);
  await expect(ranking).toHaveCSS('background-color',canvas);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 }
});
