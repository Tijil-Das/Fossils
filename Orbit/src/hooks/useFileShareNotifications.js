import { useEffect, useRef, useCallback } from 'react';
import { db } from '../../firebase.js';
import {
    collection, query, where, getDocs,
    doc, updateDoc, arrayUnion
} from 'firebase/firestore';

/**
 * useFileShareNotifications
 *
 * - On mount AND every time the app window is focused, queries Firestore
 *   `fileshares` for documents where:
 *     · receivers array-contains userId
 *     · seenBy does NOT contain userId  (filtered client-side)
 *   then calls onIncoming(shares[]).
 *
 * No FCM / service worker required — window focus is the delivery trigger.
 *
 * @param {object|null} authProfile  - The logged-in user's profiles row
 * @param {function}    onIncoming   - Called with array of unseen fileshare docs
 */
export function useFileShareNotifications(authProfile, onIncoming) {
    const userId = authProfile?.id ?? null;
    const onIncomingRef = useRef(onIncoming);
    onIncomingRef.current = onIncoming; // always up-to-date without re-registering listeners

    const fetchUnseen = useCallback(async () => {
        if (!userId) return;
        try {
            const q = query(
                collection(db, 'fileshares'),
                where('receivers', 'array-contains', userId)
            );
            const snap = await getDocs(q);
            const unseen = [];
            snap.forEach(docSnap => {
                const data = docSnap.data();
                if (!(data.seenBy || []).includes(userId)) {
                    unseen.push({ id: docSnap.id, ...data });
                }
            });
            onIncomingRef.current(unseen);
        } catch (err) {
            console.warn('[FileShare] Fetch error:', err.message);
        }
    }, [userId]);

    useEffect(() => {
        if (!userId) return;

        // Run on mount
        fetchUnseen();

        // Re-run every time the window regains focus
        window.addEventListener('focus', fetchUnseen);
        return () => window.removeEventListener('focus', fetchUnseen);
    }, [userId, fetchUnseen]);
}

/**
 * Marks a fileshare document as seen by this user.
 * Called when the user clicks Download or dismisses the toast.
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
