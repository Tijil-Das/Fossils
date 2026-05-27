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

export function startReceiver(deviceId) {
  if (currentSwarm) {
    currentSwarm.destroy();
  }

  const swarm = new Hyperswarm();
  currentSwarm = swarm;

  swarm.on('connection', (conn, info) => {
    const chunks = [];

    conn.on('error', (err) => {
      console.warn('[DataExchange Receiver] Connection error caught:', err.message);
    });

    conn.on('data', (chunk) => {
      chunks.push(chunk);
    });

    conn.on('end', () => {
      if (dataCallbacks.length > 0) {
        const fullBuffer = Buffer.concat(chunks);
        if (fullBuffer.length === 0) {
          console.warn('[DataExchange] Received malformed or empty data');
          return;
        }

        try {
          const envelope = JSON.parse(fullBuffer.toString());
          const wrappedData = {
            from: envelope.from,
            sentAt: envelope.sentAt,
            data: envelope.data,
            receivedAt: Date.now()
          };
          dataCallbacks.forEach(cb => cb(wrappedData));
        } catch (err) {
          console.warn('[DataExchange] Received malformed or empty data');
        }
      }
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
