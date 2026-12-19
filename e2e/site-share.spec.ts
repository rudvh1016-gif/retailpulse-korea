import { expect, test, type Page } from '@playwright/test';

type Capture = { shares: ShareData[]; copies: string[]; mode: string; resolve?: () => void };
declare global { interface Window { siteShareCapture: Capture } }
async function prepare(page: Page, mode = 'unsupported', copyFails = false) {
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'fixture unavailable' } }));
  await page.addInitScript(({ mode, copyFails }) => {
    const capture: Capture = { shares: [], copies: [], mode };
    window.siteShareCapture = capture;
    Object.defineProperty(navigator, 'share', { configurable: true, value: mode === 'unsupported' ? undefined : async (data: ShareData) => {
      capture.shares.push(data);
      if (capture.mode === 'cancel') throw new DOMException('cancelled', 'AbortError');
      if (capture.mode === 'denied') throw new DOMException('denied', 'NotAllowedError');
      if (capture.mode === 'pending') await new Promise<void>(resolve => { capture.resolve = resolve; });
    } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { async writeText(value: string) {
      if (copyFails) throw new DOMException('denied', 'NotAllowedError');
      capture.copies.push(value);
    } } });
  }, { mode, copyFails });
}

for (const width of [320, 390, 1440]) for (const locale of ['ko', 'en', 'zh', 'ja']) {
  test(`share sits above settings and copies a clean locale link ${locale} ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await prepare(page);
    await page.goto(`/${locale}/more?terminal=T2&email=private#settings`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
    const install = page.locator('.more-view > .install-app-button');
    await expect(install).toBeVisible();
    const share = page.getByTestId('site-share');
    await expect(share).toBeVisible();
    const buttonBox = await install.boundingBox();
    expect(buttonBox!.height).toBeGreaterThanOrEqual(44);
    expect(buttonBox!.y+buttonBox!.height).toBeLessThanOrEqual((await share.boundingBox())!.y);
    const bounds = await share.boundingBox(), intro = await page.locator('.more-view > .view-intro').boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(intro!.y + 1);
    const button = share.getByRole('button').first();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    if (locale === 'ko' && width !== 320) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: testInfo.outputPath(`more-share-initial-${width}.png`), fullPage: false });
    }
    await button.focus(); await expect(button).toBeFocused(); await page.keyboard.press('Enter');
    await expect(share.locator('[role="status"]')).toHaveAttribute('data-status', 'copied');
    const link = await share.getByRole('textbox').inputValue();
    const parsed = new URL(link);
    expect(parsed.origin).toBe(new URL(process.env.NEXT_PUBLIC_SITE_ORIGIN ?? 'http://127.0.0.1:4173').origin);
    expect(parsed.pathname).toBe(locale==="ko"?"/service-guide.html":`/${locale}/about`); expect(parsed.search).toBe(''); expect(parsed.hash).toBe('');
    expect(await page.evaluate(() => window.siteShareCapture.copies)).toEqual([link]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await share.getByRole('button').last().click();
    expect(await page.evaluate(() => window.siteShareCapture.copies.length)).toBe(2);
    if (locale === 'ko' && width !== 320) await page.screenshot({ path: testInfo.outputPath(`more-share-${width}.png`), fullPage: false });
  });
}

test('native sharing opens once, cancellation does not copy, and a later retry works', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await prepare(page, 'cancel');
  await page.goto('/ko/more', { waitUntil: 'domcontentloaded' });
  const share = page.getByTestId('site-share'), primary = share.getByRole('button').first();
  await primary.click();
  await expect(share.locator('[role="status"]')).toHaveAttribute('data-status', 'cancelled');
  expect(await page.evaluate(() => window.siteShareCapture.copies)).toEqual([]);
  await page.evaluate(() => { window.siteShareCapture.mode = 'pending'; });
  await primary.click(); await expect(primary).toBeDisabled();
  await primary.evaluate(button => { (button as HTMLButtonElement).click(); });
  expect(await page.evaluate(() => window.siteShareCapture.shares.length)).toBe(2);
  await page.evaluate(() => { window.siteShareCapture.resolve?.(); });
  await expect(share.locator('[role="status"]')).toHaveAttribute('data-status', 'shared');
  await expect(primary).toBeEnabled();
  const data = await page.evaluate(() => window.siteShareCapture.shares[1]);
  expect(data.title).toBe('KORETAIL'); expect(data.text).toContain('코리테일 KORETAIL'); expect(new URL(data.url!).pathname).toBe('/service-guide.html');
  await share.getByRole('button').last().click();
  expect(await page.evaluate(() => window.siteShareCapture.copies)).toEqual([data.url]);
});

for (const native of ['unsupported', 'denied']) test(`copy failure exposes a selectable link without false success (${native})`, async ({ page }) => {
  await prepare(page, native, true); await page.goto('/ko/more', { waitUntil: 'domcontentloaded' });
  const share = page.getByTestId('site-share'); await share.getByRole('button').first().click();
  await expect(share.locator('[role="status"]')).toHaveAttribute('data-status', 'manual');
  const input = share.getByRole('textbox'); await input.focus();
  expect(await input.evaluate(node => { const input = node as HTMLInputElement; return input.selectionEnd! - input.selectionStart!; })).toBe((await input.inputValue()).length);
  expect(await page.evaluate(() => window.siteShareCapture.copies)).toEqual([]);
});

