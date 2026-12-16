// No network. Build a separate candidate and exercise the actual bundle.
(async () => {
  const {execFileSync} = await import('node:child_process');
  const {default:assert} = await import('node:assert/strict');
  const {mkdtempSync, readFileSync, rmSync} = await import('node:fs');
  const path = await import('node:path');
  const {tmpdir} = await import('node:os');
  const {default: playwright} = await import(require.resolve('playwright'));
  const target = mkdtempSync(path.join(tmpdir(), 'koretail-iphone-'));
  let browser;
  try {
    execFileSync('python3', [path.join(__dirname, '../bundle_iphone.py'), target],
      {env: {...process.env, KORETAIL_IPHONE_RATE:'external'}});
    const privacy = readFileSync(path.join(target, 'worker-iphone/privacy.html'), 'utf8');
    assert.match(privacy,/환율을 조회하거나 저장하지 않습니다/);
    browser = await playwright.chromium.launch();
    const page = await browser.newPage({viewport:{width:320,height:640},hasTouch:true});
    page.setDefaultTimeout(8000);
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname.includes('duty-free-exchange') || url.hostname.endsWith('shilladfs.com')) failures.push('Unexpected automatic rate request');
      if (url.origin !== 'https://preview.invalid' || !url.pathname.startsWith('/worker-preview/')) return route.abort();
      return route.fulfill({path:path.join(target,url.pathname)});
    });
    await page.goto('https://preview.invalid/worker-preview/live.html?rate=verified');
    const rate = page.locator('#fx-head[data-state=external]');
    await rate.waitFor();
    await page.locator('#refresh').click();
    await rate.click();
    assert.equal(await page.locator('#fx .rate-card').isVisible(), false);
    assert.doesNotMatch(await page.locator('#fx').innerText(),/USD|KRW|[0-9]/);
    assert.equal(await page.locator('#fx a').getAttribute('href'),'https://www.shilladfs.com/estore/kr/ko/');
    await page.keyboard.press('Escape');
    await page.locator('#edit').click();
    await page.locator('#prefs [data-dialog=reset]').click();
    await page.locator('#confirm').click();
    await rate.waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(failures,[]);
    console.log('External referral only. Launch, refresh, disclosure and reset passed.');
  } finally {
    await browser?.close();
    rmSync(target,{recursive:true,force:true});
  }
})().catch(error => {console.error(error);process.exitCode=1;});
