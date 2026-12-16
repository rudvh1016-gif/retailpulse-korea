import {test,expect} from '@playwright/test';
import {SUMMARY_FIXTURE} from './summary-fixture';

// Catch standalone-preview navigation clearance leaking into the embedded home,
// where .page-shell already reserves the fixed bottom navigation's safe area.
for(const width of [360,390,430,820,1440]){
 test(`airport home footer follows the sources and tools without an empty block at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:1000});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('**/api/live/summary*',route=>route.fulfill({json:SUMMARY_FIXTURE}));
  await page.route('**/api/live/flights*',route=>route.fulfill({json:{mode:'live-flights',flights:[],truncated:false}}));
  await page.goto('/ko',{waitUntil:'domcontentloaded'});
  const app=page.locator('.app[data-hydrated="true"]');
  const source=app.locator('#airport-insight-overview .glance-preview > footer');
  const footer=app.locator('.page-shell > .site-footer');
  await expect(source).toBeVisible();
  await expect(source.locator('a[href*="/geomap/"]')).toHaveCount(0);
  const checkSpacing=async()=>{
   const tools=app.locator('.kt-app-tools'),nav=app.locator('.airport-insight-tab-nav');
   await expect(tools.locator('.kt-tools-heading')).toBeVisible();
   await expect(app.locator('.install-app-button')).toHaveCount(0);
   await expect(tools.locator('.language-control select')).toBeVisible();
   await expect(nav).toBeVisible();
   const [toolbar,tabs,hero]=await Promise.all([tools.boundingBox(),nav.boundingBox(),app.locator('.k-hero').boundingBox()]);
   expect(toolbar!.y+toolbar!.height).toBeLessThanOrEqual(tabs!.y+1);
   expect(tabs!.y+tabs!.height).toBeLessThan(hero!.y);
   const blocks=[source,footer];
   for(const block of blocks)await expect(block).toBeVisible();
   const boxes=await Promise.all(blocks.map(block=>block.boundingBox()));
   for(let i=1;i<boxes.length;i++){
    const previous=boxes[i-1]!,gap=boxes[i]!.y-previous.y-previous.height;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(32);
   }
  };
  await checkSpacing();
  // Returning from another tab must not restore the inherited spacer.
  await app.locator('#airport-insight-tab-briefing').click();
  await expect(app.locator('#airport-insight-briefing')).toBeVisible();
  await app.locator('#airport-insight-tab-overview').click();
  await expect(source).toBeVisible();
  await checkSpacing();
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  if(width<=820){
   const footerBox=await footer.boundingBox(),navBox=await app.locator('.bottom-nav').boundingBox();
   expect(footerBox!.y+footerBox!.height).toBeLessThanOrEqual(navBox!.y);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath(`airport-footer-${width}.png`)});
 });
}