test('native permission failure falls back to copying', async ({ page }) => {
  await prepare(page, 'denied'); await page.goto('/ko/more', { waitUntil: 'domcontentloaded' });
  const share = page.getByTestId('site-share'); await share.getByRole('button').first().click();
  await expect(share.locator('[role="status"]')).toHaveAttribute('data-status', 'copied');
});

test('navigation away and back resets a pending share and preserves the More screen', async ({ page }) => {
  await prepare(page, 'pending'); await page.goto('/ko/more', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('site-share').getByRole('button').first().click();
  await page.locator('.more-section-links a[href="/ko/about"]').click();
  await expect(page.getByTestId('site-share')).toHaveCount(0);
  await page.evaluate(() => { window.siteShareCapture.resolve?.(); });
  await page.goBack();
  await expect(page.getByTestId('site-share').getByRole('button').first()).toBeEnabled();
  await expect(page.locator('.more-view h1')).toBeVisible();
});

test('a language change discards the old pending result and shares the new locale', async ({ page }) => {
  await prepare(page, 'pending'); await page.goto('/ko/more', { waitUntil: 'domcontentloaded' });
  const share = page.getByTestId('site-share');
  await share.getByRole('button').first().click();
  await page.locator('.kt-preferences>summary').click();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('en');
  await expect(share.getByRole('button', { name: 'Share', exact: true })).toBeEnabled();
  await page.evaluate(() => { window.siteShareCapture.resolve?.(); window.siteShareCapture.mode = 'success'; });
  await expect(share.locator('[role="status"]')).toHaveAttribute('data-status', 'idle');
  await share.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(share.locator('[role="status"]')).toHaveAttribute('data-status', 'shared');
  expect(new URL(await share.getByRole('textbox').inputValue()).pathname).toBe('/en/about');
});

test('desktop fallback writes the actual browser clipboard and the copied link opens the service introduction', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL!).origin });
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'fixture unavailable' } }));
  // Disable only native sharing: the real Clipboard API must perform this write.
  await page.addInitScript(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }));
  await page.goto('/ko/more?terminal=T2#settings', { waitUntil: 'domcontentloaded' });
  const share = page.getByTestId('site-share');
  await share.getByRole('button').first().click();
  await expect(share.locator('[role="status"]')).toHaveAttribute('data-status', 'copied');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(await share.getByRole('textbox').inputValue());
  expect(new URL(copied).pathname).toBe('/service-guide.html');
  expect(new URL(copied).search).toBe('');
  expect(new URL(copied).hash).toBe('');
  const destination = new URL(copied);
  await page.goto(`${destination.pathname}${destination.search}${destination.hash}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('header .go')).toHaveText('한눈에 열기');
  expect(await page.evaluate(()=>window.scrollY)).toBe(0);
  await expect(page.getByTestId('site-share')).toHaveCount(0);
});


for(const locale of ['ko','en','zh','ja'])test('More keeps installation help above a single share in standalone mode '+locale,async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await prepare(page,'native');
  await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true,configurable:true}));
  await page.goto('/'+locale+'/more');
  const more=page.locator('.more-view');
  const install=more.locator(':scope > .install-app-button:first-child');
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(install).toBeInViewport();
  await expect(more.getByTestId('guide-share')).toHaveCount(0);
  await expect(more.getByTestId('site-share')).toHaveCount(1);
  if(locale==='ko'){
    await expect(install).toContainText('이미 설치되어 있습니다');
    await expect(more.getByRole('link',{name:'서비스 소개 보기',exact:true})).toHaveAttribute('href','/service-guide.html');
    await page.screenshot({path:info.outputPath('more-standalone.png')});
  }
  await install.click();
  await expect(page.locator('.install-modal')).toBeVisible();
  await page.locator('.install-close').click();
  await expect(install).toBeFocused();
});

for (const os of ['iphone','android']) test('Staff app keeps a single share without web installation '+os,async({page})=>{
  await prepare(page,'native');
  if(os==='iphone') await page.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{value:'Mobile KORETAILStaff/1.0'}));
  await page.addInitScript(()=>{for(const store of [sessionStorage,localStorage])store.removeItem('koretail:service-guide:entered');});
  await page.goto('/ko/more?install=1'+(os==='android'?'&source=staff-app':''));
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  await expect(page.locator('#koretail-arrival dialog')).toHaveCount(0);
  const more=page.locator('.more-view');
  await expect(more.getByTestId('site-share')).toHaveCount(1);
  await expect(more.locator('.install-app-button')).toHaveCount(0);
  await expect(page.locator('.install-modal')).toHaveCount(0);
  await more.getByTestId('site-share').getByRole('button').first().click();
  const shared = await page.evaluate(() => window.siteShareCapture.shares[0]?.url);
  expect(new URL(shared!).search).toBe('');
  await more.getByRole('link',{name:'서비스 소개 보기',exact:true}).click();
  await expect(page).toHaveURL(/\/service-guide(\.html)?(\?source=staff-app)?$/);
  await expect(page.locator('.guide-install')).toHaveCount(0);
  await page.getByRole('link',{name:'한눈에 열기',exact:true}).first().click();
  await expect(page.locator('.app')).toHaveAttribute('data-hydrated','true');
  expect(new URL(page.url()).searchParams.has('entry')).toBe(false);
  await expect(page.locator('#koretail-arrival dialog')).toHaveCount(0);
  await expect(page.locator('.install-app-button')).toHaveCount(0);
});
