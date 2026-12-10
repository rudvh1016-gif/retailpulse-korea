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
  await page.goto(base+'live.html');
  await page.locator('#edit').click();
  await page.locator('#shift-place').selectOption('T2');
  await page.locator('#settings button[type=submit]').click();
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
