import { useEffect } from 'react';
import { listenForNotifications, publishFileShare, publishReadReceipt, publishDeviceNotification } from '../lib/nostr/nostrSignaling';

export function useNostrSignals(authProfile) {
    const userId = authProfile?.id ?? null;

    useEffect(() => {
        if (!userId) return;

        const ipcRenderer = window.require('electron').ipcRenderer;
        let isSyncing = true;
        let unsubscribe = () => {};
        const processedEvents = new Set();
        let deviceId = null;
        let cleanedUp = false;

        const connect = () => {
            unsubscribe();
            isSyncing = true;
            window.dispatchEvent(new CustomEvent('nostr-sync-status', { detail: true }));

            // Pass deviceId so the listener can subscribe to the device-specific key
            // for targeted force-logout signals
            unsubscribe = listenForNotifications(userId, deviceId, async (data, senderPk) => {
                // Redundancy check
                if (data.eventId && processedEvents.has(data.eventId)) return;
                if (data.eventId) processedEvents.add(data.eventId);

                if (data.type === 'publisher-notification') {
                    if (Notification.permission === 'granted') {
                        new Notification("Orbit Update", {
                            body: data.message || "A publisher you follow uploaded something new."
                        });
                    } else if (Notification.permission !== 'denied') {
                        Notification.requestPermission().then(perm => {
                            if (perm === 'granted') {
                                new Notification("Orbit Update", {
                                    body: data.message || "A publisher you follow uploaded something new."
                                });
                            }
                        });
                    }
                    window.dispatchEvent(new CustomEvent('nostr-publisher-notification', { detail: data }));
                    return;
                }

                if (data.type === 'file-share') {
                    window.dispatchEvent(new CustomEvent('nostr-file-share', { detail: data }));
                    if (data.senderId && (data.id || data.shareId) && data.eventId) {
                        await publishReadReceipt(data.senderId, data.id || data.shareId, data.eventId, userId);
                    }
                    return;
                }

                // Read-receipts (Kind 15)
                const shareId = data.shareId;
                window.dispatchEvent(new CustomEvent('nostr-read-receipt', {
                    detail: { shareId, readerPk: senderPk }
                }));
            }, () => {
                isSyncing = false;
                window.dispatchEvent(new CustomEvent('nostr-sync-status', { detail: false }));
            });
        };

        // Fetch own device ID first, then connect
        // deviceId is needed to subscribe to the device-specific Nostr key
        window.electron.invoke('get-device-id').then((id) => {
            if (cleanedUp) return;
            deviceId = id;
            connect();
        }).catch(() => {
            // Fallback: connect without device key (force-logout won't work but rest will)
            if (!cleanedUp) connect();
        });

        const handleReconnect = () => connect();
        window.addEventListener('online', handleReconnect);
        window.addEventListener('nostr-reconnect', handleReconnect);

        const heartbeat = setInterval(handleReconnect, 60 * 60 * 1000);

        const handleSendShare = async (event, { receiverIds, sharePayload }) => {
            console.log('[Nostr] P2P Sending file-share to receivers:', receiverIds);
            
            let allDevicesMap = {};
            try {
                allDevicesMap = await ipcRenderer.invoke('get-devices-for-users', receiverIds);
            } catch (e) {
                console.error('[Nostr] Failed to batch-fetch devices:', e);
            }

            for (const receiverId of receiverIds) {
                try {
                    const deviceIds = allDevicesMap[receiverId] || [];
                    if (deviceIds.length === 0) {
                        console.warn('[Nostr] No devices found for user:', receiverId);
                        // Fallback to user-level share if no devices found
                        await publishFileShare(receiverId, sharePayload, userId);
                        continue;
                    }
                    console.log(`[Nostr] Found ${deviceIds.length} devices for receiver ${receiverId}. Sending to all.`);
                    const fullPayload = { type: 'file-share', ...sharePayload };
                    for (const targetDeviceId of deviceIds) {
                        await publishDeviceNotification(receiverId, targetDeviceId, fullPayload, userId);
                    }
                } catch (e) {
                    console.error('[Nostr] Failed to publish share for receiver:', receiverId, e);
                }
            }
        };
        ipcRenderer.on('send-nostr-share', handleSendShare);

        // Publisher notification: each receiver has {userId, deviceId} — encrypt to device-specific key
        const handleSendPublisherNotification = async (event, { receivers, sharePayload }) => {
            console.log('[Nostr] Sending publisher notification to', receivers.length, 'devices');
            for (const receiver of receivers) {
                await publishDeviceNotification(receiver.userId, receiver.deviceId, sharePayload, userId);
            }
        };
        ipcRenderer.on('send-publisher-notification', handleSendPublisherNotification);

        return () => {
            cleanedUp = true;
            unsubscribe();
            window.removeEventListener('online', handleReconnect);
            window.removeEventListener('nostr-reconnect', handleReconnect);
            clearInterval(heartbeat);
            ipcRenderer.removeListener('send-nostr-share', handleSendShare);
            ipcRenderer.removeListener('send-publisher-notification', handleSendPublisherNotification);
        };
    }, [userId]);
}
