/* Push only. No fetch handler and no flight cache. */
self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data.json();
  } catch {
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data?.day) || !Array.isArray(data.events) || !data.events.length) return;
  const day = data.day;
  event.waitUntil(
    self.registration.showNotification('KORETAIL', {
      body: data.events[0] === 'task' ? '다음 근무에 챙길 일이 있어요' : '다음 근무에 확인할 변화가 있어요',
      tag: 'shift-' + day,
      data: { day, events: data.events, at: data.at, source: data.source },
    }),
  );
});
let lastReason;
self.addEventListener('message', (event) => {
  if (
    event.data?.type !== 'shift-reason' ||
    !lastReason ||
    lastReason.until < Date.now() ||
    event.data.day !== lastReason.value.day ||
    event.source?.url !== lastReason.url
  )
    return;
  event.source.postMessage(lastReason.value);
});
self.addEventListener('notificationclick', (event) => {
  const { day, events, at, source } = event.notification.data ?? {};
  event.notification.close();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  const url = new URL('/ko?insight=briefing&via=push&date=' + day, self.location.origin);
  event.waitUntil(
    (async () => {
      // Keep reasons, sources and device data out of URLs and analytics.
      lastReason = {
        url: url.href,
        until: Date.now() + 60000,
        value: { type: 'shift-alert', day, events, at, source },
      };
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const tab = all.find((x) => x.url === url.href);
      const next = tab ? await tab.focus() : await self.clients.openWindow(url.href);
      next?.postMessage({ type: 'shift-alert', day, events, at, source });
    })(),
  );
});
