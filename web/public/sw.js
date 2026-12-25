// The service worker: it shows notifications, and nothing else. It keeps no
// copy of the site and answers no requests, so it can never be the reason a
// page is out of date. See src/lib/push.js.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data?.json() ?? {}; } catch { /* shown as the plain title below */ }
  // Something must be shown for every message: a browser that sees one pass in
  // silence takes the permission away.
  e.waitUntil(self.registration.showNotification(m.title || 'HS Events', {
    body: m.body || '',
    // The same message sent twice replaces itself.
    tag: m.tag,
    icon: 'app-192.png',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const page = open.find((c) => c.url.startsWith(self.registration.scope));
    if (page) return page.focus();
    return self.clients.openWindow(self.registration.scope);
  })());
});
