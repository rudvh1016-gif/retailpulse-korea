import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({page}) => {
  await page.route('**/api/**', route => route.fulfill({status:503, json:{status:'UNAVAILABLE'}}));
});

for (const width of [360, 390, 1440]) {
  test('first arrival, comparison and return at ' + width, async ({page}) => {
    await page.setViewportSize({width,height:844});
    await page.goto('/');
    await expect(page).toHaveURL(/\/service-guide(?:\.html)?$/);
    const go = page.getByRole('link',{name:'한눈에 열기'});
    await expect(go).toBeInViewport();
    await expect(go).toHaveAttribute('href','/ko');
    await expect(page.locator('.hero .actions .go')).toHaveAttribute('href','/ko');
    await expect(page.locator('a[href*="entry=glance"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.locator('.hero .copy p')).toContainText('코리테일');
    const luggage=page.locator('.hero .photo img');
    await expect(luggage).toHaveAttribute('alt', /은색 여행 캐리어/);
    await expect(luggage).toHaveAttribute('src','./guide/silver.webp');
    await expect(luggage).not.toHaveAttribute('srcset',/.+/);
    await expect(page.locator('footer')).toContainText('코리테일 KORETAIL');
    await expect(page.locator('footer a[href="/ko/about"]')).toBeVisible();
    await expect(page.locator('.pass[data-nosnippet]')).toContainText('예시');
    await expect(page.locator('.brand img')).toHaveAttribute('src','./kori-welcome-20261216.webp');
    await expect.poll(() => page.locator('.brand img').evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBeGreaterThan(0);
    await page.evaluate(() => {
      const s = document.getElementById('story')!;
      window.scrollTo({top:s.offsetTop - document.querySelector('header')!.offsetHeight +
        (s.offsetHeight - s.children[0].getBoundingClientRect().height) * (innerWidth>780?.46:.72),behavior:'instant'});
    });
    const table = page.locator('.destinations table');
    await expect(table).toBeInViewport();
    await expect(table.locator('.change-rate')).toHaveText(['+1%','△ 2%','+3%']);
    await expect(table.locator('[data-direction=down]')).toHaveCSS('color','rgb(161, 45, 63)');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(go).toBeInViewport();
    await go.click();
    await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
    await expect(page).toHaveURL(/\/ko$/);
    await page.reload();
    await page.getByRole('button',{name:'출근 치트키',exact:true}).click();
    const intro = page.getByRole('link',{name:'서비스 소개',exact:true});
    await expect(intro).toBeVisible();
    await intro.click();
    await expect(go).toBeVisible();
    await page.getByRole('button',{name:'T2',exact:true}).click();
    await expect(page.locator('#area')).toContainText('T2');
  });
}

test('the home link works even before the deferred guide script runs', async({page})=>{
  await page.route('**/guide/guide.js', route=>route.abort());
  await page.goto('/service-guide.html');
  await page.getByRole('link',{name:'한눈에 열기',exact:true}).click();
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(page).toHaveURL(/\/ko$/);
  expect(await page.evaluate(()=>localStorage.getItem('koretail:service-guide:entered'))).toBe('1');
  await page.reload();
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
});

for(const [path,label] of [
  ['/ko?insight=briefing','인천공항 한눈에'],
  ['/ko/airport?terminal=T2#airport-checkpoints-title','인천공항 한눈에'],
  ['/ko/airport-guides/departure-wait','인천공항 한눈에'],
  ['/ko/airport-prepare#arrival-allowances','인천공항 한눈에'],
  ['/shopping-report/index.html','인천공항 한눈에'],
  ['/en','Incheon Airport at a glance'],
  ['/zh/airport','仁川机场一览'],
  ['/ja/airport','仁川空港をひと目で'],
])test('new readers get a localized intro before continuing in place at '+path,async({page})=>{
  await page.setViewportSize({width:320,height:568});
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(path);
  const intro=page.getByRole('dialog',{name:label,exact:true});
  await expect(intro).toBeVisible();
  await expect(intro.locator('img')).toHaveAttribute('src','/kori-welcome-20261216.webp');
  await expect(intro.getByRole('button')).toBeInViewport({ratio:1});
  await expect(page.locator('dialog.update-notice')).not.toBeVisible();
  expect(await intro.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  await intro.getByRole('button').click();
  await expect(intro).not.toBeVisible();
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('koretail:service-guide:entered'))).toBe('1');
  expect(new URL(page.url()).pathname+new URL(page.url()).search+new URL(page.url()).hash).toBe(path);
  await page.reload();
  await expect(intro).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const [path,referer] of [
  ['/ko','https://search.naver.com/'],
  ['/ko?entry=glance','https://www.google.com/'],
  ['/ko?utm_source=threads',''],
]) test('a new external home visit reopens the guide after a previous visit '+path, async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('koretail:service-guide:entered','1'));
  await page.goto(path,referer ? {referer} : {});
  await expect(page).toHaveURL(/\/service-guide(?:\.html)?$/);
  await expect(page.locator('.hero-label')).toHaveText('코리테일 서비스 소개');
  await page.locator('.hero .actions .go').click();
  await expect(page).toHaveURL(/\/ko$/);
  await page.reload();
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
});

test('clicking an external link to the bare domain reopens the introduction', async({page,baseURL})=>{
  const target = new URL('/',baseURL);
  // Use the same scheme as the server. An HTTPS-to-HTTP downgrade loses
  // its referrer at the redirect, unlike the real HTTPS-to-HTTPS journey.
  const source = target.protocol+'//results.example/';
  await page.addInitScript(()=>localStorage.setItem('koretail:service-guide:entered','1'));
  await page.route(source,route=>route.fulfill({
    contentType:'text/html; charset=utf-8',
    body:'<a href="'+target.href+'">코리테일</a>',
  }));
  await page.goto(source);
  await page.getByRole('link',{name:'코리테일'}).click();
  await expect(page).toHaveURL(/\/service-guide(?:\.html)?$/);
  await page.locator('.hero .actions .go').click();
  await expect(page).toHaveURL(/\/ko$/);
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
});

for (const path of ['/ko/airport?terminal=T2#airport-checkpoints-title','/shopping-report/index.html']) {
  test('an external result shows the introduction again without losing the destination '+path, async({page})=>{
    await page.addInitScript(()=>localStorage.setItem('koretail:service-guide:entered','1'));
    await page.goto(path,{referer:'https://www.google.com/'});
    const intro=page.getByRole('dialog',{name:'인천공항 한눈에'});
    await expect(intro).toContainText('코리테일 서비스 소개');
    await intro.getByRole('button').click();
    expect(await page.evaluate(()=>location.pathname+location.search+location.hash)).toBe(path);
    await page.reload();
    await page.waitForLoadState('load');
    await expect(intro).not.toBeVisible();
  });
}

test('a redirect alone does not reopen the guide for a returning reader', async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('koretail:service-guide:entered','1'));
  for(const path of ['/?date=2026-10-01','/ko/hongdae','/ko/tourism-desk/myeongdong']){
    await page.goto(path);
    await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
    await expect(page.locator('#koretail-arrival dialog')).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/ko');
  }
});

