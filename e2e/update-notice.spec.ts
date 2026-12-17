import {test,expect} from '@playwright/test';
import {SUMMARY_FIXTURE} from './summary-fixture';
import {NOTICE_WEEK_MS,UPDATE_NOTICE_SESSION_KEY,UPDATE_NOTICE_UNTIL_KEY,UPDATE_NOTICE_OPEN_EVENT} from '../lib/update-notice-preference';
import {clickPassengerNotice,expectKoreanUpdateNotice,expectPassengerNoticeLanding,passengerNoticeHref} from './helpers/notice-passenger-journey';
test.use({storageState:{cookies:[],origins:[]}});
test.beforeEach(async({page},info)=>{
 // Test the announcement as a reader who already completed the introduction.
 if(!info.title.startsWith('blocked storage')) await page.addInitScript(()=>{localStorage.setItem('koretail:service-guide:entered','1');localStorage.setItem('koretail-analytics-consent-v1','false');});
 await page.route(/google-analytics\.com|googletagmanager\.com|analytics\.google\.com/,r=>r.abort());
 await page.route('**/api/**',r=>r.fulfill({status:503,json:{error:'test unavailable'}}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:SUMMARY_FIXTURE}));
 const base={operationId:'',month:'2026-07',retrievedAt:SUMMARY_FIXTURE.generatedAt};
 await page.route('**/api/live/airport-passenger-stats*',r=>r.fulfill({json:{status:'READY',month:'2026-07',previousMonth:null,current:{ROUTE_COUNTRY_PASSENGERS:{...base,operationId:'ROUTE_COUNTRY_PASSENGERS',rows:[...Array.from({length:info.titlePath.includes('notice passenger journey')?58:1},(_,i)=>({label:'일본',region:'일본',departures:31000,arrivals:0,total:null,aggregate:false,startHour:null,endHour:null,...(i?{label:'Test country '+i}: {})}))]},TIME_BAND_PASSENGERS:{...base,operationId:'TIME_BAND_PASSENGERS',rows:Array.from({length:24},(_,h)=>({label:String(h),region:null,departures:31000,arrivals:0,total:null,aggregate:false,startHour:h,endHour:h+1}))}},previous:{}}}));
 if(info.titlePath.includes('notice passenger journey'))await page.route('**/api/live/airport-passenger-comparison*',r=>r.fulfill({json:{status:'READY',availableMonths:['2026-06','2026-07'],selected:null,baseline:null}}));
});
test('the introduction is listed on its own and preserves earlier dismissal preferences',async({page})=>{
 await page.addInitScript(()=>{
  sessionStorage.setItem('koretail-notice:airport-period-20261028-v1:closed','1');
  localStorage.setItem('koretail-notice:airport-period-20261028-v1:until',String(Date.UTC(2099,0,1)));
 });
 await page.goto('/ko');
 const dialog=page.getByRole('dialog');
 await expect(dialog).toBeVisible();
 await expect(dialog.locator('time')).toHaveAttribute('datetime','2026-12-16');
 const intro=dialog.locator('[data-notice-item="service-guide"]');
 await expect(intro).toHaveText('서비스 소개');
 await expect(intro.locator('p')).toHaveCount(0);
 await expect(intro.getByRole('link')).not.toHaveAttribute('aria-describedby',/.+/);
 await expect(dialog).not.toContainText('브리핑');
 await expect(dialog.locator('a[href*="insight=briefing"]')).toHaveCount(0);
 expect(await dialog.locator('.update-notice-items>section').evaluateAll(items=>items.map(item=>item.getAttribute('data-notice-item')))).toEqual(['service-guide','checkpoint-waits','monthly-passengers']);
 await expect(dialog.locator('[data-notice-item="checkpoint-waits"]')).toContainText('대기가 긴 순');
 await expect(dialog).not.toContainText('외국인은 뭘 살까?');
 expect(await page.evaluate(()=>sessionStorage.getItem('koretail-notice:airport-period-20261028-v1:closed'))).toBe('1');
 expect(await page.evaluate(()=>localStorage.getItem('koretail-notice:airport-period-20261028-v1:until'))).toBe(String(Date.UTC(2099,0,1)));
});
test('More explicitly reopens a hidden notice without clearing the snooze or unrelated preferences',async({page})=>{
 const until=String(Date.UTC(2099,0,1));
 await page.addInitScript(({key,until})=>{
  localStorage.setItem(key,until);
  localStorage.setItem('koretail-airport-scope','T2');
 },{key:UPDATE_NOTICE_UNTIL_KEY,until});
 await page.goto('/ko/more');await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const dialog=page.getByRole('dialog'),reopen=page.locator('.more-section-links').getByRole('button',{name:'공지사항 보기 ›',exact:true});
 await expect(dialog).not.toBeVisible();
 await reopen.click();
 await expect(dialog).toBeVisible();
 await expect(dialog.locator('#update-notice-title')).toBeFocused();
 expect(await page.evaluate(key=>localStorage.getItem(key),UPDATE_NOTICE_UNTIL_KEY)).toBe(until);
 expect(await page.evaluate(()=>localStorage.getItem('koretail-airport-scope'))).toBe('T2');
 expect(await page.evaluate(()=>localStorage.getItem('koretail-analytics-consent-v1'))).toBe('false');
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(dialog).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(dialog).not.toBeVisible();
 await expect(reopen).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.style.overflow)).not.toBe('hidden');
 await reopen.click();
 await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'닫기',exact:true}).click();
 await page.reload();
 await expect(dialog).not.toBeVisible();
 expect(await page.evaluate(key=>localStorage.getItem(key),UPDATE_NOTICE_UNTIL_KEY)).toBe(until);
});
test.describe('notice passenger journey',()=>{
 test.use({hasTouch:true});
 for(const width of [390,1440]){
  test(`first entry, delayed target, history and same-page reopening ${width}`,async({page},info)=>{
   test.setTimeout(90_000);await page.setViewportSize({width,height:width<600?844:900});
   // A full country table leaves room for native fragment scrolling; a single row
   // can clamp the page and hide the later competing smooth-scroll destination.
   for(const url of ['**/api/live/summary*','**/api/live/airport-passenger-stats*'])await page.route(url,async route=>{await new Promise(resolve=>setTimeout(resolve,1800));await route.fallback();});
   await page.goto('/ko');await clickPassengerNotice(page,width);
   const target=await expectPassengerNoticeLanding(page,info);
   await expect(target).toContainText('31,000');await expect(target.locator('tbody tr')).toHaveCount(58);
   await page.goBack();await expect(page).toHaveURL(url=>url.pathname==='/ko');await expect(page.getByRole('dialog')).not.toBeVisible();
   await page.goForward();await expectPassengerNoticeLanding(page);
   // Let loading/resize observers settle before reproducing the late restore.
   await page.waitForTimeout(8500);
   // Exercise the same supported reopen event used by the More button, without changing this URL.
   await page.evaluate(event=>window.dispatchEvent(new Event(event)),UPDATE_NOTICE_OPEN_EVENT);
   await expect(page.getByRole('dialog')).toBeVisible();await clickPassengerNotice(page,width);
   // Production vinext can finish a pending history restore after this click.
   // Reproduce its observed scrollToHashTarget call after the first correction.
   await page.evaluate(()=>setTimeout(()=>document.getElementById('airport-route-passengers')?.scrollIntoView({behavior:'auto'}),350));
   // Native smooth fragment scrolling can start after the first aligned frame.
   await page.waitForTimeout(700);await expectPassengerNoticeLanding(page,info);
   await page.screenshot({path:info.outputPath(`notice-passenger-history-${width}.png`)});
   await page.mouse.wheel(0,350);
   await expect.poll(()=>page.locator('#airport-route-passengers').evaluate(element=>element.getBoundingClientRect().top<0)).toBe(true);
   const readerY=await page.evaluate(()=>scrollY);
   await page.evaluate(()=>{const node=document.createElement('div');document.body.append(node);node.remove();});
   await page.waitForTimeout(300);expect(await page.evaluate(()=>scrollY)).toBe(readerY);
  });
  test(`More button reopens the notice and lands below sticky bars ${width}`,async({page},info)=>{
   await page.setViewportSize({width,height:width<600?844:900});await page.goto('/ko');await page.getByRole('button',{name:'닫기',exact:true}).click();
   await page.goto('/ko/more');await page.locator('.more-section-links').getByRole('button',{name:'공지사항 보기 ›',exact:true}).click();
   await clickPassengerNotice(page,width);await expectPassengerNoticeLanding(page,info);await expect(page).toHaveURL(new RegExp(passengerNoticeHref.replace(/[?]/g,'\\?')+'$'));
  });
 }
});
for(const [width,height]of [[1440,1000],[320,568],[360,568],[390,844],[430,700],[390,500]])test(`first entry is immediate, compact and keyboard safe ${width}x${height}`,async({page},testInfo)=>{
 await page.clock.setFixedTime(new Date('2026-12-16T20:00:00+09:00'));
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewportSize({width,height});await page.goto('/ko');
 const dialog=await expectKoreanUpdateNotice(page);
 await expect(dialog.getByRole('button',{name:'닫기',exact:true})).toBeInViewport({ratio:1});
 await expect(dialog.locator('#update-notice-title')).toBeFocused();await expect(dialog.locator('.update-notice-x')).toHaveCount(0);await expect(dialog.locator('.update-notice-items>section')).toHaveCount(3);
 await expect(dialog.locator('img,canvas')).toHaveCount(0);await expect(dialog.getByRole('link')).toHaveCount(3);
 await expect(dialog.locator('[data-notice-item="monthly-passengers"]')).toContainText('11월 출발 여객 수');
 await expect(dialog).not.toContainText('3,331,043');
 for(const link of await dialog.getByRole('link').all()){
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  if(await link.getAttribute('href')==='/service-guide.html'){
   await expect(link).toHaveText('서비스 소개');
   continue;
  }
  expect(await link.locator('p').count()).toBe(1);
  expect((await link.locator('p').innerText()).length).toBeLessThan(52);
 }
 await expect(dialog.getByRole('button',{name:'닫기',exact:true})).toHaveCSS('background-color','rgb(7, 93, 228)');
 expect(await page.evaluate(()=>getComputedStyle(document.documentElement).overflow)).toBe('hidden');
 const box=await dialog.boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.y).toBeGreaterThanOrEqual(0);expect(box!.width).toBeLessThanOrEqual(width);expect(box!.height).toBeLessThanOrEqual(height);
 expect(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
 await page.screenshot({path:testInfo.outputPath('notice-no-top-close.png')});
 await page.keyboard.press('Shift+Tab');await expect(dialog.getByRole('button',{name:'닫기',exact:true})).toBeFocused();await page.keyboard.press('Tab');
 await expect(dialog.locator('.notice-t2 summary')).toBeFocused();
 await page.keyboard.press('Tab');await expect(dialog.getByRole('link',{name:'서비스 소개 보기 →',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();expect(await page.evaluate(()=>document.documentElement.style.overflow)).not.toBe('hidden');
 await page.reload();await expect(dialog).not.toBeVisible();expect(await page.evaluate(key=>sessionStorage.getItem(key),UPDATE_NOTICE_SESSION_KEY)).toBe('1');expect(errors).toEqual([]);
});
test('week hiding lasts exactly seven days across reload and another tab',async({page,context})=>{
 const now=new Date('2026-10-19T03:04:05.123+09:00');await page.clock.install({time:now});await page.clock.pauseAt(new Date(now.getTime()+1000));await page.goto('/ko');
 const clicked=await page.evaluate(()=>Date.now());
 await page.getByRole('button',{name:'일주일 동안 안 보기'}).click();
 const until=await page.evaluate(key=>localStorage.getItem(key),UPDATE_NOTICE_UNTIL_KEY);expect(Number(until)).toBe(clicked+NOTICE_WEEK_MS);
 expect(await page.evaluate(key=>sessionStorage.getItem(key),UPDATE_NOTICE_SESSION_KEY)).toBeNull();await page.reload();await expect(page.getByRole('dialog')).not.toBeVisible();
 const other=await context.newPage();await other.goto('/ko');await expect(other.getByRole('dialog')).not.toBeVisible();await other.close();
 await page.clock.fastForward(NOTICE_WEEK_MS-1);await expect(page.getByRole('dialog')).not.toBeVisible();await page.clock.fastForward(1);await expect(page.getByRole('dialog')).toBeVisible();
});
for(const lang of ['ko','en','zh','ja'])test(`wait shortcut leads directly to airport waits ${lang}`,async({page})=>{
 await page.goto(`/${lang}`);const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
 await expect(dialog.locator('.update-notice-items>section')).toHaveCount(lang==='ko'?3:2);
 await expect(dialog.locator('time')).toHaveAttribute('datetime','2026-12-16');
 const shortcut=dialog.locator('[data-notice-item="checkpoint-waits"]>a');
 await expect(shortcut).toHaveAttribute('href',`/${lang}/airport#airport-checkpoints-title`);
 if(lang==='en')expect(await dialog.innerText()).not.toMatch(/[가-힣]/);
 await shortcut.click();await expect(page).toHaveURL(/airport#airport-checkpoints-title$/);
 await expect(page.getByRole('dialog')).not.toBeVisible();
});

for(const [lang,title] of [['ko','내 근무 브리핑'],['en','My shift briefing'],['zh','我的当班简报'],['ja','勤務ブリーフィング']])test(`the localized briefing shortcut opens the selected tab ${lang}`,async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto(`/${lang}`);const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
 expect(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
 await expect(dialog.locator('.update-notice-close')).toBeInViewport({ratio:1});
 if(lang==='ko'){
  await expect(dialog).not.toContainText(title);
  await dialog.getByRole('link',{name:'서비스 소개 보기 →'}).click();
  await expect(page.locator('h1')).toBeInViewport();
  await page.locator('.brief-bottom .go').click();
 }else{
  const briefing=dialog.locator('[data-notice-item="shift-briefing"]');
  await expect(briefing.getByRole('heading')).toHaveText(title);
  const shortcut=briefing.getByRole('link');await expect(shortcut).toHaveAttribute('href',`/${lang}?insight=briefing`);
  await shortcut.click();
 }
 await expect(page).toHaveURL(new RegExp(`/${lang}\\?insight=briefing$`));
 await expect(dialog).not.toBeVisible();
 await expect(page.locator('#airport-insight-tab-briefing')).toHaveAttribute('aria-selected','true');
 await expect(page.locator('[role="tabpanel"][aria-labelledby="airport-insight-tab-briefing"]')).toBeVisible();
});

test('the preview notice keeps the wait link and opens the introduction from the top',async({page})=>{
 await page.goto('/ko/airport-focus-preview');const dialog=page.getByRole('dialog');await expect(dialog.locator('.update-notice-items>section')).toHaveCount(3);
 await expect(dialog.locator('[data-notice-item="service-guide"]>a')).toHaveAttribute('href','/service-guide.html');
 await expect(dialog.locator('[data-notice-item="checkpoint-waits"]>a')).toHaveAttribute('href','/ko/airport#airport-checkpoints-title');
});

test('blocked storage still permits close without errors or new permissions',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{for(const key of ['localStorage','sessionStorage'])Object.defineProperty(window,key,{get(){throw new DOMException('blocked','SecurityError');}});});
 await page.goto('/ko');
 await page.getByRole('link',{name:'한눈에 열기',exact:true}).click();
 await expect(page).toHaveURL(/\/ko$/);
 await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('button',{name:'닫기',exact:true}).click();await expect(page.getByRole('dialog')).not.toBeVisible();expect(await page.evaluate(()=>document.documentElement.style.overflow)).not.toBe('hidden');expect(errors).toEqual([]);
});

for(const width of [390,1440])for(const start of ['/ko','/ko/airport?terminal=T1','/ko/airport?terminal=T2','/ko/airport?building=CONCOURSE'])test(`hourly deep link lands below sticky bars after delayed data from ${start} at ${width}`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:900});
 await page.addInitScript(()=>{localStorage.setItem('koretail-airport-scope','T2');});
 await page.route('**/api/live/summary*',async r=>{await new Promise(resolve=>setTimeout(resolve,1600));await r.fulfill({json:SUMMARY_FIXTURE});});
 await page.goto(start);
 const dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'닫기',exact:true}).click();
 await page.goto('/ko/airport?terminal=all#airport-hourly-comparison');
 await expect(page).toHaveURL(/\/ko\/airport\?terminal=all#airport-hourly-comparison$/);
 await expect(page.locator('.terminal-selector [role="tab"][aria-selected="true"]')).toContainText('전체');
 const target=page.locator('svg#airport-hourly-comparison');
 await expect(target).toBeVisible();
 const reference=target.locator('.airport-flow-reference path');
 await expect(reference).toHaveCount(0);
 await page.locator('.airport-hero .flow-compare-toggle').evaluate((el:HTMLElement)=>el.click());
 await expect(reference).toHaveAttribute('d',/M.+L/);
 expect(await reference.evaluate(e=>getComputedStyle(e).stroke)).not.toBe('none');
 await expect.poll(()=>target.evaluate(e=>{
  let bottom=0;
  for(const bar of document.querySelectorAll<HTMLElement>('.site-header,.airport-context-nav')){
   const style=getComputedStyle(bar);
   if(style.position==='sticky'||style.position==='fixed')bottom=Math.max(bottom,(parseFloat(style.top)||0)+bar.offsetHeight);
  }
  const top=e.getBoundingClientRect().top;
  return top>=bottom&&top<bottom+24&&e.getBoundingClientRect().bottom<innerHeight-80;
 })).toBe(true);
 expect(await page.evaluate(()=>localStorage.getItem('koretail-airport-scope'))).toBe('T2');
 const note=page.locator('.airport-flow-reference-note');
 await expect(note).not.toBeVisible();
 await page.locator('.airport-flow-reference-details > summary').click();
 await expect(note).toHaveCSS('font-size','12px');await expect(note.locator('a')).toHaveCSS('font-size','12px');await expect(note).toBeVisible();await expect(note).toHaveCSS('line-height','19.2px');
 await page.screenshot({path:testInfo.outputPath('hourly-comparison-landing.png')});
 await page.goBack();await expect(page).toHaveURL(new RegExp(start.replace(/[?]/g,'\\?')+'$'));
});
test('same fragment click realigns and user scrolling cancels subsequent alignment',async({page})=>{
 await page.goto('/ko/airport?terminal=all#airport-hourly-comparison');
 const dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'닫기',exact:true}).click();
 await page.evaluate(()=>{const link=document.createElement('a');link.href='#airport-hourly-comparison';document.body.append(link);link.click();link.remove();});
 const target=page.locator('#airport-hourly-comparison');await expect(target).toBeInViewport();
 await page.mouse.wheel(0,500);await page.waitForTimeout(250);
 await page.evaluate(()=>{
  const state=window as unknown as Window & {comparisonScrollCalls:number};state.comparisonScrollCalls=0;
  window.scrollTo=new Proxy(window.scrollTo,{apply(target,thisArg,args){state.comparisonScrollCalls++;return Reflect.apply(target,thisArg,args);}});
 });
 await page.evaluate(()=>{const node=document.createElement('div');node.textContent='test mutation';document.body.append(node);node.remove();});
 await page.waitForTimeout(100);expect(await page.evaluate(()=>(window as unknown as Window & {comparisonScrollCalls:number}).comparisonScrollCalls)).toBe(0);
});

