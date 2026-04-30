import { useEffect, useRef, useCallback } from 'react';
import axios from 'axios';

/**
 * useFileShareNotifications
 *
 * - Syncs inbox from Cloudflare Worker on mount (with 5s hydration delay) and window.focus
 * - Prevents double-toasts by tracking shown share_ids locally
 */
export function useFileShareNotifications(authProfile, onIncoming) {
    const userId = authProfile?.id ?? null;
    const onIncomingRef = useRef(onIncoming);
    onIncomingRef.current = onIncoming;
    
    // Double-Toast Protection
    const shownShares = useRef(new Set());

    const syncInbox = useCallback(async () => {
        if (!userId) return;
        try {
            console.log('[FileShare] Syncing for User:', userId);
            const workerUrl = 'https://orbit-private-sharing-processor.mttd01081992.workers.dev/api/sync-inbox';
            const response = await axios.get(`${workerUrl}?userId=${userId}`);
            
            const shares = response.data.shares || [];
            const unseen = [];

            shares.forEach(share => {
                // If we haven't shown it in this session, queue it
                if (!shownShares.current.has(share.id)) {
                    shownShares.current.add(share.id);
                    unseen.push(share);
                }
            });

            if (unseen.length === 0) {
                if (shares.length > 0) {
                    console.log('[FileShare] No new shares to display (Deduplicated)');
                }
                return;
            }

            // Show toasts immediately
            onIncomingRef.current(unseen);

            // Insert into local notifications DB
            if (window.notifications) {
                for (const share of unseen) {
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
            }

        } catch (err) {
            console.error('[FileShare] Sync Error:', err.response?.data || err.message);
            if (err.response?.status === 500 && err.response?.data?.error) {
                alert(`Cloudflare Worker Error: ${err.response.data.error}`);
            }
        }
    }, [userId]);

    useEffect(() => {
        if (!userId) return;

        const ipcRenderer = window.require('electron').ipcRenderer;
        
        // Let the Main process know our userId for device registration
        ipcRenderer.send('set-current-user', userId);
        
        // Start push service (request token) using Orbit's Firebase Sender ID
        ipcRenderer.send('PUSH_RECEIVER:::START_NOTIFICATION_SERVICE', '558658740990');

        // Hydration Safety: Sync on mount with a 5-second delay to ensure
        // the auth profile and network are fully stable.
        const hydrationTimer = setTimeout(() => {
            syncInbox();
        }, 5000);

        // Re-run every time the window regains focus
        window.addEventListener('focus', syncInbox);
        
        // Setup listener for FCM packets forwarded from Main process
        const handleFCM = (_event, notification) => {
             const data = notification.data || notification;
             if (data.type === 'file-share') {
                 // Trigger sync immediately upon receiving an FCM ping
                 syncInbox();
             }
        };
        
        ipcRenderer.on('fcm-notification-received', handleFCM);

        return () => {
            clearTimeout(hydrationTimer);
            window.removeEventListener('focus', syncInbox);
            ipcRenderer.removeListener('fcm-notification-received', handleFCM);
        };
    }, [userId, syncInbox]);
}
