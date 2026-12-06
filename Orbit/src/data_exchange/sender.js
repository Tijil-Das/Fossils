const req = typeof window !== 'undefined' ? window.require : global.nodeRequire;
const Hyperswarm = req('hyperswarm');
const crypto = req('crypto');

export function sendData(targetDeviceId, data, senderDeviceId) {
  return new Promise((resolve, reject) => {
    if (!targetDeviceId || !senderDeviceId) {
      return reject(new Error("sendData: missing targetDeviceId or senderDeviceId"));
    }

    const swarm = new Hyperswarm();
    let isConnected = false;
    let isFinished = false;

    const topic = crypto.createHash('sha256').update(targetDeviceId).digest();

    const cleanup = () => {
      try { swarm.destroy(); } catch (_) {}
    };

    swarm.on('connection', (conn) => {
      isConnected = true;
      clearTimeout(timeout);

      // 'finish' fires when all our outgoing data has been flushed to the wire.
      // Resolve the promise here — but do NOT destroy the swarm yet!
      // Calling swarm.destroy() here sends a TCP RST which can kill the data
      // on the receiver before their 'end' event fires.
      conn.once('finish', () => {
        if (!isFinished) {
          isFinished = true;
          resolve();
        }
        // Let the connection drain naturally. Cleanup happens on 'close'.
      });

      // Destroy the swarm only after the connection fully closes (both FINs
      // exchanged). This ensures the receiver has time to read all data before
      // we send anything that could interrupt the stream.
      conn.once('close', () => {
        cleanup();
      });

      // Real network/protocol errors only
      conn.once('error', (err) => {
        if (!isFinished) {
          isFinished = true;
          reject(new Error('Send error: ' + (err?.message || err)));
        }
        cleanup();
      });

      const envelope = {
        from: senderDeviceId,
        sentAt: Date.now(),
        data: data
      };

      const serializedData = JSON.stringify(envelope);

      // Write data, then half-close our side of the stream.
      // The receiver will get 'end', process data, then close their side.
      // That triggers our 'close' event above which cleans up the swarm.
      conn.write(serializedData);
      conn.end();
    });

    // Increased to 30s — Hyperswarm DHT propagation can take longer on first join
    const timeout = setTimeout(() => {
      if (!isConnected) {
        isFinished = true;
        reject(new Error("Peer not found or unreachable"));
        cleanup();
      }
    }, 30000);

    swarm.join(topic, { server: false, client: true });
  });
}


// ── Persistent (call-scoped) socket management ─────────────────────────────
// Each active call keeps one Hyperswarm swarm+connection open for signaling.
// Key: targetDeviceId  Value: { swarm, conn, send, close, onMessage }

const _persistentConns = new Map();

/**
 * Open a durable Hyperswarm connection to targetDeviceId for call signaling.
 * Does NOT call conn.end() – the socket stays alive until close() is called.
 *
 * @param {string} targetDeviceId
 * @param {string} senderDeviceId
 * @param {function} onMessage  Called with parsed envelope objects as they arrive
 * @returns {Promise<{ send: function, close: function }>}
 */
export function openPersistentConnection(targetDeviceId, senderDeviceId, onMessage) {
  return new Promise((resolve, reject) => {
    if (_persistentConns.has(targetDeviceId)) {
      // Reuse existing connection if already open
      resolve(_persistentConns.get(targetDeviceId));
      return;
    }

    const swarm = new Hyperswarm();
    const topic = crypto.createHash('sha256').update(targetDeviceId).digest();
    let activeConn = null;
    let buffer = '';

    const close = () => {
      _persistentConns.delete(targetDeviceId);
      if (activeConn) { try { activeConn.destroy(); } catch (_) {} }
      swarm.destroy().catch(() => {});
    };

    const send = (data) => {
      if (!activeConn) throw new Error('No active persistent connection');
      const envelope = { from: senderDeviceId, sentAt: Date.now(), data };
      activeConn.write(JSON.stringify(envelope) + '\n');
    };

    const handle = { send, close };

    const timeout = setTimeout(() => {
      if (!activeConn) {
        _persistentConns.delete(targetDeviceId);
        swarm.destroy().catch(() => {});
        reject(new Error('Persistent connection: peer not found within timeout'));
      }
    }, 20000);

    swarm.on('connection', (conn) => {
      clearTimeout(timeout);
      activeConn = conn;
      _persistentConns.set(targetDeviceId, handle);

      conn.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop(); // keep incomplete last line
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed);
            if (onMessage) onMessage(parsed);
          } catch (_) {}
        }
      });

      conn.on('error', () => close());
      conn.on('close', () => {
        _persistentConns.delete(targetDeviceId);
        activeConn = null;
      });

      resolve(handle);
    });

    swarm.join(topic, { server: false, client: true });
  });
}

/**
 * Close and destroy a persistent connection to targetDeviceId.
 * @param {string} targetDeviceId
 */
export function closePersistentConnection(targetDeviceId) {
  const handle = _persistentConns.get(targetDeviceId);
  if (handle) {
    handle.close();
  }
}