test('a fresh shift QR reaches the selected panel without clearing the normal notice',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/ko?insight=briefing&via=qr');
 await expect(page.locator('#airport-insight-tab-briefing')).toHaveAttribute('aria-selected','true');
 await expect(page.locator('#airport-insight-briefing')).toBeVisible();
 await expect(page.locator('dialog.update-notice')).not.toBeVisible();
 expect(await page.evaluate(key=>sessionStorage.getItem(key),UPDATE_NOTICE_SESSION_KEY)).toBeNull();
 expect(await page.evaluate(key=>localStorage.getItem(key),UPDATE_NOTICE_UNTIL_KEY)).toBeNull();
 await page.goto('/ko');
 await expect(page.locator('dialog.update-notice')).toBeVisible();
});

for(const locale of ['ko','en','zh','ja'])test(`localized notice heading and accessible dialog in ${locale}`,async({page})=>{
 await page.goto(`/${locale}`);
 const dialog=page.getByRole('dialog',{name:({ko:'뉴 업데이트 공지사항',en:'What’s new',zh:'更新内容',ja:'更新内容'})[locale],exact:true});
 await expect(dialog).toBeVisible();
 await expect(dialog.getByRole('heading',{name:({ko:'뉴 업데이트 공지사항',en:'What’s new',zh:'更新内容',ja:'更新内容'})[locale],exact:true})).toBeFocused();
 await expect(dialog.locator('.update-notice-new')).toHaveCount(0);
 await page.keyboard.press('Escape');
 await expect(dialog).not.toBeVisible();
});

