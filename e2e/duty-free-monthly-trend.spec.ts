import {test,expect,type Page} from '@playwright/test';
import {SUMMARY_FIXTURE} from './summary-fixture';
import {bankFxObservation,recentFxFixture} from './duty-free-recent-fixture';
const asOf='2026-10-21',at='2026-10-21T05:00:00Z';
async function setup(page:Page){
 await page.clock.setFixedTime(new Date(at));await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));await page.route('**/api/live/summary*',r=>r.fulfill({json:SUMMARY_FIXTURE}));
 const observation=bankFxObservation(asOf,1332.1,at);
 await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:{mode:'duty-free-exchange',collectionMode:'AUTOMATED',generatedAt:at,todayKst:asOf,sources:[{vendor:observation.vendor,observation,lastAttemptAt:at,lastAttemptStatus:'SUCCESS',errorCode:null,nextAttemptAt:null}]}}));
}
for(const lang of ['ko','en','zh','ja'] as const)for(const width of [360,1280])test(`FX seven dated observations, gaps, pointer and keyboard ${lang} ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await setup(page);let reads=0;const data=recentFxFixture(asOf,undefined,4);await page.route('**/api/live/duty-free-exchange/recent',r=>{reads++;return r.fulfill({json:data});});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`/${lang}/airport`);const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');expect(reads).toBe(0);
 await strip.locator('.duty-free-rate-sources>summary').click();const toggle=strip.locator('.duty-free-monthly-toggle');expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);await toggle.click();
 const history=strip.getByTestId('duty-free-shop-history');
 await expect(history).toContainText(({ko:'신라인터넷면세점',en:'Shilla Online Duty Free',zh:'新罗网上免税店',ja:'新羅オンライン免税店'})[lang]);
 await expect(history.locator('time')).toHaveText(['10/15','10/16','10/18','10/19','10/20','10/21']);
 await expect(history).not.toContainText('10/17');
 const chart=strip.locator('.duty-free-monthly-chart'),slider=chart.getByRole('slider'),readout=chart.locator('[aria-live]');await expect(chart.locator('circle')).toHaveCount(6);await expect(chart.locator('[data-rate-segment]')).toHaveCount(4);await expect(chart.locator('figcaption')).toContainText('6/7');await expect(chart.locator('figcaption')).toContainText('KRW / USD');
 await slider.focus();await page.keyboard.press('Home');await expect(readout).toHaveText('2026/10/15 · 1,400.25 KRW / USD');await expect(slider).toHaveAttribute('aria-valuenow','0');
 const point=chart.locator('[data-rate-date="2026-10-15"]'),bubble=chart.getByRole('tooltip');await expect(point).toHaveAttribute('r','4');
 const tipBox=(await bubble.boundingBox())!,pointBox=(await point.boundingBox())!,plotBox=(await slider.boundingBox())!;expect(tipBox.y+tipBox.height).toBeLessThan(pointBox.y);expect(tipBox.x).toBeGreaterThanOrEqual(plotBox.x);expect(tipBox.x+tipBox.width).toBeLessThanOrEqual(plotBox.x+plotBox.width+1);
 await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');await expect(readout).toContainText('2026/10/17');await expect(readout).not.toContainText('0.00');await expect(slider).toHaveAttribute('aria-valuenow','2');
 await page.keyboard.press('End');await expect(readout).toHaveText('2026/10/21 · 1,332.10 KRW / USD');await expect(chart.locator('.duty-free-recent-tooltip')).toContainText('1,332.10 KRW / USD');await page.keyboard.press('Escape');await expect(chart.locator('.duty-free-recent-tooltip')).toHaveCount(0);
 await slider.scrollIntoViewIfNeeded();const box=(await slider.boundingBox())!;await page.mouse.move(box.x+box.width*48/332,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width*304/332,box.y+box.height/2,{steps:6});await page.mouse.up();await expect(readout).toHaveText('2026/10/21 · 1,332.10 KRW / USD');
 await expect(strip.locator('.duty-free-recent-source')).toHaveCount(0);await expect(strip.locator('.duty-free-rate-detail>a')).toHaveCount(0);
 await toggle.focus();await page.keyboard.press('Space');await expect(chart).toHaveCount(0);await page.keyboard.press('Enter');await expect(chart).toBeVisible();await expect(chart.locator('.duty-free-recent-tooltip')).toHaveCount(0);expect(reads).toBe(2);await expect(strip.getByTestId('duty-free-rate')).toContainText('1,332.10');await expect(strip.locator('.duty-free-month-list')).toHaveCount(0);expect(await chart.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);expect(errors).toEqual([]);
});
for(const width of [360,1280])for(const state of ['empty','failed','invalid','stale'])test(`FX seven-day ${state} is honest ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});await setup(page);const data=recentFxFixture(state==='stale'?'2026-10-20':asOf,state==='empty'?Array(7).fill(null):undefined);if(state==='invalid')data.days[6].krwPerUsd=0;
 await page.route('**/api/live/duty-free-exchange/recent',r=>state==='failed'?r.fulfill({status:503,json:{error:'STORAGE_UNAVAILABLE'}}):r.fulfill({json:data}));await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await strip.locator('.duty-free-rate-sources>summary').click();await strip.locator('.duty-free-monthly-toggle').click();
 await expect(strip.locator('.duty-free-monthly [role=status]')).toHaveText(state==='empty'?'자료 없음':'최근 환율 조회 실패');await expect(strip.locator('.duty-free-monthly-chart circle')).toHaveCount(0);await expect(strip.locator('.duty-free-monthly')).not.toContainText('0.00');await expect(strip.getByTestId('duty-free-rate')).toContainText('1,332.10');
});
test('native touch tap and drag select exact dated amount',async({browser,baseURL})=>{
 const context=await browser.newContext({baseURL,viewport:{width:390,height:844},hasTouch:true,isMobile:true});const page=await context.newPage();await page.addInitScript(()=>localStorage.setItem('koretail:service-guide:entered','1'));await setup(page);await page.route('**/api/live/duty-free-exchange/recent',r=>r.fulfill({json:recentFxFixture()}));await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await strip.locator('.duty-free-rate-sources>summary').tap();await strip.locator('.duty-free-monthly-toggle').tap();const slider=strip.getByRole('slider');await slider.scrollIntoViewIfNeeded();const box=(await slider.boundingBox())!,y=box.y+box.height/2,x=(i:number)=>box.x+box.width*(48+i*256/6)/332;
 await page.touchscreen.tap(x(0),y);await expect(strip.locator('.duty-free-month-readout')).toHaveText('2026/10/15 · 1,400.25 KRW / USD');
 const cdp=await context.newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x(0),y}]});for(let i=1;i<=6;i++){await page.waitForTimeout(100);await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x(i),y}]});}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await expect(strip.locator('.duty-free-month-readout')).toHaveText('2026/10/21 · 1,332.10 KRW / USD');await strip.locator('.duty-free-close').tap();await expect(strip.locator('.duty-free-rate-sources')).not.toHaveAttribute('open','');await context.close();
});
test('open graph changes its exact seven dates at KST midnight',async({page})=>{
 await setup(page);await page.clock.install({time:new Date('2026-10-21T14:59:00Z')});let reads=0;
 await page.route('**/api/live/duty-free-exchange/recent',r=>{reads++;const data=recentFxFixture(reads===1?asOf:'2026-10-22',reads===1?undefined:[1400.25,1401.12,null,1402.34,1403.56,1404.78,null]);data.generatedAt=reads===1?'2026-10-21T14:59:59Z':'2026-10-21T15:00:00Z';return r.fulfill({json:data});});await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await strip.locator('.duty-free-rate-sources>summary').click();await strip.locator('.duty-free-monthly-toggle').click();await expect(strip.locator('figcaption')).toContainText('2026/10/15 ~ 2026/10/21');
 await page.clock.pauseAt(new Date('2026-10-21T14:59:59Z'));const response=page.waitForResponse(r=>r.url().endsWith('/duty-free-exchange/recent')&&r.status()===200);await page.clock.fastForward(1100);await response;await expect(strip.locator('figcaption')).toContainText('2026/10/16 ~ 2026/10/22');expect(reads).toBe(2);await expect(strip.locator('[data-rate-date="2026-10-15"]')).toHaveCount(0);
});

