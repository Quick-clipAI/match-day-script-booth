// Admin app service worker. It caches NOTHING: every open fetches the newest admin.html from the website, so the
// installed admin app is always the current version and "updating" it means just deploying the website.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* network only (browser default) */ });

// Alerts from the server (Web Push). Tapping one opens THIS app on the page named in the notification (the Log by default).
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Creator Booth admin', { body: d.body || '', icon: '/admin-192.png', badge: '/admin-192.png', tag: d.tag || 'cb-admin', data: { url: d.url || '/admin.html?go=log' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/admin.html?go=log';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (c.url.includes('/admin.html')) { try { await c.focus(); c.postMessage({ go: new URL(url, self.location.origin).searchParams.get('go') }); return; } catch (err) { /* open a new one */ } } }
    await self.clients.openWindow(url);
  })());
});
