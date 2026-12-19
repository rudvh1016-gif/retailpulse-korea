(async () => {
  const { default: playwright } = await import(require.resolve('playwright'));
  const { mkdirSync } = await import('node:fs');
  const { default: assert } = await import('node:assert/strict');
  const browser = await playwright.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const base = 'http://127.0.0.1:4182/worker-preview/';
  mkdirSync('worker-screens', { recursive: true });
  await page.goto(base + '?demo&dataset=observed&terminal=T2&shift=am&view=work');
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('.mobile-nav button').count(), 4);
  assert.match(await page.locator('.hero').innerText(), /4,213명/);
  await page.screenshot({ path: 'worker-screens/home.png' });
  await page.locator('.herofoot button').click();
  assert.equal(await page.locator('dialog[open] tbody tr').count(), 8);
  await page.keyboard.press('Escape');
  for (const tab of ['airport', 'countries', 'guide']) {
    await page.locator('.mobile-nav [data-tab="' + tab + '"]').click();
    if (tab === 'countries') assert.equal(await page.locator('.route-row').count(), 5);
    await page.screenshot({path: 'worker-screens/' + tab + '.png'});
  }
  await page.emulateMedia({colorScheme:'dark'});
  await page.locator('.mobile-nav [data-tab="work"]').click();
  await page.screenshot({ path: 'worker-screens/dark.png' });
  await page.setViewportSize({width:320,height:640});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.route('**/api/live/airport-passenger-stats',route=>route.fulfill({json:{
    status:'READY',current:{ROUTE_COUNTRY_PASSENGERS:{month:'2026-11',rows:Array.from({length:8},(_,i)=>({label:'시험 '+i,departures:20+i,aggregate:false}))}}
  }}));
  const day='2026-12-14',stamp=day+'T08:30:00+09:00';
  await page.clock.setFixedTime(new Date(stamp));
  await page.route('**/api/live/summary*',route=>{
    const start=Date.parse(day+'T00:00:00+09:00');
    const rows=Array.from({length:24},(_,h)=>({
      targetStartAt:new Date(start+h*3600000).toISOString(),
      targetEndAt:new Date(start+(h+1)*3600000).toISOString(),expectedPassengers:h*100
    }));
    return route.fulfill({json:{serviceDateKst:day,generatedAt:stamp,airport:{
      serviceDateKst:day,forecastCoverage:{byTerminal:{T1:'COMPLETE',T2:'COMPLETE'}},
      passengerForecastRetrievedAtByTerminal:{T1:stamp,T2:stamp},
      passengerForecastTimelineByTerminal:{T1:rows,T2:rows},
      congestion:[44,45].map((waitTimeMinutes,i)=>({terminal:'T2',zone:i?'DG1_B':'DG1_A',observedAt:stamp,waitTimeMinutes,freshness:'LIVE'}))
    }}});
  });
  await page.goto(base+'live.html');
  await page.locator('#edit').click();
  await page.locator('#shift-place').selectOption('T2');
  await page.locator('#settings button[type=submit]').click();
  await page.locator('#wait-halls li[data-wait-alert]').waitFor({timeout:6000});
  assert.equal(await page.locator('#wait-halls li[data-wait-alert] b').innerText(),'45분');
  assert.equal(await page.locator('#wait-halls li').first().locator('span').innerText(),'1A');
  assert.match(await page.locator('#shift-briefing').getAttribute('href'),/insight=briefing/);
  const hour=page.locator('#bars button').nth(10);
  await hour.hover();
  assert.match(await page.locator('#axis').innerText(),/10:00.*1,000명/);
  await hour.click();
  await hour.press('ArrowRight');
  assert.match(await page.locator('#axis').innerText(),/11:00.*1,100명/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:'worker-screens/live.png'});
  await page.locator('#source-info').click();
  assert.ok(await page.locator('#method').isVisible());
  await page.keyboard.press('Escape');
  await page.locator('[data-tab="countries"]').click();
  await page.locator('#countries-panel').waitFor({state:'visible'});
  await page.locator('#routes-all').click();
  assert.equal(await page.locator('#route-full .route-row').count(),8);
  assert.equal(await page.locator('#route-five .route-row').count(),5);
  assert.deepEqual(errors, []);
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
