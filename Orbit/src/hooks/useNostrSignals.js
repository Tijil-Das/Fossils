import { useEffect } from 'react';
import { listenForNotifications, publishFileShare, publishReadReceipt } from '../lib/nostr/nostrSignaling';

export function useNostrSignals(authProfile) {
    const userId = authProfile?.id ?? null;

    useEffect(() => {
        if (!userId) return;

        const ipcRenderer = window.require('electron').ipcRenderer;
        let isSyncing = true;
        let unsubscribe = () => {};

        const connect = () => {
            // Clean up old connection if any
            unsubscribe();
            
            // UI State: Dispatch syncing status
            isSyncing = true;
            window.dispatchEvent(new CustomEvent('nostr-sync-status', { detail: true }));
            
            // Start listening to Nostr relays for read receipts targeted at our deterministic PK
            unsubscribe = listenForNotifications(userId, async (data, senderPk) => {
                if (data.type === 'file-share') {
                    // Forward file-share directly to the notification hook via a CustomEvent
                    window.dispatchEvent(new CustomEvent('nostr-file-share', { detail: data }));
                    
                    // Send NIP-04 ACK back to sender immediately (Kind 15 with e-tag)
                    if (data.senderId && (data.id || data.shareId) && data.eventId) {
                        await publishReadReceipt(data.senderId, data.id || data.shareId, data.eventId, userId);
                    }
                    return;
                }

                // Otherwise, handle read-receipts (Kind 15)
                const shareId = data.shareId;
                
                // Dispatch directly to UI instead of saving to SQLite
                window.dispatchEvent(new CustomEvent('nostr-read-receipt', { 
                    detail: { shareId, readerPk: senderPk } 
                }));
            }, () => {
                // eose: End of Stored Events
                isSyncing = false;
                window.dispatchEvent(new CustomEvent('nostr-sync-status', { detail: false }));
            });
        };

        // Initial connect
        connect();

        const handleReconnect = () => connect();
        window.addEventListener('online', handleReconnect);
        window.addEventListener('nostr-reconnect', handleReconnect);

        // Connection Resilience: Reconnect every hour just to be safe during long sleep sessions
        const heartbeat = setInterval(handleReconnect, 60 * 60 * 1000);

        const handleSendShare = async (event, { receiverIds, sharePayload }) => {
            console.log('[Nostr] P2P Sending file-share to receivers:', receiverIds);
            for (const receiverId of receiverIds) {
                await publishFileShare(receiverId, sharePayload, userId);
            }
        };
        ipcRenderer.on('send-nostr-share', handleSendShare);

        return () => {
            unsubscribe();
            window.removeEventListener('online', handleReconnect);
            window.removeEventListener('nostr-reconnect', handleReconnect);
            clearInterval(heartbeat);
            ipcRenderer.removeListener('send-nostr-share', handleSendShare);
        };
    }, [userId]);
}
