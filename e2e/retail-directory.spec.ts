import {expect,test} from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};

for(const width of [390,1440])test(`service directory keeps the selected terminal and time, with no report entry at ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:{...summary,todayKst:'2026-10-19',generatedAt:'2026-10-19T08:20:00Z',dayRelation:'TODAY'}}));
 await page.goto('/ko?terminal=T2&date=2026-10-19');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const trigger=page.getByRole('button',{name:'전체 메뉴',exact:true});
 await trigger.click();
 const menu=page.locator('#kt-directory');
 await expect(menu).toBeVisible();
 await expect(menu.locator('h3')).toHaveText(['한눈에','공항현황','국가별 흐름','미리 준비','더보기']);
 await expect(page.locator('a[href*="shopping-report"]')).toHaveCount(0);
 expect(await menu.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
 await page.keyboard.press('Escape');
 await expect(menu).toBeHidden();
 await expect(trigger).toBeFocused();
 await trigger.click();
 await menu.getByRole('link',{name:'항공편 조회'}).click();
 await expect(page.locator('.airport-context-nav [aria-current=page]')).toHaveText('항공편');
 const url=new URL(page.url());
 expect(url.searchParams.get('terminal')).toBe('T2');
 expect(url.searchParams.get('date')).toBe('2026-10-19');
 await trigger.click();
 await menu.getByRole('link',{name:'다가오는 30일 일정'}).click();
 const list=page.locator('#focus-holidays .focus-holiday-list');
 await expect(list).toHaveAttribute('data-window-days','30');
 await expect(list.locator('li').first()).toBeVisible();
 const first=list.locator('li').first();
 await expect(first.locator('summary')).toHaveCount(1);
 await first.locator('summary').click();
 await expect(first.locator('.kt-holiday-explanation')).toBeVisible();
 await expect(first.locator('a')).toHaveCount(0);
 await expect(page.locator('a[href*="shopping-report"]')).toHaveCount(0);
});

test('desktop primary navigation switches the featured group without moving the page',async({page},info)=>{
 await page.setViewportSize({width:1440,height:920});
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:summary}));
 await page.goto('/ko?terminal=T2&date=2026-10-19');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const nav=page.locator('.top-nav'),panel=page.locator('#kt-flyout');
 const airport=nav.getByRole('link',{name:'공항현황'});
 const lead=panel.locator('section').first();
 await airport.hover();
 await expect(lead.locator('h3')).toHaveText('공항현황');
 const first=lead.getByRole('link').first();
 await expect(first).toHaveCSS('font-weight','720');
 await expect(lead.getByText('항공편 조회')).toHaveAttribute('href',/terminal=T2.*section=flights/);
 await first.hover();
 await expect(panel).toBeVisible();
 await panel.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
 await page.screenshot({path:info.outputPath('flyout.png')});
 await nav.getByRole('link',{name:'국가별 흐름'}).hover();
 await expect(lead.locator('h3')).toHaveText('국가별 흐름');
 await page.mouse.move(100,800);
 await expect(panel).toBeHidden();
 await page.emulateMedia({reducedMotion:'reduce'});
 await airport.focus();
 await page.keyboard.press('ArrowDown');
 await expect(first).toBeFocused();
 await expect(first).toHaveCSS('animation-name','none');
 await page.keyboard.press('Escape');
 await expect(panel).toBeHidden();
 await expect(airport).toBeFocused();
 await page.getByRole('button',{name:'전체 메뉴',exact:true}).click();
 await expect(page.locator('#kt-directory section')).toHaveCount(5);
 await page.screenshot({path:info.outputPath('all.png')});
});

for(const lang of ['en','zh','ja'])test(`localized directory and overview stay aligned in ${lang}`,async({page})=>{
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{}}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:summary}));
 await page.goto('/'+lang+'?terminal=T2&date=2026-10-19');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(page.locator('.staff-brief-grid>section')).toHaveCount(1);
 await expect(page.locator('.staff-gate-summary,.staff-brief-grid a[href*="/airport?"]')).toHaveCount(0);
 const toggle=page.locator('.kt-directory-button'),dialog=page.locator('#kt-directory');
 for(const width of [320,390,821,1440]){
  await page.setViewportSize({width,height:850});
  await expect(toggle).toBeInViewport();
  if(width>820){
   await page.locator('.top-nav a').nth(1).hover();
   await expect(page.locator('#kt-flyout section:first-child a').first()).toHaveCSS('font-weight','720');
   await page.keyboard.press('Escape');
  }
  await toggle.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('section')).toHaveCount(5);
  await expect(dialog).not.toContainText(/[가-힣]/);
  await expect(dialog.locator('a[href*="insight=briefing"]')).toHaveAttribute('href',new RegExp('^/'+lang+'[?].*terminal=T2'));
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.keyboard.press('Escape');
 }
});
