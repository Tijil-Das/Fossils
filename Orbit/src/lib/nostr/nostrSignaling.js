import { SimplePool, getPublicKey, nip04, finalizeEvent } from 'nostr-tools';
import { hexToBytes } from '@noble/hashes/utils.js';

const RELAYS = [
    'wss://relay.damus.io',
    'wss://relay.snort.social',
    'wss://nos.lol',
    'wss://relay.primal.net'
];

const pool = new SimplePool();

// ── Key helpers (all IPC — no salt in binary) ─────────────────────────────────

import { supabase } from '../../supabaseClient.js';
import { CustomAuth } from '../../utils/CustomAuth.js';

/**
 * Get the current user's Nostr keypair from main (decrypted in-scope from safeStorage).
 * @returns {Promise<{ privateKeyHex: string, publicKeyHex: string } | null>}
 */
async function _getMyKeys() {
    return window.electron.invoke('get-nostr-keys');
}

/**
 * Get the Nostr public key for any user (derived server-side by the Worker).
 * @param {string} userId
 * @returns {Promise<string>} publicKeyHex
 */
async function _getUserPubkey(userId) {
    const { data: { session } } = await CustomAuth.getSession();
    if (!session?.access_token) throw new Error('[Nostr] No active session');
    return window.electron.invoke('get-nostr-pubkey-for-user', { jwt: session.access_token, userId, deviceId: null });
}

/**
 * Get the Nostr keypair for a specific device (derived locally using the stored salt).
 * @param {string} userId
 * @param {string} deviceId
 * @returns {Promise<{ privateKeyHex: string, publicKeyHex: string }>}
 */
async function _getDeviceKeys(userId, deviceId) {
    const { data: { session } } = await CustomAuth.getSession();
    if (!session?.access_token) throw new Error('[Nostr] No active session');
    return window.electron.invoke('get-nostr-pubkey-for-user', { jwt: session.access_token, userId, deviceId });
}

/**
 * Convenience: just the public key for a target device (used when sending).
 */
async function _getDevicePubkey(userId, deviceId) {
    const keys = await _getDeviceKeys(userId, deviceId);
    return keys.publicKeyHex;
}

// ── Exports ───────────────────────────────────────────────────────────────────

/**
 * Publishes an encrypted NIP-04 read receipt directly to the sender (Kind 15).
 */
export async function publishReadReceipt(senderId, shareId, originalEventId, myUserId) {
    if (!senderId || !shareId || !originalEventId || !myUserId) return false;
    try {
        const myKeys = await _getMyKeys();
        if (!myKeys) throw new Error('Nostr keys unavailable');
        const mySk = hexToBytes(myKeys.privateKeyHex);
        const senderPk = (senderId === myUserId)
            ? myKeys.publicKeyHex
            : await _getUserPubkey(senderId);

        const payload = JSON.stringify({ type: 'read-receipt', shareId });
        const encryptedContent = await nip04.encrypt(mySk, senderPk, payload);
        const event = {
            kind: 15,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', senderPk], ['e', originalEventId]],
            content: encryptedContent,
        };
        const signedEvent = finalizeEvent(event, mySk);
        const publishes = pool.publish(RELAYS, signedEvent);
        Promise.any(publishes)
            .then(() => console.log('[Nostr] Receipt published for share:', shareId))
            .catch(err => console.warn('[Nostr] Receipt publish might have failed or timed out.'));
        return true;
    } catch (err) {
        console.error('[Nostr] Publish receipt failed:', err);
        return false;
    }
}

/**
 * Publishes an encrypted NIP-04 file-share notification to the receiver.
 */
