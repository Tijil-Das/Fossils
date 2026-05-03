import { SimplePool, getPublicKey, nip04, finalizeEvent } from 'nostr-tools';

const RELAYS = [
    'wss://relay.damus.io',
    'wss://relay.snort.social',
    'wss://nos.lol',
    'wss://relay.primal.net'
];

const pool = new SimplePool();

function getSalt() {
    const salt = typeof __ORBIT_NOSTR_SALT__ !== 'undefined' ? __ORBIT_NOSTR_SALT__ : undefined;
    if (!salt || salt === 'orbit_nostr_salt_v1' || salt.includes('placeholder')) {
        alert("FATAL ERROR: ORBIT_NOSTR_SALT is missing or insecure. Application cannot launch safely.");
        throw new Error("FATAL ERROR: ORBIT_NOSTR_SALT is insecure.");
    }
    return salt;
}

/**
 * User-level key: used for file-share, read-receipts, publisher-notifications.
 * Derived from userId alone — same key on all devices for the same user.
 */
function getUserPrivateKey(userId) {
    if (!userId) throw new Error("userId is required");
    const crypto = window.require('crypto');
    const hash = crypto.createHash('sha256').update(userId + getSalt()).digest('hex');
    return new Uint8Array(Buffer.from(hash, 'hex'));
}

/**
 * Device-level key: used for targeted force-logout signals.
 * Derived from userId + deviceId — unique per device, so only that device can decrypt.
 */
function getDevicePrivateKey(userId, deviceId) {
    if (!userId || !deviceId) throw new Error("userId and deviceId are required");
    const crypto = window.require('crypto');
    const hash = crypto.createHash('sha256').update(userId + ':device:' + deviceId + getSalt()).digest('hex');
    return new Uint8Array(Buffer.from(hash, 'hex'));
}

export function getUserPublicKey(userId) {
    return getPublicKey(getUserPrivateKey(userId));
}

export function getDevicePublicKey(userId, deviceId) {
    return getPublicKey(getDevicePrivateKey(userId, deviceId));
}

/**
 * Publishes an encrypted NIP-04 read receipt directly to the sender (Kind 15)
 */
export async function publishReadReceipt(senderId, shareId, originalEventId, myUserId) {
    if (!senderId || !shareId || !originalEventId || !myUserId) return false;
    try {
        const mySk = getUserPrivateKey(myUserId);
        const senderPk = getUserPublicKey(senderId);
        const payload = JSON.stringify({ type: 'read-receipt', shareId });
        const encryptedContent = await nip04.encrypt(mySk, senderPk, payload);
        const event = {
            kind: 15,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', senderPk], ['e', originalEventId]],
            content: encryptedContent,
        };
        const signedEvent = finalizeEvent(event, mySk);
        await Promise.allSettled(pool.publish(RELAYS, signedEvent));
        console.log('[Nostr] Receipt published for share:', shareId);
        return true;
    } catch (err) {
        console.error('[Nostr] Publish failed:', err);
        return false;
    }
}

/**
 * Publishes an encrypted NIP-04 file-share notification to the receiver
 */
export async function publishFileShare(receiverId, sharePayload, myUserId) {
    if (!receiverId || !sharePayload || !myUserId) return false;
    try {
        const mySk = getUserPrivateKey(myUserId);
        const receiverPk = getUserPublicKey(receiverId);
        const payload = JSON.stringify({ type: 'file-share', ...sharePayload });
        const encryptedContent = await nip04.encrypt(mySk, receiverPk, payload);
        const event = {
            kind: 4,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', receiverPk]],
            content: encryptedContent,
        };
        const signedEvent = finalizeEvent(event, mySk);
        await Promise.allSettled(pool.publish(RELAYS, signedEvent));
        console.log('[Nostr] File-share published to receiver:', receiverId);
        return true;
    } catch (err) {
        console.error('[Nostr] File-share publish failed:', err);
        return false;
    }
}

/**
 * Publishes a publisher-notification encrypted to a specific follower DEVICE.
 * targetUserId + targetDeviceId uniquely identify the device's Nostr key.
 * Only that exact device can decrypt and receive this notification.
 */
export async function publishDeviceNotification(targetUserId, targetDeviceId, payload, senderUserId) {
    if (!targetUserId || !targetDeviceId || !payload || !senderUserId) return false;
    try {
        const mySk = getUserPrivateKey(senderUserId);
        const targetDevicePk = getDevicePublicKey(targetUserId, targetDeviceId);

        const encryptedContent = await nip04.encrypt(mySk, targetDevicePk, JSON.stringify(payload));

        const event = {
            kind: 4,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', targetDevicePk]],
            content: encryptedContent,
        };

        const signedEvent = finalizeEvent(event, mySk);
        await Promise.allSettled(pool.publish(RELAYS, signedEvent));
        console.log(`[Nostr] Publisher notification sent to device: ${targetDeviceId.slice(0, 8)}`);
        return true;
    } catch (err) {
        console.error('[Nostr] publishDeviceNotification failed:', err);
        return false;
    }
}

/**
 * Publishes an encrypted force-logout signal ONLY to the specific old device.
 * targetDeviceId comes from the Turso conflict check — it's the exact device to kick.
 * Only that device can decrypt this (its key is derived from userId + its own deviceId).
 */
