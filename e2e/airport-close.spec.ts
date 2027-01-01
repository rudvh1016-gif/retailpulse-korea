import { expect, test } from '@playwright/test';
import { SUMMARY_FIXTURE } from './summary-fixture';

test('a full-day airport close leads with terminal movement and loads passengers only on open', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
  const dates = ['2026-08-31', '2026-08-30', '2026-08-24'];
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
  await expect(dialog.locator('.kr-option').first()).toContainText('8/31 예정 · 8/30 마감 대비');
  await expect(period).toHaveText('8/30 MTD · 월 선택');
  expect(await period.evaluate(el=>el.scrollWidth<=el.clientWidth && el.clientHeight<=parseFloat(getComputedStyle(el).lineHeight)+1)).toBe(true);
  await page.setViewportSize({width:390,height:844});
  await dialog.locator('.kr-option').first().click();
  await expect(dialog.locator('.kr-hero')).toContainText('25편');
  await expect(dialog.locator('.kr-flight-value small')).toContainText('+31.6%');
  const japan=dialog.locator('tbody tr').filter({hasText:'일본행'}).first();
  await expect(japan.locator('td small')).toHaveText(['(+42.9%)','(0%)']);
  await expect(dialog.locator('.kr-month-routes tbody tr').last().locator('td small')).toHaveText(['(+42.9%)','(0%)']);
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
   const w=(days:number,n:number)=>({total:days*n,days,area:[days*n,0],routes:{CN:[days*n-3,0,0],US:days===5?[2,1,0]:[7,3,0]}});
   return r.fulfill({json:{day:'2026-12-21',period:u.searchParams.get('period')??undefined,windows:[w(5,12),w(16,10)],cohort:null,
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
 const tiny=dialog.locator('.kr-month-routes td b').filter({hasText:'0.1편 미만'});
 await expect(tiny).toHaveCount(2);
 for(const width of [320,390]){
  await page.setViewportSize({width,height:680});
  await page.evaluate(()=>document.fonts.ready);
  await expect.poll(()=>tiny.evaluateAll(nodes=>nodes.map(node=>{
   const cell=node.closest('td')!.getBoundingClientRect();
   const range=document.createRange();
   range.selectNodeContents(node.firstChild!);
   const value=range.getBoundingClientRect();
   range.selectNodeContents(node.querySelector('small')!);
   const rate=range.getBoundingClientRect();
   const inline=value.left>=cell.left-1 && rate.right<=cell.right+1 &&
    rate.left>=value.right-1 && Math.abs(value.bottom-rate.bottom)<4;
   return inline ? 'inline' : {value,rate,cell};
  }))).toEqual(['inline','inline']);
 }
 await page.setViewportSize({width:320,height:680});
 await expect(dialog.locator('.kr-compare-dates')).toContainText('12/17~12/21');
 await expect(dialog.locator('.kr-tabs')).toHaveCount(0);
 await expect(dialog.locator('.kr-range')).toContainText('통합 기준일 2026.12.17');
 const trigger=dialog.locator('.kr-range strong');
 await expect(trigger).toHaveText('기간 선택');
 expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await trigger.click();
 const picker=dialog.locator('.kr-picker');
 await expect(picker.getByText('통합 전후')).toHaveAttribute('aria-pressed','true');
 await picker.getByText('최근 7일').click();
 await expect(picker.locator('[aria-pressed=true]')).toHaveText('최근 7일');
 await picker.getByRole('checkbox').check();
 await expect(picker.getByLabel('기준 시작일')).toHaveValue('2026-12-08');
 await picker.getByText('취소').click();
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

test('missing destination matrix never blocks totals, passenger detail or copy, and recovers on retry',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async(s:string)=>document.body.dataset.copied=s}}));
 const dates=['2026-08-31','2026-08-30','2026-08-24'];
 let fixed=false;
 const hours=dates.map(()=>({T1:[100,200,300,400,500,600],T2:[101,201,301,401,501,601]}));
 await page.route('**/api/**',r=>{
  const u=new URL(r.request().url());
  if(u.pathname.endsWith('/summary'))return r.fulfill({json:SUMMARY_FIXTURE});
  if(!u.pathname.endsWith('/airport-close'))return r.fulfill({json:{status:'UNAVAILABLE'}});
  if(u.searchParams.get('view')==='hours')return r.fulfill({json:{day:dates[0],days:hours}});
  const days=dates.map((day,i)=>({day,flights:{
   T1:{total:i?300:314,east:i?77:88,west:i?86:88,countries:null,zones:i||fixed?{routes:{CN:[10,20,1]}}:undefined},
   T2:{total:i?261:263,east:131,west:151,countries:null,zones:{routes:{JP:[41,44,4]}}}
  }}));
  return r.fulfill({json:{day:dates[0],waiting:false,days}});
 });
 await page.goto('/ko?terminal=T1&date=2026-08-31');
 await page.locator('.k-home .ac-notice').click();
 const d=page.locator('dialog.kr-modal[open]');
 await d.locator('.kr-option').first().click();
 const tab=(name:string)=>d.locator('.kr-tabs').getByRole('button',{name,exact:true}).click();
 await tab('전체');
 await expect(d.locator('.kr-partial')).toContainText('577편');
 await tab('T2');
 await expect(d.locator('.kr-hero')).toContainText('263편');
 await tab('T1');
 const card=d.locator('.kr-partial');
 for(const text of ['314편','14편 증가','11편 증가','2편 증가','목적지별 증감 확인 중'])await expect(card).toContainText(text);
 await expect(card).not.toContainText('중국행');
 await d.locator('.kr-pax-entry').click();
 await expect(d.locator('tbody tr')).toHaveCount(6);
 await d.locator('.kr-back').click();
 await d.locator('.kr-cta').click();
 await expect(d.locator('.kr-hour-report')).toBeVisible();
 await d.locator('.kr-cta').click();
 const copy=await page.locator('body').getAttribute('data-copied');
 expect(copy).toContain('314편');
 expect(copy).toContain('목적지별 증감 확인 중');
 expect(copy).not.toContain('중국행');
 expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 await d.locator('.kr-back').click();
 fixed=true;
 await card.getByRole('button',{name:'다시 확인'}).click();
 await expect(d.locator('.kr-hero')).toContainText('314편');
 await expect(d.getByText('중국행',{exact:true})).toBeVisible();
});

