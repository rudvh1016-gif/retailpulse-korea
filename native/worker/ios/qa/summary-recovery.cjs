// Exercise the installed HTML and day cache, including the WK message contract.
// The clock is fixed, so a midnight rollover cannot obscure request counts.
module.exports = async function checkSummaryRecovery(browser) {
  const {default:assert} = await import("node:assert/strict");
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const start = Date.parse('2026-12-12T04:00:00Z');
  const path = 'http://127.0.0.1:4183/worker-preview/live.html';
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(start);
  await page.addInitScript(() => {
    localStorage.setItem('koretail:service-guide:entered','1');
    // An inaccurate browser hint must not suppress an actual request.
    Object.defineProperty(navigator,'onLine',{value:false,configurable:true});
  });
  let count = 0, response;
  await page.route('**/api/**', async route=>{
    if(!route.request().url().includes('/summary?'))return route.fulfill({status:503});
    count++;
    return response(route);
  });
  const state = page.locator('#state');
  const ready = kind => page.waitForFunction(expected=>document.getElementById('state').dataset.failure===expected,kind,{timeout:8000});
  try {
    response = route=>route.fulfill({status:200,contentType:'text/html',body:'<html>Login</html>'});
    await page.goto(path);
    await ready('portal');
    assert.match(await state.innerText(), /Wi-Fi/);
    response = route=>route.fulfill({status:503});
    await page.locator('#refresh').click();
    await ready('server');
    assert.equal(count,3,'one portal read, one 503 and one delayed retry');
    count=0;
    response = route=>route.fulfill({status:429});
    await page.locator('#refresh').click();
    await ready('limited');
    assert.equal(count,1);
    // Explicitly offline from URLSession, even when the browser says online.
    await page.evaluate(()=>{
      Object.defineProperty(navigator,'onLine',{value:true});
      window.nativeCalls=0;
      window.webkit={messageHandlers:{forecast:{postMessage:async path=>{
        if(!path.startsWith('/api/live/summary?'))return '{}';
        window.nativeCalls++;
        if (window.freeze) return new Promise(resolve=>{window.finishOld=resolve;});
        return {failure:window.nativeFailure || 'offline'};
      }}}};
    });
    await page.locator('#refresh').click();
    await ready('offline');
    assert.match(await state.innerText(), /오프라인/);
    assert.equal(await page.evaluate(()=>window.nativeCalls),1);
    await page.evaluate(()=>{window.nativeFailure='network';});
    await page.clock.setFixedTime(start+65_000);
    await page.evaluate(()=>{
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await ready('network');
    assert.equal(await page.evaluate(()=>window.nativeCalls),3,'one resumed read, one retry');
    await page.evaluate(()=>{
      window.nativeFailure='offline';
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.setFixedTime(start+135_000);
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    assert.equal(await page.evaluate(()=>window.nativeCalls),3);
    await page.evaluate(()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    });
    await ready('offline');
    assert.equal(await page.evaluate(()=>window.nativeCalls),4);
    // Suspend an unanswered bridge call. Foregrounding must start exactly
    // one replacement and ignore a late response from the old process.
    await page.evaluate(()=>{window.freeze=true;});
    await page.locator('#refresh').click();
    await page.waitForFunction(()=>!!window.finishOld);
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
      window.freeze=false;
      window.nativeFailure='portal';
      delete document.hidden;
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await ready('portal');
    await page.evaluate(()=>window.finishOld({failure:'offline'}));
    assert.equal(await page.evaluate(()=>window.nativeCalls),6);
    assert.equal(await state.getAttribute('data-failure'),'portal');
    assert.deepEqual(errors,[]);
  } finally { await page.close(); }
};
