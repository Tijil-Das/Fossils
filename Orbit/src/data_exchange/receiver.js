const req = typeof window !== 'undefined' ? window.require : global.nodeRequire;
const Hyperswarm = req('hyperswarm');
const crypto = req('crypto');

let dataCallbacks = [];
let currentSwarm = null;

export function onData(callback) {
  dataCallbacks.push(callback);
}

export function offData(callback) {
  dataCallbacks = dataCallbacks.filter(cb => cb !== callback);
}

export function isReceiving() {
  return currentSwarm !== null;
}

function dispatchEnvelope(jsonStr) {
  try {
    const envelope = JSON.parse(jsonStr);
    const wrappedData = {
      from: envelope.from,
      sentAt: envelope.sentAt,
      data: envelope.data,
      receivedAt: Date.now()
    };
    dataCallbacks.forEach(cb => cb(wrappedData));
  } catch {
    // malformed JSON — ignore silently
  }
}

export function startReceiver(deviceId) {
  if (currentSwarm) {
    currentSwarm.destroy();
  }

  const swarm = new Hyperswarm();
  currentSwarm = swarm;

  swarm.on('connection', (conn) => {
    // buffer accumulates incoming bytes until a complete message is ready.
    let buffer = '';

    conn.on('error', (err) => {
      console.warn('[DataExchange Receiver] Connection error caught:', err.message);
    });

    conn.on('data', (chunk) => {
      buffer += chunk.toString();

      // ── Persistent-connection path ──────────────────────────────────────────
      // sender.js (openPersistentConnection) writes each message as:
      //   JSON.stringify(envelope) + '\n'
      // So we dispatch every complete newline-delimited message immediately,
      // giving near-zero latency for game packets (DICE, MOVE, PING…).
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line) dispatchEnvelope(line);
      }
    });

    conn.on('end', () => {
      // ── Fire-and-forget path ─────────────────────────────────────────────────
      // sender.js (sendData) writes the whole envelope as a single JSON blob and
      // calls conn.end() — no newline terminator.  The remaining buffer (which
      // had no '\n') is the complete message.
      const remaining = buffer.trim();
      if (remaining) dispatchEnvelope(remaining);
    });
  });

  const topic = crypto.createHash('sha256').update(deviceId).digest();
  swarm.join(topic, { server: true, client: false });

  return swarm;
}

export function stopReceiver() {
  if (currentSwarm) {
    currentSwarm.destroy();
    currentSwarm = null;
  }
}

// Ensure the swarms are properly destroyed when the app closes
process.on('exit', () => {
  stopReceiver();
});
