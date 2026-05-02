const { getPublicKey, nip04, finalizeEvent } = require('nostr-tools');
const crypto = require('crypto');
const WebSocket = require('ws'); // Requires 'ws' to be installed

const RELAY_URL = 'wss://relay.damus.io';
const salt = "d48c8b6b-8025-4c07-ba79-111122223333";
const senderId = "user-sender";
const receiverId = "user-receiver";

const senderSk = new Uint8Array(Buffer.from(crypto.createHash('sha256').update(senderId + salt).digest('hex'), 'hex'));
const receiverSk = new Uint8Array(Buffer.from(crypto.createHash('sha256').update(receiverId + salt).digest('hex'), 'hex'));

const senderPk = getPublicKey(senderSk);
const receiverPk = getPublicKey(receiverSk);

async function test() {
    const ws = new WebSocket(RELAY_URL);

    ws.on('open', async () => {
        console.log("WebSocket connected");
        
        const now = Math.floor(Date.now() / 1000) - 60;
        const subId = "sub1";
        
        const req = ["REQ", subId, { kinds: [4], '#p': [receiverPk], since: now }];
        ws.send(JSON.stringify(req));
        console.log("Subscribed");

        // Publish 2 seconds later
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
            ws.send(JSON.stringify(["EVENT", signed]));
        }, 2000);
    });

    ws.on('message', (data) => {
        const msg = JSON.parse(data.toString());
        console.log("MESSAGE RECEIVED:", msg[0]);
        if (msg[0] === 'EVENT') {
            console.log("!!! LIVE EVENT SUCCESSFULLY RECEIVED !!!", msg[2].id);
            process.exit(0);
        }
    });

    ws.on('error', (err) => console.error("WS error:", err));

    setTimeout(() => {
        console.log("Test timed out.");
        process.exit(1);
    }, 10000);
}

test();
