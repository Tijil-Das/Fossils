import { SimplePool, getPublicKey, nip04, finalizeEvent } from 'nostr-tools';

const RELAYS = [
    'wss://relay.damus.io',
    'wss://relay.snort.social',
    'wss://nos.lol',
    'wss://relay.primal.net'
];

const pool = new SimplePool();

/**
 * Derives a deterministic 32-byte secret key from the Orbit userId
 */
function getDeterministicPrivateKey(userId) {
    if (!userId) throw new Error("userId is required");
    const crypto = window.require('crypto');
    
    // Security: Use vite defined env variable
    const salt = typeof __ORBIT_NOSTR_SALT__ !== 'undefined' ? __ORBIT_NOSTR_SALT__ : undefined;
    
    if (!salt || salt === 'orbit_nostr_salt_v1' || salt.includes('placeholder')) {
        alert("FATAL ERROR: ORBIT_NOSTR_SALT is missing or insecure. Application cannot launch safely.");
        throw new Error("FATAL ERROR: ORBIT_NOSTR_SALT is insecure.");
    }

    const hash = crypto.createHash('sha256').update(userId + salt).digest('hex');
    return new Uint8Array(Buffer.from(hash, 'hex'));
}

/**
 * Get the deterministic public key for any user
 */
export function getUserPublicKey(userId) {
    const sk = getDeterministicPrivateKey(userId);
    return getPublicKey(sk);
}

/**
 * Publishes an encrypted NIP-04 read receipt directly to the sender (Kind 15)
 */
export async function publishReadReceipt(senderId, shareId, originalEventId, myUserId) {
    if (!senderId || !shareId || !originalEventId || !myUserId) return false;
    try {
        const mySk = getDeterministicPrivateKey(myUserId);
        const senderPk = getUserPublicKey(senderId);

        const payload = JSON.stringify({ type: 'read-receipt', shareId });
        const encryptedContent = await nip04.encrypt(mySk, senderPk, payload);

        const event = {
            kind: 15,
            created_at: Math.floor(Date.now() / 1000),
            tags: [
                ['p', senderPk],
                ['e', originalEventId]
            ],
            content: encryptedContent,
        };

        const signedEvent = finalizeEvent(event, mySk);

        // Publish to all relays
        await Promise.allSettled(pool.publish(RELAYS, signedEvent));
        console.log('[Nostr] Receipt published for share:', shareId);
        return true;
    } catch (err) {
        console.error('[Nostr] Publish failed:', err);
        return false;
    }
}

/**
 * Publishes an encrypted NIP-04 file-share notification directly to the receiver
 */
export async function publishFileShare(receiverId, sharePayload, myUserId) {
    if (!receiverId || !sharePayload || !myUserId) return false;
    try {
        const mySk = getDeterministicPrivateKey(myUserId);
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

        // Publish to all relays and wait for them all to settle (success or fail)
        await Promise.allSettled(pool.publish(RELAYS, signedEvent));
        console.log('[Nostr] File-share published to receiver:', receiverId);
        return true;
    } catch (err) {
        console.error('[Nostr] File-share publish failed:', err);
        return false;
    }
}

/**
 * Publishes an encrypted NIP-04 force-logout signal to all devices owned by this user
 */
export async function publishForceLogout(userId, email) {
    if (!userId || !email) return false;
    try {
        const mySk = getDeterministicPrivateKey(userId);
        const myPk = getPublicKey(mySk);

        const payload = JSON.stringify({ 
            type: 'force-logout', 
            email, 
            timestamp: Date.now() 
        });
        
        const encryptedContent = await nip04.encrypt(mySk, myPk, payload);

        const event = {
            kind: 15, // Using kind 15 for encrypted app-specific signals
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', myPk]], // Sending to ourselves
            content: encryptedContent,
        };

        const signedEvent = finalizeEvent(event, mySk);

        // IMPORTANT: Prevent the local device from logging itself out!
        // Mark this specific event ID as already processed locally before publishing.
        localStorage.setItem(`orbit_processed_logout_${signedEvent.id}`, 'true');

        await Promise.allSettled(pool.publish(RELAYS, signedEvent));
        console.log('[Nostr] Force-logout signal published for:', email);
        return true;
    } catch (err) {
        console.error('[Nostr] Force-logout publish failed:', err);
        return false;
    }
}

