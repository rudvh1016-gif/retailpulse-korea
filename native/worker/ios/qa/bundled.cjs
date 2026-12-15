(async () => {
  const { default: assert } = await import('node:assert/strict');
  const { default: playwright } = await import(require.resolve('playwright'));
  const { chromium } = playwright;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport: {width:320,height:640}, colorScheme:'dark'});
    const failures = [];
    page.on('pageerror', e => failures.push(e.message));
    let online = true;
    const calls = [];
    await page.route('**/api/live/summary?*', async route => {
      const day = new URL(route.request().url()).searchParams.get('date');
      calls.push(route.request().url());
      if (!online) return route.abort();
      const stamp = new Date(Date.now()-60000).toISOString();
      const start = Date.parse(day+'T00:00:00+09:00');
      const rows = Array.from({length:24},(_,h)=>({targetStartAt:new Date(start+h*3600000).toISOString(),targetEndAt:new Date(start+(h+1)*3600000).toISOString(),expectedPassengers:100+h}));
      return route.fulfill({json:{serviceDateKst:day,generatedAt:stamp,airport:{serviceDateKst:day,forecastCoverage:{byTerminal:{T1:'COMPLETE',T2:'COMPLETE'}},passengerForecastRetrievedAtByTerminal:{T1:stamp,T2:stamp},passengerForecastTimelineByTerminal:{T1:rows,T2:rows},congestion:[{terminal:'T2',zone:'DG1_A',observedAt:stamp,waitTimeMinutes:7,freshness:'LIVE'}]}}});
    });
    await page.goto('http://127.0.0.1:4183/worker-preview/live.html');
    await page.locator('#peak.time').waitFor();
    for(const zone of ['T1','CONCOURSE','T2']){
      await page.locator('#edit').click();
      await page.locator('#shift-place').selectOption(zone);
      await page.locator('#all-day').uncheck();
      await page.locator('#open').selectOption('07:00');
      await page.locator('#close').selectOption('15:00');
      await page.locator('#settings [type=submit]').click();
      assert.equal(await page.locator('#shift-hours').innerText(),'07:00–15:00');
      assert.equal(await page.locator('html').getAttribute('data-place'),zone);
    }
    await page.locator('#to-hours').click();
    assert.equal(await page.locator('#hours tbody tr').count(),8);
    await page.locator('[data-tab="work"]').click();
    assert.match(await page.locator('#wait-line').innerText(),/관측/);
    online=false;
    await page.reload();
    await page.locator('#state').filter({hasText:/연결 실패.*저장본/}).waitFor();
    assert.doesNotMatch(await page.locator('#wait-line').innerText(),/7분/);
    online=true;
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.waitForFunction(()=>!document.body.innerText.includes('저장본') && document.querySelector('#peak.time'));
    assert.ok(calls.every(u=>[...new URL(u).searchParams.keys()].join(',')==='date'));
    for(const tab of ['airport','countries','guide','work']){
      await page.locator('[data-tab="'+tab+'"]').click();
      await page.locator('[data-tab="'+tab+'"][aria-current="page"]').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow '+tab);
    }
    await page.locator('#notice summary').click();
    await page.getByRole('link',{name:/앱 도움말/}).click();
    await page.getByRole('heading',{name:'도움말 및 문의'}).waitFor();
    await page.getByRole('link',{name:'개인정보 처리 안내'}).click();
    await page.getByRole('heading',{name:'개인정보 처리 안내'}).waitFor();
    await page.getByRole('link',{name:'근무 홈으로'}).click();
    await page.locator('html[data-place="T2"]').waitFor();
    for (const slug of ['privacy','support']){
      const response=await page.request.get('http://127.0.0.1:4182/worker-iphone/'+slug+'.html');
      assert.equal(response.status(),200);
      assert.match(await response.text(), /iPhone 근무 앱/);
    }
    assert.deepEqual(failures,[]);
    console.log('Installed web assets: three zones, shift persistence, hourly table, tabs, 320px dark, offline cache/recovery, consented local support routes passed.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
