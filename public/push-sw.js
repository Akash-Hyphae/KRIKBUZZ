/* KRIKBUZZ LIVE — Background Web Push Service Worker Handler */

self.addEventListener('push', function (event) {
  let payload = {
    title: 'KRIKBUZZ LIVE',
    body: 'New match update available.',
    url: '/',
    tag: 'krikbuzz-match-update',
    isDemo: false,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = Object.assign({}, payload, parsed);
    } catch {
      try {
        payload.body = event.data.text() || payload.body;
      } catch {
        // Keep default payload text
      }
    }
  }

  const targetUrl =
    typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/';

  const options = {
    body: payload.body,
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-192x192.png',
    tag: payload.tag || 'krikbuzz-match-update',
    renotify: false,
    requireInteraction: Boolean(payload.requireInteraction),
    data: {
      url: targetUrl,
      matchId: payload.matchId || null,
      seq: payload.seq || null,
      isDemo: Boolean(payload.isDemo),
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const data = event.notification.data || {};
  const relativeUrl =
    typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';
  const fullUrl = new URL(relativeUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (let i = 0; i < clientList.length; i += 1) {
          const client = clientList[i];
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            if ('navigate' in client && client.url !== fullUrl) {
              return client.navigate(fullUrl).then(function () {
                return client.focus();
              });
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(fullUrl);
        }
        return undefined;
      })
  );
});
