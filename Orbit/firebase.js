import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getMessaging } from 'firebase/messaging';

const firebaseConfig = {
  apiKey: "AIzaSyC582kOYM34Co4L9O7arPGDy5UlHqGFIEs",
  authDomain: "orbit-01081992.firebaseapp.com",
  projectId: "orbit-01081992",
  storageBucket: "orbit-01081992.firebasestorage.app",
  messagingSenderId: "558658740990",
  appId: "1:558658740990:web:e4a46af328d83ac133fbaf"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const messaging = getMessaging(app);