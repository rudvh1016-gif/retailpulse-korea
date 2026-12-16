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

for (const width of [320,390,430,1440]) {
  test('T2 announcement, KE match and terminal change at '+width,async({page})=>{
    const reads=await openGlance(page,'2026-12-17',width);
    const box=page.getByTestId('t2-integration');
    await expect(box).toHaveCount(1);
    const toggle=box.locator('summary');
    await expect(toggle).toContainText('2번 출국장 05:00');
    await toggle.press('Enter');
    await expect(box).toContainText('06–07시 1편');
    await expect(box).toContainText('탑승구 미확인');
    expect(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    const before=reads.length;
    await box.getByRole('button',{name:/OZ/}).click();
    const query=page.getByRole('searchbox');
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
    await expect(box.getByRole('button',{name:/OZ/})).toBeFocused();
    await page.locator('.k-tabs').getByRole('button',{name:'T1',exact:true}).click();
    await expect(box).toHaveCount(0);
  });
}
for(const width of [320,390,430,1440]){
  test('home notice above terminal tabs and original OZ search without switching terminals at '+width,async({page})=>{
    const reads=await openGlance(page,'2026-12-16',width,false,true);
    const card=page.getByTestId('t2-integration');
    const toggle=card.locator('summary');
    await expect(card).toHaveCount(1);
    await expect(toggle).toContainText('T2 · 12월 17일 통합');
    await expect(toggle).toContainText('아시아나 OZ → 대한항공 KE');
    await expect(toggle).toBeInViewport({ratio:1});
    const tabs=page.locator('.k-home .k-tabs');
    expect((await toggle.boundingBox())!.y+(await toggle.boundingBox())!.height).toBeLessThanOrEqual((await tabs.boundingBox())!.y);
    await toggle.click();
    await expect(card).toContainText('D 또는 F');
    await expect(card).toContainText('G~J');
    await expect(card).toContainText('12월 17~19일, 23~26일');
    await card.getByRole('button',{name:/17일 출발편/}).click();
    await expect(page.locator('.k-date')).toHaveAttribute('data-day','2026-12-17');
    await toggle.click();
    await expect(card).toContainText('출발 예정 1편');
    const before=reads.length;
    await card.getByRole('button',{name:/OZ/}).click();
    await page.getByRole('searchbox').fill('OZ132');
    await expect(page.locator('.k-sheet')).toContainText('OZ132 → KE777');
    expect(reads).toHaveLength(before);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await tabs.getByRole('button',{name:'T2',exact:true}).click();
    await expect(card).toHaveCount(1);
    expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  });
}
test('T2 preview opens the launch date instead of relabelling earlier flights',async({page})=>{
  await openGlance(page,'2026-12-16',390);
  const card=page.getByTestId('t2-integration');
  await card.locator('summary').click();
  await expect(card.getByRole('button',{name:/OZ/})).toHaveCount(0);
  await card.getByRole('button',{name:/17일 출발편/}).click();
  await expect(page.locator('.k-date')).toHaveAttribute('data-day','2026-12-17');
  await expect(card.locator('summary')).toContainText('05:00');
});
test('no early opening on the 20th, no inferred totals or OZ mapping from partial results',async({page})=>{
  await openGlance(page,'2026-12-20',390,true);
  const card=page.getByTestId('t2-integration');
  await card.locator('summary').click();
  await expect(card).not.toContainText('05:00');
  await expect(card).toContainText('출발편 집계 미확인');
  await card.getByRole('button',{name:/OZ/}).click();
  await page.getByRole('searchbox').fill('OZ132');
  await expect(page.locator('.k-sheet')).not.toContainText('OZ132 → KE777');
});
test('after special monitoring the original T2 screen remains',async({page})=>{
  await openGlance(page,'2026-12-27',390);
  await expect(page.getByTestId('t2-integration')).toHaveCount(0);
});