for(const width of [320,390,1440])test(`logo first, T2 second and introduction after the counters ${width}`,async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-17T06:30:00+09:00'));
 await page.setViewportSize({width,height:844});
 await page.goto('/ko');
 const dialog=await expectKoreanUpdateNotice(page);
 await expect(dialog.locator('.update-notice-items>.notice-logo:first-child')).toBeVisible();
 await expect(dialog.locator('.update-notice-items>.notice-t2:nth-child(2) summary')).toBeVisible();
 await expect(dialog.locator('.update-notice-items>[data-notice-item="service-guide"]:nth-child(3)')).toBeVisible();
 const rows=dialog.locator('.update-notice-items>.notice-logo,.notice-t2>summary,.update-notice-items>section[data-notice-item]>a');
 await expect(rows).toHaveCount(5);
 const sizes=await rows.evaluateAll(items=>items.map(item=>{
  const symbol=item.querySelector('.notice-symbol')!.getBoundingClientRect();
  const title=item.querySelector('h3,strong')!,copy=item.querySelector('p,strong+span')!;
  const heading=[symbol.width,symbol.height,title.getBoundingClientRect().left,getComputedStyle(title).fontSize];
  return copy?[...heading,copy.getBoundingClientRect().left,getComputedStyle(copy).fontSize,getComputedStyle(copy).lineHeight]:heading;
 }));
 for(const [index,row] of sizes.entries())expect(row).toEqual(index===2?sizes[0].slice(0,4):sizes[0]);
 const notice=dialog.getByRole('link',{name:'서비스 소개 보기 →'});
 await expect(notice).toHaveAttribute('href','/service-guide.html');
 await notice.click();
 await expect(page).toHaveURL(/\/service-guide(?:\.html)?$/);
 await expect(page.locator('h1')).toBeInViewport();
 await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
});