/**
 * Opens a persistent WebSocket listener for incoming notifications (receipts & shares)
 */
export function listenForNotifications(userId, onNotification, onEose) {
    if (!userId) return () => {};

    const mySk = getDeterministicPrivateKey(userId);
    const myPk = getPublicKey(mySk);
    
    let lastSync = localStorage.getItem('orbit_last_sync_timestamp');
    let since = Math.floor(Date.now() / 1000) - 60; // fallback live
    if (lastSync && !isNaN(Date.parse(lastSync))) {
        since = Math.floor(new Date(lastSync).getTime() / 1000);
    }
    
    console.log(`[Nostr] Listening for notifications on ${myPk} (since: ${since})`);

    const sockets = [];
    const subId = "orbit-sync-" + Date.now();
    const seenEvents = new Set();
    let eoseReceivedCount = 0;

    const connectToRelay = (url) => {
        const ws = new WebSocket(url);
        
        ws.onopen = () => {
            console.log(`[Nostr] Connected to relay: ${url}`);
            // Listen for Kind 4 (Shares) and Kind 15 (Read Receipts)
            const req = ["REQ", subId, { kinds: [4, 15], '#p': [myPk], since: since }];
            ws.send(JSON.stringify(req));
        };

        ws.onmessage = async (e) => {
            try {
                const msg = JSON.parse(e.data);
                if (msg[0] === 'EVENT' && msg[1] === subId) {
                    const event = msg[2];
                    
                    // Deduplicate events arriving from multiple relays
                    if (seenEvents.has(event.id)) return;
                    seenEvents.add(event.id);
                    
                    console.log(`[Nostr] Raw event received from ${url}:`, event.id);
                    
                    const senderPk = event.pubkey;
                    const decrypted = await nip04.decrypt(mySk, senderPk, event.content);
                    const data = JSON.parse(decrypted);
                    
                    if (data.type === 'read-receipt' && data.shareId) {
                        console.log('[Nostr] Valid read-receipt received for:', data.shareId);
                        if (onNotification) onNotification({ ...data, eventId: event.id }, event.pubkey);
                    } else if (data.type === 'file-share') {
                        console.log('[Nostr] Valid file-share received for:', data.id || data.shareId);
                        if (onNotification) onNotification({ ...data, eventId: event.id }, event.pubkey);
                    } else if (data.type === 'publisher-notification') {
                        console.log('[Nostr] Valid publisher-notification received');
                        if (onNotification) onNotification({ ...data, eventId: event.id }, event.pubkey);
                    } else if (data.type === 'force-logout') {
                        // Deduplicate processed force-logout events using localStorage
                        const processedKey = `orbit_processed_logout_${event.id}`;
                        if (!localStorage.getItem(processedKey)) {
                            localStorage.setItem(processedKey, 'true');
                            console.log('[Nostr] Valid force-logout signal received.');
                            window.dispatchEvent(new CustomEvent('nostr-force-logout', { detail: data }));
                        }
                    }
                } else if (msg[0] === 'EOSE' && msg[1] === subId) {
                    console.log(`[Nostr] EOSE received from ${url}. Caught up with history.`);
                    eoseReceivedCount++;
                    if (eoseReceivedCount === 1 && onEose) {
                        // Update sync timestamp and trigger the EOSE callback once
                        localStorage.setItem('orbit_last_sync_timestamp', new Date().toISOString());
                        onEose();
                    }
                }
            } catch (err) {
                // Ignore parse/decryption failures
            }
        };

        ws.onerror = () => {
            // Ignore native ws errors
        };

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
            ws.onclose = null; // Prevent auto-reconnect
            ws.close();
        });
    };
}