test('the home alias leads to the tour and a direct tour link does not ask a second time',async({page})=>{
  await page.goto('/ko/airport-glance');
  await expect(page).toHaveURL(/\/service-guide(?:\.html)?$/);
  await expect(page.locator('.hero-label')).toHaveText('코리테일 서비스 소개');
  await expect(page.locator('.hero .actions a').first()).toHaveText('공항 한눈에');
  await page.locator('.hero a[href="/ko?insight=briefing"]').click();
  await expect(page).toHaveURL(/\/ko\?insight=briefing$/);
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(page.getByRole('dialog')).not.toBeVisible();
});

test('with storage blocked an introduction on a deep link still closes without leaving the page',async({page})=>{
  await page.addInitScript(()=>{for(const name of ['localStorage','sessionStorage'])Object.defineProperty(window,name,{get(){throw new DOMException('blocked','SecurityError');}});});
  await page.goto('/ko/about');
  const intro=page.getByRole('dialog',{name:'인천공항 한눈에'});
  await expect(intro).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page).toHaveURL(/\/ko\/about$/);
});

test('a shared entry shortcut cannot bypass a new visitor’s introduction', async ({ page }) => {
  await page.goto('/ko?entry=glance');
  await expect(page).toHaveURL(/\/service-guide(?:\.html)?$/);
  await page.locator('.hero .actions a').first().click();
  await expect(page).toHaveURL(/\/ko$/);
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated', 'true');
});

test('a failed introduction download releases the destination and preserves the URL',async({page})=>{
  await page.route('**/guide/welcome.js',route=>route.abort());
  await page.goto('/ko/airport?terminal=T2');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(page.locator('html')).not.toHaveAttribute('data-koretail-intro','pending');
  await expect(page).toHaveURL(/\/ko\/airport\?terminal=T2$/);
});

