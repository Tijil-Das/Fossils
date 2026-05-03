importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyC582kOYM34Co4L9O7arPGDy5UlHqGFIEs",
  authDomain: "orbit-01081992.firebaseapp.com",
  projectId: "orbit-01081992",
  storageBucket: "orbit-01081992.firebasestorage.app",
  messagingSenderId: "558658740990",
  appId: "1:558658740990:web:e4a46af328d83ac133fbaf"
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage(payload => {
  const notificationTitle = payload.notification.title;
  const notificationOptions = {
    body: payload.notification.body,
    data: payload.data,
    vibrate: [200, 100, 200],
    requireInteraction: true
  };
  self.registration.showNotification(notificationTitle, notificationOptions);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || 'https://orbit-software-site.pages.dev';
  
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
