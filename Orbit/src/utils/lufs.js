// ============================================
// Pre-warmed LUFS Worker Pool
// ============================================
// Workers spin up and initialize the WASM module immediately on app load.
// By the time the user imports a file, every worker is already hot.
// Multiple tracks can be analyzed simultaneously (one per worker).

const POOL_SIZE = Math.max(1, Math.min(
    ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) - 1,
    6 // Cap at 6 workers to prevent OS thread thrashing and memory exhaustion with full songs
));

const _pool = [];

const _makeWorker = () => new Worker(
    new URL('../workers/lufsAnalyzer.js', import.meta.url),
    { type: 'module' }
);

let _poolInitialized = false;

/**
 * Eagerly spin up all workers.
 * Called when the user clicks "Add Music" (while they are browsing the file dialog).
 */
export const ensurePoolReady = () => {
    if (_poolInitialized) return;
    _poolInitialized = true;

    for (let i = 0; i < POOL_SIZE; i++) {
        _pool.push({ worker: _makeWorker(), busy: false });
    }
    console.log(`[LUFS Pool] Initialized ${POOL_SIZE} workers (hardwareConcurrency: ${navigator.hardwareConcurrency || 'unknown'})`);
};
/**
 * Acquire an idle worker from the pool.
 * Initializes the pool if it hasn't been already.
 * Polls every 50ms until one is free.
 */
const acquireWorker = () => new Promise(resolve => {
    ensurePoolReady();
    const check = () => {
        const slot = _pool.find(w => !w.busy);
        if (slot) {
            slot.busy = true;
            resolve(slot);
        } else {
            setTimeout(check, 50);
        }
    };
    check();
});

const releaseWorker = (slot) => { slot.busy = false; };

/**
 * Analyze pre-decoded audio channel data and return integrated LUFS.
 * Used by MusicProvider's runtime fallback (has channels already in memory).
 * Returns LUFS number or null on failure.
 */
export const analyzeChannels = async (channels, sampleRate) => {
    const slot = await acquireWorker();
    const requestId = `lufs_${Date.now()}_${Math.random()}`;

    return new Promise((resolve) => {
        const handler = (e) => {
            if (e.data.id === requestId) {
                slot.worker.removeEventListener('message', handler);
                releaseWorker(slot);
                resolve(e.data.success ? e.data.lufs : null);
            }
        };
        slot.worker.addEventListener('message', handler);
        slot.worker.postMessage(
            { id: requestId, sampleRate, channels },
            channels.map(c => c.buffer)
        );
    });
};

/**
 * Compute integrated LUFS for a local audio file path.
 * Reads the file, decodes via OfflineAudioContext, then dispatches to an idle
 * pool worker. Returns LUFS number or null on any failure.
 *
 * Mirrors the exact decode pattern from MusicProvider's working runtime analysis.
 */
export const computeLufs = (filePath) => {
    return new Promise((resolve) => {
        // Safety net: never block import indefinitely
        const timeout = setTimeout(() => {
            console.warn('[LUFS] Timed out waiting for analysis:', filePath);
            resolve(null);
        }, 60000);
        const done = (val) => { clearTimeout(timeout); resolve(val); };

        try {
            const fs = window.require('fs');
            console.log('[LUFS] Step 1: Reading file...', filePath);

            fs.readFile(filePath, (err, buffer) => {
                if (err) {
                    console.warn('[LUFS] Step 1 FAILED — read error:', err.message);
                    return done(null);
                }
                console.log('[LUFS] Step 1 OK — file size:', buffer.length, 'bytes');

                // Mirror the exact decode pattern from MusicProvider's working runtime analysis:
                // OfflineAudioContext + buffer.buffer.slice(0)
                try {
                    console.log('[LUFS] Step 2: Decoding audio via OfflineAudioContext...');
                    let offlineCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 44100 * 40, 44100);

                    // We MUST pass a sliced copy to decodeAudioData because it takes ownership of the buffer
                    const bufferCopy = buffer.buffer.slice(0);
                    // Aggressively free the original Node.js FS buffer to clear memory immediately
                    buffer = null;

                    offlineCtx.decodeAudioData(bufferCopy, async (decodedData) => {
                        console.log('[LUFS] Step 2 OK —', decodedData.numberOfChannels, 'ch,', decodedData.sampleRate, 'Hz,', decodedData.duration.toFixed(1), 's');

                        const channels = [];
                        for (let c = 0; c < decodedData.numberOfChannels; c++) {
                            const raw = decodedData.getChannelData(c);
                            channels.push(new Float32Array(raw)); // Copy so each channel has an independent ArrayBuffer
                        }

                        // AGGRESSIVE GARBAGE COLLECTION:
                        // Uncompressed PCM audio buffers are enormous (30MB+ per track).
                        // We must explicitly nullify these references before waiting for the worker 
                        // so Chrome's GC can instantly reclaim the RAM, preventing Out-Of-Memory OS hangs.
                        const sampleRate = decodedData.sampleRate;
                        decodedData = null;
                        offlineCtx = null;

                        console.log('[LUFS] Step 3: Acquiring pool worker (pool size:', POOL_SIZE, ')...');
                        const lufs = await analyzeChannels(channels, sampleRate);
                        if (lufs !== null) {
                            console.log('[LUFS] Step 3 OK —', lufs, 'LUFS');
                        } else {
                            console.warn('[LUFS] Step 3 FAILED — worker returned null');
                        }
                        done(lufs);

                    }, (decodeErr) => {
                        console.warn('[LUFS] Step 2 FAILED — decodeAudioData error:', decodeErr);
                        buffer = null;
                        offlineCtx = null;
                        done(null);
                    });
                } catch (ctxErr) {
                    console.warn('[LUFS] Step 2 FAILED — OfflineAudioContext error:', ctxErr);
                    buffer = null;
                    done(null);
                }
            });
        } catch (e) {
            console.warn('[LUFS] Step 1 FAILED — unexpected error:', e);
            done(null);
        }
    });
};
