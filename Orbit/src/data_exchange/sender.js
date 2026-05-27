const req = typeof window !== 'undefined' ? window.require : global.nodeRequire;
const Hyperswarm = req('hyperswarm');
const crypto = req('crypto');

let senderSwarm = null;

export function isSenderReady() {
  return senderSwarm !== null;
}

export function stopSender() {
  if (senderSwarm) {
    senderSwarm.destroy();
    senderSwarm = null;
  }
}

export function sendData(targetDeviceId, data, senderDeviceId) {
  return new Promise((resolve, reject) => {
    if (!targetDeviceId || !senderDeviceId) {
      return reject(new Error("sendData: missing targetDeviceId or senderDeviceId"));
    }

    if (!senderSwarm) {
      senderSwarm = new Hyperswarm();
    }

    let isConnected = false;
    let isFinished = false;

    const topic = crypto.createHash('sha256').update(targetDeviceId).digest();

    const onConnection = (conn) => {
      senderSwarm.removeListener('connection', onConnection);
      isConnected = true;
      clearTimeout(timeout);

      conn.on('error', () => {
        if (!isFinished) {
          isFinished = true;
          reject(new Error("Connection closed before data was sent"));
        }
      });
      
      conn.on('close', () => {
        if (!isFinished) {
          isFinished = true;
          reject(new Error("Connection closed before data was sent"));
        }
      });

      const envelope = {
        from: senderDeviceId,
        sentAt: Date.now(),
        data: data
      };
      const serializedData = JSON.stringify(envelope);
      
      conn.write(serializedData, (err) => {
        if (err && !isFinished) {
          isFinished = true;
          reject(new Error("Connection closed before data was sent"));
        } else if (!isFinished) {
          isFinished = true;
          resolve();
        }
        conn.destroy();
        senderSwarm.leave(topic);
      });
    };

    senderSwarm.on('connection', onConnection);

    const timeout = setTimeout(() => {
      if (!isConnected) {
        isFinished = true;
        senderSwarm.removeListener('connection', onConnection);
        senderSwarm.leave(topic);
        reject(new Error("Peer not found or unreachable"));
      }
    }, 10000);

    senderSwarm.join(topic, { server: false, client: true });
  });
}
