import { useEffect, useRef, useCallback } from 'react';

/**
 * useFileShareNotifications
 *
 * - Handles incoming Nostr File Share P2P notifications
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

    const triggerHistoryPull = useCallback(() => {
        // Debounce to prevent rapid focus events
        const lastSync = localStorage.getItem('orbit_sync_cooldown') || 0;
        const now = Date.now();
        if (now - parseInt(lastSync, 10) < 60000) return;
        localStorage.setItem('orbit_sync_cooldown', now.toString());
        
        window.dispatchEvent(new Event('nostr-reconnect'));
    }, []);

    useEffect(() => {
        if (!userId) return;

        const ipcRenderer = window.require('electron').ipcRenderer;
        
        // Let the Main process know our userId
        ipcRenderer.send('set-current-user', userId);
        
        // Trigger Nostr History Pull on focus
        window.addEventListener('focus', triggerHistoryPull);

        // Initial sync on mount is handled by useNostrSignals inherently,
        // but we can ensure it's triggered just in case.
        const hydrationTimer = setTimeout(() => {
            triggerHistoryPull();
        }, 2000);
        
        // Handler for generic fat-payload notifications (from Nostr or FCM)
        const handleNotificationPayload = async (data) => {
             console.log('[FileShare Debug] processing payload:', data);
             
             if (data.type === 'file-share') {
                 console.log('[FileShare Debug] Valid file-share packet detected!');
                 let parsedFileNames = [];
                 let parsedDriveLinks = [];
                 
                 try { parsedFileNames = typeof data.fileNames === 'string' ? JSON.parse(data.fileNames) : data.fileNames; } 
                 catch(e) { parsedFileNames = data.fileNames ? [data.fileNames] : []; }
                 
                 try { parsedDriveLinks = typeof data.driveLinks === 'string' ? JSON.parse(data.driveLinks) : data.driveLinks; } 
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
        
        // 1. Listen for P2P Nostr live events
        const handleNostrEvent = (e) => handleNotificationPayload(e.detail);
        window.addEventListener('nostr-file-share', handleNostrEvent);

        return () => {
            clearTimeout(hydrationTimer);
            window.removeEventListener('nostr-file-share', handleNostrEvent);
            window.removeEventListener('focus', triggerHistoryPull);
        };
    }, [userId, triggerHistoryPull, injectShare]);
}
