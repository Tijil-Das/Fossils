'use strict';

/**
 * networkMonitor.cjs
 * ─────────────────────────────────────────────────────────────────────────────
 * Lightweight, resource-minimal internet connectivity monitor for Orbit.
 *
 * Architecture
 * ────────────
 *   start(sessionId)   – Begin a named monitoring session.
 *                        1. Immediate internet check.
 *                        2. If online  → emits 'net:online' to the caller window.
 *                           If offline → emits 'net:offline' (caller shows UI to
 *                                        enable internet).
 *                        3. Once ALL active sessions have at least one in 'poll'
 *                           phase, a SINGLE shared 25s interval is armed.
 *                        4. If the poller detects a drop it notifies every session
 *                           currently in 'poll' phase and re-enters their gates.
 *
 *   stop(sessionId)    – Tear down a named session cleanly.
 *                        If this was the last active session the shared interval
 *                        is also disarmed — zero timers running when idle.
 *
 * Key design: ONE global setInterval maximum, regardless of how many sessions
 * (Live Room + Resource Library) are running simultaneously.
 *
 * IPC Channels (registered via initNetworkMonitor(ipcMain, mainWindow))
 * ──────────────────────────────────────────────────────────────────────
 *   net:start              { sessionId: string }   → { ok: boolean }
 *   net:stop               { sessionId: string }   → { ok: boolean }
 *   net:retry              { sessionId: string }   → { ok: boolean, online: boolean }
 *   net:open-settings      (no payload)            → void
 *   net:check              (no payload)            → { online: boolean }
 *
 * Push events emitted to renderer (via mainWindow.webContents.send):
 *   net:online             { sessionId }   – internet available, safe to proceed
 *   net:offline            { sessionId }   – no internet on initial/retry gate
 *   net:lost               { sessionId }   – internet dropped mid-session
 */

const POLL_INTERVAL_MS = 25_000; // 25 seconds

// ── Session Registry ──────────────────────────────────────────────────────────
// Map<sessionId: string, { phase: 'gate' | 'poll' }>
// No per-session interval — the single shared ticker handles all 'poll' sessions.
const _sessions = new Map();

// ── Shared global poller ──────────────────────────────────────────────────────
// Exactly one setInterval is ever running at a time.
let _sharedIntervalId = null;

// Cached reference to the main BrowserWindow (set on init)
let _mainWindow = null;

// ── Core: internet probe ───────────────────────────────────────────────────────
/**
 * Lightest possible online check: delegates to Electron's net.isOnline()
 * which reads OS network state synchronously without any I/O.
 */
function _isOnline() {
    try {
        const { net } = require('electron');
        return net.isOnline();
    } catch {
        return false;
    }
}

// ── Core: safe IPC push ───────────────────────────────────────────────────────
function _send(channel, payload) {
    try {
        if (_mainWindow && !_mainWindow.isDestroyed()) {
            _mainWindow.webContents.send(channel, payload);
        }
    } catch { /* window may be mid-destruction */ }
}

// ── Shared Poller Management ──────────────────────────────────────────────────
/**
 * Arm the shared poller if it isn't already running.
 * Safe to call multiple times — idempotent.
 */
function _ensurePollerRunning() {
    if (_sharedIntervalId !== null) return; // already ticking

    _sharedIntervalId = setInterval(() => {
        // Collect sessions currently in 'poll' phase
        const pollingSessions = [];
        for (const [id, session] of _sessions) {
            if (session.phase === 'poll') pollingSessions.push(id);
        }

        // If nothing is polling, self-disarm (shouldn't normally happen but be safe)
        if (pollingSessions.length === 0) {
            _disarmPoller();
            return;
        }

        // Single isOnline() call for ALL polling sessions
        if (!_isOnline()) {
            console.log(`[NetworkMonitor] Connection lost. Notifying ${pollingSessions.length} session(s).`);
            // Disarm first so we don't keep firing while gates re-run
            _disarmPoller();

            for (const sessionId of pollingSessions) {
                const s = _sessions.get(sessionId);
                if (s) {
                    s.phase = 'gate';
                    _send('net:lost', { sessionId });
                    // Re-enter gate (event-driven from here, no more polling until back online)
                    _runGate(sessionId);
                }
            }
        }
        // If online, do nothing — sessions stay in 'poll', ticker keeps running
    }, POLL_INTERVAL_MS);

    console.log(`[NetworkMonitor] Shared poller armed (every ${POLL_INTERVAL_MS / 1000}s).`);
}

/**
 * Disarm the shared poller.
 * Called when no sessions remain in 'poll' phase.
 */
function _disarmPoller() {
    if (_sharedIntervalId !== null) {
        clearInterval(_sharedIntervalId);
        _sharedIntervalId = null;
        console.log('[NetworkMonitor] Shared poller disarmed (no active poll sessions).');
    }
}

/**
 * Called after a session transitions to 'poll' phase.
 * Ensures the shared ticker is running.
 * Called after a session transitions away from 'poll'.
 * Disarms the ticker if no sessions remain polling.
 */
