'use strict';

/**
 * networkMonitor.cjs
 * ─────────────────────────────────────────────────────────────────────────────
 * Lightweight, resource-minimal internet connectivity monitor for Orbit.
 *
 * Architecture
 * ────────────
 *   start(sessionId)   – Begin a named monitoring session.
 *                        1. Async real internet probe (TCP to 1.1.1.1:443).
 *                        2. If online  → emits 'net:online'.
 *                           If offline → emits 'net:offline'.
 *                        3. A single shared 25s interval probes for all active
 *                           sessions simultaneously (one probe call regardless
 *                           of how many sessions are running).
 *
 *   stop(sessionId)    – Tear down a named session. Shared poller disarmed
 *                        when the last session stops.
 *
 * Why not net.isOnline()?
 * ───────────────────────
 * Electron's net.isOnline() only checks whether a network *adapter* is active.
 * It returns true even when connected to a WiFi router with no internet.
 * We use a real TCP SYN to 1.1.1.1:443 (Cloudflare) with a 3-second timeout
 * instead — zero DNS overhead, zero TLS, just verifies actual reachability.
 *
 * IPC Channels
 * ────────────
 *   net:start          { sessionId }  → { ok }
 *   net:stop           { sessionId }  → { ok }
 *   net:retry          { sessionId }  → { ok, online }
 *   net:open-settings  (none)         → void
 *   net:check          (none)         → { online }
 *
 * Push events → renderer:
 *   net:online   { sessionId }
 *   net:offline  { sessionId }
 *   net:lost     { sessionId }
 */

const net = require('net'); // Node's net, not Electron's

const POLL_INTERVAL_MS   = 25_000; // 25 seconds between polls
const PROBE_HOST         = '1.1.1.1'; // Cloudflare — reliable, no DNS needed
const PROBE_PORT         = 443;
const PROBE_TIMEOUT_MS   = 3_000;  // 3 second TCP connect timeout

// ── Session Registry ──────────────────────────────────────────────────────────
// Map<sessionId: string, { phase: 'gate' | 'poll' }>
const _sessions = new Map();

// ── Shared global poller ──────────────────────────────────────────────────────
let _sharedIntervalId = null;
let _probeInFlight    = false; // debounce: only one probe at a time

// Cached reference to the main BrowserWindow
let _mainWindow = null;

// ── Core: real internet probe ─────────────────────────────────────────────────
/**
 * TCP connect to 1.1.1.1:443 with a 3s timeout.
 * Resolves true  = internet reachable.
 * Resolves false = no route / timeout / refused.
 * No DNS, no TLS, no HTTP — just a SYN/ACK check.
 */
function _probeInternet() {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        let settled = false;

        const finish = (result) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            resolve(result);
        };

        socket.setTimeout(PROBE_TIMEOUT_MS);
        socket.connect(PROBE_PORT, PROBE_HOST, () => finish(true));
        socket.on('error',   () => finish(false));
        socket.on('timeout', () => finish(false));
    });
}

// ── Core: safe IPC push ───────────────────────────────────────────────────────
function _send(channel, payload) {
    try {
        if (_mainWindow && !_mainWindow.isDestroyed()) {
            _mainWindow.webContents.send(channel, payload);
        }
    } catch { /* window mid-destruction */ }
}

// ── Shared Poller ─────────────────────────────────────────────────────────────
function _ensurePollerRunning() {
    if (_sharedIntervalId !== null) return;

    _sharedIntervalId = setInterval(async () => {
        // Collect sessions in 'poll' phase
        const pollingSessions = [];
        for (const [id, session] of _sessions) {
            if (session.phase === 'poll') pollingSessions.push(id);
        }

        if (pollingSessions.length === 0) { _disarmPoller(); return; }

        // Guard: skip if a probe is already running (can't happen in 25s but be safe)
        if (_probeInFlight) return;
        _probeInFlight = true;

        try {
            const online = await _probeInternet();
            if (!online) {
                console.log(`[NetworkMonitor] Connection lost. Notifying ${pollingSessions.length} session(s).`);
                _disarmPoller();
                for (const sessionId of pollingSessions) {
                    const s = _sessions.get(sessionId);
                    if (s) {
                        s.phase = 'gate';
                        _send('net:lost', { sessionId });
                        _runGate(sessionId); // async, event-driven from here
                    }
                }
            }
            // Online → do nothing, sessions stay in 'poll'
        } finally {
            _probeInFlight = false;
        }
    }, POLL_INTERVAL_MS);

    console.log(`[NetworkMonitor] Shared poller armed (every ${POLL_INTERVAL_MS / 1000}s, probing ${PROBE_HOST}:${PROBE_PORT}).`);
}

