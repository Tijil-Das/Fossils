import { useEffect, useRef, useCallback } from 'react';
import { db } from '../../firebase.js';
import {
    collection, query, where, getDocs,
    doc, updateDoc, deleteDoc, arrayUnion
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
 * - Immediately marks each fetched share as seen (without waiting for user action).
 * - After marking, if all receivers are in seenBy → deletes the Firestore document.
 *
 * No FCM / service worker required — window focus is the delivery trigger.
 *
 * @param {object|null} authProfile  - The logged-in user's profiles row
 * @param {function}    onIncoming   - Called with array of unseen fileshare docs
 */
export function useFileShareNotifications(authProfile, onIncoming) {
    const userId = authProfile?.id ?? null;
    const onIncomingRef = useRef(onIncoming);
    onIncomingRef.current = onIncoming;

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

            if (unseen.length === 0) return;

            // Show toasts immediately
            onIncomingRef.current(unseen);

            // Mark as seen for each, then clean up fully-seen docs
            for (const share of unseen) {
                try {
                    // 1. Insert into local notifications DB
                    if (window.notifications) {
                        const insertedRes = await window.notifications.insert({
                            id: share.id,
                            senderId: share.senderId,
                            senderName: share.senderName,
                            fileCount: share.fileCount,
                            fileNames: share.fileNames || (share.fileName ? [share.fileName] : []),
                            driveLinks: share.driveLinks || (share.driveLink ? [share.driveLink] : []),
                            expiresAt: share.expiresAt
                        });
                        if (insertedRes?.inserted) {
                            window.dispatchEvent(new Event('notifications-updated'));
                        }
                    }

                    const docRef = doc(db, 'fileshares', share.id);

                    // Update Firestore
                    await updateDoc(docRef, { seenBy: arrayUnion(userId) });

                    // Determine coverage using in-memory data (saves one read)
                    const updatedSeenBy = [...(share.seenBy || []), userId];
                    const receivers     = share.receivers || [];
                    const allSeen       = receivers.every(r => updatedSeenBy.includes(r));
                    if (allSeen) {
                        await deleteDoc(docRef);
                        console.log('[FileShare] All receivers seen — deleted Firestore doc:', share.id);
                    }
                } catch (err) {
                    console.warn('[FileShare] markShareSeen error for', share.id, err.message);
                }
            }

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
 * Exported for external callers (e.g., Download button).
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
