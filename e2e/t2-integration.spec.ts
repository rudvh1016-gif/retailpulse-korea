import { test, expect, type Page } from '@playwright/test';
import summary from './fixtures/airport-focus/summary.json' with {type:'json'};

async function openGlance(page: Page, day: string, width: number, partial=false, home=false) {
  await page.setViewportSize({width,height:880});
  await page.clock.setFixedTime(new Date('2026-12-16T15:00:00+09:00'));
  await page.route('**/api/**', route=>route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
  await page.route('**/api/live/summary*', route=>{
    const date = new URL(route.request().url()).searchParams.get('date') ?? '2026-12-16';
    return route.fulfill({json:{...summary,serviceDateKst:date,todayKst:'2026-12-16',
      generatedAt:'2026-12-16T14:00:00+09:00',dayRelation:date==='2026-12-16'?'TODAY':'FUTURE'}});
  });
  const reads:string[]=[];
  await page.route('**/api/live/flights*', route=>{
    const date = new URL(route.request().url()).searchParams.get('date');
    reads.push(date??'');
    const flight = {physicalFlightId:'f1',terminal:'T2',direction:'departure',flightNumber:'KE777',
      airlineCode:'아시아나항공',airportCode:'FUK',scheduledAt:date+'T06:10:00+09:00',gate:null};
    return route.fulfill({json:{mode:'live-flights',basis:'OFFICIAL_DEPARTURE_SCHEDULE',truncated:partial,
      serviceDateKst:date,retrievedAt:'2026-12-16T00:21:00+09:00',flights:[flight,flight]}});
  });
  await page.goto(home ? '/ko' : '/ko?terminal=T2&date='+day);
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(page.locator('.k-tabs').getByRole('button',{name:home?'전체':'T2',exact:true})).toHaveAttribute('aria-pressed','true');
  return reads;
}

const guide = (page: Page) => page.getByRole('dialog',{name:'T2 체크인 카운터 변경'});
const notice = (page: Page) => page.getByRole('button',{name:/대한항공·아시아나항공 통합/});

for (const width of [320,390,430,1440]) {
  test('T2 notice opens one sheet, searches old OZ numbers and restores focus at '+width,async({page})=>{
    const reads=await openGlance(page,'2026-12-17',width);
    const toggle=notice(page);
    const box=guide(page);
    await expect(toggle).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-haspopup','dialog');
    await toggle.press('Enter');
    await expect(box).toBeVisible();
    const close=box.getByRole('button',{name:'닫기'});
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style','none');
    await expect(box).toContainText('2번 출국장 05:00');
    await expect(box.locator('.t2-flights')).toHaveJSProperty('open',false);
    await box.locator('.t2-flights summary').click();
    await expect(box).toContainText('06–07시 1편');
    await expect(box).toContainText('탑승구 미확인');
    expect(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    const before=reads.length;
    await box.getByRole('button',{name:/OZ/}).click();
    const query=page.getByRole('searchbox');
    await expect(query).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await query.fill('oz 132');
    await expect(page.locator('.k-sheet')).toContainText('OZ132 → KE777');
    await expect(page.locator('.k-flight')).toHaveCount(1);
    await page.locator('.k-flight').click();
    await expect(page.locator('.k-detail')).toContainText('대한항공');
    await query.fill('OZ131');
    await expect(page.locator('.k-flight')).toHaveCount(0);
    await query.fill('KE777');
    await expect(page.locator('.k-flight')).toHaveCount(1);
    expect(reads).toHaveLength(before);
    // A non-empty native search input consumes the first Escape to clear its value.
    await page.keyboard.press('Escape');
    await expect(query).toHaveValue('');
    await expect(query).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.k-sheet')).not.toBeVisible();
    await expect(toggle).toBeFocused();
    await page.locator('.k-tabs').getByRole('button',{name:'T1',exact:true}).click();
    await expect(page.getByTestId('t2-integration')).toHaveCount(0);
  });
}

for(const width of [320,390,430,1440]){
  test('home shows the old counters, new route groups and shared D before opening search at '+width,async({page})=>{
    const reads=await openGlance(page,'2026-12-16',width,false,true);
    const toggle=notice(page);
    const card=guide(page);
    await expect(toggle).toHaveCount(1);
    await expect(toggle).toContainText('12월 17일(목)부터 체크인 카운터 변경');
    await expect(toggle).toBeInViewport({ratio:1});
    const tabs=page.locator('.k-home .k-tabs');
    expect((await toggle.boundingBox())!.y+(await toggle.boundingBox())!.height).toBeLessThanOrEqual((await tabs.boundingBox())!.y);
    await toggle.click();
    await expect(card.locator('.t2-period')).toHaveText([/12월 16일까지.*항공사별/,/12월 17일\(목\)부터.*좌석 등급·노선별/]);
    await expect(card.locator('.t2-former div')).toHaveText([/대한항공.*A·B·C·D/,/아시아나항공.*G·H·J/]);
    await expect(card.locator('.t2-counters div')).toHaveText([
      /일등석·프레스티지석.*대상 우수회원\(모닝캄 등\).*교통약자.*A~D.*1번 출국장 방면/,
      /일반석.*미주·동남아·중국.*D·F.*1번 출국장 방면/,
      /일반석.*일본·대양주·유럽·동북아.*G~J.*2번 출국장 방면/,
    ]);
    const shared=card.locator('.t2-shared');
    await expect(shared).toContainText(/D 카운터.*상위 좌석.*일반석/);
    await expect(shared).toContainText(/세부 창구.*항공사 안내.*공항 전광판/);
    await expect(shared).toBeInViewport({ratio:1});
    await expect(card).toContainText('12월 17~19일, 23~26일');
    expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await card.getByRole('button',{name:/17일 출발편/}).click();
    await expect(card).toBeHidden();
    await expect(page.locator('.k-date')).toHaveAttribute('data-day','2026-12-17');
    await toggle.click();
    await card.locator('.t2-flights summary').click();
    await expect(card).toContainText('출발 예정 1편');
    const before=reads.length;
    await card.getByRole('button',{name:/OZ/}).click();
    await page.getByRole('searchbox').fill('OZ132');
    await expect(page.locator('.k-sheet')).toContainText('OZ132 → KE777');
    expect(reads).toHaveLength(before);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await tabs.getByRole('button',{name:'T2',exact:true}).click();
    await expect(toggle).toHaveCount(1);
    expect(await toggle.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  });
}

test('the retired Asiana site is not required for the number guide or an unmatched search',async({page})=>{
  const reads=await openGlance(page,'2026-12-16',320);
  await notice(page).click();
  const card=guide(page), ref=card.locator('.t2-numbers');
  await expect(card.locator('a[href*="flyasiana.com"]')).toHaveCount(0);
  const before=reads.length;
  await ref.locator('summary').press('Enter');
  await expect(ref.locator('caption')).toContainText('12월 17일');
  await expect(ref.locator('tbody tr').first()).toBeInViewport({ratio:1});
  await expect(ref.locator('tbody tr').filter({hasText:'OZ132'})).toContainText('KE777');
  await expect(ref.locator('tbody tr').filter({hasText:'OZ501'})).toHaveCount(0);
  expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(reads).toHaveLength(before);
  await ref.locator('summary').press('Enter');
  await card.getByRole('button',{name:/17일 출발편/}).click();
  await page.locator('.k-date[data-day="2026-12-17"]').waitFor();
  await notice(page).click();
  await card.getByRole('button',{name:/OZ/}).click();
  const input=page.getByRole('searchbox');
  await input.fill('OZ131');
  await expect(page.locator('.k-sheet a[href*="flyasiana.com"]')).toHaveCount(0);
  await page.locator('.k-sheet .t2-numbers summary').click();
  await expect(page.locator('.t2-numbers caption')).toBeVisible();
  await expect(page.locator('.k-flight')).toHaveCount(0);
  await input.fill('OZ132');
  await expect(page.locator('.k-flight')).toHaveCount(1);
  await expect(page.locator('.t2-numbers')).toHaveCount(0);
});

test('short screens keep a visible close button, scroll inside the notice and restore page position',async({page})=>{
  await openGlance(page,'2026-12-16',320);
  await page.setViewportSize({width:320,height:568});
  const toggle=notice(page);
  const card=guide(page);
  await toggle.click();
  await expect(card.getByRole('button',{name:/OZ/})).toHaveCount(0);
  await card.evaluate(el=>{el.scrollTop=el.scrollHeight});
  await expect(card.getByRole('button',{name:'닫기'})).toBeInViewport({ratio:1});
  await card.getByRole('button',{name:'닫기'}).click();
  await expect(toggle).toBeFocused();
  await toggle.press('Enter');
  await expect(card.locator('.t2-former')).toBeInViewport({ratio:1});
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
});

test('no early opening on the 20th, no inferred totals or OZ mapping from partial results',async({page})=>{
  await openGlance(page,'2026-12-20',390,true);
  const card=guide(page);
  await notice(page).click();
  await expect(card).not.toContainText('05:00');
  await card.locator('.t2-flights summary').click();
  await expect(card).toContainText('출발편 집계 미확인');
  await card.getByRole('button',{name:/OZ/}).click();
  await page.getByRole('searchbox').fill('OZ132');
  await expect(page.locator('.k-sheet')).not.toContainText('OZ132 → KE777');
});
test('after special monitoring the original T2 screen remains',async({page})=>{
  await openGlance(page,'2026-12-27',390);
  await expect(page.getByTestId('t2-integration')).toHaveCount(0);
});
