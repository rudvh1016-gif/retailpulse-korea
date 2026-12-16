// Optional, local-only check. Chromium's private contexts can block notifications.
// Use a throwaway regular profile, a blank tab, and the actual push-only worker.
// Neither a production site nor a live push subscription is needed.
import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../public/shift-push.js', import.meta.url));
const server = createServer((req, res) => {
  if (req.url === '/shift-push.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript' });
    return res.end(source);
  }
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<!doctype html><title>Test</title>');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let context;
try {
  context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true });
  const page = context.pages()[0];
  await context.grantPermissions(['notifications'], { origin });
  const transport = await context.newCDPSession(page);
  const seen = [];
  transport.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => seen.push(...registrations));
  await transport.send('ServiceWorker.enable');
  await page.goto(origin + '/test-shell');
  await page.evaluate(() =>
    navigator.serviceWorker.register('/shift-push.js', { scope: '/shift-notifications/' }).then(() => true),
  );
  const registration = () => seen.find((r) => r.scopeURL === origin + '/shift-notifications/');
  await expect.poll(() => registration()?.registrationId).toBeTruthy();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration('/shift-notifications/');
        return reg?.active?.state;
      }),
    )
    .toBe('activated');
  const worker = context.serviceWorkers().find((w) => w.url() === origin + '/shift-push.js');
  expect(await worker.evaluate(() => Notification.permission)).toBe('granted');
  const read = () =>
    page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration('/shift-notifications/');
      const notes = await r.getNotifications();
      return notes.map((n) => ({ body: n.body, title: n.title, tag: n.tag }));
    });
  // Wait for the browser's real showNotification promise before reading the
  // persistent notification store. Dispatch only confirms event delivery.
  await worker.evaluate(() => {
    let shown = 0;
    const display = self.registration.showNotification.bind(self.registration);
    self.registration.showNotification = async (title, options) => {
      await display(title, options);
      shown++;
    };
    self.readDisplayCount = () => shown;
  });
  const push = async (events) => {
    const before = await worker.evaluate(() => self.readDisplayCount());
    await transport.send('ServiceWorker.deliverPushMessage', {
      origin,
      registrationId: registration().registrationId,
      data: JSON.stringify({ day: '2026-11-02', events }),
    });
    await expect.poll(() => worker.evaluate(() => self.readDisplayCount())).toEqual(before + 1);
  };
  expect(context.pages().map((p) => p.url())).toEqual([origin + '/test-shell']);
  await push(['peak', 'mix']);
  await expect
    .poll(read)
    .toEqual([{ title: 'KORETAIL', body: '다음 근무에 확인할 변화가 있어요', tag: 'shift-2026-11-02' }]);
  await push(['task']);
  await expect
    .poll(read)
    .toEqual([{ title: 'KORETAIL', body: '다음 근무에 챙길 일이 있어요', tag: 'shift-2026-11-02' }]);
  await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration('/shift-notifications/');
    for (const n of await r.getNotifications()) n.close();
    await r.unregister();
  });
  console.log(
    'Local Chromium handled both injected push events without a briefing tab. One notification remained for the test day.',
  );
} finally {
  await context?.close();
  server.close();
}
