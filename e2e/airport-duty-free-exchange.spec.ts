import {test,expect} from '@playwright/test';
import {SUMMARY_FIXTURE} from './summary-fixture';
import {tofuCharacters} from './font-glyphs';
import observations from '../config/duty-free-exchange-observations.json' with {type:'json'};
import {DUTY_FREE_CACHE_KEY,dutyFreeSources} from '../lib/duty-free-exchange';

import {testBankSnapshot as autoSnapshot} from './duty-free-recent-fixture';

async function fixtures(page:import('@playwright/test').Page){
 await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:autoSnapshot}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:SUMMARY_FIXTURE}));
 await page.route('**/api/live/flights*',r=>r.fulfill({json:{mode:'live-flights',serviceDateKst:'2026-08-31',flights:[],truncated:false,retrievedAt:null}}));
}
for(const lang of ['ko','en','zh','ja'] as const)for(const width of[360,390,430,1280])test(`verified dated duty-free strip fits and cites only the bank ${lang} ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:'reduce'});await page.clock.setFixedTime(new Date('2026-10-08T03:00:00Z'));await fixtures(page);
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const vendorRequests:string[]=[];page.on('request',r=>{if(/shilladfs|ssgdfs|hddfs|koreaexim/.test(r.url()))vendorRequests.push(r.url());});
 await page.goto(`/${lang}/airport`);const strip=page.getByTestId('airport-duty-free-exchange');
 await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await expect(strip.getByTestId('duty-free-rate')).toHaveText(lang==='ko'?'1 USD = 1,343.40원':'1 USD = 1,343.40 KRW');
  if(lang==='ko'&&width<=600){
   await expect(strip.locator('.duty-free-trigger-closed')).toHaveCSS('font-size','12px');
   await expect(strip.locator('.duty-free-rate-line .duty-free-rate-value')).toHaveCSS('font-size','12px');
  }
  expect(await strip.evaluate(node=>node.closest('.topbar') !== null)).toBe(true);
  await expect(page.locator('.topbar .install-app-button')).toHaveCount(1);
  await expect(page.locator('.date-nav-tools .install-app-button, .comparison-date .install-app-button')).toHaveCount(0);
  const install=page.locator('.header-meta .install-app-button'),language=page.getByLabel('Language',{exact:true});
  const preferences=page.locator('.kt-preferences > summary');
  if(lang==='ko'){
    await expect(install).toBeHidden();
    await expect(language).toBeHidden();
    await preferences.click();
    await expect(language).toBeVisible();
  }
  const positions=await Promise.all([install.boundingBox(),strip.boundingBox(),language.boundingBox()]);
  expect(positions.every(Boolean)).toBe(true);
  const [installBox,rateBox,languageBox]=positions as Array<{x:number;y:number;width:number;height:number}>;
  if(lang==='ko'){
    const gear=(await preferences.boundingBox())!;
    if(width<=430){
      expect(rateBox.y).toBeGreaterThanOrEqual(gear.y+gear.height-1);
      expect(rateBox.x+rateBox.width).toBeLessThanOrEqual(width);
      expect(rateBox.y+rateBox.height).toBeLessThanOrEqual((await page.locator('.airport-view .view-intro h1').boundingBox())!.y+1);
    }else expect(gear.x+gear.width).toBeLessThanOrEqual(rateBox.x+1);
    expect(gear.height).toBeGreaterThanOrEqual(44);
    expect(installBox.y+installBox.height).toBeLessThanOrEqual(languageBox.y);
    expect(languageBox.x+languageBox.width).toBeLessThanOrEqual(width);
    await preferences.press('Escape');
    await expect(install).toBeHidden();
  }else{
    expect(installBox.x+installBox.width).toBeLessThanOrEqual(rateBox.x+1);
    expect(rateBox.x+rateBox.width).toBeLessThanOrEqual(languageBox.x+1);
    expect(languageBox.x+languageBox.width).toBeLessThanOrEqual(width+1);
    expect(Math.abs(installBox.y+installBox.height/2-rateBox.y-rateBox.height/2)).toBeLessThanOrEqual(2);
  }
  const equation=strip.locator('summary .duty-free-rate'),equals=strip.locator('.duty-free-rate-equals');
  const [equationBox,equalsBox]=await Promise.all([equation.boundingBox(),equals.boundingBox()]);
  expect(equationBox).not.toBeNull();expect(equalsBox).not.toBeNull();expect(equalsBox!.width).toBeGreaterThanOrEqual(5);
  expect(equationBox!.x).toBeGreaterThanOrEqual(rateBox.x-1);
  expect(equationBox!.x+equationBox!.width).toBeLessThanOrEqual(rateBox.x+rateBox.width+1);
  expect(await equals.evaluate(el=>getComputedStyle(el).transform)).toBe('none');
  expect(await equation.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const tops=[...range.getClientRects()].map(r=>r.top);return Math.max(...tops)-Math.min(...tops)<4;})).toBe(true);
  if(width<=820){expect(installBox.width).toBeGreaterThanOrEqual(44);expect(installBox.height).toBeGreaterThanOrEqual(44);if(lang!=='ko')expect((await install.locator('.install-app-compact-label').boundingBox())!.height).toBeLessThan(32);}
 await strip.locator('summary').focus();await page.keyboard.press('Enter');await expect(strip.locator('details')).toHaveAttribute('open');
  const detailBox=await strip.locator('.duty-free-rate-detail').boundingBox();expect(detailBox).not.toBeNull();expect(detailBox!.x).toBeGreaterThanOrEqual(0);expect(detailBox!.x+detailBox!.width).toBeLessThanOrEqual(width+1);
 await expect(strip.locator('.duty-free-origin a')).toHaveAttribute('href',dutyFreeSources.koreaexim);
 await expect(strip.locator('.duty-free-origin a')).toHaveText({ko:'한국수출입은행',en:'Export-Import Bank of Korea',zh:'韩国进出口银行',ja:'韓国輸出入銀行'}[lang]);
 await expect(strip.locator('.duty-free-origin')).toContainText({ko:'실제 결제 금액은 매장에 따라 다를 수 있습니다.',en:'Your checkout amount may differ.',zh:'实际结算金额可能有所不同。',ja:'実際の決済額とは異なる場合があります。'}[lang]);
 await expect(strip.locator('a[href="https://www.shilladfs.com/estore/kr/ko/"]')).toHaveCount(0);await expect(strip.locator('a[href="https://www.ssgdfs.com/kr/main/initMain/"]')).toHaveCount(0);
 await expect(strip.locator('.duty-free-publication time')).toHaveAttribute('datetime','2026-10-07');
 await expect(strip.locator('.duty-free-rate-detail time')).toHaveCount(3);expect(await tofuCharacters(strip)).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);expect(errors).toEqual([]);expect(vendorRequests).toEqual([]);
  if(lang==='ko')await strip.locator('.duty-free-rate-detail').screenshot({path:info.outputPath(`duty-free-sources-${width}.png`)});
  await page.keyboard.press('Escape');await expect(strip.locator('details')).not.toHaveAttribute('open');await expect(strip.locator('summary')).toBeFocused();
  // Native summary supports repeated keyboard and pointer opening; close returns focus.
  const collapse={ko:'환율 접기',en:'Collapse rates',zh:'收起汇率',ja:'レートを閉じる'}[lang];
  await page.keyboard.press('Space');await expect(strip.locator('details')).toHaveAttribute('open');
  await expect(strip.locator('summary .duty-free-trigger-open')).toHaveText(collapse);
  const close=strip.getByRole('button',{name:collapse,exact:true});await expect(close).toBeVisible();
  expect(await strip.locator('.duty-free-rate-detail').evaluate(node=>getComputedStyle(node).backgroundColor)).toBe('rgb(255, 255, 255)');
  await strip.locator('.duty-free-rate-detail').evaluate(node=>{node.scrollTop=node.scrollHeight;});
  const closeBox=await close.boundingBox(),panelBox=await strip.locator('.duty-free-rate-detail').boundingBox();
  expect(closeBox!.y).toBeGreaterThanOrEqual(panelBox!.y);expect(closeBox!.y+closeBox!.height).toBeLessThanOrEqual(panelBox!.y+panelBox!.height);
  await close.click();await expect(strip.locator('details')).not.toHaveAttribute('open');await expect(strip.locator('summary')).toBeFocused();
  await strip.locator('summary').click();await close.focus();await page.keyboard.press('Enter');
  await expect(strip.locator('details')).not.toHaveAttribute('open');await expect(strip.locator('summary')).toBeFocused();
  if(lang==='ko')await preferences.click();
  await install.click();await expect(page.locator('.install-modal')).toBeVisible();await page.keyboard.press('Escape');await expect(install).toBeFocused();
  await language.selectOption(lang==='en'?'ko':'en');await expect(language).toHaveValue(lang==='en'?'ko':'en');
  await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(lang==='en')await preferences.click();
  await language.selectOption(lang);if(lang==='ko'){await page.evaluate(()=>(document.activeElement as HTMLElement)?.blur());await page.locator('.site-header').screenshot({path:info.outputPath(`duty-free-exchange-${width}.png`)});}
});
test('a mounted strip expires across KST midnight and focus cannot revive yesterday',async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T14:59:50Z')});await page.clock.pauseAt(new Date('2026-10-08T14:59:50Z'));await fixtures(page);
 // A fresh automated observation, rather than the old morning manual record.
 await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:{...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,observation:{...source.observation,verifiedAt:'2026-10-08T14:59:00Z'}}))}}));
 await page.goto('/ko/airport');
 const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
 await page.clock.runFor(10051);await expect(strip).toHaveAttribute('data-state','TODAY_PENDING');await expect(strip.locator('summary')).toContainText('오늘 환율 확인 중');
 await strip.locator('summary').click();await expect(strip.locator('[data-rate-day="today"]')).toBeVisible();await expect(strip.locator('[data-rate-day="today"] time[datetime="2026-10-08T14:59:00Z"]')).toHaveCount(0);
 await expect(strip.locator('[data-rate-day="previous"] time[datetime="2026-10-08T14:59:00Z"]')).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(strip).toHaveAttribute('data-state','TODAY_PENDING');
});

test('KST rollover expires yesterday even while the stored API request is pending',async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T14:59:50Z')});await page.clock.pauseAt(new Date('2026-10-08T14:59:50Z'));await fixtures(page);
 let reads=0;let pending:import('@playwright/test').Route|undefined;
 await page.route('**/api/live/duty-free-exchange',r=>{if(++reads===1)return r.fulfill({json:{...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,observation:{...source.observation,verifiedAt:'2026-10-08T12:00:00Z'}}))}});pending=r;});
 await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
 await page.clock.runFor(10051);await expect(strip).toHaveAttribute('data-state','TODAY_PENDING');await expect(strip.locator('summary')).toContainText('오늘 환율 확인 중');
 await strip.locator('summary').click();await expect(strip.locator('[data-rate-day="today"]')).toBeVisible();await expect(strip.locator('[data-rate-day="today"] time[datetime="2026-10-08T12:00:00Z"]')).toHaveCount(0);
 await expect(strip.locator('[data-rate-day="previous"] time[datetime="2026-10-08T12:00:00Z"]')).toBeVisible();
 await pending?.abort().catch(()=>{});
});
test('unverified future observations are withheld and history selection keeps today’s header',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-08T02:00:00Z'));await fixtures(page);await page.goto('/en/airport');
 const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','TODAY_PENDING');await expect(strip.getByTestId('duty-free-rate')).toHaveCount(0);
 await page.clock.setFixedTime(new Date('2026-10-08T03:00:00Z'));await page.goto('/en/airport?date=2026-10-07');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await expect(strip.getByTestId('duty-free-rate')).toHaveCount(1);
});

test('stored API rates refresh while mounted and repeated focus makes no extra reads',async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T03:00:00Z')});await fixtures(page);let reads=0;
 await page.route('**/api/live/duty-free-exchange',r=>{reads++;const value=reads===1?1343.4:1348.27;return r.fulfill({json:{...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,observation:{...source.observation,krwPerUnit:value}}))}});});
 const providerRequests:string[]=[];page.on('request',r=>{if(/shilladfs|ssgdfs|hddfs|koreaexim/.test(r.url()))providerRequests.push(r.url());});
 await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip.getByTestId('duty-free-rate')).toHaveText('1 USD = 1,343.40원');
 await page.evaluate(()=>{for(let i=0;i<5;i++)window.dispatchEvent(new Event('focus'));});expect(reads).toBe(1);
 await page.clock.runFor(15*60_000+100);await expect(strip.getByTestId('duty-free-rate')).toHaveText('1 USD = 1,348.27원');expect(reads).toBe(2);expect(providerRequests).toEqual([]);
});

for(const lang of ['ko','en','zh','ja'] as const)test(`failed collection never presents previous evidence as today ${lang}`,async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.clock.setFixedTime(new Date('2026-10-08T03:00:00Z'));await fixtures(page);
 const older={...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,lastAttemptStatus:'BLOCKED',lastAttemptAt:'2026-10-08T02:30:00Z',errorCode:'HTTP_406',observation:{...source.observation,serviceDateKst:'2026-10-07',publicationDateKst:'2026-10-06',verifiedAt:'2026-10-07T02:00:00Z'}}))};
 await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:older}));await page.goto(`/${lang}/airport`);
 const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','TODAY_PENDING');await expect(strip).toContainText({ko:'새 환율을 가져오지 못했어요',en:'We couldn’t collect the latest rate',zh:'未能获取最新汇率',ja:'最新のレートを取得できませんでした'}[lang]);await expect(strip.locator('summary')).not.toContainText('1,343');await strip.locator('summary').click();await expect(strip.locator('[data-rate-day="today"]')).toBeVisible();
 await expect(strip.locator('[data-rate-day="today"] time[datetime="2026-10-07T02:00:00Z"]')).toHaveCount(0);
 await expect(strip.locator('[data-rate-day="previous"] time[datetime="2026-10-07T02:00:00Z"]')).toBeVisible();expect(await tofuCharacters(strip)).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

for(const failure of ['network','storage'] as const)test(`API ${failure} failure keeps the prior verification time and labels the retained value`,async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T03:00:00Z')});await fixtures(page);let reads=0;
 await page.route('**/api/live/duty-free-exchange',r=>{reads++;return reads===1?r.fulfill({json:autoSnapshot}):failure==='network'?r.abort():r.fulfill({json:{...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,observation:null,lastAttemptStatus:'NEVER',errorCode:'STORAGE_UNAVAILABLE'}))}});});
 await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
 await page.clock.runFor(15*60_000+100);await expect.poll(()=>reads).toBe(2);await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await strip.locator('summary').click();
 await expect(strip.locator('[role=status]')).toContainText('새 환율을 불러오지 못해');await expect(strip.locator('.duty-free-rate-detail time[datetime="2026-10-08T02:49:39.401Z"]')).toHaveCount(1);
});

test('legacy shop cache never fills today and yields to a fresh bank read',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-08T03:00:00Z'));await fixtures(page);
 const legacy={...autoSnapshot,sources:observations.observations.map(observation=>({vendor:observation.vendor,observation:{...observation,krwPerUnit:999.11},lastAttemptAt:observation.verifiedAt,lastAttemptStatus:'SUCCESS',errorCode:null,nextAttemptAt:null}))};
 await page.addInitScript(({key,data})=>localStorage.setItem(key,JSON.stringify(data)),{key:DUTY_FREE_CACHE_KEY,data:legacy});
 await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:legacy}),{times:1});
 await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');
 await expect(strip.locator('summary')).toContainText('환율을 불러오지 못했어요');await expect(strip).not.toContainText('999.11');
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await expect(strip.getByTestId('duty-free-rate')).toHaveText('1 USD = 1,343.40원');
 await strip.locator('summary').click();await expect(strip.locator('a')).toHaveCount(1);await expect(strip.locator('a')).toHaveText('한국수출입은행');await expect(strip).not.toContainText('신라');
 await expect(strip).not.toContainText('신세계');await expect(strip.locator('[role=status]')).toHaveCount(0);
});

test('verified today survives reload during API outage, while stale cached days stay off the headline',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-10-08T03:00:00Z'));await fixtures(page);await page.goto('/ko/airport');
 const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
 await page.route('**/api/live/duty-free-exchange',r=>r.abort());await page.reload();
 await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await expect(strip.getByTestId('duty-free-rate')).toHaveText('1 USD = 1,343.40원');
 await strip.locator('summary').click();await expect(strip.locator('[role=status]')).toBeVisible();
 await page.clock.setFixedTime(new Date('2026-10-09T03:00:00Z'));await page.reload();await expect(strip).toHaveAttribute('data-state','TODAY_PENDING');await expect(strip.locator('summary')).not.toContainText('1,343');
});
test('a future bank quote cannot promote at midnight without a same-day read',async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T14:59:50Z')});await page.clock.pauseAt(new Date('2026-10-08T14:59:50Z'));await fixtures(page);
 const future={...autoSnapshot.sources[0].observation,serviceDateKst:'2026-10-09',krwPerUnit:1338,verifiedAt:'2026-10-08T14:00:00Z',publicationDateKst:'2026-10-08'};
 await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:{...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,observations:[future]}))}}));
 await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');await expect(strip.locator('summary')).not.toContainText('1,338');
 await strip.locator('summary').focus();await page.keyboard.press('Enter');await expect(strip.locator('[data-rate-day="next"]')).toHaveCount(0);
 await expect(strip.locator('[data-rate-day="today"]')).not.toContainText('1,338.00');
 const rollover=page.waitForResponse(r=>r.url().endsWith('/duty-free-exchange'));
 await page.clock.runFor(10051);await (await rollover).finished();
 await expect(strip).toHaveAttribute('data-state','TODAY_PENDING');await expect(strip).not.toContainText('1,338.00');
 const verifiedAt='2026-10-08T15:00:00Z';
 await page.route('**/api/live/duty-free-exchange',r=>r.fulfill({json:{...autoSnapshot,generatedAt:verifiedAt,todayKst:future.serviceDateKst,sources:autoSnapshot.sources.map(source=>({...source,lastAttemptAt:verifiedAt,observation:{...future,verifiedAt}}))}}));
 await page.clock.runFor(60_100);await expect(strip.locator('summary')).toContainText('1,338.00');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
});
test('midnight stored reads are bounded at twelve, and recover on an existing scheduled read',async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T15:00:00Z')});await page.clock.pauseAt(new Date('2026-10-08T15:00:00Z'));await fixtures(page);
 // A routed request begins before its JSON is consumed and the next timer is
 // armed. Wait for the existing cache write, not just the request counter,
 // before advancing the paused clock again. This leaves production untouched.
 await page.addInitScript(key=>{
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(name,value){original.call(this,name,value);if(name===key)document.documentElement.dataset.rateReadsCompleted=String(Number(document.documentElement.dataset.rateReadsCompleted??0)+1);};
 },DUTY_FREE_CACHE_KEY);
 let reads=0;await page.route('**/api/live/duty-free-exchange',r=>{reads++;return r.fulfill({json:autoSnapshot});});
 await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect.poll(()=>reads).toBe(1);await expect(page.locator('html')).toHaveAttribute('data-rate-reads-completed','1');
 for(let i=0;i<11;i++){await page.clock.runFor(60_100);await expect.poll(()=>reads).toBe(i+2);await expect(page.locator('html')).toHaveAttribute('data-rate-reads-completed',String(i+2));}
 await page.clock.runFor(3*60_000);expect(reads).toBe(12);
 await strip.locator('summary').click();await expect(strip.locator('[data-rate-day="today"]')).toBeVisible();await expect(strip.locator('[data-rate-day="today"]')).toContainText('확인된 환율 없음');
 await page.route('**/api/live/duty-free-exchange',r=>{reads++;return r.fulfill({json:{...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,observation:{...source.observation,serviceDateKst:'2026-10-09',publicationDateKst:'2026-10-08',verifiedAt:'2026-10-08T15:10:00Z'}}))}});});
 await page.clock.runFor(12*60_000+100);await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');expect(reads).toBe(13);
});
test('blocked browser storage still reads today and retains it in memory after failure',async({page})=>{
 await page.addInitScript(()=>{sessionStorage.setItem('koretail:service-guide:entered','1');Object.defineProperty(window,'localStorage',{get(){throw new Error('unavailable');}});});
 await page.clock.install({time:new Date('2026-10-08T03:00:00Z')});await fixtures(page);await page.goto('/ko/airport');
  const notice=page.getByRole('dialog',{name:'뉴 업데이트 공지사항'});await expect(notice).toBeVisible();await notice.getByRole('button',{name:'닫기',exact:true}).click();await expect(notice).not.toBeVisible();
 const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
 await page.route('**/api/live/duty-free-exchange',r=>r.abort());await page.clock.runFor(15*60_000+100);
 await strip.locator('summary').click();await expect(strip.locator('[role=status]')).toBeVisible();await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');
});

test('daytime missing stored data gets three short rechecks then the ordinary cadence, with no provider fetch',async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T03:00:00Z')});await page.clock.pauseAt(new Date('2026-10-08T03:00:00Z'));await fixtures(page);
 let reads=0;const missing={...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,observation:null,lastAttemptStatus:'NEVER'}))};
 await page.route('**/api/live/duty-free-exchange',r=>{reads++;return r.fulfill({json:missing});});
 const providerRequests:string[]=[];page.on('request',r=>{if(/shilladfs|ssgdfs|hddfs|koreaexim/.test(r.url()))providerRequests.push(r.url());});
 const storedReply=()=>page.waitForResponse(response=>new URL(response.url()).pathname==='/api/live/duty-free-exchange');
 const initialReply=storedReply();await page.goto('/ko/airport');await (await initialReply).finished();await expect.poll(()=>reads).toBe(1);await expect(page.getByTestId('airport-duty-free-exchange')).toHaveAttribute('data-collection-status','NEVER');
 for(const [delay,count] of [[30_100,2],[60_100,3],[120_100,4]]){
  const reply=storedReply();await page.clock.runFor(delay);await (await reply).finished();
  // A request counter increments before fetch/json/finally completes. Drain the
  // delivered response before advancing across its request timeout/retry timers.
  await page.evaluate(()=>Promise.resolve());await expect.poll(()=>reads).toBe(count);
 }
 await page.clock.runFor(180_000);expect(reads).toBe(4);expect(providerRequests).toEqual([]);
 await page.route('**/api/live/duty-free-exchange',r=>{reads++;return r.fulfill({json:autoSnapshot});});
 await page.clock.runFor(15*60_000);await expect(page.getByTestId('airport-duty-free-exchange')).toHaveAttribute('data-state','VERIFIED_TODAY');
});

test('known selector block is a visible failure with its next eligibility, not an endless checking claim',async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T03:00:00Z')});await page.clock.pauseAt(new Date('2026-10-08T03:00:00Z'));await fixtures(page);
 let reads=0;const blocked={...autoSnapshot,sources:autoSnapshot.sources.map(source=>({...source,lastAttemptStatus:'BLOCKED',errorCode:'SELECTOR_UNVERIFIED',nextAttemptAt:'2026-10-09T02:30:00Z',observation:{...source.observation,serviceDateKst:'2026-10-07',publicationDateKst:'2026-10-06',verifiedAt:'2026-10-07T02:00:00Z'}}))};
 await page.route('**/api/live/duty-free-exchange',r=>{reads++;return r.fulfill({json:blocked});});
 await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');
 await expect(strip.locator('summary')).toContainText('새 환율을 가져오지 못했어요');await expect(strip.locator('summary')).not.toContainText('확인 중');
 await strip.locator('summary').click();await expect(strip.locator('time[datetime="2026-10-09T02:30:00Z"]')).toBeVisible();
 await page.clock.runFor(5*60_000);expect(reads).toBe(1);
});

test('stored API Retry-After is honored across short rechecks and repeated focus',async({page})=>{
 await page.clock.install({time:new Date('2026-10-08T03:00:00Z')});await page.clock.pauseAt(new Date('2026-10-08T03:00:00Z'));await fixtures(page);
 let reads=0;await page.route('**/api/live/duty-free-exchange',r=>{reads++;return reads===1?r.fulfill({status:429,headers:{'retry-after':'1800'},body:'temporarily limited'}):r.fulfill({json:autoSnapshot});});
 await page.goto('/ko/airport');const strip=page.getByTestId('airport-duty-free-exchange');await expect(strip.locator('summary')).toContainText('환율을 불러오지 못했어요');
 await page.clock.runFor(15*60_000);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));expect(reads).toBe(1);
 await page.clock.runFor(15*60_000+100);await expect(strip).toHaveAttribute('data-state','VERIFIED_TODAY');expect(reads).toBe(2);
});

for (const width of [320, 393, 1440]) test(`home header shows a dated rate without status decorations ${width}`, async ({page}) => {
  await page.setViewportSize({width, height: 900});
  await page.clock.setFixedTime(new Date('2026-10-08T03:00:00Z'));
  await fixtures(page);
  await page.goto('/ko');
  const header = page.locator('.topbar');
  const summary = header.locator('.k-exchange summary');
  await expect(summary.getByTestId('duty-free-rate')).toHaveText('1 USD = 1,343.40원');
  await expect(summary.locator('time')).toHaveText('10/08 11:49 KST');
  await expect(summary).toBeInViewport({ratio: 1});
  await expect(header.locator('.k-exchange details')).not.toHaveAttribute('open');
  const heading = page.locator('.airport-insight-shell > .glance-heading h1');
  await expect(heading).toHaveCSS('font-weight', width<=600?'700':'590');
  await expect(heading).toHaveCSS('font-family', /Pretendard/);
  const decorations = await header.evaluate(node => {
    const mark = node.querySelector('.k-asof');
    const spots = mark ? ['::before','::after'].filter(pseudo => getComputedStyle(mark,pseudo).content !== 'none') : [];
    const greens = Array.from(node.querySelectorAll('.k-header-actions, .k-header-actions *')).filter(el => {
      const css = getComputedStyle(el);
      return [css.color,css.backgroundColor].some(value => {
        const [r,g,b,a] = value.match(/[0-9.]+/g)?.map(Number) ?? [];
        return a !== 0 && g > r + 15 && g > b + 10;
      });
    });
    return {spots, green: greens.length};
  });
  expect(decorations).toEqual({spots: [], green: 0});
  await summary.click();
  await expect(header.locator('.duty-free-close')).toBeVisible();
  await header.locator('.duty-free-close').click();
  await page.clock.setFixedTime(new Date('2026-10-09T03:00:00Z'));
  await page.reload();
  await expect(summary.getByTestId('previous-duty-free-rate')).toHaveText('1 USD = 1,343.40원');
  await expect(summary).toContainText('기준일 2026/10/08');
  await expect(summary).toContainText('11:49 KST');
  await expect(summary.getByTestId('duty-free-rate')).toHaveCount(0);
});

test('a quick round trip across tabs reuses only successful same-day airport data',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.clock.setFixedTime(new Date(autoSnapshot.generatedAt));
 let fx=0,months=0,summaries=0,reports=0;
 const flight={total:10,countries:{CN:10},east:10,west:0,zones:{routes:{CN:[10,0,0]}}};
 await page.route('**/api/**',r=>{
  const u=new URL(r.request().url());
  if(u.pathname.endsWith('/summary')){summaries++;return r.fulfill({json:{...SUMMARY_FIXTURE,generatedAt:autoSnapshot.generatedAt,todayKst:'2026-10-08',serviceDateKst:'2026-10-08'}});}
  if(u.pathname.endsWith('/duty-free-exchange')){fx++;return r.fulfill({json:autoSnapshot})}
  if(u.pathname.endsWith('/airport-months')){
   months++;
   return r.fulfill({json:{status:'READY',month:'2026-10',months:[],data:{months:[]}}});
  }
  if(u.pathname.endsWith('/airport-close')){
   reports++;
   const days=['2026-10-08','2026-10-07','2026-10-01'].map(day=>({day,flights:{T1:flight,T2:flight}}));
   return r.fulfill({json:{day:days[0].day,days,waiting:false}});
  }
  return r.fulfill({json:{status:'UNAVAILABLE'}});
 });
 await page.goto('/ko?terminal=T1');
 const card=page.locator('.k-home .ac-notice');
 const nav=page.locator('.bottom-nav a');
 await expect(card).toContainText('총 10편');
 await expect(page.getByTestId('airport-duty-free-exchange')).toHaveAttribute('data-state','VERIFIED_TODAY');
 await expect.poll(()=>months).toBe(1);
 await nav.last().click();
 await expect(page.locator('.more-section-links')).toBeVisible();
 await nav.first().click();
 await expect(card).toContainText('총 10편');
 await expect(page.getByTestId('airport-duty-free-exchange')).toHaveAttribute('data-state','VERIFIED_TODAY');
 expect({fx,months,summaries,reports}).toEqual({fx:1,months:1,summaries:1,reports:1});
});
