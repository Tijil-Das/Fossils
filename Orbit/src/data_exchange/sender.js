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
      swarm.destroy();
    };

    swarm.on('connection', (conn) => {
      isConnected = true;
      clearTimeout(timeout);

      conn.on('error', () => {
        if (!isFinished) {
          isFinished = true;
          reject(new Error("Connection closed before data was sent"));
          cleanup();
        }
      });
      
      conn.on('close', () => {
        if (!isFinished) {
          isFinished = true;
          reject(new Error("Connection closed before data was sent"));
          cleanup();
        }
      });

      const envelope = {
        from: senderDeviceId,
        sentAt: Date.now(),
        data: data
      };
      
      const serializedData = JSON.stringify(envelope);
      
      conn.end(serializedData, () => {
        if (!isFinished) {
          isFinished = true;
          resolve();
        }
        cleanup();
      });
    });

    const timeout = setTimeout(() => {
      if (!isConnected) {
        isFinished = true;
        reject(new Error("Peer not found or unreachable"));
        cleanup();
      }
    }, 20000);

    swarm.join(topic, { server: false, client: true });
  });
}