function _syncPoller() {
    const anyPolling = [..._sessions.values()].some(s => s.phase === 'poll');
    if (anyPolling) {
        _ensurePollerRunning();
    } else {
        _disarmPoller();
    }
}

// ── Phase 1: Offline Gate ─────────────────────────────────────────────────────
/**
 * One-shot check for a specific session.
 *   Online  → emit 'net:online', move session to 'poll', arm shared ticker if needed.
 *   Offline → emit 'net:offline', stay in 'gate' (idle until net:retry IPC).
 */
function _runGate(sessionId) {
    if (!_sessions.has(sessionId)) return;

    const session = _sessions.get(sessionId);
    session.phase = 'gate';

    if (_isOnline()) {
        session.phase = 'poll';
        _send('net:online', { sessionId });
        console.log(`[NetworkMonitor] Online. Session: ${sessionId}`);
        _syncPoller(); // arm shared ticker if not already running
    } else {
        _send('net:offline', { sessionId });
        console.log(`[NetworkMonitor] Offline. Session: ${sessionId}. Waiting for user action.`);
        _syncPoller(); // may disarm ticker if this was the last polling session
    }
}

// ── Public API ────────────────────────────────────────────────────────────────
/**
 * Start a named monitoring session.
 * Idempotent: calling start() on an already-running session is a no-op.
 */
function start(sessionId) {
    if (_sessions.has(sessionId)) {
        console.log(`[NetworkMonitor] Session already active: ${sessionId}`);
        return;
    }

    _sessions.set(sessionId, { phase: 'gate' });
    console.log(`[NetworkMonitor] Starting session: ${sessionId}`);
    _runGate(sessionId);
}

/**
 * Stop a named monitoring session and release resources.
 * If this was the last active session, the shared poller is disarmed.
 */
function stop(sessionId) {
    if (!_sessions.has(sessionId)) return;

    _sessions.delete(sessionId);
    console.log(`[NetworkMonitor] Session stopped: ${sessionId}`);

    // Disarm shared poller if no sessions remain
    _syncPoller();
}

/**
 * Open the OS network settings (WiFi / Ethernet) from within the app.
 * Windows: ms-settings:network-wifi
 * macOS:   x-apple.systempreferences:com.apple.preference.network
 */
function openNetworkSettings() {
    const { shell } = require('electron');
    const platform = process.platform;

    if (platform === 'win32') {
        shell.openExternal('ms-settings:network-wifi').catch(() => {
            shell.openExternal('ms-settings:network').catch(() => {});
        });
    } else if (platform === 'darwin') {
        shell.openExternal('x-apple.systempreferences:com.apple.preference.network').catch(() => {});
    } else {
        const { exec } = require('child_process');
        exec('nm-connection-editor || gnome-control-center network', () => {});
    }
}

// ── IPC Registration ──────────────────────────────────────────────────────────
/**
 * Call once from main.cjs after the main window is created.
 */
function initNetworkMonitor(ipcMain, mainWindow) {
    _mainWindow = mainWindow;

    mainWindow.on('closed', () => {
        if (_mainWindow === mainWindow) _mainWindow = null;
        // Hard-stop everything
        _disarmPoller();
        _sessions.clear();
    });

    // ── net:start ─────────────────────────────────────────────────────────
    ipcMain.handle('net:start', (_event, { sessionId } = {}) => {
        if (!sessionId) return { ok: false, error: 'Missing sessionId' };
        start(sessionId);
        return { ok: true };
    });

    // ── net:stop ──────────────────────────────────────────────────────────
    ipcMain.handle('net:stop', (_event, { sessionId } = {}) => {
        if (!sessionId) return { ok: false, error: 'Missing sessionId' };
        stop(sessionId);
        return { ok: true };
    });

    // ── net:retry ─────────────────────────────────────────────────────────
    // Called by renderer after user enables internet. Re-runs the gate check.
    ipcMain.handle('net:retry', (_event, { sessionId } = {}) => {
        if (!sessionId) return { ok: false, error: 'Missing sessionId' };
        if (!_sessions.has(sessionId)) return { ok: false, error: 'Unknown session' };

        const session = _sessions.get(sessionId);
        if (session.phase === 'poll') return { ok: true, online: true }; // already polling

        const online = _isOnline();
        if (online) {
            session.phase = 'poll';
            _send('net:online', { sessionId });
            _syncPoller();
        } else {
            _send('net:offline', { sessionId });
        }
        return { ok: true, online };
    });

    // ── net:open-settings ────────────────────────────────────────────────
    ipcMain.handle('net:open-settings', () => {
        openNetworkSettings();
    });

    // ── net:check ────────────────────────────────────────────────────────
    // One-off probe, no side effects.
    ipcMain.handle('net:check', () => {
        return { online: _isOnline() };
    });

    console.log('[NetworkMonitor] IPC handlers registered.');
}

module.exports = { initNetworkMonitor, start, stop, openNetworkSettings };