export async function publishForceLogout(userId, email, targetDeviceId) {
    if (!userId || !email || !targetDeviceId) return false;
    try {
        // Sign with the user-level key (sender identity)
        const mySk = getUserPrivateKey(userId);
        // Encrypt to the TARGET DEVICE'S specific public key
        const targetDevicePk = getDevicePublicKey(userId, targetDeviceId);

        const payload = JSON.stringify({ type: 'force-logout', email, timestamp: Date.now() });
        const encryptedContent = await nip04.encrypt(mySk, targetDevicePk, payload);

        const event = {
            kind: 15,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', targetDevicePk]], // tagged to old device's specific key only
            content: encryptedContent,
        };

        const signedEvent = finalizeEvent(event, mySk);
        await Promise.allSettled(pool.publish(RELAYS, signedEvent));
        console.log('[Nostr] Force-logout published to device:', targetDeviceId);
        return true;
    } catch (err) {
        console.error('[Nostr] Force-logout publish failed:', err);
        return false;
    }
}

/**
 * Opens a persistent WebSocket listener.
 * Subscribes to BOTH the user-level key (file-share etc.) and the device-level key (force-logout).
 * deviceId is the local machine's hardware ID from Turso.
 */
export function listenForNotifications(userId, deviceId, onNotification, onEose) {
    if (!userId) return () => {};

    const mySk = getUserPrivateKey(userId);
    const myPk = getPublicKey(mySk);

    // Derive device-specific key so we can receive targeted force-logout signals
    let myDeviceSk = null;
    let myDevicePk = null;
    if (deviceId) {
        try {
            myDeviceSk = getDevicePrivateKey(userId, deviceId);
            myDevicePk = getPublicKey(myDeviceSk);
        } catch (err) {
            console.warn('[Nostr] Could not derive device key:', err);
        }
    }

    // Subscribe to both user PK and device PK
    const pFilter = myDevicePk ? [myPk, myDevicePk] : [myPk];

    let lastSync = localStorage.getItem('orbit_last_sync_timestamp');
    let since = Math.floor(Date.now() / 1000);
    if (lastSync && !isNaN(Date.parse(lastSync))) {
        since = Math.floor(new Date(lastSync).getTime() / 1000);
    }

    console.log(`[Nostr] Listening on user:${myPk.slice(0,8)} device:${myDevicePk?.slice(0,8) ?? 'none'} (since: ${since})`);

    const sockets = [];
    const subId = "orbit-sync-" + Date.now();
    const seenEvents = new Set();
    let eoseReceivedCount = 0;

    const connectToRelay = (url) => {
        const ws = new WebSocket(url);

        ws.onopen = () => {
            console.log(`[Nostr] Connected to relay: ${url}`);
            const req = ["REQ", subId, { kinds: [4, 15], '#p': pFilter, since }];
            ws.send(JSON.stringify(req));
        };

        ws.onmessage = async (e) => {
            try {
                const msg = JSON.parse(e.data);
                if (msg[0] === 'EVENT' && msg[1] === subId) {
                    const event = msg[2];
                    if (seenEvents.has(event.id)) return;
                    seenEvents.add(event.id);

                    console.log(`[Nostr] Event received from ${url}:`, event.id);

                    // Determine which key to decrypt with based on the 'p' tag
                    const pTags = event.tags.filter(t => t[0] === 'p').map(t => t[1]);
                    const isDeviceTargeted = myDevicePk && pTags.includes(myDevicePk);
                    const decryptSk = isDeviceTargeted ? myDeviceSk : mySk;

                    const senderPk = event.pubkey;
                    const decrypted = await nip04.decrypt(decryptSk, senderPk, event.content);
                    const data = JSON.parse(decrypted);

                    if (data.type === 'read-receipt' && data.shareId) {
                        console.log('[Nostr] Read-receipt received for:', data.shareId);
                        if (onNotification) onNotification({ ...data, eventId: event.id }, senderPk);
                    } else if (data.type === 'file-share') {
                        console.log('[Nostr] File-share received for:', data.id || data.shareId);
                        if (onNotification) onNotification({ ...data, eventId: event.id }, senderPk);
                    } else if (data.type === 'publisher-notification') {
                        console.log('[Nostr] Publisher-notification received');
                        if (onNotification) onNotification({ ...data, eventId: event.id }, senderPk);
                    } else if (data.type === 'force-logout') {
                        // This event is device-targeted — only THIS device could decrypt it
                        console.log('[Nostr] Force-logout received — this device is being kicked.');
                        window.dispatchEvent(new CustomEvent('nostr-force-logout', { detail: data }));
                    }
                } else if (msg[0] === 'EOSE' && msg[1] === subId) {
                    console.log(`[Nostr] EOSE from ${url}`);
                    eoseReceivedCount++;
                    if (eoseReceivedCount === 1 && onEose) {
                        localStorage.setItem('orbit_last_sync_timestamp', new Date().toISOString());
                        onEose();
                    }
                }
            } catch (err) {
                // Ignore parse/decryption failures (e.g. wrong key for old events)
            }
        };

        ws.onerror = () => {};

        ws.onclose = () => {
            console.log(`[Nostr] Disconnected from ${url}. Reconnecting in 5s...`);
            setTimeout(() => connectToRelay(url), 5000);
        };

        sockets.push(ws);
        return ws;
    };

    RELAYS.forEach(connectToRelay);

    return () => {
        sockets.forEach(ws => {
            ws.onclose = null;
            ws.close();
        });
    };
}