export async function publishFileShare(receiverId, sharePayload, myUserId) {
    if (!receiverId || !sharePayload || !myUserId) return false;
    try {
        const myKeys = await _getMyKeys();
        if (!myKeys) throw new Error('Nostr keys unavailable');
        const mySk = hexToBytes(myKeys.privateKeyHex);
        
        // Skip Worker request entirely if sending to oneself (Cross-Device Share)
        console.log('[Nostr] Share test - receiverId:', receiverId, 'myUserId:', myUserId, 'Match:', receiverId === myUserId);
        const receiverPk = (receiverId === myUserId) 
            ? myKeys.publicKeyHex 
            : await _getUserPubkey(receiverId);

        const payload = JSON.stringify({ type: 'file-share', ...sharePayload });
        const encryptedContent = await nip04.encrypt(mySk, receiverPk, payload);
        const event = {
            kind: 4,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', receiverPk]],
            content: encryptedContent,
        };
        const signedEvent = finalizeEvent(event, mySk);
        const publishes = pool.publish(RELAYS, signedEvent);
        Promise.any(publishes)
            .then(() => console.log('[Nostr] File-share published to receiver:', receiverId))
            .catch(err => console.warn('[Nostr] File-share publish might have failed or timed out.'));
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
        const myKeys = await _getMyKeys();
        if (!myKeys) throw new Error('Nostr keys unavailable');
        const mySk = hexToBytes(myKeys.privateKeyHex);
        
        // Fetch BOTH keys: User key for crypto math, Device key for relay routing
        const targetUserPk = (targetUserId === senderUserId) 
            ? myKeys.publicKeyHex 
            : await _getUserPubkey(targetUserId);
        const targetDevicePk = await _getDevicePubkey(targetUserId, targetDeviceId);

        // ENCRYPT against the USER's public key (because the receiver only has the user's private key to decrypt!)
        console.log(`[DIAGNOSTICS] Sender side -> Encrypting for targetUserId: ${targetUserId}`);
        console.log(`[DIAGNOSTICS] Sender side -> mySk length: ${mySk.length}, targetUserPk: ${targetUserPk}`);
        const encryptedContent = await nip04.encrypt(mySk, targetUserPk, JSON.stringify(payload));
        const event = {
            kind: 4,
            created_at: Math.floor(Date.now() / 1000),
            // Tag BOTH keys: User key for NIP-04 standard, Device key for targeted listening
            tags: [['p', targetUserPk], ['p', targetDevicePk]],
            content: encryptedContent,
        };
        console.log(`[DIAGNOSTICS] Sender side -> Event created. pubkey will be derived from mySk. targetUserPk: ${targetUserPk}, targetDevicePk: ${targetDevicePk}`);
        const signedEvent = finalizeEvent(event, mySk);
        const publishes = pool.publish(RELAYS, signedEvent);
        Promise.any(publishes)
            .then(() => console.log(`[Nostr] Publisher notification sent to device: ${targetDeviceId.slice(0, 8)}`))
            .catch(err => console.warn(`[Nostr] Publisher notification publish might have failed or timed out.`));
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
        const myKeys = await _getMyKeys();
        if (!myKeys) throw new Error('Nostr keys unavailable');
        const mySk = hexToBytes(myKeys.privateKeyHex);

        // Derive the target device's specific public key (only that device can decrypt)
        const targetDevicePk = await _getDevicePubkey(userId, targetDeviceId);

        const payload = JSON.stringify({ type: 'force-logout', email, timestamp: Date.now() });
        
        // Encrypt to the TARGET DEVICE'S specific public key.
        // The receiver will use its own device SK to decrypt.
        const encryptedContent = await nip04.encrypt(mySk, targetDevicePk, payload);
        const event = {
            kind: 4,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', targetDevicePk]],
            content: encryptedContent,
        };
        const signedEvent = finalizeEvent(event, mySk);
        const publishes = pool.publish(RELAYS, signedEvent);
        Promise.any(publishes)
            .then(() => console.log('[Nostr] Force-logout published to device:', targetDeviceId))
            .catch(err => console.warn('[Nostr] Force-logout publish might have failed or timed out.'));
        return true;
    } catch (err) {
        console.error('[Nostr] Force-logout publish failed:', err);
        return false;
    }
}

/**
 * Opens a persistent WebSocket listener for the current user.
 * Subscribes to BOTH the user-level key and device-level key.
 * All key material comes from main process — no salt in the binary.
 */
