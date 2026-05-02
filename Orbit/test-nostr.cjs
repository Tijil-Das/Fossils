const { SimplePool, getPublicKey, nip04, finalizeEvent } = require('nostr-tools');
const crypto = require('crypto');

const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol'];
const pool = new SimplePool();

const salt = "d48c8b6b-8025-4c07-ba79-111122223333";
const senderId = "user-sender";
const receiverId = "user-receiver";

const senderSk = new Uint8Array(Buffer.from(crypto.createHash('sha256').update(senderId + salt).digest('hex'), 'hex'));
const receiverSk = new Uint8Array(Buffer.from(crypto.createHash('sha256').update(receiverId + salt).digest('hex'), 'hex'));

const senderPk = getPublicKey(senderSk);
const receiverPk = getPublicKey(receiverSk);

console.log("Sender PK:", senderPk);
console.log("Receiver PK:", receiverPk);

async function test() {
    // 1. Receiver Subscribes
    const sub = pool.subscribeMany(
        RELAYS,
        [{ kinds: [4], '#p': [receiverPk], since: Math.floor(Date.now() / 1000) - 60 }],
        {
            onevent: async (event) => {
                console.log("EVENT RECEIVED:", event.id);
                try {
                    const decrypted = await nip04.decrypt(receiverSk, event.pubkey, event.content);
                    console.log("DECRYPTED:", decrypted);
                } catch (e) {
                    console.log("Decrypt error:", e);
                }
            },
            oneose: () => console.log("EOSE"),
            onclose: () => console.log("CLOSED")
        }
    );

    // 2. Sender Publishes
    setTimeout(async () => {
        const payload = JSON.stringify({ type: "file-share", test: 123 });
        const encrypted = await nip04.encrypt(senderSk, receiverPk, payload);
        const event = {
            kind: 4,
            created_at: Math.floor(Date.now() / 1000),
            tags: [['p', receiverPk]],
            content: encrypted
        };
        const signed = finalizeEvent(event, senderSk);
        console.log("PUBLISHING...");
        await Promise.any(pool.publish(RELAYS, signed));
        console.log("PUBLISHED.");
    }, 2000);
    
    setTimeout(() => process.exit(0), 10000);
}

test();