function _disarmPoller() {
    if (_sharedIntervalId !== null) {
        clearInterval(_sharedIntervalId);
        _sharedIntervalId = null;
        console.log('[NetworkMonitor] Shared poller disarmed.');
    }
}

function _syncPoller() {
    const anyPolling = [..._sessions.values()].some(s => s.phase === 'poll');
    if (anyPolling) _ensurePollerRunning();
    else            _disarmPoller();
}

// ── Phase 1: Gate ─────────────────────────────────────────────────────────────
/**
 * Run the real internet probe for one session.
 * Async — result is delivered via IPC push event.
 */
async function _runGate(sessionId) {
    if (!_sessions.has(sessionId)) return;

    const session = _sessions.get(sessionId);
    session.phase = 'gate';

    const online = await _probeInternet();

    // Session may have been stopped() while the probe was in flight
    if (!_sessions.has(sessionId)) return;

    if (online) {
        session.phase = 'poll';
        _send('net:online', { sessionId });
        console.log(`[NetworkMonitor] Online. Session: ${sessionId}`);
        _syncPoller();
    } else {
        _send('net:offline', { sessionId });
        console.log(`[NetworkMonitor] Offline. Session: ${sessionId}.`);
        _syncPoller(); // may disarm if this was last polling session
    }
}

// ── Public API ────────────────────────────────────────────────────────────────
function start(sessionId) {
    if (_sessions.has(sessionId)) {
        console.log(`[NetworkMonitor] Session already active: ${sessionId}`);
        return;
    }
    _sessions.set(sessionId, { phase: 'gate' });
    console.log(`[NetworkMonitor] Starting session: ${sessionId}`);
    _runGate(sessionId); // fire-and-forget, result delivered via IPC push
}

function stop(sessionId) {
    if (!_sessions.has(sessionId)) return;
    _sessions.delete(sessionId);
    console.log(`[NetworkMonitor] Session stopped: ${sessionId}`);
    _syncPoller();
}

function openNetworkSettings() {
    const { shell } = require('electron');
    if (process.platform === 'win32') {
        shell.openExternal('ms-settings:network-wifi').catch(() =>
            shell.openExternal('ms-settings:network').catch(() => {}));
    } else if (process.platform === 'darwin') {
        shell.openExternal('x-apple.systempreferences:com.apple.preference.network').catch(() => {});
    } else {
        require('child_process').exec('nm-connection-editor || gnome-control-center network', () => {});
    }
}

// ── IPC Registration ──────────────────────────────────────────────────────────
function initNetworkMonitor(ipcMain, mainWindow) {
    _mainWindow = mainWindow;

    mainWindow.on('closed', () => {
        if (_mainWindow === mainWindow) _mainWindow = null;
        _disarmPoller();
        _sessions.clear();
    });

    ipcMain.handle('net:start', (_e, { sessionId } = {}) => {
        if (!sessionId) return { ok: false, error: 'Missing sessionId' };
        start(sessionId);
        return { ok: true };
    });

    ipcMain.handle('net:stop', (_e, { sessionId } = {}) => {
        if (!sessionId) return { ok: false, error: 'Missing sessionId' };
        stop(sessionId);
        return { ok: true };
    });

    // Re-runs gate check after user enables internet
    ipcMain.handle('net:retry', async (_e, { sessionId } = {}) => {
        if (!sessionId) return { ok: false, error: 'Missing sessionId' };
        if (!_sessions.has(sessionId)) return { ok: false, error: 'Unknown session' };

        const session = _sessions.get(sessionId);
        if (session.phase === 'poll') return { ok: true, online: true };

        const online = await _probeInternet();
        if (!_sessions.has(sessionId)) return { ok: false, error: 'Session stopped during probe' };

        if (online) {
            session.phase = 'poll';
            _send('net:online', { sessionId });
            _syncPoller();
        } else {
            _send('net:offline', { sessionId });
        }
        return { ok: true, online };
    });

    ipcMain.handle('net:open-settings', () => { openNetworkSettings(); });

    ipcMain.handle('net:check', async () => {
        const online = await _probeInternet();
        return { online };
    });

    console.log('[NetworkMonitor] IPC handlers registered.');
}

module.exports = { initNetworkMonitor, start, stop, openNetworkSettings };