export function listenForNotifications(userId, deviceId, onNotification, onEose) {
    if (!userId) return () => {};

    const seenEvents  = new Set();
    const sockets     = [];
    const subId       = 'orbit-sync-' + Date.now();
    let eoseCount     = 0;
    let cleanedUp     = false;

    let lastSync = localStorage.getItem('orbit_last_sync_timestamp');
    let since = Math.floor(Date.now() / 1000);
    if (lastSync && !isNaN(Date.parse(lastSync))) {
        since = Math.floor(new Date(lastSync).getTime() / 1000);
    }

    // Fetch user keys + this device's keypair before opening sockets
    Promise.all([
        _getMyKeys(),
        deviceId ? _getDeviceKeys(userId, deviceId).catch(() => null) : Promise.resolve(null),
    ]).then(([myKeys, myDeviceKeys]) => {
        if (cleanedUp || !myKeys) return;

        const mySkBytes    = hexToBytes(myKeys.privateKeyHex);
        const myPk         = myKeys.publicKeyHex;
        const myDevicePk   = myDeviceKeys?.publicKeyHex ?? null;
        const myDeviceSkBytes = myDeviceKeys?.privateKeyHex ? hexToBytes(myDeviceKeys.privateKeyHex) : null;

        const pFilter = myDevicePk ? [myPk, myDevicePk] : [myPk];

        console.log(`[Nostr] Listening on user:${myPk.slice(0, 8)} device:${myDevicePk?.slice(0, 8) ?? 'none'} (since: ${since})`);

        const connectToRelay = (url) => {
            const ws = new WebSocket(url);

            ws.onopen = () => {
                console.log(`[Nostr] Connected to relay: ${url}`);
                ws.send(JSON.stringify(['REQ', subId, { kinds: [4, 15], '#p': pFilter, since }]));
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
                        const pTags             = event.tags.filter(t => t[0] === 'p').map(t => t[1]);
                        const isDeviceTargeted  = myDevicePk && pTags.includes(myDevicePk);
                        // Device-targeted events (e.g. force-logout) are encrypted to the device key
                        // All other events are encrypted to the user key
                        const decryptSk = isDeviceTargeted && myDeviceSkBytes ? myDeviceSkBytes : mySkBytes;

                        const senderPk  = event.pubkey;
                        console.log(`[DIAGNOSTICS] Receiver side -> Decrypting event from senderPk: ${senderPk}`);
                        console.log(`[DIAGNOSTICS] Receiver side -> mySk length: ${decryptSk.length}, myPk: ${myPk}`);
                        console.log(`[DIAGNOSTICS] Receiver side -> Target tags on event:`, pTags);
                        const decrypted = await nip04.decrypt(decryptSk, senderPk, event.content);
                        console.log('[Nostr] Decrypted payload successfully! Raw string:', decrypted);
                        
                        const data      = JSON.parse(decrypted);
                        console.log('[Nostr] Parsed JSON type:', data.type);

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
                            console.log('[Nostr] Force-logout received — this device is being kicked.');
                            window.dispatchEvent(new CustomEvent('nostr-force-logout', { detail: data }));
                        }
                    } else if (msg[0] === 'EOSE' && msg[1] === subId) {
                        console.log(`[Nostr] EOSE from ${url}`);
                        eoseCount++;
                        if (eoseCount === 1 && onEose) {
                            localStorage.setItem('orbit_last_sync_timestamp', new Date().toISOString());
                            onEose();
                        }
                    }
                } catch (err) {
                    console.error('[Nostr] Parse/decrypt failed for event:', e.data ? JSON.parse(e.data)[2]?.id : 'unknown', err);
                }
            };

            ws.onerror = () => {};
            ws.onclose = () => {
                console.log(`[Nostr] Disconnected from ${url}. Reconnecting in 5s...`);
                if (!cleanedUp) setTimeout(() => connectToRelay(url), 5000);
            };

            sockets.push(ws);
            return ws;
        };

        RELAYS.forEach(connectToRelay);
    }).catch(err => {
        console.error('[Nostr] Failed to fetch keys for listener:', err);
    });

    return () => {
        cleanedUp = true;
        sockets.forEach(ws => { ws.onclose = null; ws.close(); });
    };
}
