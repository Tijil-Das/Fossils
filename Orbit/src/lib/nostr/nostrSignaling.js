import { SimplePool, getPublicKey, nip04, finalizeEvent } from 'nostr-tools';

const RELAYS = [
    'wss://relay.damus.io',
    'wss://relay.snort.social',
    'wss://nos.lol'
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
 * Publishes an encrypted NIP-04 read receipt directly to the sender
 */
export async function publishReadReceipt(senderId, shareId, myUserId) {
    if (!senderId || !shareId || !myUserId) return false;
    try {
        const mySk = getDeterministicPrivateKey(myUserId);
        const senderPk = getUserPublicKey(senderId);

        const payload = JSON.stringify({ type: 'read-receipt', shareId });
        const encryptedContent = await nip04.encrypt(mySk, senderPk, payload);

        const event = {
            kind: 4,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', senderPk]],
            content: encryptedContent,
        };

        const signedEvent = finalizeEvent(event, mySk);

        // Publish to all relays
        await Promise.any(pool.publish(RELAYS, signedEvent));
        console.log('[Nostr] Receipt published for share:', shareId);
        return true;
    } catch (err) {
        console.error('[Nostr] Publish failed:', err);
        return false;
    }
}

/**
 * Opens a persistent WebSocket listener for incoming receipts
 */
export function listenForReceipts(userId, onReceipt, onEose) {
    if (!userId) return () => {};

    const mySk = getDeterministicPrivateKey(userId);
    const myPk = getPublicKey(mySk);

    console.log('[Nostr] Listening for receipts on', myPk);

    // Historical Catch-up: Fetch events from the last 48 hours
    const fortyEightHoursAgo = Math.floor(Date.now() / 1000) - (48 * 60 * 60);

    const sub = pool.subscribeMany(
        RELAYS,
        [
            {
                kinds: [4],
                '#p': [myPk],
                since: fortyEightHoursAgo
            }
        ],
        {
            onevent: async (event) => {
                try {
                    const senderPk = event.pubkey;
                    const decrypted = await nip04.decrypt(mySk, senderPk, event.content);
                    const data = JSON.parse(decrypted);
                    
                    if (data.type === 'read-receipt' && data.shareId) {
                        console.log('[Nostr] Valid read-receipt received for:', data.shareId);
                        onReceipt(data.shareId, event.pubkey);
                    }
                } catch (err) {
                    // Ignore decryption failures (not meant for us or bad format)
                }
            },
            oneose() {
                console.log('[Nostr] End of stored events (Historical catch-up complete)');
                if (onEose) onEose();
            },
            onclose() {
                console.log('[Nostr] Subscription closed');
            }
        }
    );

    return () => sub.close();
}