test('MTD keeps daily averages and T2 integration keeps hours when route evidence is missing',async({page})=>{
 await page.setViewportSize({width:320,height:740});
 await page.clock.setFixedTime(new Date('2026-12-22T10:00:00+09:00'));
 const month=(key:string,n:number,avg:number)=>{
  const dates=Array.from({length:n},(_,i)=>key+'-'+String(i+1).padStart(2,'0'));
  return {month:key,from:dates[0],through:dates.at(-1),eligibleDays:n,includedDays:dates,excludedDays:[],
   scopes:{T1:{total:n*avg},T2:{total:n*avg}}};
 };
 const forecast={day:'2026-12-21',days:[{T2:[12,6,6,6,6,6],T1:[1,1,1,1,1,1]},{T2:[10,6,6,6,6,6],T1:[2,2,2,2,2,2]}]};
 let months=0,hours=0;
 await page.route('**/api/**',r=>{
  if(r.request().url().includes('/airport-months?'))months++;
  if(r.request().url().includes('view=month-hours'))hours++;
  const u=new URL(r.request().url());
  if(u.pathname.endsWith('/summary'))return r.fulfill({json:{...SUMMARY_FIXTURE,todayKst:'2026-12-22',serviceDateKst:'2026-12-22',generatedAt:'2026-12-22T01:00:00.000Z'}});
  if(u.pathname.endsWith('/airport-months'))return r.fulfill({json:{status:'READY',month:'2026-12',months:['2026-12','2026-11'],data:{months:[month('2026-12',21,314),month('2026-11',30,300)]}}});
  if(u.searchParams.get('view')==='month-hours')return r.fulfill({json:forecast});
  if(u.searchParams.get('view')==='t2-integration')return r.fulfill({json:{day:forecast.day,windows:[null,null],forecast,cohort:null}});
  return r.fulfill({json:{status:'UNAVAILABLE'}});
 });
 await page.goto('/ko?date=2026-12-22');
 await page.locator('.k-home .ac-notice').click();
 const d=page.locator('dialog.kr-modal[open]');
 await expect.poll(()=>months).toBe(1);
 await d.locator('.sand').click();
 await d.locator('.kr-tabs').getByText('T1',{exact:true}).click();
 await expect(d.locator('.kr-partial')).toContainText('314편');
 await expect(d.locator('.kr-partial')).toContainText('14편 증가');
 await expect(d.locator('.kr-hour-report')).toBeVisible();
 await d.locator('.kr-back').click();
 await d.locator('.kr-integration').click();
 await expect(d.locator('.kr-hour-report')).toBeVisible();
 await expect(d.locator('.kr-partial')).not.toContainText('314편');
 await expect(d.locator('.kr-cta')).toBeEnabled();
 await d.locator('.kr-back').click();
 await d.locator('.sand').click();
 await expect(d.locator('.kr-hour-report')).toBeVisible();
 expect({months,hours}).toEqual({months:1,hours:1});
});

