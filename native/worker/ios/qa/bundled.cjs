(async () => {
  const { default: assert } = await import('node:assert/strict');
  const { default: playwright } = await import(require.resolve('playwright'));
  const { chromium } = playwright;
  const browser = await chromium.launch();
  try {
    const { default: checkSummaryRecovery } = await import("./summary-recovery.cjs");
    await checkSummaryRecovery(browser);
    const page = await browser.newPage({viewport: {width:320,height:640}, colorScheme:'dark', hasTouch:true});
    const failures = [];
    page.on('pageerror', e => failures.push(e.message));
    // Keep KST dates deterministic across midnight on the CI machine.
    const now = new Date('2026-12-12T04:00:00Z');
    await page.clock.setFixedTime(now);
    const stamp = new Date(now.getTime() - 60000).toISOString();
    let waitStamp = stamp, pendingSummary;
    let online = true, capped = false, partial = false;
    const hourly = [0,1,3,5,28,74,158,109,94,89,110,111,79,82,114,88,70,78,96,73,33,21,10,123];
    const today = '2026-12-12', tomorrow = '2026-12-13';
    const countryMonth = (month, amount) => ({
      operationId:'ROUTE_COUNTRY_PASSENGERS', month, retrievedAt:stamp,
      rows:[{label:'합계',aggregate:true,departures:999999},
        ...['일본','미국','중국','베트남','싱가포르','대만','호주'].map((label, index) => ({
          label, departures:amount - index, aggregate:false
        }))]
    });
    await page.route('**/api/live/airport-passenger-stats', route => route.fulfill({json:{
      status:'READY',
      current:{ROUTE_COUNTRY_PASSENGERS:countryMonth('2026-11', 200)},
      previous:{ROUTE_COUNTRY_PASSENGERS:countryMonth('2026-10', 250)}
    }}));
    const fx = {
      serviceDateKst:today, verifiedAt:stamp, krwPerUnit:1400.5, verified:true, vendor:'shilla',
      scope:'INTERNET_SHOP', currency:'USD', sourceUrl:'https://www.shilladfs.com/estore/kr/ko/'
    };
    let observations = [fx];
    await page.route('**/api/live/duty-free-exchange', route => route.fulfill({json:{
      sources:[{vendor:'shilla',observation:{...fx, verified:false, krwPerUnit:1500},observations}]
    }}));
    const calls = [];
    let firstLoad = true;
    await page.route('**/api/live/flights?*', route => {
      const date = new URL(route.request().url()).searchParams.get('date');
      calls.push(route.request().url());
      if (!online) return route.abort();
      const flights = ['도쿄/나리타','오사카/간사이','도쿄/하네다','싱가포르','발리'].map((airportCode,i) => ({
        physicalFlightId:'id'+i, scheduledAt:date+'T0'+i+':00:00+09:00', direction:'departure',
        flightNumber:'TEST'+i, airportCode, terminal:i===1?'T2':'T1', gate:'5', status:i===4?'cancelled':'scheduled'
      }));
      return route.fulfill({json:{
        mode:'live-flights', serviceDateKst:date, basis:'OFFICIAL_DEPARTURE_SCHEDULE', truncated:capped, retrievedAt:stamp, flights
      }});
    });
    await page.route('**/api/live/summary?*', async route => {
      const day = new URL(route.request().url()).searchParams.get('date');
      calls.push(route.request().url());
      if (!online) return route.abort();
      if (firstLoad) { firstLoad = false; return route.abort(); }
      if (pendingSummary) await pendingSummary;
      const start = Date.parse(day+'T00:00:00+09:00');
      const rows = Array.from({length:24},(_,h)=>({targetStartAt:new Date(start+h*3600000).toISOString(),targetEndAt:new Date(start+(h+1)*3600000).toISOString(),expectedPassengers:day===tomorrow ? 200+h : hourly[h]}));
      const scheduled = ['T1','CONCOURSE','T2'].map((terminal, i) => ({terminal, flights:i+1, retrievedAt:stamp}));
      return route.fulfill({json:{serviceDateKst:day,generatedAt:stamp,airport:{
        serviceDateKst:day,
        forecastCoverage:{byTerminal:{T1:'COMPLETE',T2:partial?'PARTIAL':'COMPLETE'}},
        periodComparisons:{T2:Object.fromEntries([[7,-1.2],[28,12]].map(([days,value])=>[days,{passengers:{
          baselineAt:new Date(Date.parse(day)-days*86400000).toISOString().slice(0,10),
          minPercent:value,maxPercent:value,baselineMin:100,baselineMax:100
        }}]))},
        passengerForecastRetrievedAtByTerminal:{T1:stamp,T2:stamp},
        passengerForecastTimelineByTerminal:{T1:rows,T2:rows},
        scheduledBriefing:{serviceDateKst:day,basis:'OFFICIAL_DEPARTURE_SCHEDULE',scheduled,capped},
        congestion:[
          {terminal:'T2',zone:'DG1_A',observedAt:waitStamp,waitTimeMinutes:44,waitingCount:120,freshness:'LIVE'},
          {terminal:'T2',zone:'DG1_B',observedAt:stamp,waitTimeMinutes:45,freshness:'LIVE'},
          {terminal:'T2',zone:'DG1_C',observedAt:stamp,waitTimeMinutes:0,freshness:'LIVE'},
          {terminal:'T2',zone:'DG2_B',observedAt:stamp,waitTimeMinutes:56,freshness:'STALE'}
        ]
      }}});
    });
    await page.goto('http://127.0.0.1:4183/worker-preview/live.html');
    await page.locator('#peak.time').waitFor();
    assert.match(await page.locator('#peak').textContent(), /06–07/);
    assert.equal(calls.filter(url=>url.includes('/summary?')).length, 2, 'one recovery after a cold-start transport failure');
    assert.equal(await page.locator('#day-summary dd').nth(1).innerText(), '6편');
    assert.equal(await page.locator('.brand img').evaluate(img => img.complete && img.naturalWidth > 0), true);
    assert.equal(await page.locator('.welcome').evaluate(img => img.complete && img.naturalWidth > 0), true);
    assert.equal(await page.locator('.quick :is(button,a)').count(), 3);
    assert.equal(await page.locator('.shift-launch [data-go=guide]').innerText(), '내 근무 브리핑');
    assert.ok(await page.locator('.shift-launch').evaluate(el=>el.nextElementSibling.matches('.brief')));
    await page.locator('#fx-head[data-state="today"]').waitFor();
    assert.ok(await page.locator('#fx-head').evaluate(el => el.getBoundingClientRect().right >= document.querySelector('#edit').getBoundingClientRect().right));
    assert.equal(await page.locator('#fx-short').innerText(), '1 USD = 1,400.50원');
    assert.ok(await page.locator('#fx-head').evaluate(el => el.getBoundingClientRect().bottom < document.querySelector('h1').getBoundingClientRect().top));
    assert.ok(await page.locator('#title').evaluate(el => Number(getComputedStyle(el).fontWeight) >= 800));
    observations = [{...fx, serviceDateKst:'2026-12-11',verifiedAt:'2026-12-11T04:00:00Z',krwPerUnit:1350.75}];
    await page.locator('#refresh').click();
    await page.locator('#fx-head[data-state="previous"]').waitFor();
    assert.match(await page.locator('#fx-label').innerText(), /12월 11일/);
    assert.equal(await page.locator('#fx-short').innerText(), '1 USD = 1,350.75원');
    await page.locator('#fx-head').click();
    assert.match(await page.locator('#fx-detail').innerText(), /오늘 확인된 환율이 없습니다/);
    await page.locator('#fx .dismiss').click();
    observations = [
      {...fx, serviceDateKst:'2026-12-10',verifiedAt:'2026-12-10T04:00:00Z'},
      {...fx, serviceDateKst:tomorrow}, {...fx, verifiedAt:'2026-12-13T04:00:00Z'},
      {...fx, serviceDateKst:'2026-12-11'}, {...fx, sourceUrl:'https://example.org/'}
    ];
    await page.locator('#refresh').click();
    await page.locator('#fx-head[data-state="missing"]').waitFor();
    assert.equal(await page.locator('#fx-short').innerText(), '미확인');
    observations = [fx];
    await page.locator('#refresh').click();
    await page.locator('#fx-head[data-state="today"]').waitFor();
    await page.locator('#flight-open').click();
    await page.locator('#flightquery').fill('도쿄');
    await page.locator('#result-count').filter({hasText:'2편'}).waitFor();
    assert.equal(await page.locator('#flight-results .flight').count(),2);
    await page.locator('#flightquery').fill('TEST1');
    assert.equal(await page.locator('#flight-results .flight').count(),1);
    await page.locator('#flightquery').fill('NRT');
    assert.equal(await page.locator('#flight-results .flight').count(),1);
    await page.locator('#flight-sheet .dismiss').click();
    await page.locator('#country-rows button').filter({hasText:'일본'}).click();
    assert.equal(await page.locator('#result-count').innerText(),'3편');
    await page.locator('#flight-sheet .dismiss').click();
    await page.locator('#bars [data-hour="10"]').hover();
    assert.match(await page.locator('#bars .count-tip:visible').innerText(), /10:00.*11:00.*220명/);
    await page.mouse.move(0,0);
    assert.equal(await page.locator('#bars .count-tip:visible').count(),0);
    await page.locator('#bars [data-hour="10"]').click();
    assert.match(await page.locator('#summary').innerText(), /220명/);
    assert.match(await page.locator('#bars .count-tip:visible').innerText(), /10:00.*11:00.*220명/);
    await page.locator('#bars [data-hour="10"]').press('ArrowRight');
    assert.match(await page.locator('#summary').innerText(), /222명/);
    assert.match(await page.locator('#bars .count-tip:visible').innerText(), /11:00.*12:00.*222명/);
    for(let hour=0;hour<24;hour++) {
      const bar = page.locator('#bars [data-hour="'+hour+'"]');
      await bar.tap();
      assert.equal(await bar.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('#bars .count-tip:visible b').innerText(), (hourly[hour]*2)+'명');
    }
    assert.match(await page.locator('#summary').innerText(), /246명/);
    assert.deepEqual(await page.locator('#axis span').allTextContents(), ['00','06','12','18','24']);
    const bars = await page.locator('#bars i').evaluateAll(ns => ns.map(n => n.getBoundingClientRect().height));
    const tallest = Math.max(...bars);
    assert.ok(tallest > 100);
    bars.forEach((height,h) => assert.ok(Math.abs(height - tallest*hourly[h]/Math.max(...hourly)) < .1));
    const tipBox = await page.locator('#bars .count-tip:visible').boundingBox();
    assert.ok(tipBox.y+tipBox.height < (await page.locator('#bars').boundingBox()).y);
    assert.deepEqual(await page.locator('#bars [aria-pressed=false] i').evaluateAll(bars=>[...new Set(bars.map(bar=>getComputedStyle(bar).backgroundColor))]), ['rgb(68, 131, 238)']);
    assert.equal(await page.locator('#bars [aria-pressed=true] i').evaluate(bar=>getComputedStyle(bar).backgroundColor),'rgb(149, 193, 255)');
    await page.locator('#quick-hours').click();
    await page.locator('#hours-sheet[open]').waitFor();
    assert.equal(await page.locator('#hours tbody tr').count(),24);
    await page.locator('#hours-sheet .dismiss').click();
    assert.equal(await page.locator('#bars [tabindex="0"]').count(), 1);
    const plot = await page.locator('#bars').boundingBox();
    await page.mouse.move(plot.x+5, plot.y+35);
    await page.mouse.down();
    await page.mouse.move(plot.x+plot.width-3, plot.y+35,{steps:5});
    await page.mouse.up();
    assert.match(await page.locator('#summary').innerText(), /246명/);
    for(const zone of ['T1','CONCOURSE','T2']){
      await page.locator('#edit').click();
      await page.locator('#shift-place').selectOption(zone);
      await page.locator('#all-day').uncheck();
      await page.locator('#open').selectOption('07:00');
      await page.locator('#close').selectOption('15:00');
      await page.locator('#settings [type=submit]').click();
      assert.equal(await page.locator('#shift-hours').innerText(),'07:00–15:00');
      assert.equal(await page.locator('#peak-label').innerText(), '근무 중 피크');
      assert.match(await page.locator('#peak').textContent(), /14–15/);
      assert.match(await page.locator('#summary').innerText(), /하루 피크.*06:00–07:00/s);
      assert.equal(await page.locator('html').getAttribute('data-place'),zone);
      assert.equal(await page.locator('#day-summary dd').nth(1).innerText(), {T1:'1편',CONCOURSE:'2편',T2:'3편'}[zone]);
      assert.match(await page.locator('#hours tbody tr.peak').textContent(), /114명/);
      assert.equal(await page.locator('#bars button').count(),24);
    }
    await page.locator('#to-hours').click();
    assert.equal(await page.locator('#hours tbody tr').count(),8);
    await page.locator('#table-all').click();
    assert.equal(await page.locator('#hours tbody tr').count(),24);
    await page.locator('#table-shift').click();
    assert.equal(await page.locator('#hours tbody tr').count(),8);
    await page.locator('#hours-sheet .dismiss').click();
    assert.equal(await page.locator('#quick-facilities').innerText(),'매장·시설');
    assert.equal(await page.locator('#quick-facilities').getAttribute('href'),'https://koretaildata.com/ko/airport?section=mystore&terminal=T2');
    assert.doesNotMatch(await page.locator('.quick').innerText(),/대기 시간/);
    await page.locator('[data-tab="airport"]').click();
    assert.equal(await page.locator('a[href*="shopping-report"]').count(), 0);
    const line = page.locator('#wait-line ol[data-scope=T2]');
    assert.deepEqual(await line.locator('.wait-card > span').allTextContents(), ['1A','1B','1C','1D','2A','2B','2C','2D']);
    assert.deepEqual(await line.locator('button.wait-card b').allTextContents(), ['44분','45분']);
    assert.deepEqual(await line.locator('[data-wait-alert] > span').allTextContents(), ['1B']);
    assert.match(await page.locator('#wait-line').innerText(), /45분 이상 1곳/);
    assert.equal(await line.locator('[data-wait-alert] b').evaluate(el=>getComputedStyle(el).color),'rgb(255, 151, 162)');
    assert.equal(await line.locator('[data-longest] > span').innerText(),'1B');
    assert.equal(await line.locator('div.wait-card').count(),6);
    assert.equal(await line.locator('[data-zero-wait] b').innerText(), '0분');
    assert.match(await page.locator('#wait-basis').textContent(), /운영 여부 확인 필요/);
    assert.equal(await line.locator('li').nth(3).locator('b').innerText().then(s=>s.trim().startsWith('—')),true);
    const slots = await line.locator('li').evaluateAll(items=>items.map(i=>i.getBoundingClientRect().toJSON()));
    assert.ok(slots.every((slot,i)=>slot.y===slots[0].y&&(!i||slot.x<slots[i-1].x)));
    assert.equal(await line.locator('.wait-card').first().evaluate(n=>getComputedStyle(n,'::after').content),'none');
    assert.ok(await line.evaluate(el=>el.querySelector('li').getBoundingClientRect().right<=el.getBoundingClientRect().right+1));
    await page.locator('#wait-line .wait-card').first().click();
    assert.equal(await page.locator('#wait-sheet #gates > p').count(), 2);
    assert.match(await page.locator('#gates > small').innerText(), /1C.*0분 관측/);
    assert.deepEqual(await page.locator('#gates [data-wait-alert] b').allTextContents(), ['45분']);
    await page.locator('#wait-sheet .dismiss').click();
    await page.locator('[data-tab="work"]').click();
    assert.match(await page.locator('#wait-line').innerText(),/관측/);
    // Match the installed app probe: a network transition while a prior
    // live forecast is visible must actually test the new connection.
    online=false;
    const callsAtDisconnect = calls.filter(url=>url.includes('/summary?')).length;
    await page.evaluate(()=>{
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
    });
    await page.locator('#state').filter({hasText:/연결 실패.*저장본/}).waitFor();
    assert.equal(calls.filter(url=>url.includes('/summary?')).length,callsAtDisconnect+1);
    await page.reload();
    await page.locator('#state').filter({hasText:/연결 실패.*저장본/}).waitFor();
    assert.doesNotMatch(await page.locator('#wait-line').innerText(),/45분/);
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
    // The approved visual layer is present in the installed iPhone web assets only.
    assert.equal(await page.locator('link[href="./approved-ui.css"]').count(), 1);
    await page.emulateMedia({colorScheme:'light'});
    for (const width of [320,390]) {
      await page.setViewportSize({width,height:844});
      for (const tab of ['work','airport','countries','guide']) {
        const link=page.locator('[data-tab="'+tab+'"]');
        await link.click();
        await page.locator('[data-tab="'+tab+'"][aria-current="page"]').waitFor();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'approved light UI overflow '+width+' '+tab);
        assert.equal(await page.locator('.shell').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
        assert.equal(await link.evaluate(e=>getComputedStyle(e,'::before').height),'2px');
        assert.ok(await link.evaluate(e=>e.getBoundingClientRect().height>=44),'tab touch target '+tab);
      }
    }
    await page.locator('[data-tab="work"]').click();
    await page.locator('#peak.time').waitFor();
    assert.equal(await page.locator('.brief').evaluate(e=>getComputedStyle(e).boxShadow),'none');
    for (const [zone,color] of [['T1','rgb(217, 45, 32)'],['T2','rgb(37, 99, 235)']]) {
      await page.locator('#edit').click();
      await page.locator('#shift-place').selectOption(zone);
      await page.locator('#settings [type=submit]').click();
      assert.equal(await page.locator('html').getAttribute('data-place'),zone);
      assert.equal(await page.locator('#hours tr.peak td').first().evaluate(e=>getComputedStyle(e).color),color);
      assert.equal(await page.locator('#bars [aria-pressed="true"] i').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(7, 79, 201)');
    }
    console.log('Approved iPhone visual layer: white light canvas, thin active-tab marker, 44px navigation, T1/T2 peaks and no overflow at 320/390px.');

    const selectTab = tab => page.locator('[data-tab="' + tab + '"]').click();
    await page.locator('#fx-head').click();
    await page.locator('#fx-value').filter({hasText:'1,400.5'}).waitFor();
    await page.locator('#fx .dismiss').click();
    await page.locator('#edit').click();
    await page.locator('#open').selectOption('14:30');
    await page.locator('#settings [type=submit]').click();
    assert.match(await page.locator('#errors').innerText(), /근무시간/);
    await page.locator('#open').selectOption('07:00');
    await page.locator('#close').selectOption('15:30');
    await page.locator('#sector').selectOption('dutyFree');
    await page.locator('#position').selectOption('gate');
    await page.locator('#settings [type=submit]').click();

    // Each tab owns its temporary scope. The saved work location survives browsing.
    await page.locator('button[data-place="CONCOURSE"]').click();
    assert.match(await page.locator('#source').innerText(), /T1/);
    await page.locator('#calendar-open').click();
    await page.locator('[data-offset="1"]').click();
    await page.locator('#peak.time').waitFor();
    const shortcut = page.locator('.shift-launch #quick-guide[data-go="guide"]');
    assert.equal(await shortcut.getAttribute('aria-label'), '내 근무 브리핑 · 2026-12-13 · 탑승동');
    await shortcut.click();
    await page.locator('#guide-place').waitFor();
    assert.equal(await page.locator('#guide-place').inputValue(), 'CONCOURSE');
    assert.match(await page.locator('#briefing-title').innerText(), /2026-12-13/);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('koretail-worker-preview-preferences-v1')).place), 'T2');
    await selectTab('work');
    await page.locator('button[data-place="T2"]').click();
    await page.locator('#calendar-open').click();
    await page.locator('[data-offset="0"]').click();
    await page.locator('#peak.time').waitFor();
    await page.locator('#peak').click();
    await page.locator('#guide-place').waitFor();
    assert.match(await page.locator('#briefing-title').innerText(), /2026-12-12/);
    assert.match(await page.locator('#briefing').innerText(), /114명/);
    await selectTab('work');
    await page.locator('button[data-place="CONCOURSE"]').click();
    await selectTab('guide');
    assert.equal(await page.locator('html').getAttribute('data-place'), 'T2');
    await page.locator('#calendar-open').click();
    await page.locator('[data-offset="1"]').click();
    await page.locator('#briefing').filter({hasText:'214명'}).waitFor();
    assert.match(await page.locator('#briefing-title').innerText(), /2026-12-13/);
    assert.match(await page.locator('#fx-label').innerText(), /12월 12일/);
    await page.locator('#tasks input[name=checkDuty]').check();
    await page.locator('#tasks input[name=checkGate]').check();
    assert.equal(await page.locator('#progress').innerText(), '2 / 4');
    await page.evaluate(() => {
      window.webkit = {messageHandlers:{shareBriefing:{
        postMessage:async text => { window.shared = text; return false; }
      }}};
    });
    await page.locator('#share').click();
    const shared = await page.evaluate(() => window.shared);
    assert.match(shared, /2026-12-13.*T2/);
    assert.match(shared, /214명/);
    assert.doesNotMatch(shared, /면세점|07:00|15:30|탑승구|http|api/);
    assert.match(await page.locator('#share-state').innerText(), /취소/);
    await selectTab('work');
    assert.equal(await page.locator('html').getAttribute('data-place'), 'CONCOURSE');
    assert.equal(await page.locator('[data-offset="0"]').getAttribute('aria-pressed'), 'true');
    await selectTab('guide');
    assert.equal(await page.locator('#progress').innerText(), '2 / 4');
    await page.selectOption('#writer-kind','office');
    await page.fill('#writer-fixed','피크 전 개점 점검');
    await page.fill('#writer-situation','포장 자재 확인');
    assert.equal(await page.evaluate(()=>localStorage.getItem('koretail-writer-office-v1')),null);
    await page.click('#writer-save');
    await page.fill('#writer-action','쇼핑백 보충');
    await page.locator('#writer-form details summary').click();
    await page.locator('#writer-phrases button').last().click();
    const report=await page.innerText('#writer-preview');
    assert.match(report,/쇼핑백 보충/);
    assert.deepEqual(report.split('\n').filter(line=>line.includes('같은 요일')),
      ['전주 같은 요일 대비 1% 감소','4주 전 같은 요일 대비 12% 증가']);
    assert.match(report,/추가 입고/);
    assert.doesNotMatch(report,/07:00–15:30/);
    await page.locator('#share').click();
    assert.equal(await page.evaluate(()=>window.shared),report);
    await page.selectOption('#writer-kind','team');
    assert.doesNotMatch(await page.innerText('#writer-preview'),/쇼핑백 보충/);
    await page.selectOption('#writer-kind','office');
    assert.equal(await page.innerText('#writer-preview'),report);
    assert.match(await page.evaluate(()=>localStorage.getItem('koretail-writer-office-v1')),/쇼핑백 보충/);
    await page.selectOption('#writer-kind','basic');
    await page.locator('#calendar-open').click();
    await page.locator('#day-input').fill(today);
    await page.locator('#day-form [type=submit]').click();
    assert.equal(await page.locator('#progress').innerText(), '0 / 4');
    await page.reload();
    await page.locator('#peak.time').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-place'), 'T2');
    await selectTab('guide');
    await page.locator('#calendar-open').click();
    // Keep the delayed invalid-edit case separate from the independent-tab check.
    let releaseSummary;
    pendingSummary = new Promise(resolve => { releaseSummary = resolve; });
    await page.locator('[data-offset="1"]').click();
    await page.locator('#guide-open').selectOption('14:30');
    assert.ok(await page.locator('#share').isDisabled());
    releaseSummary();
    pendingSummary = null;
    await page.waitForFunction(() => document.querySelector('#peak.time'));
    assert.match(await page.locator('#briefing').innerText(), /근무시간을 확인/);
    assert.ok(await page.locator('#share').isDisabled());
    await page.locator('#guide-open').selectOption('07:00');
    await page.locator('#briefing').filter({hasText:'214명'}).waitFor();
    assert.equal(await page.locator('#progress').innerText(), '2 / 4');

    await selectTab('countries');
    await page.locator('#route-five li').first().waitFor();
    assert.equal(await page.locator('#route-five li').count(), 6);
    assert.match(await page.locator('#route-five li').first().innerText(), /200명/);
    await page.locator('#route-five summary').first().click();
    assert.match(await page.locator('#route-five li').first().innerText(), /△ 20%/);
    await page.locator('#routes-all').click();
    assert.equal(await page.locator('#route-five li').count(), 7);
    await page.locator('#search').fill('호주');
    assert.equal(await page.locator('#route-five li').count(), 1);
    await page.locator('#search').fill('');

    await page.setViewportSize({width:320,height:640});
    await page.emulateMedia({colorScheme:'dark'});
    await page.evaluate(() => { document.documentElement.style.fontSize = '28px'; });
    for (const lang of ['en','ja','zh','ko']) {
      await page.locator('#language').click();
      await page.locator('[data-lang="' + lang + '"]').click();
      assert.equal(await page.locator('html').getAttribute('lang'), lang);
      for (const tab of ['work','airport','countries','guide']) {
        await selectTab(tab);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'large text ' + lang + ' ' + tab);
        assert.ok(await page.evaluate(()=>document.querySelector('.shell').getBoundingClientRect().bottom <= document.querySelector('nav').getBoundingClientRect().top+1),'tabs must not cover the reading area');
        if(tab==='work') assert.ok(await page.evaluate(()=>{
          const el=document.querySelector('#shift-hours');
          return el.scrollWidth<=el.clientWidth+1 && el.offsetHeight<parseFloat(getComputedStyle(el).lineHeight)*1.5;
        }),'shift hours stay on a single line');
        const unnamed = await page.evaluate(() => [...document.querySelectorAll('button, a, select, summary, input')].filter(el =>
          el.checkVisibility() && !el.getAttribute('aria-label') && !el.innerText.trim() && !el.labels?.length).map(el => el.outerHTML));
        assert.deepEqual(unnamed, [], 'control name ' + lang + ' ' + tab + ' ' + unnamed.join('; '));
      }
      const paths = await page.locator('#web-links a').evaluateAll(links => links.map(link => new URL(link.href).pathname));
      for (const path of ['', '/airport', '/airport-countries', '/airport-prepare', '/more']) assert.ok(paths.includes('/' + lang + path));
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = '16px'; });
    await selectTab('work');
    // Returning on the same KST date should request fresh checkpoint data just once.
    await page.locator('#peak.time').waitFor();
    const summaryCalls = () => calls.filter(url => url.includes('/summary?')).length;
    const resume = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const startCalls = summaryCalls();
    await resume();
    assert.equal(summaryCalls(), startCalls);
    await page.clock.setFixedTime(new Date(now.getTime() + 19 * 60_000));
    await resume();
    assert.equal(summaryCalls(), startCalls);
    const afterBreak = new Date(now.getTime() + 20 * 60_000);
    waitStamp = new Date(afterBreak.getTime() - 19 * 60_000).toISOString();
    await page.clock.setFixedTime(afterBreak);
    await resume();
    await resume();
    await page.waitForFunction(() => document.querySelector('#wait-line').innerText.includes('44분') &&
      !document.querySelector('#wait-line').innerText.includes('45분'));
    assert.equal(summaryCalls(), startCalls + 1);
    assert.equal(await page.locator('[data-zero-wait]').count(), 0);
    // Expired readings can be removed by a redraw before the foreground event.
    const expired = new Date(afterBreak.getTime() + 2 * 60_000);
    await page.clock.setFixedTime(expired);
    await page.locator('#waiting [data-dialog="wait-sheet"]').first().click();
    assert.doesNotMatch(await page.locator('#wait-line').innerText(), /44분/);
    await page.locator('#wait-sheet .dismiss').click();
    assert.equal(summaryCalls(), startCalls + 1);
    waitStamp = expired.toISOString();
    await resume();
    await page.waitForFunction(() => document.querySelector('#wait-line').innerText.includes('44분'));
    assert.equal(summaryCalls(), startCalls + 2);
    online = false;
    await page.clock.setFixedTime(new Date(expired.getTime() + 21 * 60_000));
    await resume();
    await page.locator('#state').filter({hasText:/연결 실패.*저장본/}).waitFor();
    assert.match(await page.locator('#peak').textContent(), /14–15/);
    assert.doesNotMatch(await page.locator('#wait-line').innerText(), /44분/);
    online = true;
    capped = partial = true;
    await page.locator('#refresh').click();
    await page.locator('#source').filter({hasText:/일부 시간대/}).waitFor();
    assert.equal(await page.locator('#day-summary dd').nth(1).innerText(), '미확인');
    assert.ok(await page.locator('#chart').isHidden());
    assert.ok(calls.every(url => [...new URL(url).searchParams.keys()].join(',') === 'date'));
    await page.locator('#edit').click();
    await page.locator('[data-dialog="reset"]').click();
    await page.locator('#confirm').click();
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('koretail-'))), []);
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('Quota'); }; });
    await page.locator('#edit').click();
    await page.locator('#settings [type=submit]').click();
    assert.match(await page.locator('#warning').innerText(), /저장할 수 없/);
    console.log('Schedule integrity, verified FX, routes, date-specific checks, sharing payload, language, storage and large text passed.');
    assert.deepEqual(failures,[]);
    console.log('Installed web assets: three zones, shift persistence, hourly table, tabs, 320px dark, offline cache/recovery, consented local support routes passed.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
