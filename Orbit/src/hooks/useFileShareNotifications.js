import { useEffect, useCallback } from 'react';
import { db, messaging } from '../../firebase.js';
import {
    collection, query, where, onSnapshot,
    doc, setDoc, updateDoc, arrayUnion
} from 'firebase/firestore';
import { getToken } from 'firebase/messaging';

// Your Firebase project's VAPID key — find it in Firebase Console → Project Settings → Cloud Messaging
const VAPID_KEY = 'BP63iRQLIiYLWWG1eRq15k_ITk1excX8hwgCSJDHjr8SG2kCPdGh0Uvr4OydHHOB6NFnv7iVec0M2WcOh5u_3wE';

/**
 * useFileShareNotifications
 *
 * On mount (when authProfile is available):
 *  1. Requests notification permission and registers the FCM device token
 *     in Firestore `devices/{userId}`.
 *  2. Opens a Firestore real-time listener on `fileshares` where:
 *       - receivers array contains userId
 *       - seenBy does NOT contain userId
 *     and calls onIncoming(shares[]) whenever the set changes.
 *
 * @param {object|null} authProfile  - The logged-in user's profiles row
 * @param {function}    onIncoming   - Called with array of unseen fileshare docs
 */
export function useFileShareNotifications(authProfile, onIncoming) {
    const userId = authProfile?.id ?? null;

    // ── 1. FCM token registration ─────────────────────────────────────────────
    useEffect(() => {
        if (!userId) return;

        (async () => {
            try {
                const permission = await Notification.requestPermission();
                if (permission !== 'granted') return;

                // getToken may fail in Electron if no service worker is registered —
                // we catch silently so it never breaks the app.
                const token = await getToken(messaging, { vapidKey: VAPID_KEY });
                if (!token) return;

                // Write/overwrite device token keyed by user ID
                await setDoc(doc(db, 'devices', userId), { fcmToken: token }, { merge: true });
                console.log('[FCM] Device token registered for', userId);
            } catch (err) {
                // Non-fatal — Electron may not support service-worker-backed FCM
                console.warn('[FCM] Token registration skipped:', err.message);
            }
        })();
    }, [userId]);

    // ── 2. Firestore real-time listener for unseen incoming shares ─────────────
    useEffect(() => {
        if (!userId || !onIncoming) return;

        // Query: receiver is this user AND seenBy does NOT contain this user.
        // Firestore doesn't support "array-not-contains" directly, so we query
        // all docs where this user is a receiver and filter client-side.
        const q = query(
            collection(db, 'fileshares'),
            where('receivers', 'array-contains', userId)
        );

        const unsubscribe = onSnapshot(q, (snap) => {
            const unseen = [];
            snap.forEach(docSnap => {
                const data = docSnap.data();
                const seenBy = data.seenBy || [];
                if (!seenBy.includes(userId)) {
                    unseen.push({ id: docSnap.id, ...data });
                }
            });
            onIncoming(unseen);
        }, (err) => {
            console.warn('[FileShare] Firestore listener error:', err.message);
        });

        return () => unsubscribe();
    }, [userId, onIncoming]);
}

/**
 * Marks a fileshare document as seen by this user.
 * Call when the user clicks Download.
 */
export async function markShareSeen(docId, userId) {
    try {
        await updateDoc(doc(db, 'fileshares', docId), {
            seenBy: arrayUnion(userId)
        });
    } catch (err) {
        console.warn('[FileShare] markShareSeen error:', err.message);
    }
}