test('a missing terminal stays excluded on all three tabs and in copied text',async({page})=>{
 await page.clock.setFixedTime(new Date(SUMMARY_FIXTURE.generatedAt));
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async(s:string)=>document.body.dataset.copied=s}}));
 const dates=['2026-08-31','2026-08-30','2026-08-24'];
 const flight=(total:number)=>({total,east:total,west:0,countries:null,zones:{routes:{CN:[total,0,0]}}});
 const days=dates.map((day,i)=>i?{day,flights:{T1:flight(314),T2:flight(263)}}:
  {day,flights:null,assigned:{excluded:1,flights:{T1:flight(312),T2:flight(262)}}});
 let release!:()=>void;
 const hold=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/**',async r=>{
  const u=new URL(r.request().url());
  if(u.pathname.endsWith('/summary'))return r.fulfill({json:SUMMARY_FIXTURE});
  if(u.pathname.endsWith('/airport-close')&&u.searchParams.get('basis')==='today'&&!u.searchParams.has('view')){await hold;return r.fulfill({json:{day:dates[0],days,waiting:false}})}
  return r.fulfill({json:{status:'UNAVAILABLE'}});
 });
 await page.goto('/ko?terminal=T1&date=2026-08-31');
 await page.locator('.k-home .ac-notice').click();
 const d=page.locator('dialog.kr-modal[open]');
 await d.locator('.kr-option').first().click();
 await expect(d.locator('.kr-loading')).toBeVisible();
 await expect(d).not.toContainText('집계가 완료되면');
 release();
 for(const [scope,count] of [['전체','574편'],['T1','312편'],['T2','262편']]){
  await d.locator('.kr-tabs').getByText(scope,{exact:true}).click();
  await expect(d.locator('.kr-hero')).toContainText(count);
  await expect(d).toContainText('미배정 1편 제외');
  await d.locator('.kr-cta').click();
  await d.locator('.kr-cta').click();
  await expect(page.locator('body')).toHaveAttribute('data-copied',/미배정 1편 제외/);
  await d.locator('.kr-back').click();
 }
});

test('switching from a partially loaded month back to MTD restores both tables',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-22T10:00:00+09:00'));
 const totals=(month:string,n:number,total:number)=>{
  const dates=Array.from({length:n},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
  return {month,from:dates[0],through:dates.at(-1),eligibleDays:n,includedDays:dates,excludedDays:[],scopes:{T1:{total:n*total},T2:{total:n*total}}};
 };
 const hours={T1:[10,10,10,10,10,10],T2:[20,20,20,20,20,20]};
 let mtdReads=0,otherReads=0;
 await page.route('**/api/**',r=>{
  const u=new URL(r.request().url());
  const current=u.searchParams.get('month')==='2026-12';
  if(u.pathname.endsWith('/summary'))return r.fulfill({json:{...SUMMARY_FIXTURE,todayKst:'2026-12-22',serviceDateKst:'2026-12-22',generatedAt:'2026-12-22T01:00:00.000Z'}});
  if(u.pathname.endsWith('/airport-months')){
   if(current)mtdReads++;else otherReads++;
   return r.fulfill({json:{status:'READY',month:u.searchParams.get('month'),months:['2026-12','2026-11'],data:{months:current?[totals('2026-12',21,314),totals('2026-11',30,300)]:[]}}});
  }
  if(u.searchParams.get('view')==='month-hours')return r.fulfill({json:{day:u.searchParams.get('end'),days:current?[hours,hours]:[{T1:null,T2:null},hours]}});
  return r.fulfill({json:{status:'UNAVAILABLE'}});
 });
 await page.goto('/ko?date=2026-12-22');
 await page.locator('.k-home .ac-notice').click();
 const d=page.locator('dialog.kr-modal[open]');
 await d.locator('.kr-option.sand').click();
 const picker=d.locator('.kr-period select');
 await expect(d.locator('.kr-hour-report')).toBeVisible();
 await picker.selectOption('2026-11');
 await expect(d).toContainText('마감 자료 확인 중');
 await expect(d.locator('.kr-missing button')).toBeVisible();
 await d.getByText('다시 확인',{exact:true}).first().click();
 await expect.poll(()=>otherReads).toBe(2);
 await picker.selectOption('2026-12');
 await d.locator('.kr-tabs').getByText('전체',{exact:true}).click();
 await expect(d.locator('.kr-partial')).toContainText('628편');
 await expect(d.locator('.kr-hour-report')).toBeVisible();
 expect(mtdReads).toBe(1);
});

test('after 03:00 KST a failed first close read is retryable and never reports a future opening',async({page})=>{
 const now='2026-08-31T02:59:30+09:00';
 await page.clock.install({time:new Date(now)});
 await page.route('**/api/**',r=>r.request().url().includes('/summary')?
  r.fulfill({json:{...SUMMARY_FIXTURE,generatedAt:new Date(now).toISOString()}}):r.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.goto('/ko?date=2026-08-31');
 const card=page.locator('.k-home .ac-notice');
 await expect(card).toContainText('오전 3시');
 await page.clock.fastForward(32000);
 await expect(card).toContainText('불러오지 못했어요');
 await card.click();
 const d=page.locator('dialog.kr-modal[open]');
 await d.locator('.kr-option').first().click();
 await expect(d).not.toContainText('오전 3시');
 await expect(d.getByText('다시 확인',{exact:true}).first()).toBeVisible();
});


test('12/25 assigned-only close survives legacy rows without destination matrices on the home card and in the report', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-25T20:50:00+09:00'));
  const flights=(a:number,b:number,east:number,west:number)=>({
    T1:{total:a,east:87,west:93,countries:null}, T2:{total:b,east,west,countries:null},
  });
  const days=[
    {day:'2026-12-25',flights:null,assigned:{flights:flights(312,262,124,155),excluded:1}},
    {day:'2026-12-24',flights:flights(314,263,131,151)},
    {day:'2026-12-18',flights:null,issue:'missing'},
  ];
  let reads=0;
  await page.route('**/api/**',r=>{
    const u=new URL(r.request().url());
    if(u.pathname.endsWith('/summary'))return r.fulfill({json:{...SUMMARY_FIXTURE,todayKst:"2026-12-25",serviceDateKst:"2026-12-25",generatedAt:"2026-12-25T11:50:00Z"}});
    if(u.pathname.endsWith('/airport-close')&&u.searchParams.get('basis')==='today'&&!u.searchParams.has('view')){
      reads++;
      return r.fulfill({json:{day:days[0].day,days,waiting:false}});
    }
    return r.fulfill({json:{status:'UNAVAILABLE'}});
  });
  await page.goto('/ko?terminal=T2&date=2026-12-25');
  const card=page.locator('.k-home .ac-notice');
  const tabs=page.locator('.k-home .k-tabs');
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});
    const theme=width===320?'dark':'light';
    await page.evaluate(mode=>window.dispatchEvent(new CustomEvent('kt-appearance',{detail:mode})),theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    for(const [name,total,delta] of [['전체','574','3'],['T1','312','2'],['T2','262','1']]){
      await tabs.getByRole('button',{name,exact:true}).click();
      await expect(card).toContainText('배정 확인 '+total+'편');
      await expect(card).toContainText(delta+'편 감소');
      await expect(card).not.toContainText('집계하고 있어요');
      expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&
        [...el.querySelectorAll('.ac-move')].every(m=>m.getClientRects().length===1))).toBe(true);
    }
  }
  await expect(card).toContainText('동편과 중앙 7편 감소');
  await expect(card).toContainText('서편과 중앙 4편 증가');
  await card.click();
  const d=page.locator('dialog.kr-modal[open]');
  await d.locator('.kr-option').first().click();
  await expect(d.locator('.kr-partial')).toContainText('262편');
  await expect(d).toContainText('미배정 1편 제외');
  await expect(d).not.toContainText('중국행');
  expect(reads).toBe(1);
});

test('an unavailable close identifies the reason, retries once after cache expiry, and recovers without a reload',async({page})=>{
  await page.clock.install({time:new Date('2026-12-25T20:50:00+09:00')});
  let reads=0;
  const flight={total:262,east:124,west:155,countries:null};
  await page.route('**/api/**',r=>{
    const u=new URL(r.request().url());
    if(u.pathname.endsWith('/summary'))return r.fulfill({json:{...SUMMARY_FIXTURE,todayKst:"2026-12-25",serviceDateKst:"2026-12-25",generatedAt:"2026-12-25T11:50:00Z"}});
    if(u.pathname.endsWith('/airport-close')&&u.searchParams.get('basis')==='today'&&!u.searchParams.has('view')){
      reads++;
      const days=['2026-12-25','2026-12-24','2026-12-18'].map((day,index)=>index!==1||reads>2
        ?{day,flights:{T1:flight,T2:flight}}
        :{day,flights:null,issue:reads===1?'incomplete':'invalid',retrievedAt:'2026-12-24T13:16:00Z'});
      return r.fulfill({json:{day:days[0].day,days,waiting:false}});
    }
    return r.fulfill({json:{status:'UNAVAILABLE'}});
  });
  await page.goto('/ko?terminal=T2&date=2026-12-25');
  const card=page.locator('.k-home .ac-notice');
  await expect(card).toContainText('전일 마감 수집이 끝나지 않았어요');
  await expect(card).toContainText('마지막 수집 12/24 22:16');
  await expect(card).not.toContainText('감소');
  await page.clock.fastForward(33000);
  await expect(card).toContainText('출발편 집계에 오류가 있어요');
  await page.clock.fastForward(35000);
  expect(reads).toBe(2);
  await card.click();
  const d=page.locator('dialog.kr-modal[open]');
  await d.locator('.kr-option').first().click();
  await expect(d).toContainText('출발편 집계에 오류가 있어요');
  await d.getByText('다시 확인',{exact:true}).first().click();
  await expect(d.locator('.kr-partial')).toContainText('262편');
  await expect(card).toContainText('총 262편');
  expect(reads).toBe(3);
});