test('a delayed introduction covers the initial page, then returns to the exact requested view',async({page})=>{
  let resume!:()=>void;
  const gate=new Promise<void>(resolve=>{resume=resolve;});
  await page.route('**/guide/welcome.js',async route=>{await gate;await route.continue();});
  try {
    await page.goto('/ko/airport?terminal=T2#airport-checkpoints-title',{waitUntil:'domcontentloaded'});
    await expect(page.locator('html')).toHaveAttribute('data-koretail-intro','pending');
    expect(await page.locator('#koretail-arrival').evaluate(node=>getComputedStyle(node,'::before').position)).toBe('fixed');
  } finally {resume();}
  const intro=page.getByRole('dialog',{name:'인천공항 한눈에'});
  await intro.getByRole('link',{name:'공항 한눈에',exact:true}).click();
  await expect(page).toHaveURL(/\/ko$/);
  await page.goBack();
  await expect(page).toHaveURL(/airport\?terminal=T2#airport-checkpoints-title$/);
  await expect(intro).not.toBeVisible();
});

for (const scenario of ['standalone','same site','tracking link']) {
  test('first Korean home visit via '+scenario, async({page,baseURL})=>{
    if(scenario==='standalone') await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
    const path=scenario==='tracking link'?'/ko?utm_source=share&fbclid=test':'/ko';
    await page.goto(path,scenario==='same site'?{referer:baseURL+'/ko'}:{});
    await expect(page.locator('header .go')).toBeVisible();
    await page.locator('header .go').click();
    await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
    await page.goto(path);
    if (scenario==='tracking link') {
      await expect(page).toHaveURL(/\/service-guide(?:\.html)?$/);
      await page.locator('header .go').click();
    }
    await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  });
}

test('blocked storage does not cause a redirect loop',async({page})=>{
  await page.addInitScript(()=>{Storage.prototype.setItem=()=>{throw new DOMException('disabled')}});
  await page.goto('/ko');
  await expect(page.locator('header .go')).toBeVisible();
  await page.locator('header .go').click();
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(page).toHaveURL(/\/ko$/);
});

test('reduced motion keeps every example available by button',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/service-guide.html');
  await page.getByRole('button',{name:/어디로 가는 편/}).click();
  await expect(page.locator('.destinations')).toBeVisible();
  await expect(page.locator('.story .pin')).toHaveCSS('position','relative');
});

test('the first chart compares individual hours and changes the terminal peak', async ({page})=>{
  await page.goto('/service-guide.html');
  const chart=page.locator('.pass');
  const count=chart.locator('#people');
  await expect(count).toHaveText('9,163명');
  await expect(chart.locator('#hour-diff')).toHaveText('06시보다 1,242명 많아요');
  await chart.getByRole('button',{name:'한 시간 후'}).click();
  await expect(count).toHaveText('8,421명');
  await expect(chart.locator('#hour-diff')).toHaveText('07시보다 742명 적어요');
  await chart.getByRole('button',{name:/가장 붐비는 7시/}).click();
  await expect(count).toHaveText('9,163명');
  await chart.getByRole('button',{name:'T1과 탑승동 예보'}).click();
  await expect(count).toHaveText('5,223명');
  await chart.getByRole('button',{name:'T2 예보'}).click();
  await expect(count).toHaveText('4,584명');
  const slider=chart.getByRole('slider');
  await slider.press('Home');
  await expect(count).toHaveText('0명');
  await expect(chart.locator('#earlier')).toBeDisabled();
  await slider.press('End');
  await expect(chart.locator('#later')).toBeDisabled();
  await slider.press('ArrowLeft');
  await expect(count).toHaveText('79명');
});

test('only entering the dashboard completes the tour, even for prior readers',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('koretail-notice:november-passengers-20261207-v1:until', String(Date.UTC(2099,0,1))));
  await page.goto('/ko');
  await expect(page).toHaveURL(/service-guide(\.html)?$/);
  expect(await page.evaluate(()=>localStorage.getItem('koretail:service-guide:entered'))).toBeNull();
  await page.goto('/ko');
  await expect(page.locator('header .go')).toBeVisible();
  await page.locator('header .go').click();
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await page.evaluate(()=>sessionStorage.clear());
  await page.goto('/ko');
  await expect(page).toHaveURL(/\/ko$/);
  await page.goto('/service-guide.html');
  await expect(page.locator('header .go')).toBeVisible();
});

