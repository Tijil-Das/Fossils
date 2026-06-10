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

// onBackgroundMessage intentionally omitted for showNotification — FCM auto-displays the notification
// when the payload contains a 'notification' field. Manual showNotification would cause duplicates.
// However, we add a console.log here to debug if the message is arriving!
const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Received background message: ', payload);
  self.registration.showNotification(payload.data.title, {
    body: payload.data.body,
    data: { url: payload.data.url }
  });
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
