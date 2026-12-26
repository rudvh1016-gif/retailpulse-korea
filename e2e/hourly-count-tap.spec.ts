import {expect, test} from '@playwright/test';
import {routeSummary, SUMMARY_FIXTURE} from './summary-fixture';

const midnight = Date.parse('2026-08-31T00:00:00+09:00');
const at = (hour: number) => new Date(midnight + hour * 3600000).toISOString();
const timeline = Array.from({length:24}, (_, hour) => ({
  targetStartAt: at(hour), targetEndAt: at(hour + 1),
  expectedPassengers: [0,12,5,147,560,2148,4901,8691,4135,3288,2215,2344,2220,2133,1990,1750,1860,2211,2712,1350,720,401,118,1][hour],
}));
const data = {...SUMMARY_FIXTURE, airport: {...SUMMARY_FIXTURE.airport, passengerForecastTimeline: timeline}};

test.use({hasTouch:true,viewport:{width:360,height:850}});
test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(new Date(data.generatedAt));
  await page.route('**/api/live/summary*',routeSummary(data));
});

test('each home column shows its own hourly count on touch, including zero and peak',async ({page}) => {
  await page.goto('/ko');
  const bars = page.locator('.departure-bars button');
  const tip = page.locator('.departure-count-tip');
  await expect(bars).toHaveCount(24);
  await bars.first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(bars.first()).toBeInViewport();
  await expect(page.locator('.departure-hours span')).toHaveText(['00','06','12','18','24']);
  // Scrolling can start a visibility-triggered replay after the CSS reveal.
  // Check the current marks and measure them together, in the same frame.
  let heights:number[]=[];
  await expect.poll(async()=>{
    heights=await bars.locator('i').evaluateAll(marks=>{
      if(marks.some(mark=>mark.getAnimations().length || getComputedStyle(mark).transform!=='none'))return [];
      return marks.map(mark=>mark.getBoundingClientRect().height);
    });
    return heights.length;
  }).toBe(24);
  const peakHeight=Math.max(...heights);
  expect(peakHeight).toBeGreaterThan(100);
  for(const [i,h] of heights.entries()){
    expect(Math.abs(h-peakHeight*timeline[i].expectedPassengers/8691)).toBeLessThan(.1);
  }
  const top=(await page.locator('.departure-bars').boundingBox())!.y;
  for (const [i,band] of timeline.entries()) {
    await bars.nth(i).tap();
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(String(i).padStart(2,'0')+':00–'+String(i+1).padStart(2,'0')+':00');
    await expect(tip).toContainText(band.expectedPassengers.toLocaleString('ko-KR')+'명');
    const box = await tip.boundingBox();
    expect(box!.y+box!.height).toBeLessThanOrEqual(top);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  }
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('airport hourly count remains visible after the finger lifts and changes with the next tap',async ({page}) => {
  await page.goto('/ko/airport');
  const figure = page.locator('.airport-hero .airport-flow');
  const bars = figure.locator('.airport-flow-band');
  const tip = figure.locator('.airport-flow-tip');
  await expect(bars).toHaveCount(24);
  await figure.evaluate(el=>el.scrollIntoView({block:'center'}));
  for (const i of timeline.keys()) {
    await bars.nth(i).tap();
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(String(i).padStart(2,'0')+':00');
    await expect(bars.nth(i)).toHaveAttribute('data-active','true');
    await expect(tip).toContainText(timeline[i].expectedPassengers.toLocaleString('ko-KR')+'명');
  }
  await expect(tip.locator('rect')).toHaveCSS('fill','rgb(18, 30, 53)');
  await expect(tip.locator('text').first()).toHaveCSS('fill','rgb(255, 255, 255)');
  await expect(figure.locator('.kt-hour-reading')).toHaveCSS('position','absolute');
  await page.keyboard.press('Escape');
  await expect(figure.locator('.kt-hour-reading strong')).toHaveCount(0);
});

test('mobile shortcuts open the hourly forecast while the only duty-free rate stays in the header',async ({page}) => {
  await page.goto('/ko');
  const shortcuts=page.getByRole('navigation',{name:'바로가기',exact:true});
  const rate=page.locator('.k-exchange summary');
  await expect(rate).toBeVisible();
  await expect(shortcuts).toBeVisible();
  await expect(shortcuts).not.toContainText('면세환율');
  await expect(shortcuts).not.toContainText('대기 시간');
  await expect(shortcuts.getByRole('link',{name:'매장·시설'})).toHaveAttribute('href',/section=mystore/);
  await expect(page.locator('.k-waits .k-heading')).toHaveText('출국장 대기 시간');
  await shortcuts.getByRole('button',{name:'시간별 예보'}).tap();
  const forecast=page.getByRole('dialog',{name:'시간대별 출국장 예보'});
  await expect(forecast).toBeVisible();
  const rows=forecast.getByRole('button').filter({hasText:/\d\d:00–\d\d:00/});
  await expect(rows).toHaveCount(24);
  await expect(rows.nth(7)).toContainText('8,691명');
  await rows.nth(7).tap();
  await expect(forecast).toBeHidden();
  await expect(page.locator('.departure-bars button').nth(7)).toHaveAttribute('aria-pressed','true');
  await rate.tap();
  await expect(page.locator('.k-exchange .duty-free-rate-detail')).toBeVisible();
});

test('a late close report keeps the forecast under the stationary desktop pointer',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  const airport=(total:number)=>({
    total,east:total-5,west:6,
    zones:{routes:{JP:[total-6,5,1],US:[0,0,0]}},
    countries:{US:5,JP:total-5,CN:0,VN:0,TW:0,TH:0,HK:0,SG:0,AU:0,CA:0,PH:0,MY:0},
  });
  const days=['2026-08-30','2026-08-29','2026-08-23'].map((day,i)=>({
    day,flights:{T1:airport(18),T2:airport([25,19,22][i])},
  }));
  await page.route('**/api/live/airport-close*',async route=>{
    await hold;
    await route.fulfill({json:{day:days[0].day,waiting:false,days}});
  });
  const bar=page.locator('.k-trend .departure-bars button').first();
  const tip=page.locator('.k-trend .departure-count-tip');
  let top:number;
  try {
    await page.goto('/ko');
    await expect(page.locator('.ac-summary')).toHaveText('전일 마감 확인 중');
    await expect(bar).toBeVisible();
    await page.evaluate(()=>document.fonts.ready.then(()=>{}));
    await bar.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await bar.hover({position:{x:2,y:8}});
    await expect(tip).toHaveText('00:00–01:00 0명');
    top=await bar.evaluate(el=>el.getBoundingClientRect().top);
  } finally { release(); }
  await expect(page.locator('.ac-opposite')).toBeVisible();
  await expect(tip).toHaveText('00:00–01:00 0명');
  expect(Math.abs(await bar.evaluate(el=>el.getBoundingClientRect().top)-top)).toBeLessThan(1);
  await page.mouse.move(0,0);
  await expect(tip).toBeHidden();
});

test('hover previews all 24 hourly counts without a click and restores the pinned hour on exit',async({page})=>{
  await page.setViewportSize({width:1440,height:920});
  await page.goto('/ko');
  const bars=page.locator('.departure-bars button'),tip=page.locator('.departure-count-tip');
  await expect(bars).toHaveCount(24);
  // Finish positioning before hover. Smooth scrolling can move the bar out from under the pointer.
  await bars.first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  for(const [index,band] of timeline.entries()){
    await bars.nth(index).hover({position:{x:2,y:8}});
    await expect(tip).toHaveText(String(index).padStart(2,'0')+':00–'+String(index+1).padStart(2,'0')+':00 '+band.expectedPassengers.toLocaleString('ko-KR')+'명');
  }
  await page.mouse.move(0,0);
  await expect(tip).toBeHidden();
  await bars.nth(10).click();
  await bars.nth(7).hover();
  await expect(tip).toContainText('8,691명');
  await page.mouse.move(0,0);
  await expect(tip).toContainText('2,215명');
  await page.keyboard.press('ArrowRight');
  await expect(tip).toContainText('2,344명');
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

for(const width of [390,1024,1440])test('comparison details leave checkpoint size and state unchanged '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.goto('/ko');
  const waits=page.locator('.k-waits'),details=page.locator('#kt-compare-evidence');
  await expect(waits).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const before=(await waits.boundingBox())!;
  const height=(await details.boundingBox())!.height;
  await details.locator('summary').click();
  await expect(details).toHaveJSProperty('open',true);
  expect((await details.boundingBox())!.height).toBeGreaterThan(height);
  const inset=await details.evaluate(d=>d.closest('.kt-hero-comparison')!.getBoundingClientRect().bottom-d.querySelector('.focus-flight-metric')!.getBoundingClientRect().bottom);
  expect(inset).toBeGreaterThanOrEqual(16);
  expect(inset).toBeLessThanOrEqual(26);
  await expect(waits.locator('details[open]')).toHaveCount(0);
  expect((await waits.boundingBox())!.height).toBeCloseTo(before.height,0);
});
