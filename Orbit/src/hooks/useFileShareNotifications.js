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

    // Inject a single share directly into the UI and local DB
    const injectShare = useCallback(async (share) => {
        if (shownShares.current.has(share.id)) return false;
        
        shownShares.current.add(share.id);
        
        // Show toasts immediately
        onIncomingRef.current([share]);

        // Insert into local notifications DB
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
        return true;
    }, []);

    // Manual or Scheduled full sync
    const syncInbox = useCallback(async () => {
        if (!userId) return;
        try {
            console.log('[FileShare] Syncing for User:', userId);
            const deviceId = window.orbit ? await window.orbit.getDeviceId() : null;
            const workerUrl = 'https://slow-pig-48.orbitsoftwarelab.deno.net/api/sync-inbox';
            const url = deviceId ? `${workerUrl}?userId=${userId}&deviceId=${deviceId}` : `${workerUrl}?userId=${userId}`;
            const response = await axios.get(url);
            
            const shares = response.data.shares || [];
            let injectedCount = 0;

            for (const share of shares) {
                const injected = await injectShare(share);
                if (injected) injectedCount++;
            }

            if (injectedCount === 0 && shares.length > 0) {
                console.log('[FileShare] No new shares to display (Deduplicated)');
            }

        } catch (err) {
            console.error('[FileShare] Sync Error:', err.response?.data || err.message);
            if (err.response?.status === 500 && err.response?.data?.error) {
                alert(`Cloudflare Worker Error: ${err.response.data.error}`);
            }
        }
    }, [userId, injectShare]);

    useEffect(() => {
        if (!userId) return;

        const ipcRenderer = window.require('electron').ipcRenderer;
        
        // Let the Main process know our userId for device registration
        ipcRenderer.send('set-current-user', userId);
        
        // Start push service (request token) using Orbit's Firebase Sender ID
        // Wrapped in window check to prevent electron-push-receiver crashes on double-mount
        if (!window.__PUSH_SERVICE_STARTED) {
            window.__PUSH_SERVICE_STARTED = true;
            ipcRenderer.send('PUSH_RECEIVER:::START_NOTIFICATION_SERVICE', '558658740990');
        }

        // Strategic Sync: Sync on mount with a 5-second delay, ONLY if >24 hours
        const hydrationTimer = setTimeout(() => {
            const lastSync = localStorage.getItem('orbit_last_sync');
            const now = Date.now();
            if (!lastSync || now - parseInt(lastSync, 10) > 86400000) {
                syncInbox();
                localStorage.setItem('orbit_last_sync', now.toString());
            } else {
                console.log('[FileShare] Strategic Sync: Skipped (Last sync was recent)');
            }
        }, 5000);
        
        // Setup listener for FCM packets forwarded from Main process
        const handleFCM = async (_event, notification) => {
             const data = notification.data || notification;
             if (data.type === 'file-share') {
                 // Receiver-Side Injection: Parse fat payload immediately
                 let parsedFileNames = [];
                 let parsedDriveLinks = [];
                 
                 // FCM data limits values to strings, so parse JSON strings if provided
                 try { parsedFileNames = JSON.parse(data.fileNames); } 
                 catch(e) { parsedFileNames = data.fileNames ? [data.fileNames] : []; }
                 
                 try { parsedDriveLinks = JSON.parse(data.driveLinks); } 
                 catch(e) { parsedDriveLinks = data.driveLinks ? [data.driveLinks] : []; }
                 
                 const shareData = {
                     id: data.shareId || data.id,
                     senderId: data.senderId,
                     senderName: data.senderName,
                     fileCount: parseInt(data.fileCount || 1, 10),
                     fileNames: parsedFileNames,
                     driveLinks: parsedDriveLinks,
                     expiresAt: data.expiresAt
                 };
                 
                 console.log('[FileShare] Fat-Payload Push received, injecting directly:', shareData.id);
                 await injectShare(shareData);
             }
        };
        
        ipcRenderer.on('fcm-notification-received', handleFCM);

        return () => {
            clearTimeout(hydrationTimer);
            ipcRenderer.removeListener('fcm-notification-received', handleFCM);
        };
    }, [userId, syncInbox, injectShare]);
}
