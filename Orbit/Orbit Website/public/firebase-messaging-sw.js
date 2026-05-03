importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyDvMmMGSqaJCRMNLRPDLakeCGh0lGFu3WU",
  authDomain: "orbit-phone-connect.firebaseapp.com",
  projectId: "orbit-phone-connect",
  storageBucket: "orbit-phone-connect.firebasestorage.app",
  messagingSenderId: "749300498059",
  appId: "1:749300498059:web:4b8c2e26a00a19bc15bfb6"
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage(payload => {
  self.registration.showNotification(payload.notification.title, {
    body: payload.notification.body,
    data: payload.data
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