for(const [scope,query] of [['all','terminal=all'],['T2','terminal=T2'],['T1','terminal=T1'],['CONCOURSE','building=CONCOURSE']]){
 test('notice and glance share the same terminal filter '+scope,async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-16T20:00:00+09:00'));
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(value=>localStorage.setItem('koretail-airport-scope',value),scope==='T1'||scope==='CONCOURSE'?'T2':'T1');
  const visible=scope==='all'||scope==='T2';
  await page.goto('/ko?date=2026-12-16&'+query);
  const dialog=await expectKoreanUpdateNotice(page);
  const row=dialog.locator('[data-notice-item="t2-integration"]');
  await expect(row).toHaveCount(visible?1:0);
  if(visible){
   await row.locator('summary').press('Enter');
   await expect(row.locator('.t2-counters')).toBeVisible();
   await expect(row.locator('.t2-former')).toContainText('G·H·J');
   await expect(row.locator('.t2-counters strong')).toHaveText(['A~D','D·F','G~J']);
   await expect(row.locator('.t2-shared')).toContainText('D 카운터');
   expect(await dialog.locator('.update-notice-items').evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
  }
  await dialog.locator('.update-notice-close').click();
  const tabs=page.locator('.k-home .k-tabs');
  const button=(name:string)=>tabs.getByRole('button',{name,exact:true});
  await expect(button(scope==='CONCOURSE'?'탑승동':scope==='all'?'전체':scope)).toHaveAttribute('aria-pressed','true');
  const banner=page.getByTestId('t2-integration');
  await expect(banner).toHaveCount(visible?1:0);
  for(const name of ['T2','탑승동','전체','T1']){
   await button(name).click();
   await expect(banner).toHaveCount(name==='전체'||name==='T2'?1:0);
  }
 });
}

