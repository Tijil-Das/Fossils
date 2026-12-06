importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyDqaGtjZrP8rHz9Jk2dU9IdqkUnG04QVHc",
  authDomain: "orbit-site-reviews.firebaseapp.com",
  projectId: "orbit-site-reviews",
  storageBucket: "orbit-site-reviews.firebasestorage.app",
  messagingSenderId: "321122994240",
  appId: "1:321122994240:web:027e1b67bb9f187f69f7a5",
  measurementId: "G-4N1CNKZ675"
});

const messaging = firebase.messaging();

// Show a notification for every background FCM message.
// For planner-type messages, embed tunnelUrl in the notification data
// so notificationclick can open planner-notify.html with the right params.
messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Received background message: ', payload);

  const data = payload.data || {};
  const title = data.title || 'Orbit';
  const body  = data.body  || 'Tap to open';
  const type  = data.type  || '';

  // For planner notifications, store tunnelUrl in notification data
  const notifData = type === 'planner'
    ? { type: 'planner', tunnelUrl: data.tunnelUrl || '', title, body }
    : { url: data.url || 'https://orbit-software-site.pages.dev' };

  self.registration.showNotification(title, {
    body,
    data: notifData,
    // Show an action button on supported platforms
    actions: type === 'planner' ? [{ action: 'accept', title: '✅ Accept' }] : []
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};

  // Planner notifications → open planner-notify.html with tunnel params
  if (data.type === 'planner') {
    const tunnelUrl = data.tunnelUrl || '';
    const title     = data.title    || 'Orbit Planner';
    const body      = data.body     || '';

    const notifyPageUrl = new URL('https://orbit-software-site.pages.dev/planner-notify.html');
    if (tunnelUrl) notifyPageUrl.searchParams.set('tunnel', tunnelUrl);
    notifyPageUrl.searchParams.set('title', title);
    notifyPageUrl.searchParams.set('body', body);

    event.waitUntil(
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
        // If planner-notify page already open, navigate it
        for (const client of windowClients) {
          if (client.url.includes('planner-notify.html') && 'navigate' in client) {
            return client.navigate(notifyPageUrl.href);
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(notifyPageUrl.href);
        }
      })
    );
    return;
  }

  // Default: open/focus the Orbit site
  const targetUrl = data.url || 'https://orbit-software-site.pages.dev';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url.includes('orbit-software-site.pages.dev') && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
