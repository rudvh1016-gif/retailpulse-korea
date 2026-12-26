import { expect, test } from '@playwright/test';

test('the website and iPhone listing URLs resolve anonymously on a small screen without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width: 320, height: 650 } });
  try {
    const page = await context.newPage();
    for (const path of ['/privacy', '/privacy/iphone', '/support']) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      expect(response?.headers()['content-type']).toContain('text/html');
      expect(response?.headers()['cache-control']?.split(',').map(value => value.trim())).toEqual(
        expect.arrayContaining(['no-store', 'no-transform']));
      await expect(page.locator('script')).toHaveCount(0);
      await expect(page.locator('main h1')).toHaveText(path.startsWith('/privacy') ? /개인정보/ : '도움말 및 문의');
      await expect(page.locator('main')).toContainText('iPhone');
      await expect(page.locator('footer a[href="' + (path.startsWith('/privacy') ? '/support' : '/privacy') + '"]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      // HTTP 200 for an informational page is not proof of policy publication.
      const marker = await page.locator('body').getAttribute('data-policy');
      expect(['information', 'published']).toContain(marker);
      const contact = await page.locator('body').getAttribute('data-contact');
      expect(['available', 'unavailable']).toContain(contact);
      if (marker === 'published') expect(contact).toBe('available');
      const mail = page.locator('a[href^="mailto:"]');
      await expect(mail).toHaveCount(contact === 'available' ? 1 : 0);
      if (contact === 'available') {
        await expect(mail).toBeVisible();
        expect(await mail.getAttribute('href')).toBe('mailto:' + (await mail.innerText()));
      }
    }
  } finally {
    await context.close();
  }
});
