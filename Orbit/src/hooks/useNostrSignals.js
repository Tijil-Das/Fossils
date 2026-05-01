import { useEffect } from 'react';
import { listenForReceipts } from '../lib/nostr/nostrSignaling';

export function useNostrSignals(authProfile) {
    const userId = authProfile?.id ?? null;

    useEffect(() => {
        if (!userId) return;

        const ipcRenderer = window.require('electron').ipcRenderer;
        let buffer = [];
        let isSyncing = true;
        let unsubscribe = () => {};

        const connect = () => {
            // Clean up old connection if any
            unsubscribe();
            
            // UI State: Dispatch syncing status
            isSyncing = true;
            window.dispatchEvent(new CustomEvent('nostr-sync-status', { detail: true }));
            
            // Start listening to Nostr relays for read receipts targeted at our deterministic PK
            unsubscribe = listenForReceipts(userId, async (shareId, senderPk) => {
                // Buffer if syncing historical data, else write immediately
                if (isSyncing) {
                    buffer.push({ shareId, readerPk: senderPk });
                } else {
                    try {
                        await ipcRenderer.invoke('save-read-receipt', { shareId, readerPk: senderPk });
                        window.dispatchEvent(new Event('receipts-updated'));
                    } catch (err) {
                        console.error('[Nostr] Failed to save receipt to SQLite:', err);
                    }
                }
            }, async () => {
                // eose: End of Stored Events
                isSyncing = false;
                if (buffer.length > 0) {
                    try {
                        await ipcRenderer.invoke('save-read-receipt', buffer);
                        window.dispatchEvent(new Event('receipts-updated'));
                    } catch (err) {
                        console.error('[Nostr] Failed to save bulk receipts to SQLite:', err);
                    }
                    buffer = []; // clear
                }
                window.dispatchEvent(new CustomEvent('nostr-sync-status', { detail: false }));
            });
        };

        // Initial connect
        connect();

        // Connection Resilience: Reconnect when network comes back online
        window.addEventListener('online', connect);

        // Connection Resilience: Reconnect every hour just to be safe during long sleep sessions
        const heartbeat = setInterval(() => {
            connect();
        }, 60 * 60 * 1000);

        return () => {
            unsubscribe();
            window.removeEventListener('online', connect);
            clearInterval(heartbeat);
        };
    }, [userId]);
}
