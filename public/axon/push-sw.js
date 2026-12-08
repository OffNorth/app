// AXON — notifications du serveur papier (argent fictif). Service worker séparé de /sw.js : le site a déjà
// un abonnement push (alertes de prix) avec une autre clé, et un navigateur n'en autorise qu'un par service worker.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(String(d.title || 'AXON').slice(0, 80), { body: String(d.body || '').slice(0, 300), tag: 'axon-paper', icon: '/icons/icon-192.png', data: { url: '/axon.html' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find((x) => new URL(x.url).pathname === '/axon.html');
    if (w) return w.focus();
    return self.clients.openWindow('/axon.html');
  })());
});
