const req = typeof window !== 'undefined' ? window.require : global.nodeRequire;
const Hyperswarm = req('hyperswarm');
const crypto = req('crypto');

/**
 * Join a decentralized meeting topic.
 * Uses { server: true, client: true } to form a full mesh network.
 * 
 * @param {string} groupId 
 * @param {string} weekIdentifier (e.g. "2025-W23")
 * @param {string} senderDeviceId
 * @param {function} onMessage Callback for incoming events
 * @returns {object} { send: function, close: function }
 */
export function joinMeetingTopic(groupId, weekIdentifier, senderDeviceId, onMessage) {
  const swarm = new Hyperswarm();
  const rawTopic = `${groupId}classwork-negotiation${weekIdentifier}`;
  const topic = crypto.createHash('sha256').update(rawTopic).digest();

  const activeConns = new Set();

  swarm.on('connection', (conn) => {
    activeConns.add(conn);
    let buffer = '';

    conn.on('data', (chunk) => {
      buffer += chunk.toString();
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line) {
          try {
            const envelope = JSON.parse(line);
            if (onMessage) onMessage(envelope.data, envelope.from);
          } catch (e) {
            // malformed json
          }
        }
      }
    });

    conn.on('error', () => {
      activeConns.delete(conn);
    });

    conn.on('close', () => {
      activeConns.delete(conn);
    });
  });

  swarm.join(topic, { server: true, client: true });

  const send = (data) => {
    const envelope = {
      from: senderDeviceId,
      sentAt: Date.now(),
      data: data
    };
    const payload = JSON.stringify(envelope) + '\n';
    
    // Broadcast to all connected peers
    for (const conn of activeConns) {
      try {
        conn.write(payload);
      } catch (e) {
        // Handle write error
      }
    }
  };

  const close = () => {
    for (const conn of activeConns) {
      try { conn.destroy(); } catch (_) {}
    }
    activeConns.clear();
    try { swarm.destroy(); } catch (_) {}
  };

  return { send, close };
}
