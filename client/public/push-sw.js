// Web Push handler loaded into the generated Workbox Service Worker via importScripts
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Krikbuzz Live — Wicket!',
    body: 'A wicket just fell. Tap to open the live scorecard.',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'krikbuzz-wicket',
    data: { url: '/' },
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || '/pwa-192x192.png',
      badge: payload.badge || '/pwa-192x192.png',
      tag: payload.tag || 'krikbuzz-wicket',
      renotify: true,
      vibrate: [120, 60, 120],
      data: payload.data || { url: '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