test('More uses the last glance tab even when the store link points to T1',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-17T10:00:00+09:00'));
 await page.setViewportSize({width:390,height:844});
 await page.goto('/ko?terminal=T2');
 const notice=await expectKoreanUpdateNotice(page);
 await notice.locator('.update-notice-close').click();
 const nav=page.locator('.bottom-nav');
 for(const name of ['전체','탑승동','T2','T1']){
  await page.locator('.k-home .k-tabs').getByRole('button',{name,exact:true}).click();
  await nav.getByRole('link',{name:'더보기'}).click();
  await page.getByRole('button',{name:'공지사항 보기 ›',exact:true}).click();
  await expect(notice).toBeVisible();
  await expect(notice.locator('.notice-t2')).toHaveCount(name==='전체'||name==='T2'?1:0);
  await notice.locator('.update-notice-close').click();
  await nav.getByRole('link',{name:'한눈에'}).click();
 }
});

test('More respects the saved terminal, notice expiry and week hiding',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-26T23:59:00+09:00'));
 await page.addInitScript(key=>{
  localStorage.setItem(key,String(Date.UTC(2099,0,1)));
  localStorage.setItem('koretail-airport-scope','CONCOURSE');
 },UPDATE_NOTICE_UNTIL_KEY);
 await page.goto('/ko/more?place=airport&terminal=T1');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 const open=page.getByRole('button',{name:'공지사항 보기 ›',exact:true});
 const notice=page.locator('dialog.update-notice');
 for(const scope of ['CONCOURSE','T2','T1','all']){
  await page.evaluate(value=>localStorage.setItem('koretail-airport-scope',value),scope);
  await open.click();
  await expect(notice).toBeVisible();
  await expect(notice.locator('.notice-t2')).toHaveCount(scope==='T2'||scope==='all'?1:0);
  await page.keyboard.press('Escape');
  await expect(notice).toBeHidden();
 }
 await page.clock.setFixedTime(new Date('2026-12-27T00:00:00+09:00'));
 await open.click();
 await expect(notice.locator('.notice-t2')).toHaveCount(0);
 await expect(notice.locator('.update-notice-items>[data-notice-item="service-guide"]:nth-child(2)')).toBeVisible();
 expect(await page.evaluate(key=>localStorage.getItem(key),UPDATE_NOTICE_UNTIL_KEY)).toBe(String(Date.UTC(2099,0,1)));
});
