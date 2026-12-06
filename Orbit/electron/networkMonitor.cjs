'use strict';

/**
 * networkMonitor.cjs
 * ─────────────────────────────────────────────────────────────────────────────
 * Internet connectivity monitor + in-app network manager for Orbit.
 *
 * Probe: TCP SYN to 1.1.1.1:443, 3-second timeout.
 *   Real internet check — not adapter state. Works regardless of medium.
 *
 * Network management (Windows):
 *   - Enumerates ALL physical adapters (WiFi, Ethernet, USB tethering,
 *     Bluetooth PAN, Mobile Broadband) via `Get-NetAdapter -Physical`.
 *   - Enables any disabled adapter by name via PowerShell / netsh fallback.
 *   - For WiFi: also lists saved profiles for one-click in-app connect.
 *
 * IPC Channels
 * ────────────
 *   net:start           { sessionId }           → { ok }
 *   net:stop            { sessionId }           → { ok }
 *   net:retry           { sessionId }           → { ok, online }
 *   net:check           (none)                  → { online }
 *   net:open-settings   (none)                  → void
 *   net:network-status  (none)                  → NetworkStatus
 *   net:adapter-enable  { adapterName }         → { ok, error? }
 *   net:wifi-connect    { profileName }         → { ok, online?, error? }
 *
 * NetworkStatus shape:
 *   {
 *     adapters: [{
 *       name: string,
 *       description: string,
 *       status: 'Up'|'Disconnected'|'Disabled'|'NotPresent',
 *       type: 'wifi'|'ethernet'|'usb'|'bluetooth'|'cellular'|'other'
 *     }],
 *     savedWifiProfiles: string[]
 *   }
 *
 * Push events → renderer:
 *   net:online   { sessionId }
 *   net:offline  { sessionId }
 *   net:lost     { sessionId }
 */

const tcpNet = require('net');
const { exec } = require('child_process');
const util = require('util');
const execAsync = util.promisify(exec);

const POLL_INTERVAL_MS      = 25_000; // regular connected-session poll
const GATE_POLL_INTERVAL_MS = 10_000; // faster auto-recovery check when offline
const PROBE_HOST            = '1.1.1.1';
const PROBE_PORT            = 443;
const PROBE_TIMEOUT_MS      = 3_000;

// ── Session Registry ──────────────────────────────────────────────────────────
const _sessions = new Map();
let _sharedIntervalId = null; // 25s poller — active when sessions in 'poll' phase
let _gateIntervalId   = null; // 10s poller — active when sessions in 'gate' phase (auto-recovery)
let _probeInFlight    = false;
let _mainWindow       = null;

// ── Internet Probe ────────────────────────────────────────────────────────────
/**
 * Raw TCP SYN to 1.1.1.1:443, 3-second timeout.
 * Used for the initial gate check and explicit retries.
 */