for (const width of [320,390,393,1440]) test('one-line peak and shift preview at '+width, async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/service-guide.html');
  await page.evaluate(()=>document.fonts.ready);
  const hour=await page.locator('#hour').boundingBox(), count=await page.locator('#count').boundingBox();
  expect(hour!.y+hour!.height).toBeGreaterThan(count!.y);
  expect(hour!.x+hour!.width).toBeLessThan(count!.x);
  if(width<900) await page.locator('.menu-toggle').click();
  await page.locator('nav a[href="#briefing"]').click();
  await page.selectOption('#shift-place','2');
  await page.selectOption('#shift-span','12');
  await expect(page.locator('#high-time')).toHaveText('17:00 – 18:00');
  await expect(page.locator('#high-num')).toHaveText('2,363명');
  await page.locator('.brief-next').click();
  await expect(page.locator('#shift-flights')).toHaveText('122편');
  await expect(page.locator('.country-list b')).toHaveText(['42편','16편','11편']);
  await page.locator('.brief-next').click();
  const tabs=page.locator('.industry-list button');
  await expect(tabs).toHaveText(['뷰티','패션','주류','담배','식음료']);
  const replies=new Set<string>();
  for (const [index,term] of ['테스터 밑면','품번','700mL','도착지 세관','바리스타'].entries()){
    await tabs.nth(index).click();
    await expect(tabs.nth(index)).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('.industry-list [aria-pressed=true]')).toHaveCount(1);
    await expect(page.locator('.check-lines strong')).toHaveCount(2);
    await expect(page.locator('.check-lines')).toContainText(term);
    const phrase=page.locator('#store-phrase');
    const reply=await phrase.innerText();
    expect(reply).toMatch(/^“.+”$/);
    const fits=await phrase.evaluate(el=>{
      const range=document.createRange();
      range.selectNodeContents(el);
      const text=range.getBoundingClientRect();
      const box=el.parentElement!.getBoundingClientRect();
      return text.height<=parseFloat(getComputedStyle(el).lineHeight)+1
        && text.left>=box.left-1 && text.right<=box.right+1;
    });
    expect(fits,reply+' should fit on one line').toBe(true);
    replies.add(reply);
  }
  expect(replies.size).toBe(5);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.locator('.brief-bottom a')).toHaveAttribute('href','/ko?insight=briefing');
});

for (const [width,height] of [[375,667],[390,844]]) {
  test('mobile scroll advances and reverses the tour at '+width, async ({page})=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto('/service-guide.html');
    await page.evaluate(()=>document.fonts.ready);
    const scroll = (selector:string, fraction:number) => page.locator(selector).evaluate((node:HTMLElement,f)=>{
      const pin = node.firstElementChild as HTMLElement;
      const top = node.offsetTop - document.querySelector('header')!.offsetHeight;
      window.scrollTo({top:top + (node.offsetHeight-pin.offsetHeight)*f, behavior:'instant'});
    },fraction);
    const story = page.locator('.story .pin');
    await expect(story).toHaveCSS('position','sticky');
    for(const [index,f] of [.1,.38,.68].entries()){
      await scroll('.story',f);
      await expect(story.locator('.step').nth(index)).toHaveAttribute('aria-pressed','true');
      await expect(story.locator('.screen.on strong')).toHaveText(['96,447명','11분','528편'][index]);
    }
    await scroll('.story',.99);
    await expect(story.locator('.float')).toHaveCSS('opacity','1');
    await expect(story.locator('.bridge')).toHaveCSS('opacity','1');
    const row = page.locator('.gallery .row');
    const current = () => row.evaluate(el=>Math.round(el.scrollLeft/(el.scrollWidth-el.clientWidth)*4));
    await expect(page.locator('.gallery .pin')).toHaveCSS('position','sticky');
    for(const [index,f] of [.03,.28,.5,.72,.96].entries()){
      await scroll('.gallery',f);
      await expect.poll(current).toBe(index);
      await expect(row.locator('a').nth(index)).toBeInViewport({ratio:.95});
    }
    await scroll('.gallery',.5);
    await expect.poll(current).toBe(2);
    await page.getByRole('button',{name:'다음 카드'}).click();
    await expect.poll(current).toBe(3);
    await scroll('.end',.97);
    await expect(page.locator('.end-actions')).toHaveCSS('opacity','1');
    for(const [index,f] of [.1,.38,.64,.9].entries()){
      await scroll('#briefing',f);
      await expect(page.locator('.brief-choices button').nth(index)).toHaveAttribute('aria-pressed','true');
      await expect(page.locator('.brief-bottom .go')).toBeInViewport({ratio:.98});
    }
    await scroll('.story',.03);
    await expect(story.locator('.screen.on strong')).toHaveText('96,447명');
    const phone = story.locator('.phone');
    const motion = page.getByRole('group',{name:'스크롤 효과'});
    const menu = page.getByRole('button',{name:'소개 메뉴 열기'});
    await scroll('.story',.49);
    const destinations=story.locator('.screen').last();
    const atTurn = () => destinations.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m42);
    await expect.poll(atTurn).toBeGreaterThan(40);
    await menu.click();
    await expect(motion.getByRole('button',{name:'강하게'})).toHaveAttribute('aria-pressed','true');
    await motion.getByRole('button',{name:'기본'}).click();
    await expect.poll(atTurn).toBe(0);
    await page.reload();
    await menu.click();
    await expect(motion.getByRole('button',{name:'기본'})).toHaveAttribute('aria-pressed','true');
    await motion.getByRole('button',{name:'강하게'}).click();
    await scroll('.gallery',.39);
    const tilted = () => row.locator('a').nth(1).evaluate(el=>Math.abs(new DOMMatrix(getComputedStyle(el).transform).m13));
    await expect.poll(tilted).toBeGreaterThan(.08);
    await scroll('.gallery',.28);
    await expect.poll(tilted).toBeLessThan(.02);
    await scroll('.story',.49);
    await expect.poll(atTurn).toBeGreaterThan(40);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(phone).toHaveCSS('transform','none');
    await expect(destinations).toHaveCSS('transform','none');
    await menu.click();
    await expect(motion).toBeHidden();
    await expect(story).toHaveCSS('position','relative');
    await expect(page.locator('.gallery .pin')).toHaveCSS('position','relative');
    await expect(page.locator('.gallery .row')).toHaveCSS('transform','none');
    await expect(page.locator('.brief-pin')).toHaveCSS('position','static');
  });
}