for(const width of [320,390,1280])test(`FX ordinary hover selects dates, stays contained and dismisses ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:900});await setup(page);await page.route('**/api/live/duty-free-exchange/recent',r=>r.fulfill({json:recentFxFixture()}));await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await strip.locator('.duty-free-rate-sources>summary').click();await strip.locator('.duty-free-monthly-toggle').click();const slider=strip.getByRole('slider');await slider.scrollIntoViewIfNeeded();const box=(await slider.boundingBox())!;
 for(const i of [0,2,6]){await page.mouse.move(box.x+box.width*(48+i*256/6)/332,box.y+box.height-15);await expect(slider).toHaveAttribute('aria-valuenow',String(i));const tip=slider.getByRole('tooltip');await expect(tip).toBeVisible();const bounds=(await tip.boundingBox())!;expect(bounds.x).toBeGreaterThanOrEqual(box.x);expect(bounds.x+bounds.width).toBeLessThanOrEqual(box.x+box.width+1);}
 await strip.locator('.duty-free-rate-detail').screenshot({path:info.outputPath(`exchange-tooltip-${width}.png`)});
 await page.mouse.move(0,0);await expect(slider.getByRole('tooltip')).toHaveCount(0);
 await slider.focus();await page.keyboard.press('Home');await page.keyboard.press('Tab');await expect(slider.getByRole('tooltip')).toHaveCount(0);
 await expect(strip.locator('[data-rate-day="today"]')).toContainText('1,332.10');await expect(strip.locator('[data-rate-day="previous"],[data-rate-day="next"]')).toHaveCount(0);
});

test('store calculator accepts a custom discount, keeps the rate chart independent and omits unrelated panels',async({page})=>{
 await page.setViewportSize({width:320,height:700});
 await setup(page);
 await page.addInitScript(()=>localStorage.setItem('koretail:service-guide:entered','1'));
 const recent=recentFxFixture(asOf,[1400.25,1401.12,1401.2,1402.34,1403.56,1404.78,1332.1]);
 await page.route('**/api/live/duty-free-exchange/recent',r=>r.fulfill({json:recent}));
 await page.goto('/ko?entry=glance');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await page.locator('#kr-launch').click();
 await page.locator('.kr-pop [data-work=brief]').click();
 const ui=page.frameLocator('#kr-tools-v5 iframe');
 const discount=ui.locator('#discount'),amount=ui.locator('#amount'),quote=ui.locator('#quoteTotal');
 await expect(ui.locator('#chartHost [data-kind=rate]')).toHaveCount(1);
 await expect(ui.locator('.unitTabs,#pricing,.routebox,.altfx,.rebates,[data-act=fxview]')).toHaveCount(0);
 await ui.locator('[data-day="3"]').click();
 const rate=await ui.locator('.k6value').innerText();
 await discount.fill('37');
 await expect(quote).toContainText('$63');
 await expect(quote).toContainText('83,922원');
 await expect(ui.locator('.k6value')).toHaveText(rate);
 await expect(ui.locator('[data-day="3"]')).toHaveAttribute('aria-pressed','true');
 await discount.fill('37.5');
 await expect(quote).toContainText('$62.5');
 await discount.fill('100');
 await expect(quote).toContainText('0원');
 for(const value of ['-1','100.01','17.345','12abc']){
  await discount.fill(value);await expect(discount).toHaveAttribute('aria-invalid','true');
  await expect(quote).not.toContainText('$');
 }
 await discount.fill('');await expect(quote).toContainText('133,210원');
 await amount.fill('0.05');await discount.fill('50');await expect(quote).toContainText('$0.03');
 await amount.fill('');await expect(amount).toHaveAttribute('aria-invalid','true');
 await expect(ui.locator('.k6value')).toHaveText(rate);
});

test.describe('complete seven-day chart',()=>{
 test.use({hasTouch:true,viewport:{width:390,height:844}});
 test('hover reads full dates without changing a touch selection',async({page})=>{
  await setup(page);
  const recent=recentFxFixture(asOf,[1400.25,1401.12,1401.2,1402.34,1403.56,1404.78,1332.1],6);
  await page.route('**/api/live/duty-free-exchange/recent',r=>r.fulfill({json:recent}));
  await page.goto('/ko/airport');
  const strip=page.getByTestId('airport-duty-free-exchange');
  await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
  await strip.locator('.duty-free-rate-sources>summary').click();
  await strip.locator('.duty-free-monthly-toggle').click();
  await expect(strip.getByTestId('duty-free-shop-history')).toContainText('코리테일 계산값 · 10/21');
  const chart=strip.locator('.home6'),stage=chart.locator('.k6stage');
  await expect(chart).toHaveAccessibleName(/2026\/10\/15 ~ 2026\/10\/21 KST/);
  await stage.scrollIntoViewIfNeeded();
  const box=(await stage.boundingBox())!,x=(i:number)=>box.x+box.width*(i+.5)/7,y=box.y+box.height/2;
  await page.touchscreen.tap(x(3),y);
  const chosen=stage.locator('[data-day="3"]');
  await expect(chosen).toHaveAttribute('aria-pressed','true');
  for(const [i,d] of recent.days.entries()){
   await page.mouse.move(x(i),y);
   const tip=stage.getByRole('tooltip');
   await expect(tip).toContainText(d.date.replaceAll('-','/'));
   await expect(tip).toContainText(d.krwPerUsd!.toLocaleString('ko-KR',{minimumFractionDigits:2}));
   const bounds=(await tip.boundingBox())!;
   expect(bounds.x).toBeGreaterThanOrEqual(box.x-1);
   expect(bounds.x+bounds.width).toBeLessThanOrEqual(box.x+box.width+1);
  }
  await page.mouse.move(0,0);
  await expect(stage.getByRole('tooltip')).toHaveCount(0);
  await expect(chosen).toHaveAttribute('aria-pressed','true');
 });
});