function _probeInternet() {
    return new Promise((resolve) => {
        const socket = new tcpNet.Socket();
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

/**
 * Lightweight two-stage probe used by background pollers.
 *
 * Stage 1 — net.isOnline() [~0ms, no I/O]:
 *   Reads OS network-stack state synchronously.
 *   If false → definitely no route exists; skip TCP entirely.
 *   If true  → adapter is up (may or may not have internet) → run stage 2.
 *
 * Why not just always use net.isOnline()?
 *   It returns true when a WiFi adapter is connected to a router with no
 *   upstream internet, or when virtual adapters (Hyper-V/WSL) are active.
 *   Stage 2 catches those false-positives.
 *
 * Why not just always use TCP?
 *   When completely offline (no adapter), TCP costs an unnecessary socket
 *   allocation + OS rejection. The pre-screen eliminates that.
 */
async function _probeInternetFast() {
    try {
        const { net: electronNet } = require('electron');
        if (!electronNet.isOnline()) return false; // fast-path: definitely offline
    } catch { /* electron not available in test env — fall through to TCP */ }
    return _probeInternet(); // verify actual internet reachability
}

// ── Network Status (all physical adapters) ────────────────────────────────────
/**
 * Returns all physical adapters (WiFi, Ethernet, USB tethering,
 * Bluetooth PAN, Mobile Broadband) plus saved WiFi profiles.
 * Works on Windows via Get-NetAdapter -Physical.
 */
async function _getNetworkStatus() {
    if (process.platform !== 'win32') {
        return { adapters: [], savedWifiProfiles: [] };
    }

    const [adapterResult, profileResult] = await Promise.allSettled([
        // Get all physical adapters as JSON — one PowerShell call covers all types
        execAsync(
            `powershell -NoProfile -Command "Get-NetAdapter -Physical | Select-Object Name,Status,InterfaceDescription,PhysicalMediaType | ConvertTo-Json -Compress"`,
            { timeout: 8000 }
        ),
        // Saved WiFi profiles
        execAsync('netsh wlan show profiles', { timeout: 5000 }),
    ]);

    // ── Parse adapters ────────────────────────────────────────────────────────
    let adapters = [];
    if (adapterResult.status === 'fulfilled') {
        try {
            const raw = adapterResult.value.stdout.trim();
            let parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) parsed = [parsed]; // single result

            adapters = parsed
                .filter(a => a.Status !== 'Not Present' && a.Status !== 'NotPresent')
                .map(a => ({
                    name:        a.Name        || 'Unknown',
                    description: a.InterfaceDescription || '',
                    status:      _normaliseStatus(a.Status),
                    type:        _classifyAdapter(a.InterfaceDescription, a.PhysicalMediaType),
                }));
        } catch {}
    }

    // Fallback: parse `netsh interface show interface` if PowerShell failed
    if (adapters.length === 0) {
        adapters = await _getAdaptersNetsh();
    }

    // ── Parse saved WiFi profiles ─────────────────────────────────────────────
    let savedWifiProfiles = [];
    const hasWifi = adapters.some(a => a.type === 'wifi');
    if (hasWifi && profileResult.status === 'fulfilled') {
        const matches = [...profileResult.value.stdout.matchAll(/All User Profile\s+:\s+(.+)/g)];
        savedWifiProfiles = matches.map(m => m[1].trim()).filter(Boolean);
    }

    return { adapters, savedWifiProfiles };
}

/** Normalise PowerShell Status strings to consistent values */
function _normaliseStatus(raw) {
    const s = (raw || '').toLowerCase().replace(/\s/g, '');
    if (s === 'up')           return 'Up';
    if (s === 'disabled')     return 'Disabled';
    if (s === 'disconnected') return 'Disconnected';
    if (s === 'notpresent')   return 'NotPresent';
    return raw || 'Unknown';
}

/**
 * Classify adapter type from description + PhysicalMediaType.
 * PhysicalMediaType strings from Windows: '802.11', 'Native 802.11',
 * '802.3', 'Bluetooth', 'WirelessWan', etc.
 */
function _classifyAdapter(description, mediaType) {
    const d = (description || '').toLowerCase();
    const m = (mediaType   || '').toLowerCase();

    if (m.includes('802.11') || m.includes('native 802.11') ||
        d.includes('wi-fi')  || d.includes('wifi') || d.includes('wireless lan') ||
        d.includes('wlan')) {
        return 'wifi';
    }
    if (m.includes('wirelesswan') || m.includes('wireless wan') ||
        d.includes('mobile broadband') || d.includes('cellular') ||
        d.includes('lte') || d.includes('5g') || d.includes('mbb')) {
        return 'cellular';
    }
    if (m.includes('bluetooth') || d.includes('bluetooth')) {
        return 'bluetooth';
    }
    if (d.includes('rndis') || d.includes('usb ethernet') ||
        d.includes('usb tether') || d.includes('android') ||
        (d.includes('usb') && (d.includes('network') || d.includes('sharing')))) {
        return 'usb';
    }
    if (m.includes('802.3') || d.includes('ethernet') || d.includes('gigabit') ||
        d.includes('fast ethernet') || d.includes('realtek pcie') ||
        d.includes('intel ethernet') || d.includes('network adapter')) {
        return 'ethernet';
    }
    return 'other';
}

/** Fallback: parse netsh interface show interface (no PowerShell required) */
async function _getAdaptersNetsh() {
    try {
        const { stdout } = await execAsync('netsh interface show interface', { timeout: 5000 });
        const lines = stdout.split('\n').slice(3); // skip header rows
        const adapters = [];
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            // Columns: Admin State | State | Type | Interface Name
            const parts = trimmed.split(/\s{2,}/);
            if (parts.length < 4) continue;
            const [adminState, state, type, ...nameParts] = parts;
            const name = nameParts.join(' ').trim();
            if (type === 'Loopback' || type === 'Tunnel') continue; // skip virtual

            let status = 'Unknown';
            if (adminState === 'Disabled') status = 'Disabled';
            else if (state === 'Connected') status = 'Up';
            else if (state === 'Disconnected') status = 'Disconnected';

            adapters.push({
                name,
                description: name,
                status,
                type: _classifyAdapter(name, ''),
            });
        }
        return adapters;
    } catch {
        return [];
    }
}

// ── Adapter Enable (all types) ────────────────────────────────────────────────
/**
 * Enable any disabled adapter by name.
 * Tries PowerShell first (works without admin on most hardware),
 * then falls back to netsh (may need admin for some adapters).
 */
async function _enableAdapter(adapterName) {
    if (!adapterName) return { ok: false, error: 'No adapter name provided.' };

    // Try PowerShell Enable-NetAdapter (usually works without elevation)
    try {
        await execAsync(
            `powershell -NoProfile -Command "Enable-NetAdapter -Name '${adapterName.replace(/'/g, "''")}' -Confirm:$false"`,
            { timeout: 8000 }
        );
        await _sleep(1500);
        return { ok: true };
    } catch {}

    // Fallback: netsh interface set interface
    try {
        await execAsync(
            `netsh interface set interface "${adapterName}" admin=enabled`,
            { timeout: 6000 }
        );
        await _sleep(1500);
        return { ok: true };
    } catch (e) {
        return { ok: false, error: 'Could not enable adapter. Try Network Settings.' };
    }
}

// ── WiFi Connect (saved profiles) ─────────────────────────────────────────────
async function _connectWifiProfile(profileName) {
    try {
        await execAsync(`netsh wlan connect name="${profileName}"`, { timeout: 6000 });
        await _sleep(5000); // give connection time to establish
        const online = await _probeInternet();
        return { ok: true, online };
    } catch (e) {
        return { ok: false, error: e.message };
    }
}

function _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── IPC Push ──────────────────────────────────────────────────────────────────
function _send(channel, payload) {
    try {
        if (_mainWindow && !_mainWindow.isDestroyed()) {
            _mainWindow.webContents.send(channel, payload);
        }
    } catch {}
}

// ── Shared Poller ─────────────────────────────────────────────────────────────
function _ensurePollerRunning() {
    if (_sharedIntervalId !== null) return;

    _sharedIntervalId = setInterval(async () => {
        const pollingSessions = [];
        for (const [id, s] of _sessions) {
            if (s.phase === 'poll') pollingSessions.push(id);
        }
        if (pollingSessions.length === 0) { _disarmPoller(); return; }
        if (_probeInFlight) return;

        _probeInFlight = true;
        try {
            const online = await _probeInternetFast(); // pre-screened, skips TCP if OS says no route
            if (!online) {
                console.log(`[NetworkMonitor] Lost. Notifying ${pollingSessions.length} session(s).`);
                _disarmPoller();
                for (const sessionId of pollingSessions) {
                    const s = _sessions.get(sessionId);
                    if (s) { s.phase = 'gate'; _send('net:lost', { sessionId }); _runGate(sessionId); }
                }
            }
        } finally { _probeInFlight = false; }
    }, POLL_INTERVAL_MS);

    console.log(`[NetworkMonitor] Shared poller armed (${POLL_INTERVAL_MS / 1000}s).`);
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
    if (anyPolling) _ensurePollerRunning(); else _disarmPoller();
}

// ── Gate Auto-Recovery Poller ─────────────────────────────────────────────────
/**
 * Runs every 10s while any session is in 'gate' phase.
 * Auto-pushes net:online the moment internet comes back — no Retry click needed.
 * Shares the same _probeInFlight guard with the regular poller.
 */
function _ensureGatePollerRunning() {
    if (_gateIntervalId !== null) return;

    _gateIntervalId = setInterval(async () => {
        const gateSessions = [];
        for (const [id, s] of _sessions) {
            if (s.phase === 'gate') gateSessions.push(id);
        }
        if (gateSessions.length === 0) { _disarmGatePoller(); return; }
        if (_probeInFlight) return;

        _probeInFlight = true;
        try {
            const online = await _probeInternetFast(); // pre-screened, skips TCP if OS says no route
            if (online) {
                console.log(`[NetworkMonitor] Auto-detected internet. Notifying ${gateSessions.length} session(s).`);
                _disarmGatePoller();
                for (const sessionId of gateSessions) {
                    const s = _sessions.get(sessionId);
                    if (s && s.phase === 'gate') {
                        s.phase = 'poll';
                        _send('net:online', { sessionId });
                    }
                }
                _syncPoller(); // arm regular 25s poller now sessions are online
            }
            // Still offline — keep gate poller ticking
        } finally { _probeInFlight = false; }
    }, GATE_POLL_INTERVAL_MS);

    console.log(`[NetworkMonitor] Gate auto-recovery poller armed (${GATE_POLL_INTERVAL_MS / 1000}s).`);
}

function _disarmGatePoller() {
    if (_gateIntervalId !== null) {
        clearInterval(_gateIntervalId);
        _gateIntervalId = null;
        console.log('[NetworkMonitor] Gate poller disarmed.');
    }
}

function _syncGatePoller() {
    const anyGating = [..._sessions.values()].some(s => s.phase === 'gate');
    if (anyGating) _ensureGatePollerRunning(); else _disarmGatePoller();
}

async function _runGate(sessionId) {
    if (!_sessions.has(sessionId)) return;
    const session = _sessions.get(sessionId);
    session.phase = 'gate';

    const online = await _probeInternet();
    if (!_sessions.has(sessionId)) return;

    if (online) {
        session.phase = 'poll';
        _send('net:online', { sessionId });
        console.log(`[NetworkMonitor] Online. Session: ${sessionId}`);
        _syncPoller();
        _syncGatePoller(); // disarm gate poller if no more offline sessions
    } else {
        _send('net:offline', { sessionId });
        console.log(`[NetworkMonitor] Offline. Session: ${sessionId}.`);
        _syncPoller();
        _syncGatePoller(); // arm 10s auto-recovery poller
    }
}

// ── Public API ────────────────────────────────────────────────────────────────
function start(sessionId) {
    if (_sessions.has(sessionId)) return;
    _sessions.set(sessionId, { phase: 'gate' });
    console.log(`[NetworkMonitor] Starting session: ${sessionId}`);
    _runGate(sessionId);
}

function stop(sessionId) {
    if (!_sessions.has(sessionId)) return;
    _sessions.delete(sessionId);
    console.log(`[NetworkMonitor] Session stopped: ${sessionId}`);
    _syncPoller();
    _syncGatePoller();
}

function openNetworkSettings() {
    const { shell } = require('electron');
    if (process.platform === 'win32') {
        shell.openExternal('ms-settings:network').catch(() => {});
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
        _disarmGatePoller();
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

    ipcMain.handle('net:retry', async (_e, { sessionId } = {}) => {
        if (!sessionId) return { ok: false, error: 'Missing sessionId' };
        if (!_sessions.has(sessionId)) return { ok: false, error: 'Unknown session' };
        const session = _sessions.get(sessionId);
        if (session.phase === 'poll') return { ok: true, online: true };

        const online = await _probeInternet();
        if (!_sessions.has(sessionId)) return { ok: false, error: 'Session stopped' };
        if (online) { session.phase = 'poll'; _send('net:online', { sessionId }); _syncPoller(); }
        else         { _send('net:offline', { sessionId }); }
        return { ok: true, online };
    });

    ipcMain.handle('net:check',         async () => ({ online: await _probeInternet() }));
    ipcMain.handle('net:open-settings',       () => { openNetworkSettings(); });

    // Network management
    ipcMain.handle('net:network-status', async ()                        => _getNetworkStatus());
    ipcMain.handle('net:adapter-enable', async (_e, { adapterName } = {}) => _enableAdapter(adapterName));
    ipcMain.handle('net:wifi-connect',   async (_e, { profileName }  = {}) => {
        if (!profileName) return { ok: false, error: 'Missing profileName' };
        return _connectWifiProfile(profileName);
    });

    console.log('[NetworkMonitor] IPC handlers registered.');
}

module.exports = { initNetworkMonitor, start, stop, openNetworkSettings };
