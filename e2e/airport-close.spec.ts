import { expect, test } from '@playwright/test';
import { SUMMARY_FIXTURE } from './summary-fixture';

test('a full-day airport close leads with terminal movement and loads passengers only on open', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
  const dates = ['2026-08-30', '2026-08-29', '2026-08-23'];
  const airport = (total: number) => ({
    total,
    east: total - 5,
    west: 6,
    zones: { routes: { JP: [total-6,5,1], US: [0,0,0] } },
    countries: { US: 5, JP: total - 5, CN: 0, VN: 0, TW: 0, TH: 0, HK: 0, SG: 0, AU: 0, CA: 0, PH: 0, MY: 0 },
  });
  const days = dates.map((day, i) => ({
    day,
    flights: { T1: airport([18, 21, 18][i]), T2: airport([25, 19, 22][i]) },
  }));
  let hourReads = 0;
  await page.route('**/api/**', (route) => route.fulfill({ json: { status: 'UNAVAILABLE', data: null } }));
  await page.route('**/api/live/summary*', (route) => route.fulfill({ json: SUMMARY_FIXTURE }));
  await page.route('**/api/live/airport-close*', (route) => {
    if (new URL(route.request().url()).searchParams.get('view') === 'hours') {
      hourReads++;
      const hours = dates.map((_,i) => ({ T1: [1, 2, 3, 4, 5, 6], T2: [6, 5, 4, 3, i===1?5:2, 1] }));
      return route.fulfill({ json: { day: dates[0], days: hours } });
    }
    return route.fulfill({ json: { day: dates[0], waiting: false, days } });
  });
  await page.goto('/ko?terminal=T2&date=2026-08-31');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated', 'true');
  await page.locator('.k-home .k-tabs').getByRole('button', { name: 'T2', exact: true }).click();
  await page.emulateMedia({colorScheme:'dark'});
  await page.locator('#kr-launch').click();
  await expect(page.locator('dialog.kr-pop[open]')).toHaveCSS('background-color','rgb(255, 255, 255)');
  await page.keyboard.press('Escape');
  const notice = page.locator('.k-home .ac-notice');
  await expect(notice).toContainText('동편·중앙 일본행 6편 증가');
  await expect(notice).toContainText('서편·중앙 일본행 변동 없음');
  await expect(notice).toContainText('노선별 증감과 시간대별 여객 보기');
  await expect(notice.locator('.ac-bars>span')).toHaveCount(5);
  await expect(notice.locator('.ac-bars>[data-highlight]')).toHaveCSS('height', '38px');
  await expect(notice.locator('.ac-bars>[data-highlight]')).toHaveCSS('background-color','rgb(18, 111, 232)');
  await expect(notice.locator('.ac-bars>span:not([data-highlight])').first()).toHaveCSS('background-color','rgb(207, 226, 255)');
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    expect(await notice.evaluate(el=>[el,...el.querySelectorAll('.ac-headline,.ac-opposite,.ac-explore')].every(x=>x.scrollWidth<=x.clientWidth+1))).toBeTruthy();
  }
  await expect(notice.locator('.ac-meta')).toContainText('총 25편');
  await expect(notice).not.toContainText('03시부터 조회');
  expect(hourReads).toBe(0);
  await notice.click();
  const dialog = page.locator('dialog.kr-modal[open]');
  await expect(dialog).toBeVisible();
  const dismiss=dialog.getByRole('button',{name:'닫기',exact:true});
  await expect(dialog.locator('h2')).toBeFocused();
  await expect(dismiss).toHaveCSS('width','44px');
  await expect(dismiss.locator('svg')).toHaveCSS('border-radius','50%');
  await page.keyboard.press('Tab');
  await expect(dismiss).toBeFocused();
  await expect(dismiss.locator('svg')).toHaveCSS('outline-style','solid');
  await dismiss.click();
  await expect(dialog).toBeHidden();
  await page.locator('#wait-settings').click();
  await expect(dialog.locator('h2')).toBeFocused();
  await expect(dialog.locator('h2')).toHaveText('출국장 알림');
  expect(await dismiss.evaluate(el=>el.closest('dialog')!.getBoundingClientRect().right-el.getBoundingClientRect().right)).toBeLessThan(24);
  await dismiss.click();
  await expect(dialog).toBeHidden();
  await notice.click();
  await expect(dialog.getByRole('button',{name:/전월 마감/})).toBeVisible();
  await expect(dialog.locator('table')).toHaveCount(0);
  expect(hourReads).toBe(0);
  await page.setViewportSize({width:320,height:680});
  const period = dialog.locator('.kr-option.sand small');
  await expect(dialog.locator('.kr-choice > button')).toHaveCount(2);
  await expect(period).toHaveText('8/30 MTD · 월 선택');
  expect(await period.evaluate(el=>el.scrollWidth<=el.clientWidth && el.clientHeight<=parseFloat(getComputedStyle(el).lineHeight)+1)).toBe(true);
  await page.setViewportSize({width:390,height:844});
  await dialog.locator('.kr-option').first().click();
  await expect(dialog.locator('.kr-hero')).toContainText('25편');
  await expect(dialog.locator('.kr-card table')).toContainText('미국행');
  await expect(dialog.locator('.kr-card table')).toContainText('유럽행');
  await expect(dialog.locator('.kr-text')).toHaveCount(0);
  await dialog.getByRole('button',{name:'전체',exact:true}).click();
  await expect(dialog.locator('.kr-hero')).toContainText('43편');
  await dialog.locator('.kr-pax-entry').click();
  await expect(dialog.locator('.kr-pax-total')).toContainText('42명');
  await expect(dialog.locator('.kr-pax-list tbody tr')).toHaveCount(6);
  await expect(dialog.locator('.kr-passengers')).not.toContainText('출발편');
  await expect(dialog.locator('.kr-passengers')).not.toContainText('탑승구');
  await dialog.getByRole('button',{name:/전주 같은 요일/}).click();
  await expect(dialog.locator('.kr-pax-list thead')).toContainText('전주 대비');
  await page.setViewportSize({width:320,height:680});
  expect(await dialog.locator('.kr-pax-list').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog.locator('.kr-pax-entry')).toBeVisible();
  await expect.poll(()=>hourReads).toBe(1);
  await dialog.locator('.kr-cta').click();
  await expect(dialog.locator('.kr-zone')).toHaveCount(2);
  await expect(dialog.locator('.kr-text')).toContainText('43편');
  const hours=dialog.locator('.kr-hour-report');
  await expect(hours).toContainText('42명');
  await expect(hours).toContainText('16–21시');
  await expect(hours).toContainText('30%');
  await expect(hours.locator('table')).toHaveCount(0);
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    writeText:async(text:string)=>{document.body.dataset.reportCopy=text.replaceAll('\u00a0',' ');},
  }}));
  await dialog.locator('.kr-cta').click();
  await expect(page.locator('body')).toHaveAttribute('data-report-copy',/16–21시 · △ 3명 \(△ 30%\)/);
  expect(await page.locator('body').getAttribute('data-report-copy')).not.toContain('00–06시');
  await hours.getByRole('button').click();
  await expect(hours.locator('tbody tr')).toHaveCount(6);
  await expect(hours.locator('tbody tr').nth(4)).toContainText('30%');
  await expect(dialog.locator('.kr-cta')).toContainText('6개 구간 포함해 복사');
  await dialog.locator('.kr-cta').click();
  await expect(page.locator('body')).toHaveAttribute('data-report-copy',/16–21시 7명 · △ 3명 \(△ 30%\)/);
  for (const width of [320, 390]) {
    await page.setViewportSize({width, height: 844});
    expect(await hours.locator('td,th,.kr-highlights span,.kr-highlights small').evaluateAll(nodes=>nodes.every(el=>{
      const range=document.createRange();
      range.selectNodeContents(el);
      const rect=range.getBoundingClientRect();
      return rect.height<parseFloat(getComputedStyle(el).fontSize)*1.6 && el.scrollWidth<=el.clientWidth+1;
    }))).toBe(true);
    const metrics = dialog.locator('.kr-zone .kr-metric');
    await expect(metrics).toHaveCount(12);
    expect(await metrics.evaluateAll(items => items.every(item => {
      const range = document.createRange();
      range.selectNodeContents(item);
      const row = item.parentElement!.getBoundingClientRect();
      const rect = range.getBoundingClientRect();
      return rect.height < parseFloat(getComputedStyle(item).lineHeight) * 1.5 &&
        rect.left >= row.left - 1 && rect.right <= row.right + 1;
    }))).toBe(true);
  }
  await dialog.getByRole('button',{name:'T1',exact:true}).click();
  await expect(dialog.locator('.kr-text')).toContainText('18편');
  await expect(hours).toContainText('21명');
  await expect(hours).toContainText('변동 없음');
  expect(hourReads).toBe(1);
  await page.keyboard.press('Escape');
  await expect(dialog.locator('.kr-hero')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog.locator('.kr-option')).toHaveCount(2);
  await dialog.getByRole('button',{name:/전월 마감/}).click();
  await expect(dialog.locator('.kr-period strong')).toHaveText('8월 30일 MTD');
  await expect(dialog.locator('.kr-period span')).toHaveText('7월 마감 대비');
  await dialog.getByLabel('마감 월 선택').selectOption('2026-07');
  await expect(dialog.locator('.kr-period strong')).toHaveText('7월 마감');
  await expect(dialog.locator('.kr-period span')).toHaveText('6월 마감 대비');
  await dialog.getByLabel('마감 월 선택').selectOption('2026-06');
  await expect(dialog.locator('.kr-period strong')).toHaveText('6월 마감');
  await expect(dialog.locator('.kr-period span')).toHaveText('5월 마감 대비');
  await page.keyboard.press('Escape');
  await dialog.getByRole('button',{name:/전월 마감/}).click();
  await expect(dialog.locator('.kr-period strong')).toHaveText('8월 30일 MTD');
  await page.keyboard.press('Escape');
  await expect(dialog.locator('.kr-option')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('More persists an explicit palette and follows the device only in system mode',async({page})=>{
 await page.setViewportSize({width:320,height:700});
 await page.emulateMedia({colorScheme:'dark'});
 await page.route('**/api/**',route=>route.fulfill({json:{status:'UNAVAILABLE'}}));
 await page.goto('/ko/more?place=airport');
 const mode=page.locator('.kt-appearance');
 const html=page.locator('html');
 await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
 await expect(html).toHaveAttribute('data-theme','light');
 await mode.getByRole('button',{name:'기기 설정'}).click();
 await expect(html).toHaveAttribute('data-theme','dark');
 await mode.getByRole('button',{name:'라이트'}).click();
 await expect(html).toHaveAttribute('data-theme','light');
 await page.reload();
 await expect(mode.getByRole('button',{name:'라이트'})).toHaveAttribute('aria-pressed','true');
 await mode.getByRole('button',{name:'다크'}).click();
 await page.emulateMedia({colorScheme:'light'});
 await expect(html).toHaveAttribute('data-theme','dark');
 await mode.getByRole('button',{name:'기기 설정'}).click();
 await expect(html).toHaveAttribute('data-theme','light');
 await page.emulateMedia({colorScheme:'dark'});
 await expect(html).toHaveAttribute('data-theme','dark');
});

test('commute tools open without waiting for the flight and FX transports',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>localStorage.setItem('koretail:service-guide:entered','1'));
 await page.route('**/api/**',r=>r.fulfill({json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',r=>r.fulfill({json:SUMMARY_FIXTURE}));
 let release!:()=>void;
 const hold=new Promise<void>(resolve=>{release=resolve});
 await page.route(/\/api\/live\/(flights|duty-free-exchange\/recent)\b/,async r=>{await hold;await r.abort()});
 try{
  await page.goto('/ko?entry=glance',{waitUntil:'domcontentloaded'});
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  for(const kind of ['store','brief','day']){
   await page.locator('#kr-launch').click();await page.locator('[data-work='+kind+']').click();
   const ui=page.frameLocator('#kr-tools-v5 iframe');
   await expect(ui.locator('#main .scene')).toBeVisible({timeout:5000});
   if(kind==='store')await expect(ui.locator('.setArea')).toBeVisible();
   if(kind==='brief'){await ui.locator('#discount').fill('37');await expect(ui.locator('#quoteTotal')).toContainText('$63')}
   if(kind==='day'){
    await ui.getByRole('button',{name:'출입증 발급 전',exact:true}).click();
    await expect(ui.locator('#askText')).toContainText('사진 촬영');
    await ui.locator('dialog [data-act=close]').first().click();
    await expect(ui.locator('dialog')).toBeHidden();
   }
   await ui.locator('.gohome').click();
   await expect(page.locator('#kr-tools-v5')).toHaveCount(0);
  }
 }finally{release()}
});

test('yesterday MTD and T2 integration share the report without leaking scope or labels',async({page})=>{
 await page.setViewportSize({width:320,height:680});
 await page.clock.setFixedTime(new Date('2026-12-22T10:00:00+09:00'));
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async(s:string)=>document.body.dataset.copied=s}}));
 let reads=0;
 await page.route('**/api/**',r=>{
  const u=new URL(r.request().url());
  if(u.pathname.endsWith('/summary'))return r.fulfill({json:{...SUMMARY_FIXTURE,todayKst:'2026-12-22',serviceDateKst:'2026-12-22',generatedAt:'2026-12-22T01:00:00.000Z'}});
  if(u.searchParams.get('view')==='t2-integration'){
   reads++;
   const w=(days:number,n:number)=>({total:days*n,days,area:[days*n,0],routes:{CN:[days*n,0,0]}});
   return r.fulfill({json:{day:'2026-12-21',windows:[w(5,12),w(16,10)],cohort:null,
    forecast:{day:'2026-12-21',days:[{T2:[12,6,6,6,6,6]},{T2:[10,6,6,6,6,6]}]}}});
  }
  return r.fulfill({json:{status:'UNAVAILABLE'}});
 });
 await page.goto('/ko?date=2026-12-22');
 await page.locator('.k-home .ac-notice').first().click();
 const dialog=page.locator('dialog.kr-modal[open]');
 await expect(dialog.locator('.sand small')).toHaveText('12/21 MTD · 월 선택');
 expect(reads).toBe(0);
 await dialog.locator('.kr-integration').click();
 await expect(dialog.locator('.kr-hero')).toContainText('12편');
 await expect(dialog.locator('.kr-hero')).toContainText('+20.0%');
 await expect(dialog.locator('.kr-compare-dates')).toContainText('12/17~12/21');
 await expect(dialog.locator('.kr-tabs')).toHaveCount(0);
 await dialog.locator('.kr-hour-report button').click();
 await expect(dialog.locator('.kr-hour-report tbody tr')).toHaveCount(6);
 await dialog.locator('.kr-cta').click();
 await dialog.locator('.kr-cta').click();
 const text=(await page.locator('body').getAttribute('data-copied'))?.replaceAll('\u00a0',' ');
 expect(text).toContain('12/1~12/16 대비');
 expect(text).toContain('통합 전 대비');
 expect(text).not.toMatch(/전월 대비|T1|전주 대비/);
 expect(reads).toBe(1);
 await dialog.locator('.kr-back').click();await dialog.locator('.kr-back').click();
 await dialog.locator('.kr-integration').click();
 await expect(dialog.locator('.kr-hero')).toContainText('12편');
 await dialog.locator('.kr-back').click();
 expect(reads).toBe(1);
 await dialog.locator('.sand').click();
 await expect(dialog.locator('.kr-period strong')).toHaveText('12월 21일 MTD');
 await expect(dialog.locator('.kr-period span')).toHaveText('11월 마감 대비');
});