for (const width of [320, 390, 1440]) {
  test('office report follows store prep in the same row at '+width, async ({page})=>{
    await page.setViewportSize({width,height:width===320?568:844});
    if(width===320) await page.emulateMedia({reducedMotion:'reduce'});
    await page.addInitScript(()=>localStorage.setItem('koretail-report-v1-office','untouched'));
    await page.goto('/service-guide.html#briefing');
    const tour=page.locator('#briefing');
    const tabs=tour.locator('.brief-choices button');
    await expect(tabs).toHaveText(['근무 시간','출발편','매장 준비','본사 보고']);
    expect(await tabs.evaluateAll(items=>new Set(items.map(b=>b.getBoundingClientRect().top)).size)).toBe(1);
    await expect(page.locator('main > #office')).toHaveCount(0);
    const report=tour.locator('#office'), sheet=report.locator('.office-sheet');
    await tabs.nth(2).click();
    await expect(report).toBeHidden();
    await tabs.last().click();
    await expect(tabs.last()).toHaveAttribute('aria-pressed','true');
    await expect(tour.locator('.store-scene')).toBeHidden();
    await expect(tour.getByText('본사에 보낼 보고서도',{exact:false})).toBeInViewport();
    await expect(sheet).toContainText('224편');
    await expect(sheet).toContainText('09:00–10:00');
    await expect(tour.locator('.brief-bottom .go')).toHaveAttribute('href','/ko?insight=briefing');
    const preview=page.getByRole('dialog'), open=report.getByRole('button',{name:'공유 문구 보기'});
    await open.click();
    await expect(preview).toBeVisible();
    const text=preview.locator('pre');
    for(const part of ['공항 매장 근무 보고','2026-12-16 · T2','09:00–10:00 · 28편','일본행 83편','중국 본토행 40편','미국행 20편','베트남행 15편','대만행 11편','태국행 9편','△ 21편 (△ 9%)','△ 18.4편 (△ 8%)','인천국제공항공사 운항자료 수집','2026년 12월 16일 18:28 KST']) {
      await expect(text).toContainText(part);
    }
    expect(await text.textContent()).toContain('\n\n인천국제공항공사 운항자료 수집\n2026년 12월 16일 18:28 KST');
    expect(await text.locator('.office-stamp').evaluate(el=>el.getClientRects().length)).toBe(1);
    expect(await text.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect(text).not.toContainText('본사 요청 사항');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    await report.getByLabel('주요 목적지').uncheck();
    await report.getByLabel('지난주·전월 비교').uncheck();
    await report.getByLabel('현장 메모').check();
    await expect(sheet.locator('#office-destinations')).toBeHidden();
    await expect(sheet.locator('#office-comparison')).toBeHidden();
    await expect(sheet.locator('#office-notes')).toBeVisible();
    await expect(sheet.locator('#office-notes')).toContainText('본사 요청 사항');
    await open.click();
    await expect(text).not.toContainText('83편');
    await expect(text).not.toContainText('지난주');
    for(const title of ['현장 상황','완료한 조치','본사 요청 사항']) await expect(text).toContainText(title);
    expect(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await preview.getByRole('button',{name:'닫기'}).click();
    await expect(preview).toBeHidden();
    await tour.locator('.brief-next').click();
    await expect(tabs.first()).toHaveAttribute('aria-pressed','true');
    await expect(report).toBeHidden();
    await page.goto('/service-guide.html#office');
    await expect(tabs.last()).toHaveAttribute('aria-pressed','true');
    await expect(report).toBeInViewport();
    expect(await page.evaluate(()=>localStorage.getItem('koretail-report-v1-office'))).toBe('untouched');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  });
}

test('desktop motion follows scrolling in both directions and respects reduced motion',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/service-guide.html#office');
  await expect(page.locator('#briefing #office')).toBeInViewport();
  const seek=(section:string,at:number)=>page.locator(section).evaluate((el:HTMLElement,f)=>{
    const pin=el.firstElementChild as HTMLElement;
    window.scrollTo({top:el.offsetTop-document.querySelector('header')!.offsetHeight+f*(el.offsetHeight-pin.offsetHeight),behavior:'instant'});
  },at);
  const turn=(selector:string)=>page.locator(selector).evaluate(el=>Math.abs(new DOMMatrix(getComputedStyle(el).transform).m13));
  for(const f of [.18,.29,.18]){
    await seek('.story',f);
    if(f===.29) await expect.poll(()=>turn('.phone')).toBeLessThan(.01);
    else await expect.poll(()=>turn('.phone')).toBeGreaterThan(.2);
  }
  await seek('.story',.37);
  await expect.poll(()=>page.locator('.screen').last().evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m42)).toBeGreaterThan(60);
  await seek('.compare',.12);
  const bars=page.locator('.large i');
  const growth=()=>bars.evaluateAll(list=>list.map(b=>new DOMMatrix(getComputedStyle(b).transform).m22));
  await expect.poll(async()=>{const v=await growth();return v[0]-v[v.length-1]}).toBeGreaterThan(.25);
  await seek('.compare',.8);
  await expect.poll(async()=>Math.min(...await growth())).toBe(1);
  await seek('.gallery',.5);
  await expect.poll(()=>turn('.gallery .card:first-child')).toBeGreaterThan(.1);
  await seek('#briefing',.9);
  await expect(page.locator('.office-open')).toBeInViewport();
  await seek('#briefing',.64);
  await expect(page.locator('.store-scene')).toBeVisible();
  await expect(page.locator('#office')).toBeHidden();
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const selector of ['.phone','.gallery .card:first-child','.photoend','.board','.large i:first-child']){
    await expect(page.locator(selector)).toHaveCSS('transform','none');
  }
});

test('the Korean about page links to the original wait-time sources on mobile', async ({ page }) => {
  await page.setViewportSize({width:360,height:800});
  await page.goto('/ko/about');
  const intro = page.getByRole('dialog',{name:'인천공항 한눈에'});
  await intro.getByRole('button').click();
  const sources = page.getByRole('region',{name:'코리테일 자료와 출처'});
  await expect(sources).toContainText('더 이상 제공하지 않습니다');
  await expect(sources.getByRole('link',{name:'월별 여객 통계'})).toHaveAttribute('href','/ko/airport-guides/monthly-passengers');
  await expect(sources.getByRole('link',{name:'koretaildata.com'})).toHaveAttribute('href','/ko');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await sources.getByRole('link',{name:'출국장 대기시간 안내'}).click();
  await expect(page).toHaveURL(/\/ko\/airport-guides\/departure-wait$/);
  await expect(page.getByRole('link',{name:'인천공항 T1 실시간 출국장 대기'})).toBeVisible();
  await expect(page.getByRole('link',{name:'인천공항 T2 실시간 출국장 대기'})).toBeVisible();
});
