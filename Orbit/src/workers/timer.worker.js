// timer.worker.js

let timerId = null;

self.onmessage = (e) => {
    const { command, interval = 1000 } = e.data;

    if (command === 'start') {
        if (timerId) clearInterval(timerId);
        timerId = setInterval(() => {
            self.postMessage({ type: 'tick' });
        }, interval);
    } else if (command === 'stop') {
        if (timerId) clearInterval(timerId);
        timerId = null;
    }
};
