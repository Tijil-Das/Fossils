const { app, BrowserWindow, ipcMain, dialog, globalShortcut, shell, protocol, net } = require('electron');
app.commandLine.appendSwitch('font-render-hinting', 'medium');
app.commandLine.appendSwitch('high-dpi-support', '1');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const path = require('path');
const appStartTime = Date.now();

// Prevent native Electron crash/error dialogs for network errors and uncaught exceptions
process.on('uncaughtException', (error) => {
    const isNetworkError = error && (
        error.code === 'ECONNRESET' ||
        error.code === 'EPIPE' ||
        error.code === 'ETIMEDOUT' ||
        error.code === 'ECONNREFUSED' ||
        error.message?.includes('connection reset') ||
        error.message?.includes('peer') ||
        error.message?.includes('EPIPE')
    );
    if (isNetworkError) {
        console.warn('[Main Process] Swallowed expected background network/socket error:', error.message || error);
        return;
    }
    console.error('[Main Process] Uncaught Exception:', error);
});

process.env['ELECTRON_DISABLE_SECURITY_WARNINGS'] = 'true';
// Ensure Taskbar Grouping
app.setAppUserModelId('com.tijil.orbit');

// ============================================
// DEEP LINKING (orbit://)
// ============================================
let puterAuthResolver = null;

if (process.defaultApp) {
    if (process.argv.length >= 2) {
        app.setAsDefaultProtocolClient('orbit', process.execPath, [path.resolve(process.argv[1])]);
    }
} else {
    app.setAsDefaultProtocolClient('orbit');
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
    process.exit(0);
} else {
    app.on('second-instance', (event, commandLine, workingDirectory) => {
        // Focus the primary instance
        const windows = BrowserWindow.getAllWindows();
        if (windows.length > 0) {
            const mainWindow = windows[0];
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }

        // Handle deep link on Windows / Linux
        const url = commandLine.find(arg => arg.startsWith('orbit://'));
        if (url) handleDeepLink(url);
    });
}

app.on('open-url', (event, url) => {
    // Handle deep link on macOS
    event.preventDefault();
    handleDeepLink(url);
});

function handleDeepLink(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        // OAuth deep link handler
        if (parsed.protocol === 'orbit:' && (parsed.hostname === 'auth' || parsed.pathname.includes('/auth/callback'))) {
            const hash = new URLSearchParams(parsed.hash.slice(1));
            const query = parsed.searchParams;
            const paramsStr = hash.toString() || query.toString();

            if (paramsStr && mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('auth-callback', paramsStr);
            }
        }
        console.log('[Main] Received deep link:', rawUrl);
    } catch (e) {
        console.error('[Main] Failed to parse incoming deep link payload properly.', e);
    }
}
const http = require('http');
const { URL } = require('url');

let authServer = null;

function startAuthServer(mainWindow) {
    return new Promise((resolve) => {
        authServer = http.createServer((req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1:54321');
            const code = url.searchParams.get('code');
            const accessToken = url.searchParams.get('access_token');

            if (url.pathname === '/token') {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('auth-callback', url.searchParams.toString());
                }
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: true }));
                stopAuthServer();
                return;
            }

            if (code || accessToken) {
                // Send the full query string to the renderer
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('auth-callback', url.searchParams.toString());
                }
                res.writeHead(302, { 'Location': 'https://orbit-software-site.pages.dev/auth-success' });
                res.end();
                stopAuthServer();
            } else {
                // Hash fragment case â€” extract it client-side and POST it back
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(`
          <!DOCTYPE html>
          <html>
            <body>
              <script>
                // extract tokens from hash and send to electron via fetch first
                const hash = new URLSearchParams(window.location.hash.slice(1));
                const access_token = hash.get('access_token');
                const refresh_token = hash.get('refresh_token');
                const provider_token = hash.get('provider_token');
                
                let params = new URLSearchParams();
                if (access_token) params.append('access_token', access_token);
                if (refresh_token) params.append('refresh_token', refresh_token);
                if (provider_token) params.append('provider_token', provider_token);

                // send tokens to local server via GET so server can pick them up
                fetch('http://127.0.0.1:54321/token?' + params.toString())
                  .then(() => {
                    window.location.replace('https://orbit-software-site.pages.dev/auth-success');
                  }).catch(() => {
                    window.location.replace('https://orbit-software-site.pages.dev/auth-success');
                  });
              </script>
            </body>
          </html>
        `);
            }
        });

        authServer.listen(54321, '127.0.0.1', () => {
            resolve(null);
        });
    });
}

function stopAuthServer() {
    if (authServer) {
        authServer.close();
        authServer = null;
    }
}

const fs = require('fs');
const { autoUpdater } = require('electron-updater');

// Configure Auto Updater
autoUpdater.autoDownload = true;
autoUpdater.logger = console;

const Store = require('electron-store');
let FocusManager = require('./focusManager.cjs');
let PacManager = require('./pacManager.cjs');

let focusManager = new FocusManager();
let pacManager = new PacManager();

const { setupGeminiChat, init: initGeminiChat, clearChatContext: clearChatContextFn } = require('./geminiChat.cjs');
const keyManager = require('./keyManager.cjs');
const googleAuth = require('./googleAuth.cjs');
const dbModule = require('./db.cjs');
const accPwd = require('./accountPassword.cjs');
const resourceCache = require('./resourceCache.cjs');
const { checkOllamaInstalled, checkOllamaRunning, startOllamaServe, killAndRestartOllamaServe, getInstalledModels, getOllamaGpuInfo, pullModel, chatStream } = require('./ollama.cjs');
const { initFeedEngine } = require('./feedEngine.cjs');
const { initNetworkMonitor } = require('./networkMonitor.cjs');

const vaultManager = require('./vaultManager.cjs');
const {
    THUMB_VAULT_CAP,
    THUMB_PRUNE_TRIGGER,
    GEMINI_MAX_RETRIES,
    D1_QUERY_TIMEOUT_MS,
    D1_PARAMETER_LIMIT,
    D1_BATCH_CHUNK_SIZE,
    FEED_FALLBACK_DISCOVERY_LIMIT,
    PUBLISHER_LIST_LIMIT,
    SHORT_CODE_SUGGESTION_LIMIT
} = require('./values.cjs');
const { fetchUserDp, fetchUserDpBatch } = require('./userDpFetcher.cjs');
const { fetchUserName, fetchUserNameBatch } = require('./userNameFetcher.cjs');
const { initNetworkingIpc } = require('./networkingIpc.cjs');
const { initResourceSharingIpc } = require('./resourceSharingIpc.cjs');
const { registerOfficeConverterIpc } = require('./officeConverter.cjs');
const { registerCodeSpaceIpc } = require('./codeSpace/codeSpaceIpc.cjs');

// Feed Engine will be initialized after app is ready

// ============================================
// TURSO DISCOVERY DB (User -> Devices)
// ============================================
const { createClient: createTursoClient } = require('@libsql/client');
const { execSync } = require('child_process');
const crypto = require('crypto');
const os = require('os');

console.info('[Sovereign-Mode] Google purged. Orbit is now pure P2P Nostr Signaling.');

let currentUserId = null;

function getHardwareId() {
    let rawId = '';
    try {
        if (process.platform === 'win32') {
            rawId = execSync('wmic baseboard get serialnumber', { encoding: 'utf8' }).split('\n')[1].trim();
        } else if (process.platform === 'darwin') {
            const out = execSync('ioreg -rd1 -c IOPlatformExpertDevice | grep IOPlatformUUID', { encoding: 'utf8' });
            const match = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
            if (match) rawId = match[1];
        } else if (process.platform === 'linux') {
            rawId = execSync('cat /sys/class/dmi/id/board_serial', { encoding: 'utf8' }).trim();
        }
    } catch (e) {
        console.warn('[Main] Hardware ID native fetch failed, using fallback.');
    }

    if (!rawId || rawId.toLowerCase().includes('o.e.m') || rawId.toLowerCase() === 'default string') {
        try {
            // Fallback: CPU + MAC address combo
            const cpus = os.cpus().map(c => c.model).join('');
            let mac = '';
            if (process.platform === 'win32') {
                mac = execSync('getmac', { encoding: 'utf8' }).split('\n')[3].trim().split(' ')[0];
            } else {
                mac = execSync('ifconfig | grep -o -E "([[:xdigit:]]{1,2}:){5}[[:xdigit:]]{1,2}" | head -n 1', { encoding: 'utf8' }).trim();
            }
            rawId = cpus + mac;
        } catch (e) {
            rawId = os.hostname();
        }
    }

    return crypto.createHash('sha256').update(rawId).digest('hex');
}

function getOrCreateMachineId() {
    let machineId = globalStore.get('machineId');
    if (!machineId) {
        machineId = getHardwareId();
        globalStore.set('machineId', machineId);
    }

    // Ensure the ID is backed up to a permanent, easily accessible text file
    try {
        const fs = require('fs');
        const idFilePath = path.join(app.getPath('userData'), 'registered_device_id.txt');
        if (!fs.existsSync(idFilePath) || fs.readFileSync(idFilePath, 'utf8') !== machineId) {
            fs.writeFileSync(idFilePath, machineId, 'utf8');
        }
    } catch (e) {
        console.error('[Main] Failed to write machineId to text file:', e);
    }

    return machineId;
}

/**
 * Returns a fresh Turso client for the devices DB.
 * Token is decrypted in-scope from the encrypted token file; the
 * plaintext string lives only inside this function call.
 */
async function getTursoDiscoveryClient() {
    const cfg = vaultManager.getTursoConfig('devices');
    if (!cfg?.url) { console.warn('[Turso] turso_devices config missing from vault.'); return null; }
    return createTursoClient({ url: cfg.url, authToken: cfg.token || '' });
}

// Allow renderer to set user ID and trigger registration if token is ready
ipcMain.on('set-current-user', async (event, userId) => {
    if (currentUserId !== userId) {
        currentUserId = userId;
        globalStore.set('currentUserId', userId); // For reference

        if (userId) {
            // Upsert Device ID into Turso
            let machineId = getOrCreateMachineId();

            const turso = await getTursoDiscoveryClient();
            if (turso) {
                try {
                    await turso.execute({
                        sql: `INSERT OR REPLACE INTO devices (user_id, device_id) VALUES (?, ?)`,
                        args: [userId, machineId]
                    });
                    console.log(`[Main] Device ${machineId} registered for user ${userId} in Turso.`);
                } catch (err) {
                    console.error('[Main] Failed to register device in Turso:', err.message);
                } finally {
                    try { await turso.close?.(); } catch (_) { }
                }
            }
        }
    }
});

ipcMain.handle('get-devices-for-users', async (event, targetUserIds) => {
    if (!targetUserIds || !Array.isArray(targetUserIds) || targetUserIds.length === 0) return {};
    const turso = await getTursoDiscoveryClient();
    if (!turso) return {};
    try {
        const placeholders = targetUserIds.map(() => '?').join(',');
        const rs = await turso.execute({
            sql: `SELECT user_id, device_id FROM devices WHERE user_id IN (${placeholders})`,
            args: targetUserIds
        });

        // Group by user_id
        const userDevices = {};
        for (const id of targetUserIds) userDevices[id] = [];

        for (const row of rs.rows) {
            if (row.user_id && row.device_id) {
                userDevices[row.user_id].push(row.device_id);
            }
        }
        return userDevices;
    } catch (e) {
        console.error('[Turso] Failed to fetch devices for users:', e);
        return {};
    } finally {
        try { await turso.close?.(); } catch (_) { }
    }
});

ipcMain.handle('clear-session', async () => {
    console.log('[Main] Clearing session data...');

    // Cleanup Turso Discovery Record
    if (currentUserId) {
        const machineId = getOrCreateMachineId();
        const turso = await getTursoDiscoveryClient();
        if (turso) {
            try {
                await turso.execute({
                    sql: `DELETE FROM devices WHERE device_id = ?`,
                    args: [machineId]
                });
                console.log(`[Main] Device ${machineId} removed from Turso directory.`);
            } catch (err) {
                console.error('[Main] Failed to remove device from Turso:', err.message);
            } finally {
                try { await turso.close?.(); } catch (_) { }
            }
        }
    }

    currentUserId = null;
    globalStore.delete('currentUserId');
    return { success: true };
});

ipcMain.handle('get-device-id', () => {
    return getOrCreateMachineId();
});

ipcMain.handle('get-app-start-time', () => {
    return appStartTime;
});

let phoneServer = null;
let phoneFileLock = Promise.resolve();

// ── Camera Signaling (port 3728, renderer owns the RTCPeerConnection) ─────────
let cameraSignalingServer = null;
let _camState = { offerSdp: null, answerData: null };

ipcMain.handle('camera:start-server', async () => {
    const http = require('http');
    const { createSocket } = require('dgram');

    // Close any existing camera signaling server
    if (cameraSignalingServer) {
        try { cameraSignalingServer.close(); } catch (_) {}
        cameraSignalingServer = null;
    }
    _camState = { offerSdp: null, answerData: null };

    // Resolve local LAN IP
    let localIp = '127.0.0.1';
    try {
        localIp = await new Promise((res, rej) => {
            const s = createSocket('udp4');
            s.connect(80, '8.8.8.8', () => { res(s.address().address); s.close(); });
            s.on('error', rej);
        });
    } catch (_) {}

    const sessionId = require('crypto').randomUUID();

    // Spin up a tiny signaling-only server on port 3728
    cameraSignalingServer = await new Promise((res, rej) => {
        const srv = http.createServer((req, resp) => {
            resp.setHeader('Access-Control-Allow-Origin', '*');
            resp.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
            resp.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            resp.setHeader('Access-Control-Allow-Private-Network', 'true');
            if (req.method === 'OPTIONS') { resp.writeHead(200); return resp.end(); }

            const urlObj = new URL(req.url, `http://${req.headers.host}`);

            if (req.method === 'GET' && urlObj.pathname === '/webrtc/offer') {
                if (!_camState.offerSdp) { resp.writeHead(404); return resp.end('No offer yet'); }
                resp.writeHead(200, { 'Content-Type': 'application/json' });
                return resp.end(JSON.stringify({ sdp: _camState.offerSdp, type: 'offer' }));
            }

            if (req.method === 'POST' && urlObj.pathname === '/webrtc/answer') {
                let body = '';
                req.on('data', c => { body += c; if (body.length > 65536) req.destroy(); });
                req.on('end', () => {
                    try {
                        _camState.answerData = JSON.parse(body);
                        resp.writeHead(200); resp.end('OK');
                        if (mainWindow && !mainWindow.isDestroyed()) {
                            mainWindow.webContents.send('camera:answer-received', _camState.answerData);
                        }
                    } catch (e) { resp.writeHead(500); resp.end('Error'); }
                });
                return;
            }

            resp.writeHead(404); resp.end('Not found');
        });
        srv.listen(3728, '0.0.0.0', () => res(srv));
        srv.on('error', rej);
    });

    return { success: true, localIp, sessionId };
});

ipcMain.handle('camera:store-offer', async (event, { offerSdp }) => {
    _camState.offerSdp = offerSdp;
    return { success: true };
});

ipcMain.handle('camera:save-photo', async (event, { accountName, dataUrl, filename }) => {
    try {
        const base64 = dataUrl.replace(/^data:[a-zA-Z0-9\/+-]+;base64,/, '');
        const buffer = Buffer.from(base64, 'base64');
        const fs = require('fs');
        const path = require('path');
        const userDataPath = app.getPath('userData');
        const photoDir = path.join(userDataPath, 'Photos', accountName);
        if (!fs.existsSync(photoDir)) fs.mkdirSync(photoDir, { recursive: true });
        
        let finalFilename = filename;
        if (!finalFilename) {
            finalFilename = `photo-${Date.now()}.jpg`;
        } else if (!finalFilename.toLowerCase().endsWith('.pdf')) {
            finalFilename += '.pdf'; // Ensure it has a pdf extension if provided
        }

        const filePath = path.join(photoDir, finalFilename);
        fs.writeFileSync(filePath, buffer);
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('photo-received', { filePath, filename: finalFilename });
        }
        return { success: true, filePath, filename: finalFilename };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('start-phone-server', (event, { accountName, sessionId }) => {
    return new Promise(async (resolve, reject) => {
        if (phoneServer) {
            if (phoneServer.timeoutTimer) clearTimeout(phoneServer.timeoutTimer);
            phoneServer.close();
            phoneServer = null;
        }

        const os = require('os');
        const fs = require('fs');
        const path = require('path');
        const http = require('http');
        const { createSocket } = require('dgram');

        let localIp = '127.0.0.1';
        try {
            localIp = await new Promise((res, rej) => {
                const socket = createSocket('udp4');
                socket.connect(80, '8.8.8.8', () => {
                    const ip = socket.address().address;
                    socket.close();
                    res(ip);
                });
                socket.on('error', rej);
            });
        } catch (err) {
            console.error('UDP IP resolution failed, falling back to localhost:', err);
        }

        phoneServer = http.createServer((req, res) => {
            phoneServer.setTimeout(30000); // Drop abandoned sockets after 30s

            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            res.setHeader('Access-Control-Allow-Private-Network', 'true');

            if (req.method === 'OPTIONS') {
                res.writeHead(200);
                return res.end();
            }

            const urlObj = new URL(req.url, `http://${req.headers.host}`);

            if (req.method === 'GET' && urlObj.pathname === '/firebase-messaging-sw.js') {
                res.writeHead(200, { 'Content-Type': 'application/javascript' });
                return res.end(`
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyDqaGtjZrP8rHz9Jk2dU9IdqkUnG04QVHc",
  authDomain: "orbit-site-reviews.firebaseapp.com",
  projectId: "orbit-site-reviews",
  storageBucket: "orbit-site-reviews.firebasestorage.app",
  messagingSenderId: "321122994240",
  appId: "1:321122994240:web:027e1b67bb9f187f69f7a5",
  measurementId: "G-4N1CNKZ675"
});

// onBackgroundMessage intentionally omitted — FCM auto-displays the notification
// when the payload contains a 'notification' field. Manual showNotification would cause duplicates.


self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || 'https://orbit-software-site.pages.dev';
  
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url.includes('orbit-software-site.pages.dev') && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
`);
            }

            if (req.method === 'GET' && urlObj.pathname === '/connect/register') {
                phoneFileLock = phoneFileLock.catch(() => { }).then(() => {
                    try {
                        const data = {
                            phoneName: urlObj.searchParams.get('phoneName'),
                            fcmToken: urlObj.searchParams.get('fcmToken'),
                            sessionId: urlObj.searchParams.get('sessionId')
                        };

                        if (!data.fcmToken || data.sessionId !== sessionId) {
                            res.writeHead(403);
                            return res.end('Invalid session ID');
                        }

                        const userDataPath = app.getPath('userData');
                        const targetDir = path.join(userDataPath, 'Data', accountName);
                        if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
                        const filePath = path.join(targetDir, 'phone_connections.json');

                        let connections = [];
                        if (fs.existsSync(filePath)) {
                            connections = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                        }

                        connections.push({
                            phoneName: data.phoneName,
                            fcmToken: data.fcmToken,
                            connectedAt: new Date().toISOString()
                        });

                        fs.writeFileSync(filePath, JSON.stringify(connections, null, 2));

                        if (mainWindow && !mainWindow.isDestroyed()) {
                            mainWindow.webContents.send('phone-connected', { phoneName: data.phoneName });
                        }

                        // 303 Redirect to success page
                        res.writeHead(303, { 'Location': 'https://orbit-software-site.pages.dev/auth-success.html' });
                        res.end();

                        // Delay closing the server to allow the success page to load
                        setTimeout(() => {
                            if (phoneServer) {
                                if (phoneServer.timeoutTimer) clearTimeout(phoneServer.timeoutTimer);
                                phoneServer.close();
                                phoneServer = null;
                            }
                        }, 2000);
                    } catch (e) {
                        res.writeHead(500);
                        res.end('Error');
                    }
                });
            } else if (req.method === 'GET' && urlObj.pathname === '/connect/success') {
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(`
                    <!DOCTYPE html>
                    <html lang="en">
                    <head>
                        <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
                        <title>Connected</title>
                        <style>body { background-color: #000; color: #fff; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; text-align: center; }</style>
                    </head>
                    <body>
                        <div><h2>✅ Phone connected!</h2><p>You can securely close this tab.</p></div>
                    </body>
                    </html>
                `);
            } else {
                res.writeHead(404);
                res.end('Not found');
            }
        });

        phoneServer.listen(3727, '0.0.0.0', () => {
            const url = `https://orbit-software-site.pages.dev/connect.html?session=${sessionId}&callback=http://${localIp}:3727/connect/register`;
            resolve(url);

            phoneServer.timeoutTimer = setTimeout(() => {
                if (phoneServer) {
                    phoneServer.close();
                    phoneServer = null;
                }
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('phone-server-timeout');
                }
            }, 3 * 60 * 1000);
        });

        phoneServer.on('error', (err) => {
            console.error('Phone server error:', err);
            if (err.code === 'EADDRINUSE') {
                reject(new Error('Port 3727 is in use'));
            } else {
                reject(err);
            }
        });
    });
});

ipcMain.handle('get-phones', async (event, { accountName }) => {
    return new Promise((resolve) => {
        phoneFileLock = phoneFileLock.catch(() => { }).then(() => {
            const fs = require('fs');
            const path = require('path');
            const userDataPath = app.getPath('userData');
            const targetDir = path.join(userDataPath, 'Data', accountName);
            const filePath = path.join(targetDir, 'phone_connections.json');
            if (!fs.existsSync(filePath)) return resolve({ success: true, phones: [] });
            try {
                const connections = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                resolve({ success: true, phones: connections });
            } catch (e) {
                resolve({ success: false, error: e.message });
            }
        });
    });
});

ipcMain.handle('remove-phone', async (event, { accountName, fcmToken }) => {
    return new Promise((resolve) => {
        phoneFileLock = phoneFileLock.catch(() => { }).then(() => {
            const fs = require('fs');
            const path = require('path');
            const userDataPath = app.getPath('userData');
            const targetDir = path.join(userDataPath, 'Data', accountName);
            const filePath = path.join(targetDir, 'phone_connections.json');
            if (!fs.existsSync(filePath)) return resolve({ success: true });
            try {
                let connections = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                connections = connections.filter(c => c.fcmToken !== fcmToken);
                fs.writeFileSync(filePath, JSON.stringify(connections, null, 2));
                resolve({ success: true });
            } catch (e) {
                resolve({ success: false, error: e.message });
            }
        });
    });
});

ipcMain.handle('send-to-phone', async (event, { accountName, title, body, url }) => {
    try {
        const fs = require('fs');
        const path = require('path');
        const { GoogleAuth } = require('google-auth-library');

        const userDataPath = app.getPath('userData');
        const targetDir = path.join(userDataPath, 'Data', accountName);
        const filePath = path.join(targetDir, 'phone_connections.json');

        if (!fs.existsSync(filePath)) {
            return { success: false, error: "No phones connected" };
        }

        const connections = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (connections.length === 0) {
            return { success: false, error: "No phones connected" };
        }

        const fcmToken = connections[0].fcmToken;
        const adminKeyPath = path.join(__dirname, 'firebase-admin.json');
        let authOptions = {
            scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
        };
        try {
            const serviceAccount = JSON.parse(fs.readFileSync(adminKeyPath, 'utf8'));
            authOptions.credentials = {
                client_email: serviceAccount.client_email,
                private_key: serviceAccount.private_key,
            };
            authOptions.projectId = serviceAccount.project_id;
        } catch(e) {
            console.error('Missing or invalid firebase-admin.json bundle:', e);
            return { success: false, error: 'Firebase admin config missing' };
        }
        
        const auth = new GoogleAuth(authOptions);

        const authPromise = auth.getAccessToken();
        const authTimeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Auth timeout')), 10000));
        const accessToken = await Promise.race([authPromise, authTimeout]);

        const controller = new AbortController();
        const fetchTimeout = setTimeout(() => controller.abort(), 10000);

        const response = await fetch('https://fcm.googleapis.com/v1/projects/orbit-site-reviews/messages:send', {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                message: {
                    token: fcmToken,
                    data: { 
                        title: title || "Orbit", 
                        body: body || "Tap to open",
                        url: url || "https://orbit-software-site.pages.dev" 
                    },
                    webpush: {
                        headers: {
                            Urgency: "high"
                        }
                    }
                }
            })
        });

        clearTimeout(fetchTimeout);

        const bodyText = await response.text();
        console.log('--- FCM API RESPONSE ---');
        console.log('Status Code:', response.status);
        console.log('Response Body:', bodyText);
        console.log('------------------------');

        if (!response.ok) {
            const errText = bodyText;
            if (errText.includes('UNREGISTERED')) {
                phoneFileLock = phoneFileLock.catch(() => { }).then(() => {
                    if (!fs.existsSync(filePath)) return;
                    try {
                        let c = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                        c = c.filter(x => x.fcmToken !== fcmToken);
                        fs.writeFileSync(filePath, JSON.stringify(c, null, 2));
                    } catch (e) { }
                });
            }
            throw new Error(`FCM Error: ${response.status} ${errText}`);
        }

        return { success: true };
    } catch (error) {
        console.error('Send to phone error:', error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('open-path', async (event, filePath) => {
    const { shell } = require('electron');
    shell.showItemInFolder(filePath);
    return { success: true };
});

// ─────────────────────────────────────────────────────────────────────────────
// phone:notify-planner
// Opens a Cloudflare tunnel window, sends an FCM push to the connected Android
// phone with the tunnel URL embedded, then listens for the phone's Accept POST
// and forwards the ACK back to the renderer.
//
// Payload: { accountName, title, body }
// Returns: { success, reason? }   (reason: 'no-phone' | 'fcm-error' | 'tunnel-error')
// ─────────────────────────────────────────────────────────────────────────────
ipcMain.handle('phone:notify-planner', async (event, { accountName, title, body }) => {
    try {
        const fs = require('fs');
        const path = require('path');
        const { GoogleAuth } = require('google-auth-library');
        const { startTunnelWindow } = require('./tunnelWindow.cjs');

        // 1. Check phone is connected
        const userDataPath = app.getPath('userData');
        const targetDir = path.join(userDataPath, 'Data', accountName);
        const filePath = path.join(targetDir, 'phone_connections.json');

        if (!fs.existsSync(filePath)) {
            console.log('[phone:notify-planner] No phone_connections.json found for account:', accountName);
            return { success: false, reason: 'no-phone' };
        }
        let connections;
        try {
            connections = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        } catch (e) {
            return { success: false, reason: 'no-phone', error: 'Invalid phone_connections.json' };
        }
        if (!connections || connections.length === 0) {
            console.log('[phone:notify-planner] No connections in phone_connections.json');
            return { success: false, reason: 'no-phone' };
        }
        const fcmToken = connections[0].fcmToken;
        if (!fcmToken) {
            return { success: false, reason: 'no-phone', error: 'No FCM token in connection' };
        }
        console.log('[phone:notify-planner] Phone found, starting tunnel…');

        // 2. Start tunnel window — hard 30s timeout so this never hangs the IPC call
        const result = await Promise.race([
            new Promise((resolve) => {
                // Monkey-patch startTunnelWindow to capture server/tunnel errors.
                // We wrap it so that if the HTTP server fails (e.g. EADDRINUSE),
                // we resolve immediately with an error instead of hanging forever.
                const http = require('http');
                const originalListen = http.Server.prototype.listen;

                // Intercept the next http.Server.listen call to attach a one-shot
                // error handler that resolves our promise.
                let listenIntercepted = false;
                http.Server.prototype.listen = function (...args) {
                    if (!listenIntercepted) {
                        listenIntercepted = true;
                        this.once('error', (err) => {
                            console.error('[phone:notify-planner] HTTP server listen error:', err.message);
                            http.Server.prototype.listen = originalListen; // restore
                            resolve({ success: false, reason: 'tunnel-error', error: err.message });
                        });
                    }
                    http.Server.prototype.listen = originalListen; // restore before calling
                    return originalListen.call(this, ...args);
                };

                startTunnelWindow(
                    // onTunnelReady(url)
                    async (tunnelUrl) => {
                        try {
                            const adminKeyPath = path.join(__dirname, 'firebase-admin.json');
                            let authOptions = {
                                scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
                            };
                            try {
                                const serviceAccount = JSON.parse(fs.readFileSync(adminKeyPath, 'utf8'));
                                authOptions.credentials = {
                                    client_email: serviceAccount.client_email,
                                    private_key: serviceAccount.private_key,
                                };
                                authOptions.projectId = serviceAccount.project_id;
                            } catch (e) {
                                console.error('[phone:notify-planner] firebase-admin.json error:', e.message);
                                resolve({ success: false, reason: 'fcm-error', error: 'Firebase admin config missing or invalid' });
                                return;
                            }

                            const auth = new GoogleAuth(authOptions);
                            const accessToken = await Promise.race([
                                auth.getAccessToken(),
                                new Promise((_, rej) => setTimeout(() => rej(new Error('Auth timeout')), 15000))
                            ]);

                            const controller = new AbortController();
                            const fetchTimeoutId = setTimeout(() => controller.abort(), 15000);

                            const response = await fetch('https://fcm.googleapis.com/v1/projects/orbit-site-reviews/messages:send', {
                                method: 'POST',
                                signal: controller.signal,
                                headers: {
                                    'Authorization': `Bearer ${accessToken}`,
                                    'Content-Type': 'application/json'
                                },
                                body: JSON.stringify({
                                    message: {
                                        token: fcmToken,
                                        data: {
                                            title: title || 'Orbit Planner',
                                            body: body || 'Tap to respond',
                                            tunnelUrl: tunnelUrl,
                                            type: 'planner'
                                        },
                                        webpush: { headers: { Urgency: 'high' } }
                                    }
                                })
                            });

                            clearTimeout(fetchTimeoutId);

                            if (!response.ok) {
                                const errText = await response.text();
                                console.error('[phone:notify-planner] FCM HTTP error:', response.status, errText);
                                resolve({ success: false, reason: 'fcm-error', error: `FCM ${response.status}: ${errText}` });
                                return;
                            }

                            console.log('[phone:notify-planner] FCM sent OK. Tunnel active for 3 min.');
                            resolve({ success: true, tunnelUrl });

                        } catch (err) {
                            console.error('[phone:notify-planner] onTunnelReady error:', err.message);
                            resolve({ success: false, reason: 'fcm-error', error: err.message });
                        }
                    },
                    // onResponseReceived — Android phone POSTed Accept
                    (data) => {
                        console.log('[phone:notify-planner] ACK from Android:', data);
                        if (mainWindow && !mainWindow.isDestroyed()) {
                            mainWindow.webContents.send('planner:android-ack', data);
                        }
                    }
                );
            }),

            // Hard 30-second timeout — ensures IPC never hangs
            new Promise((resolve) =>
                setTimeout(() => {
                    console.error('[phone:notify-planner] Timed out waiting for tunnel/FCM (30s)');
                    resolve({ success: false, reason: 'tunnel-error', error: 'Timed out (30s). Check if port 3000 is already in use, or if cloudflared binary is present.' });
                }, 30000)
            )
        ]);

        return result;
    } catch (error) {
        console.error('[phone:notify-planner] Unexpected error:', error.message);
        return { success: false, reason: 'tunnel-error', error: error.message };
    }
});

const { getFriendDeviceId } = require('./friendDeviceManager.cjs');

ipcMain.handle('get-friend-device-id', async (event, userId) => {
    return await getFriendDeviceId(userId);
});

ipcMain.handle('get-user-devices', async (event, userId) => {
    if (!userId) return { success: false, devices: [] };

    const turso = await getTursoDiscoveryClient();
    if (!turso) return { success: false, devices: [] };

    try {
        const result = await turso.execute({
            sql: `SELECT device_id FROM devices WHERE user_id = ?`,
            args: [userId]
        });
        const devices = result.rows.map(r => r.device_id);
        return { success: true, devices };
    } catch (err) {
        console.error('[Main] Failed to fetch user devices from Turso:', err.message);
        return { success: false, devices: [] };
    } finally {
        try { await turso.close?.(); } catch (_) { }
    }
});

ipcMain.handle('check-device-conflict', async (event, userId) => {
    if (!userId) return { hasConflict: false };

    const turso = await getTursoDiscoveryClient();
    if (!turso) return { hasConflict: false }; // Fail open if no DB

    try {
        const machineId = getOrCreateMachineId();
        const result = await turso.execute({
            sql: `SELECT device_id FROM devices WHERE user_id = ?`,
            args: [userId]
        });

        if (result.rows.length > 0) {
            const registeredDevice = result.rows[0].device_id;
            if (registeredDevice !== machineId) {
                return { hasConflict: true, conflictingDeviceId: registeredDevice, currentDeviceId: machineId };
            }
        }
        return { hasConflict: false };
    } catch (err) {
        console.error('[Main] Failed to check device conflict:', err.message);
        return { hasConflict: false };
    } finally {
        try { await turso.close?.(); } catch (_) { }
    }
});

ipcMain.handle('resolve-device-conflict', async (event, userId) => {
    if (!userId) return { success: false };

    const turso = await getTursoDiscoveryClient();
    if (!turso) return { success: false };

    try {
        const machineId = getOrCreateMachineId();
        // Delete all old instances of this user on any device
        await turso.execute({
            sql: `DELETE FROM devices WHERE user_id = ?`,
            args: [userId]
        });

        await turso.execute({
            sql: `INSERT OR REPLACE INTO devices (user_id, device_id) VALUES (?, ?)`,
            args: [userId, machineId]
        });
        console.log(`[Main] Conflict resolved: Device ${machineId} registered for user ${userId}.`);
        return { success: true };
    } catch (err) {
        console.error('[Main] Failed to resolve device conflict:', err.message);
        return { success: false };
    } finally {
        try { await turso.close?.(); } catch (_) { }
    }
});

// ============================================
// SUPABASE CLIENT (Main Process)
// Using user-scoped JWT authentication for RLS-compliant database operations.
// ============================================
const { createClient: createSupabaseClient } = require('@supabase/supabase-js');
const { getEnv } = require('./env.cjs');

const env = getEnv();

// Expose TURN/STUN config to the renderer (read from public/Credentials.env)
ipcMain.handle('get-turn-config', () => {
    return {
        stunUrl:    env.TURN_STUN_URL    || 'stun:stun.relay.metered.ca:80',
        turnUrlUdp: env.TURN_URL_UDP     || '',
        turnUrlTcp: env.TURN_URL_TCP     || '',
        username:   env.TURN_USERNAME    || '',
        credential: env.TURN_CREDENTIAL  || '',
    };
});

// Expose ONLY the anon key + URL to the renderer
ipcMain.handle('get-supabase-config', () => {
    const url = vaultManager.getSupabaseUrl();
    const anonKey = vaultManager.getSupabaseAnonKey();
    return {
        url: url ? url.replace(/\/$/, '') : null,
        anonKey: anonKey,
    };
});


// ═══════════════════════════════════════════════════════════════════════════════
// ── Profile Picture IPC ── (dp:load / dp:pick-file / dp:upload / dp:clear)
// ═══════════════════════════════════════════════════════════════════════════════

// dp:load  — local-first (disk → Turso on miss). Per-account, per-user isolation.
ipcMain.handle('dp:load', async (_event, { userId, size, accountName }) => {
    try {
        const { fetchAndCacheAccountDp } = require('./profilePictureManager.cjs');
        const dataUrl = await fetchAndCacheAccountDp({ userId, size, accountName });
        return { success: true, dataUrl: dataUrl ?? null };
    } catch (err) {
        console.error('[Main] dp:load error:', err.message);
        return { success: false, dataUrl: null, error: err.message };
    }
});

// dp:pick-file  — native file picker (jpg/jpeg only), returns metadata + base64 preview
ipcMain.handle('dp:pick-file', async () => {
    try {
        const { dialog } = require('electron');
        const sharp = require('sharp');
        const result = await dialog.showOpenDialog(
            typeof mainWindow !== 'undefined' && mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
            {
                title: 'Select Profile Picture',
                filters: [{ name: 'JPEG Images', extensions: ['jpg', 'jpeg'] }],
                properties: ['openFile'],
            }
        );
        if (result.canceled || !result.filePaths.length) return { canceled: true };

        const filePath = result.filePaths[0];
        const stat = require('fs').statSync(filePath);
        const meta = await sharp(filePath).metadata();
        const fileData = require('fs').readFileSync(filePath);

        return {
            canceled: false,
            width: meta.width ?? 0,
            height: meta.height ?? 0,
            sizeBytes: stat.size,
            base64Preview: `data:image/jpeg;base64,${fileData.toString('base64')}`,
        };
    } catch (err) {
        console.error('[Main] dp:pick-file error:', err.message);
        return { canceled: false, error: err.message };
    }
});

// dp:upload  — internet check → compress → Turso → local cache (atomic)
ipcMain.handle('dp:upload', async (_event, { userId, imageBase64, accountName }) => {
    try {
        const { processAndUploadDp } = require('./profilePictureManager.cjs');
        const dataUrl = await processAndUploadDp({ userId, imageBase64, accountName });
        return { success: true, dataUrl };
    } catch (err) {
        if (err.message === 'NO_INTERNET') {
            return { success: false, reason: 'NO_INTERNET' };
        }
        console.error('[Main] dp:upload error:', err.message);
        return { success: false, reason: 'ERROR', error: err.message };
    }
});

// dp:clear  — delete local DP cache for this user+account (call on sign-out)
ipcMain.handle('dp:clear', async (_event, { userId, accountName }) => {
    try {
        const { clearLocalDp } = require('./profilePictureManager.cjs');
        clearLocalDp(userId, accountName);
        return { success: true };
    } catch (err) {
        console.error('[Main] dp:clear error:', err.message);
        return { success: false, error: err.message };
    }
});


// ── Custom Google OAuth Login (Orbit sovereign auth system) ──────────────────
// Handles the full flow: local HTTP server → Google consent → auth code
// → CF Worker (token exchange + validation) → { jwt, email, name } returned to renderer.
// client_secret is held by the CF Worker only — never on the local machine.
ipcMain.handle('orbit:google-login', async () => {
    try {
        const { loginWithGoogle, resetReloginFlag } = require('./orbitAuth.cjs');
        const session = await loginWithGoogle();
        resetReloginFlag(); // clear the session-expired flag on successful re-login
        return { success: true, session };
    } catch (e) {
        const msg = e?.message || String(e);
        if (msg === 'CANCELLED' || msg === 'CANCELLED_PREVIOUS') {
            return { success: false, cancelled: true };
        }
        console.error('[Main] orbit:google-login failed:', msg);
        return { success: false, error: msg };
    }
});

ipcMain.handle('orbit:cancel-login', () => {
    try {
        const { cancelLogin } = require('./orbitAuth.cjs');
        cancelLogin();
    } catch (_) { }
    return { success: true };
});

// Renderer signals that the user acknowledged session expiry and wants to re-login.
// This is a no-op in the main process beyond calling refreshTokens() which is
// already idempotent — the real re-login happens via orbit:google-login.
ipcMain.handle('orbit:request-relogin', () => {
    try {
        const { refreshTokens } = require('./orbitAuth.cjs');
        refreshTokens();
    } catch (_) { }
    return { success: true };
});

// Return current user's Nostr keys decrypted in-scope.
// Renderer calls this; result is consumed immediately and never stored in state.
ipcMain.handle('get-nostr-keys', async () => {
    const nostr = vaultManager.getNostr();
    if (!nostr?.privateKeyHex) return null;
    return { privateKeyHex: nostr.privateKeyHex, publicKeyHex: nostr.publicKeyHex };
});

// Derive another user's (or device's) Nostr public key purely locally.
// nostr_salt is written to tokens.enc at login by the sign-in CF Worker.
// We read it via vaultManager.getNostrSalt() which targets tokens.enc directly.
// As a fallback, also try tokenManager.getDecryptedNostrSalt() (orbit-tokens.enc.json).
const _nostrPubkeyCache = new Map();
ipcMain.handle('get-nostr-pubkey-for-user', async (_event, { jwt, userId, deviceId = null }) => {
    const cacheKey = deviceId ? `${userId}:device:${deviceId}` : userId;
    if (_nostrPubkeyCache.has(cacheKey)) return _nostrPubkeyCache.get(cacheKey);

    // Primary: tokens.enc (written by sign-in CF Worker)
    let salt = vaultManager.getNostrSalt();
    // Fallback: orbit-tokens.enc.json (written by token-minter Worker, if it includes salt)
    if (!salt) {
        try {
            const { getDecryptedNostrSalt } = require('./tokenManager.cjs');
            salt = getDecryptedNostrSalt();
        } catch (_) {}
    }
    if (!salt) {
        throw new Error('[Main] Nostr salt not available. Please log out and log back in to sync the salt.');
    }

    const derivationString = deviceId
        ? `${userId}:device:${deviceId}:${salt}:0`
        : `${userId}:${salt}:0`;

    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update(derivationString).digest();

    // SECP256K1_N = FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141
    const SECP256K1_N = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141');
    let scalar = BigInt('0x' + hash.toString('hex'));
    scalar = ((scalar % (SECP256K1_N - 1n)) + 1n);

    // Convert scalar to 32-byte array for nostr-tools
    const skBytes = Uint8Array.from(Buffer.from(scalar.toString(16).padStart(64, '0'), 'hex'));

    // Dynamically import nostr-tools to get the public key
    const { getPublicKey } = await import('nostr-tools');
    const privateKeyHex = Buffer.from(skBytes).toString('hex');
    const publicKeyHex = getPublicKey(skBytes);

    const keys = { privateKeyHex, publicKeyHex };
    _nostrPubkeyCache.set(cacheKey, keys);
    return keys;
});



const isDev = process.env.NODE_ENV === 'development';


// Global Store instance pointing to Data/global.json
let globalStore = new Store({
    name: 'global',
    cwd: 'Data'
});


// ============================================
// STARTUP ACTION HANDLER (Robust File Operations)
// ============================================

// This function handles pending actions (account rename/delete) after app is ready
async function processPendingActions() {
    const pendingAction = globalStore.get('pendingAction');
    if (!pendingAction) return;

    console.log('[Main] Processing pending action at startup:', pendingAction);
    const { type, accountName, newName } = pendingAction;
    await executeAccountAction(type, accountName, newName);
    globalStore.delete('pendingAction');
}

/**
 * Executes a file-system account action (DELETE, RESET, RENAME)
 * Returns true if successful, false if a lock prevents it.
 */
/**
 * Returns (and lazily creates) a permanent UUID for the given account name.
 * The map is stored in global.json as { accountIds: { "Account 1": "uuid", ... } }.
 * The ID never changes even if the account is renamed; only the map key changes.
 */
function getOrCreateAccountId(name) {
    const ids = globalStore.get('accountIds') || {};
    if (ids[name]) return ids[name];
    const { randomUUID } = require('crypto');
    const id = randomUUID();
    ids[name] = id;
    globalStore.set('accountIds', ids);
    console.log(`[Main] Created new account ID for "${name}": ${id}`);
    return id;
}

async function executeAccountAction(type, accountName, newName = null, options = {}) {
    const userDataPath = app.getPath('userData');
    console.log(`[Main] Executing Account Action: ${type} for ${accountName}`);

    try {
        if (type === 'DELETE' || type === 'RESET') {
            const targetDir = path.join(userDataPath, 'Data', accountName);

            // CLEAR GOOGLE AUTH CACHE BEFORE FILE DELETION
            if (type === 'DELETE' || (type === 'RESET' && options.googleAccount !== false)) {
                try {
                    const { logout } = require('./googleAuth.cjs');
                    await logout(accountName);
                    console.log(`[Main] Cleared Google Auth cache for ${accountName}`);
                } catch (e) {
                    console.warn(`[Main] Failed to clear Google Auth cache for ${accountName}:`, e);
                }
            }
            if (fs.existsSync(targetDir)) {
                if (type === 'DELETE') {
                    try {
                        fs.rmSync(targetDir, { recursive: true, force: true, maxRetries: 3 });
                        console.log(`[Main] DELETE: Deleted account folder: ${accountName}`);
                    } catch (e) {
                        console.error(`[Main] Failed to delete ${accountName}:`, e);
                        return false;
                    }
                } else if (type === 'RESET') {
                    console.log(`[Main] RESET: Selectively deleting files in account folder: ${accountName}`);
                    try {
                        const filesAndDirs = fs.readdirSync(targetDir);
                        for (const item of filesAndDirs) {
                            const itemPath = path.join(targetDir, item);
                            let shouldDelete = true;

                            // Check exclusions based on options. By default options are true (meaning delete/reset).
                            if (item === 'google-auth.json' && options.googleAccount === false) shouldDelete = false;
                            else if ((item === 'notebooks.json' || item === 'notes' || item === 'annotations') && options.notebooks === false) shouldDelete = false;
                            else if ((item === 'music.json' || item === 'music') && options.musicTracks === false) shouldDelete = false;
                            else if (item === 'planner.json' && options.plannerData === false) shouldDelete = false;
                            else if (item === 'games.json' && options.gameConfig === false) shouldDelete = false;
                            else if ((item === 'library.json' || item === 'library') && options.libraryPDFs === false) shouldDelete = false;
                            else if (item === 'analytics.json' && options.analyticsAndRefill === false) shouldDelete = false;
                            else if (item === 'syllabus.json' && options.syllabusAndSessions === false) shouldDelete = false;
                            else if ((item === 'chat_sessions.json' || item === 'chatSessions' || item === 'chat.json' || item === 'chat_history.db' || item === 'chats.db' || item === 'chat_db.sqlite') && options.chatsWithAi === false) shouldDelete = false;
                            // history.json has mixed config, the frontend handles the keys inside it, so we don't delete the file completely if either is false.
                            else if (item === 'history.json' && (options.analyticsAndRefill === false || options.syllabusAndSessions === false)) shouldDelete = false;

                            if (shouldDelete) {
                                fs.rmSync(itemPath, { recursive: true, force: true });
                            }
                        }
                    } catch (e) {
                        console.error(`[Main] Failed to partial-reset ${accountName}:`, e);
                        return false;
                    }
                }
            }

            const accountId = getOrCreateAccountId(accountName);

            // Conditional Keytar wipes
            if (options.accountPassword !== false) {
                try {
                    const keytar = require('keytar');
                    let d = true;
                    while (d) { try { d = await keytar.deletePassword('OrbitPassword', `password::${accountId}`); } catch (e) { d = false; } }
                    console.log(`[Main] ${type}: Cleared keytar password for "${accountName}" (id: ${accountId})`);
                } catch (e) {
                    console.warn(`[Main] ${type}: Failed to clear keytar password:`, e.message);
                }
            }

            if (options.aiApiKeys !== false) {
                try {
                    const keytar = require('keytar');
                    let d = true;
                    while (d) { try { d = await keytar.deletePassword('OrbitStudyAI', `gemini-api-key::${accountId}`); } catch (e) { d = false; } }
                    console.log(`[Main] ${type}: Cleared keytar API key for "${accountName}" (id: ${accountId})`);
                } catch (e) {
                    console.warn(`[Main] ${type}: Failed to clear keytar API key:`, e.message);
                }
            }

            if (type === 'DELETE') {
                // Remove account from known list and remove its ID mapping
                let known = globalStore.get('knownAccounts') || [];
                known = known.filter(n => n !== accountName);
                globalStore.set('knownAccounts', known);
                if (globalStore.get('currentAccount') === accountName) {
                    globalStore.set('currentAccount', known[0] || 'Account 1');
                }
                const ids = globalStore.get('accountIds') || {};
                delete ids[accountName];
                globalStore.set('accountIds', ids);
            }
        }
        else if (type === 'RENAME') {
            const oldPath = path.join(userDataPath, 'Data', accountName);
            const newPath = path.join(userDataPath, 'Data', newName);

            const known = globalStore.get('knownAccounts') || [];
            if (fs.existsSync(newPath) && !known.includes(newName)) {
                console.log('[Main] Deleting orphaned target folder for rename:', newName);
                fs.rmSync(newPath, { recursive: true, force: true });
            }

            if (fs.existsSync(oldPath) && !fs.existsSync(newPath)) {
                fs.renameSync(oldPath, newPath);
                console.log(`[Main] Renamed ${accountName} to ${newName}`);

                const updatedKnown = known.map(n => n === accountName ? newName : n);
                globalStore.set('knownAccounts', updatedKnown);

                if (globalStore.get('currentAccount') === accountName) {
                    globalStore.set('currentAccount', newName);
                }

                // â”€â”€ Remap the account ID to the new name (ID itself is unchanged) â”€
                const ids = globalStore.get('accountIds') || {};
                if (ids[accountName]) {
                    ids[newName] = ids[accountName];
                    delete ids[accountName];
                    globalStore.set('accountIds', ids);
                    console.log(`[Main] Remapped account ID ${ids[newName]} from "${accountName}" to "${newName}"`);
                }
            }
        }
        return true;
    } catch (err) {
        console.error('[Main] Critical error executing account action:', err);
        return false;
    }
}

// Track current account
let currentAccount = globalStore.get('currentAccount') || 'Account 1';

let mainWindow = null;
let currentProgress = 0;
const loadingMilestones = require('./loadingMilestones.cjs');

function emitProgress(milestoneId) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const milestone = loadingMilestones.find(m => m.id === milestoneId);
    if (milestone) {
        currentProgress += milestone.weight;
        console.log(`[${Date.now()}] [Milestone] ${milestoneId} - ${currentProgress}%`);
        mainWindow.webContents.send('loading:progress', {
            id: milestone.id,
            label: milestone.label,
            percent: currentProgress
        });
    }
}

let updaterIntervalId = null;
let isCheckingForUpdates = false;
let isDownloadingUpdate = false;
let pdfWindowsByBookId = new Map(); // Track PDF windows by book ID for single window focus

function createWindow(options = { initialSplash: false }) {
    // Load saved state
    const savedState = globalStore.get('windowState');
    const savedMaximized = globalStore.get('windowMaximized'); // true, false, or undefined (first run)
    const shouldStartMaximized = savedMaximized === undefined ? false : savedMaximized;

    if (!mainWindow || mainWindow.isDestroyed()) {
        const windowOptions = {
            width: (() => {
                const w = savedState?.width || 1200;
                return w % 2 === 0 ? w : w - 1;
            })(),
            height: (() => {
                const h = savedState?.height || 800;
                return h % 2 === 0 ? h : h - 1;
            })(),
            x: savedState?.x,
            y: savedState?.y,
            minWidth: 800,
            minHeight: 600,
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false,
                preload: path.join(__dirname, 'preload.cjs'),
                webSecurity: false
            },
            icon: path.join(__dirname, '../public/Orbit_Logo.ico'),
            frame: true,
            titleBarStyle: 'hidden',
            titleBarOverlay: {
                color: '#000000',
                symbolColor: '#ffffff',
                height: 32
            },
            backgroundColor: '#0d0d0d',
            show: false,
            skipTaskbar: true,
            opacity: 0,
            title: 'Orbit',
        };

        mainWindow = new BrowserWindow(windowOptions);
        mainWindow.setSkipTaskbar(true);
        mainWindow.minimize();

        // IPC listener for dynamic title bar styling
        ipcMain.on('update-title-bar-overlay', (event, { color, symbolColor }) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.setTitleBarOverlay({ color, symbolColor });
            }
        });

        // FORCE QUIT on main window close
        mainWindow.on('close', async (e) => {
            const isBlocking = (focusManager && focusManager.getIsBlocking()) || (pacManager && pacManager.getIsBlocking());
            if (isBlocking) {
                e.preventDefault();
                try {
                    if (pacManager && pacManager.getIsBlocking()) await pacManager.stopFocusMode();
                    if (focusManager && focusManager.getIsBlocking()) await focusManager.stopFocusMode();
                    mainWindow.destroy();
                    app.quit();
                } catch (err) {
                    console.error('[Main] Failed to stop blocking on close:', err);
                    dialog.showErrorBox(
                        'Cannot Close Application',
                        'You must grant Admin Permission to restore your internet connection before closing.'
                    );
                }
                return;
            }
        });

        mainWindow.on('closed', () => {
            console.log('[Main] MainWindow closed event. Forcing app.quit()...');
            mainWindow = null;
            app.quit();
        });

        // Save Window State Logic
        let saveTimeout;
        const saveState = () => {
            if (!mainWindow || mainWindow.isDestroyed()) return;
            const isMax = mainWindow.isMaximized();
            globalStore.set('windowMaximized', isMax);

            if (!isMax && !mainWindow.isMinimized()) {
                const bounds = mainWindow.getBounds();
                globalStore.set('windowState', bounds);
            }
        };

        const debouncedSave = () => {
            clearTimeout(saveTimeout);
            saveTimeout = setTimeout(saveState, 500);
        };

        mainWindow.on('resize', debouncedSave);
        mainWindow.on('move', debouncedSave);
        mainWindow.on('maximize', saveState);
        mainWindow.on('unmaximize', saveState);
    }

    if (options.initialSplash) {
        return new Promise((resolve) => {
            mainWindow.webContents.once('did-finish-load', () => {
                mainWindow.show();
                resolve();
            });
            mainWindow.loadFile(path.join(__dirname, 'loading.html'));
        });
    } else {
        emitProgress('window:ready');

        // Create temporary splash window to show loading.html
        const splashWindow = new BrowserWindow({
            width: savedState?.width || 1200,
            height: savedState?.height || 800,
            x: savedState?.x,
            y: savedState?.y,
            frame: true,
            titleBarStyle: 'hidden',
            titleBarOverlay: { color: '#000000', symbolColor: '#ffffff', height: 32 },
            backgroundColor: '#0d0d0d',
            icon: path.join(__dirname, '../public/Orbit_Logo.ico'),
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false,
                preload: path.join(__dirname, 'preload.cjs'),
                webSecurity: false
            },
            show: true
        });

        splashWindow.loadFile(path.join(__dirname, 'loading.html'));

        // Load the actual app in the main window invisibly
        if (isDev) {
            mainWindow.loadURL('http://localhost:5174');
        } else {
            mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
        }

        mainWindow.webContents.once('did-finish-load', () => {
            console.log('[HW] app pre-warmed, triggering exit animation');
            splashWindow.webContents.send('loading:hide');

            const safetyTimer = setTimeout(() => {
                console.log('[TRANS-SAFETY] loading:hidden never received, forcing show');
                mainWindow.setBounds(splashWindow.getBounds());
                if (shouldStartMaximized) mainWindow.maximize();
                else mainWindow.show();
                splashWindow.close();
            }, 10000);

            ipcMain.once('loading:hidden', () => {
                clearTimeout(safetyTimer);
                console.log('[TRANS2] loading:hidden received, swapping windows');
                mainWindow.setSkipTaskbar(false);
                mainWindow.setOpacity(1);
                if (mainWindow.isMinimized()) mainWindow.restore();
                mainWindow.setBounds(splashWindow.getBounds());
                if (shouldStartMaximized) mainWindow.maximize();
                else mainWindow.show();
                splashWindow.destroy(); // using destroy instead of close per user request
            });
        });
    }
}

// Global Exit Handlers
app.on('window-all-closed', () => {
    console.log('[Main] window-all-closed event.');
    if (process.platform !== 'darwin') {
        console.log('[Main] Quitting app...');
        app.quit();
    }
});

app.on('before-quit', () => console.log('[Main] before-quit event'));
app.on('will-quit', () => console.log('[Main] will-quit event'));

// --- Separate Focus Session Window ---
let focusWindow = null;
let isForceClosing = false; // Flag to bypass warning dialog
let liveStudyWindow = null;
let ytWindow = null;

function createYTWindow(url) {
    if (ytWindow && !ytWindow.isDestroyed()) {
        // If it exists, update URL and focus
        if (isDev) {
            ytWindow.loadURL(`http://localhost:5174?mode=yt-player&url=${encodeURIComponent(url)}`);
        } else {
            ytWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
                query: { mode: 'yt-player', url: url }
            });
        }
        ytWindow.focus();
        return;
    }

    ytWindow = new BrowserWindow({
        width: 1000,
        height: 600,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            preload: path.join(__dirname, 'preload.cjs'),
            webSecurity: false
        },
        icon: path.join(__dirname, '../public/Orbit_Logo.ico'),
        frame: false,
        backgroundColor: '#000000',
        show: false,
        title: 'Orbit - YouTube Player'
    });

    if (isDev) {
        ytWindow.loadURL(`http://localhost:5174?mode=yt-player&url=${encodeURIComponent(url)}`);
    } else {
        ytWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
            query: { mode: 'yt-player', url: url }
        });
    }

    ytWindow.once('ready-to-show', () => {
        ytWindow.show();
    });

    ytWindow.webContents.setWindowOpenHandler(({ url }) => {
        require('electron').shell.openExternal(url);
        return { action: 'deny' };
    });

    ytWindow.webContents.on('will-navigate', (e, url) => {
        if (!url.startsWith('http://localhost') && !url.includes('index.html')) {
            e.preventDefault();
            require('electron').shell.openExternal(url);
        }
    });

    ytWindow.on('closed', () => {
        ytWindow = null;
    });
}

function createFocusWindow() {
    if (focusWindow && !focusWindow.isDestroyed()) {
        focusWindow.focus();
        return;
    }

    focusWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            preload: path.join(__dirname, 'preload.cjs'),
            webSecurity: false
        },
        icon: path.join(__dirname, '../public/Orbit_Logo.ico'),
        frame: true,
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: '#000000',
            symbolColor: '#ffffff',
            height: 32
        },
        backgroundColor: '#000000',
        show: false,
        title: 'Orbit - Focus Mode'
    });

    if (isDev) {
        focusWindow.loadURL('http://localhost:5174?mode=focus');
    } else {
        focusWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
            query: { mode: 'focus' }
        });
    }

    focusWindow.once('ready-to-show', () => {
        focusWindow.maximize();
        focusWindow.show();
        // Broadcast Active Status
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('session-status-changed', true);
        }
    });

    // Intercept Close: "The Study Session will be Stopped Here"
    focusWindow.on('close', async (e) => {
        if (isForceClosing) {
            // Bypass all checks and warnings
            return;
        }

        if (focusManager && focusManager.getIsSessionActive()) {
            e.preventDefault();

            // Check dismissed
            const dismissedStore = new Store({
                name: 'dismissed-dialogs',
                cwd: `Data/${currentAccount || 'Account 1'}`
            });
            const dismissedDialogs = dismissedStore.get('dismissed', {});

            const doStop = async () => {
                if (focusWindow && !focusWindow.isDestroyed()) {
                    focusWindow.webContents.send('trigger-stop-session');
                }
            };

            if (dismissedDialogs['stop-session-on-close']) {
                await doStop();
                return;
            }

            const { response, checkboxChecked } = await dialog.showMessageBox(focusWindow, {
                type: 'warning',
                title: 'Orbit',
                message: 'The Study Session will be Stopped Here',
                buttons: ['OK', 'Cancel'],
                defaultId: 0,
                cancelId: 1,
                noLink: true,
                checkboxLabel: "Don't show again",
                checkboxChecked: false
            });

            if (response === 0) { // OK
                if (checkboxChecked) {
                    dismissedDialogs['stop-session-on-close'] = true;
                    dismissedStore.set('dismissed', dismissedDialogs);
                }

                await doStop();
            }
        }
    });

    focusWindow.on('closed', () => {
        focusWindow = null;
        isForceClosing = false; // Reset flag

        // Broadcast Inactive Status
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('session-status-changed', false);
        }
    });
}

// --- Separate Live Study Room Window ---
function createLiveStudyWindow() {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.focus();
        return;
    }

    liveStudyWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            preload: path.join(__dirname, 'preload.cjs'),
            webSecurity: false
        },
        icon: path.join(__dirname, '../public/Orbit_Logo.ico'),
        frame: true,
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: '#000000',
            symbolColor: '#ffffff',
            height: 32
        },
        backgroundColor: '#000000',
        show: false,
        title: 'Orbit - Live Study Room'
    });

    if (isDev) {
        liveStudyWindow.loadURL('http://localhost:5174?mode=live-study');
    } else {
        liveStudyWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
            query: { mode: 'live-study' }
        });
    }

    liveStudyWindow.once('ready-to-show', () => {
        liveStudyWindow.maximize();
        liveStudyWindow.show();
    });

    // Flag to bypass close interception when called from IPC force-close
    let isForceClosingLiveStudy = false;

    // Intercept X-button close: send trigger-live-study-stop to the renderer
    // so it can show the honesty+goal panel. The renderer calls
    // 'force-close-live-study-window' after the user confirms.
    liveStudyWindow.on('close', async (e) => {
        if (isForceClosingLiveStudy) return; // bypassed
        // Prevent hard close — show exit panel instead
        e.preventDefault();
        if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
            liveStudyWindow.webContents.send('trigger-live-study-stop');
        }
    });

    liveStudyWindow.on('closed', () => {
        isForceClosingLiveStudy = false;
        liveStudyWindow = null;
    });

    // Store force-close flag accessor for the IPC handler below
    liveStudyWindow._setForceClose = () => { isForceClosingLiveStudy = true; };
}

// IPC Handlers for Focus Window
ipcMain.handle('start-focus-session', () => {
    createFocusWindow();
    return true;
});

ipcMain.handle('start-live-study-session', () => {
    createLiveStudyWindow();
    return true;
});

ipcMain.handle('force-close-live-study-window', () => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        // Bypass the close interception
        if (liveStudyWindow._setForceClose) liveStudyWindow._setForceClose();
        liveStudyWindow.close();
    }
    return true;
});

ipcMain.on('relay-live-study-join', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-join', data);
    }
});

ipcMain.on('relay-live-study-pong', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-pong', data);
    }
});

ipcMain.on('relay-live-study-leave', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-leave', data);
    }
});

ipcMain.on('relay-live-study-member-update', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-member-update', data);
    }
});

// 1298: normal intentional leave
ipcMain.on('relay-live-study-leave-1298', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-leave-1298', data);
    }
});

// 1299: leave after achieving goal
ipcMain.on('relay-live-study-leave-1299', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-leave-1299', data);
    }
});

// 1300: Break started by a peer
ipcMain.on('relay-live-study-break-start', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-break-start', data);
    }
});

// 1301: Peer resumed from break
ipcMain.on('relay-live-study-break-end', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-break-end', data);
    }
});

// 1302: UTC day rolled over — broadcast day-reset to live study window
ipcMain.on('relay-live-study-day-reset', (event, data) => {
    if (liveStudyWindow && !liveStudyWindow.isDestroyed()) {
        liveStudyWindow.webContents.send('live-study-day-reset', data);
    }
});

ipcMain.handle('stop-focus-session', () => {
    if (focusWindow && !focusWindow.isDestroyed()) {
        focusWindow.close();
    }
    return true;
});

ipcMain.handle('force-close-window', () => {
    if (focusWindow && !focusWindow.isDestroyed()) {
        // console.log('[Main] Force closing focus window...');
        isForceClosing = true;
        focusWindow.close();
    }
    return true;
});

ipcMain.handle('close-secondary-windows', () => {
    // Close all windows except main window
    const allWindows = BrowserWindow.getAllWindows();

    // Set force flag to bypass "Study Session Stopped" dialog
    // This allows seamless account switching/resetting
    isForceClosing = true;

    allWindows.forEach(win => {
        if (win !== mainWindow && !win.isDestroyed()) {
            win.close();
        }
    });
    return true;
});

ipcMain.handle('start-session', () => {
    if (focusManager) {
        focusManager.startSession();
        // Ensure Main Window knows
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('session-status-changed', true);
        }
    }
    return true;
});

// NEW: Session Status Handler
ipcMain.handle('get-session-status', () => {
    // Session is active if window exists OR if focusManager says so
    // Actually, relying on window existence is safer for "Stop Button" visibility
    const isWindowOpen = focusWindow && !focusWindow.isDestroyed();
    return isWindowOpen;
});

// NEW: Request Stop Handler (Bridge)
ipcMain.handle('request-stop-session', () => {
    if (focusWindow && !focusWindow.isDestroyed()) {
        focusWindow.webContents.send('trigger-stop-session');
        return true;
    }
    return false;
});

// NEW: Submit Honesty Logic (Dashboard -> FocusWindow)
ipcMain.handle('submit-honesty-result', (event, { isHonest }) => {
    if (focusWindow && !focusWindow.isDestroyed()) {
        focusWindow.webContents.send('trigger-honesty-completion', { isHonest });
        return true;
    }
    return false;
});



// NEW: Focus Mode / DNS Handlers (Correcting Missing Bridge)
ipcMain.handle('start-focus-mode', async () => {
    try {
        const mode = globalStore.get('blockingMode') || 'PAC';
        if (mode === 'PAC' && pacManager) {
            pacManager.setBlocklist(focusManager.getBlocklist());
            await pacManager.startFocusMode(focusManager.getBlocklist());
            return { success: true };
        } else if (focusManager) {
            await focusManager.startFocusMode();
            return { success: true };
        }
    } catch (e) {
        console.error('[Main] Start Focus Mode Failed:', e);
        // Propagate error to renderer so it can show UI alerts
        throw e;
    }
    return { success: false };
});

ipcMain.handle('stop-focus-mode', async () => {
    try {
        if (pacManager && pacManager.getIsBlocking()) {
            await pacManager.stopFocusMode();
        }
        if (focusManager && focusManager.getIsBlocking()) {
            await focusManager.stopFocusMode();
        }
        return { success: true };
    } catch (e) {
        console.error('[Main] Stop Focus Mode Failed:', e);
        // Propagate error (e.g. UAC rejected)
        throw e;
    }
    return { success: false };
});

ipcMain.handle('update-blocklist', async (event, sites) => {
    if (focusManager) {
        focusManager.setBlocklist(sites);
    }
    if (pacManager) {
        pacManager.setBlocklist(sites);
    }
    return true;
});

function createPDFWindow(bookData) {
    // Check if window for this book is already open
    const existingWindow = pdfWindowsByBookId.get(bookData.id);
    if (existingWindow && !existingWindow.isDestroyed()) {
        // Focus the existing window instead of creating a new one
        if (existingWindow.isMinimized()) existingWindow.restore();
        existingWindow.focus();
        return bookData.id; // Return the book ID as window identifier
    }

    const isHtml = bookData.path.endsWith('.html') || bookData.path.endsWith('.htm');

    const pdfWindow = new BrowserWindow({
        width: 1000,
        height: 800,
        minWidth: 600,
        minHeight: 500,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            preload: path.join(__dirname, 'preload.cjs'),
            webSecurity: false
        },
        icon: path.join(__dirname, '../public/Orbit_Logo.ico'),
        frame: !isHtml, // Frameless only for PDF files, standard window for HTML files
        backgroundColor: '#18181b',
        show: false,
        parent: null, // Independent window
    });

    if (isHtml) {
        pdfWindow.loadFile(bookData.path);
    } else {
        // Load the same app but with a PDF route parameter
        const bookParam = encodeURIComponent(JSON.stringify(bookData));
        if (isDev) {
            pdfWindow.loadURL(`http://localhost:5174?pdfBook=${bookParam}`);
        } else {
            pdfWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
                query: { pdfBook: bookParam }
            });
        }
    }

    pdfWindow.once('ready-to-show', () => {
        pdfWindow.show();
    });

    // Track by book ID for single window functionality
    pdfWindowsByBookId.set(bookData.id, pdfWindow);

    pdfWindow.on('closed', () => {
        pdfWindowsByBookId.delete(bookData.id);
    });

    return bookData.id;
}

// Track note windows by note ID
let noteWindowsByNoteId = new Map();

function createNoteWindow(noteData) {
    const noteKey = `${noteData.notebookId}/${noteData.noteId}`;

    // Check if window for this note is already open
    const existingWindow = noteWindowsByNoteId.get(noteKey);
    if (existingWindow && !existingWindow.isDestroyed()) {
        if (existingWindow.isMinimized()) existingWindow.restore();
        existingWindow.focus();
        return noteKey;
    }

    // Read user's preferred open mode from electron-store
    const savedOpenMode = globalStore.get('jee_study_manager_open_mode', 'windowed');
    const shouldMaximize = savedOpenMode === 'fullscreen';

    // Calculate default windowed size: full vertical height, 65% horizontal width
    const { screen } = require('electron');
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;
    const defaultWidth = Math.round(screenWidth * 0.85);
    const defaultHeight = screenHeight;
    const centerX = Math.round((screenWidth - defaultWidth) / 2); // Center horizontally

    let noteWindow = new BrowserWindow({
        width: shouldMaximize ? screenWidth : defaultWidth,
        height: shouldMaximize ? screenHeight : defaultHeight,
        x: shouldMaximize ? 0 : centerX,
        y: 0, // Position at top
        minWidth: 600,
        minHeight: 500,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            preload: path.join(__dirname, 'preload.cjs'),
            webSecurity: false
        },
        icon: path.join(__dirname, '../public/Orbit_Logo.ico'),
        frame: false,
        backgroundColor: '#000000',
        show: true, // INSTANT SHOW: Window appears immediately with loading screen
        parent: null,
    });

    // If user prefers fullscreen, maximize the window after creation
    if (shouldMaximize) {
        noteWindow.maximize();
    }

    const noteParam = encodeURIComponent(JSON.stringify(noteData));

    // ANIMATION ENGINE: Randomize which animation to show (0-9)
    const TOTAL_ANIMATIONS = 10;
    const currentAnimIndex = Math.floor(Math.random() * TOTAL_ANIMATIONS);

    // Load the app directly with animation index in query param
    if (isDev) {
        noteWindow.loadURL(`http://localhost:5174?noteData=${noteParam}&anim=${currentAnimIndex}`);
    } else {
        noteWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
            query: { noteData: noteParam, anim: currentAnimIndex.toString() }
        });
    }

    // No ready-to-show wait - window is already visible with HTML loading screen


    noteWindowsByNoteId.set(noteKey, noteWindow);

    // LOG BRIDGE: Allow renderer to print to main terminal
    ipcMain.on('log-to-main', (event, msg) => {
        console.log(msg);
    });

    noteWindow.on('close', () => {
        noteWindowsByNoteId.delete(noteKey);
        noteWindow = null;
    });

    return noteKey;
}

// Inter-process communication to broadcast note updates
ipcMain.on('broadcast-note-updated', (event, data) => {
    // Forward this to all open note windows
    noteWindowsByNoteId.forEach((win) => {
        if (win && !win.isDestroyed()) {
            win.webContents.send('broadcast-note-updated', data);
        }
    });
});

ipcMain.on('trigger-mindmap-generation', (event, data) => {
    if (mindmapWindow && !mindmapWindow.isDestroyed()) {
        mindmapWindow.webContents.send('start-mindmap-generation', data);
    }
});

// ============================================
// OLLAMA IPC HANDLERS (STUBBED & DEACTIVATED)
// ============================================
ipcMain.handle('ollama:isInstalled', () => false);
ipcMain.handle('ollama:isRunning', () => false);
ipcMain.handle('ollama:startServe', () => {});
ipcMain.handle('ollama:getModels', () => []);
ipcMain.handle('ollama:getGpuInfo', () => ({ gpu: false, device: 'unknown', vramUsed: 0 }));
ipcMain.handle('ollama:restartWithGpu', () => ({ restarted: false }));

ipcMain.handle('ollama:pullModel', async () => {});

ipcMain.handle('ollama:chatStream', async (event) => {
    if (!event.sender.isDestroyed()) {
        event.sender.send('ollama:error', 'Local models are currently deactivated.');
    }
});

ipcMain.handle('ollama:installOllama', async () => {
    throw new Error('Local models installation is deactivated.');
});

// ============================================
// SYSTEM IPC HANDLERS
// ============================================
ipcMain.handle('system:getCapability', async () => {
    const os = require('os');
    const { exec } = require('child_process');
    // Invalidate the GPU profile cache so the next startOllamaServe() call
    // re-runs wmic and reflects any hardware changes (e.g. eGPU plug-in).
    require('./ollama.cjs').invalidateGpuCache?.();

    const cpus = os.cpus();
    const cpuCores = cpus.length;
    const cpuModel = cpuCores > 0 ? cpus[0].model : 'Unknown CPU';
    const totalRAM = Math.round(os.totalmem() / (1024 ** 3));
    const freeRAM = Math.round(os.freemem() / (1024 ** 3));

    // ── GPU Detection (Windows only, cross-platform fallback to 0) ───────────
    const gpuInfo = await new Promise((resolve) => {
        if (os.platform() !== 'win32') return resolve({ vram: 0, gpus: [], hsaVersion: '' });

        // Query 1: Name + AdapterRAM
        exec('wmic path win32_VideoController get Name,AdapterRAM /format:csv', (err1, stdout1) => {
            // Query 2: PNPDeviceID for vendor identification
            exec('wmic path win32_VideoController get Name,PNPDeviceID /format:csv', (err2, stdout2) => {
                const gpus = [];
                let hsaVersion = '';
                let maxVram = 0;

                const parseRows = (stdout) => stdout
                    .split('\n')
                    .map(l => l.trim())
                    .filter(l => l && !l.startsWith('Node') && l.includes(','));

                // Parse AdapterRAM rows
                for (const row of parseRows(stdout1 || '')) {
                    const parts = row.split(',');
                    if (parts.length < 3) continue;
                    const ram = parseInt(parts[1], 10); // AdapterRAM
                    const name = parts[2] || '';
                    if (!name || name === 'Name') continue;
                    const vramGB = isNaN(ram) ? 0 : Math.round(ram / (1024 ** 3));
                    if (ram > maxVram) maxVram = ram;

                    const nameLower = name.toLowerCase();
                    let vendor = 'unknown';
                    if (/nvidia/.test(nameLower)) vendor = 'nvidia';
                    else if (/amd|radeon/.test(nameLower)) vendor = 'amd';
                    else if (/intel/.test(nameLower)) vendor = 'intel';

                    // Determine HSA_OVERRIDE_GFX_VERSION for AMD GPUs
                    if (vendor === 'amd' && !hsaVersion) {
                        if (/780m|760m|rdna.?3|rx.?7[0-9]{3}|gfx11/.test(nameLower)) hsaVersion = '11.0.0';
                        else if (/680m|660m|rdna.?2|rx.?6[0-9]{3}|gfx10\.3/.test(nameLower)) hsaVersion = '10.3.0';
                        else if (/rdna.?1|rx.?5[0-9]{3}|vega|gfx10\.1/.test(nameLower)) hsaVersion = '10.1.0';
                    }

                    gpus.push({ name, vendor, vramGB });
                }

                resolve({
                    vram: Math.round(maxVram / (1024 ** 3)),
                    gpus,
                    hsaVersion,
                });
            });
        });
    });

    return {
        totalRAM,
        freeRAM,
        cpuCores,
        cpuModel,
        platform: os.platform(),
        arch: os.arch(),
        vram: gpuInfo.vram,
        gpus: gpuInfo.gpus,
        hsaVersion: gpuInfo.hsaVersion,
    };
});


app.whenReady().then(async () => {
    console.log(`[${Date.now()}] Background initialization started`);

    // Ensure Electron app completely bypasses the OS proxy (like PAC files) 
    // This creates an "App Exception" where internal tools and YouTube embeds keep working!
    const { session } = require('electron');
    if (session.defaultSession) {
        session.defaultSession.setProxy({ proxyRules: 'direct://' });
    }

    // Initialize global store now that app is ready
    globalStore = new Store({
        name: 'global',
        cwd: 'Data'
    });

    // Initialize networking IPC handlers
    initNetworkingIpc(() => globalStore.get('currentAccount') || 'Account 1');
    initResourceSharingIpc(() => globalStore.get('currentAccount') || 'Account 1');

    // Warm up wallClock caches
    import('../src/wallClock.js')
        .then(module => module.getWallClockTime())
        .catch(err => console.error("Failed to load wallClock.js for warmup:", err));

    const appData = app.getPath('appData');
    if (appData.includes('\\roaming') || appData.includes('\\Roaming')) {
        app.setPath('userData', path.join(appData, 'Orbit'));
    }

    // Initialize global store now that app is ready
    globalStore = new Store({
        name: 'global',
        cwd: 'Data'
    });

    createWindow({ initialSplash: true })
        .then(async () => {
            console.log(`[${Date.now()}] Background initialization started`);

    try {
        vaultManager.warmup();
    } catch (e) {
        console.error(`[${Date.now()}] Error in vaultManager.warmup:`, e);
    }
    emitProgress('db:init');

    try {
        resourceCache.initResourceCache(app);
    } catch (e) {
        console.error(`[${Date.now()}] Error in resourceCache.initResourceCache:`, e);
    }
    emitProgress('cache:init');

    try {
        initFeedEngine();
    } catch (e) {
        console.error(`[${Date.now()}] Error in initFeedEngine:`, e);
    }

    try {
        const { startOrbitRoutine } = require('./orbitRoutine.cjs');
        startOrbitRoutine();
    } catch (e) {
        console.error(`[${Date.now()}] Error in startOrbitRoutine:`, e);
    }
    emitProgress('modules:load');

    // =========================================================================
    // ORBIT-STREAM CUSTOM PROTOCOL
    // Streams raw bytes from Google Drive via alt=media, bypassing CORS and
    // browser security prompts. URI format: orbit-stream://<driveFileId>
    // =========================================================================
    protocol.handle('orbit-stream', async (request) => {
        const CORS_HEADERS = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Range, Content-Type',
        };

        try {
            const url = new URL(request.url);
            const fileId = url.hostname || url.pathname.replace(/^\//, '');
            if (!fileId) {
                return new Response('Missing file ID', { status: 400, headers: CORS_HEADERS });
            }

            console.log(`[orbit-stream] Request for fileId: ${fileId}`);

            const { google } = require('googleapis');
            const { Readable } = require('stream');
            const axios = require('axios');
            let mimeType = 'application/pdf'; // sensible default for study resources
            let fileSize = null;
            let webStream;

            // -- Try Drive API with consumer's OAuth (if they've linked Drive) --
            let hasDriveAuth = false;
            try {
                const { getOAuthClient } = require('./googleAuth.cjs');
                const auth = getOAuthClient();
                const creds = auth && auth.credentials;
                if (creds && (creds.access_token || creds.refresh_token)) {
                    hasDriveAuth = true;
                    const drive = google.drive({ version: 'v3', auth });
                    try {
                        const meta = await drive.files.get({ fileId, fields: 'mimeType,size' });
                        mimeType = meta.data.mimeType || mimeType;
                        fileSize = meta.data.size ? parseInt(meta.data.size, 10) : null;
                    } catch (e) {
                        console.warn('[orbit-stream] Metadata fetch failed:', e.message);
                    }
                    const driveRes = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'stream' });
                    webStream = Readable.toWeb(driveRes.data);
                }
            } catch (e) {
                console.warn('[orbit-stream] Drive auth unavailable, using public URL:', e.message);
            }

            // -- Fallback: public download URL (handles virus scan interstitial) --
            if (!hasDriveAuth || !webStream) {
                console.log(`[orbit-stream] Using public usercontent URL for ${fileId}`);
                let publicUrl = `https://drive.google.com/uc?id=${fileId}&export=download`;
                let pubRes = await axios.get(publicUrl, {
                    responseType: 'stream',
                    maxRedirects: 10,
                    timeout: 60000,
                    headers: { 'User-Agent': 'Mozilla/5.0' },
                });

                // If Google shows virus scan warning HTML, or redirects to Docs editor
                let ct = pubRes.headers['content-type'] || '';
                if (ct.includes('text/html')) {
                    const chunks = [];
                    for await (const chunk of pubRes.data) chunks.push(Buffer.from(chunk));
                    const text = Buffer.concat(chunks).toString('utf-8');
                    const match = text.match(/confirm=([0-9A-Za-z_-]+)/);
                    if (match) {
                        const confirmToken = match[1];
                        console.log('[orbit-stream] Bypassing Google virus scan...');
                        const cookies = pubRes.headers['set-cookie'] || [];
                        pubRes = await axios.get(`${publicUrl}&confirm=${confirmToken}`, {
                            responseType: 'stream',
                            timeout: 60000,
                            headers: { 'User-Agent': 'Mozilla/5.0', 'Cookie': cookies.join('; ') }
                        });
                        ct = pubRes.headers['content-type'] || '';
                    } else {
                        // Check if it's a Google Workspace native file redirect
                        const finalUrl = pubRes.request?.res?.responseUrl || '';
                        let exportUrl = null;
                        if (finalUrl.includes('/document/d/')) {
                            exportUrl = `https://docs.google.com/document/d/${fileId}/export?format=pdf`;
                        } else if (finalUrl.includes('/presentation/d/')) {
                            exportUrl = `https://docs.google.com/presentation/d/${fileId}/export/pdf`;
                        } else if (finalUrl.includes('/spreadsheets/d/')) {
                            exportUrl = `https://docs.google.com/spreadsheets/d/${fileId}/export?format=pdf`;
                        }

                        if (exportUrl) {
                            console.log(`[orbit-stream] Detected Google Workspace file. Trying PDF export...`);
                            pubRes = await axios.get(exportUrl, {
                                responseType: 'stream',
                                timeout: 60000,
                                headers: { 'User-Agent': 'Mozilla/5.0' },
                            });
                            ct = pubRes.headers['content-type'] || '';
                        } else if (text.includes('Too many users')) {
                            throw new Error('Google Drive view/download rate limit exceeded for this file.');
                        } else if (finalUrl.includes('accounts.google.com/')) {
                            throw new Error('File is private. The publisher needs to change permissions to "Anyone with the link can view".');
                        } else {
                            const snippet = text.substring(0, 100).replace(/\n/g, ' ');
                            throw new Error(`Failed to download public file. Redirected to: ${finalUrl} | Content start: ${snippet}`);
                        }
                    }
                }

                mimeType = ct.split(';')[0] || mimeType;
                if (pubRes.headers['content-length']) fileSize = parseInt(pubRes.headers['content-length'], 10);
                webStream = Readable.toWeb(pubRes.data);
            }

            const responseHeaders = { 'Content-Type': mimeType, 'Accept-Ranges': 'bytes', ...CORS_HEADERS };
            if (fileSize) responseHeaders['Content-Length'] = String(fileSize);
            return new Response(webStream, { status: 200, headers: responseHeaders });

        } catch (err) {
            console.error('[orbit-stream] Error:', err.message);
            return new Response(`Stream error: ${err.message}`, {
                status: 500,
                headers: { 'Content-Type': 'text/plain', ...CORS_HEADERS },
            });
        }
    });

    // =========================================================================
    // DOWNLOAD-RESOURCE IPC HANDLER
    // Downloads a Drive file to the Orbit app data Downloads folder with
    // real-time progress events sent back to the renderer.
    // =========================================================================
    ipcMain.handle('download-resource', async (event, { resourceId, driveFileId, title, mimeType, publisherId, publisherTokens }) => {
        const { google } = require('googleapis');
        const axios = require('axios');
        const fs = require('fs');
        const path = require('path');

        const send = (payload) => {
            try {
                if (event.sender && !event.sender.isDestroyed()) {
                    event.sender.send('download-progress', { resourceId, ...payload });
                }
            } catch (_) { }
        };

        const env = getEnv();
        const OAUTH_CLIENT_ID = env.PRIMARY_GOOGLE_CLIENT_ID || '';
        if (!OAUTH_CLIENT_ID) {
            console.error('[Download] Missing PRIMARY_GOOGLE_CLIENT_ID in Credentials.env');
        }

        // -- Resolve file extension (may be updated once we know mimeType from response) --
        const MIME_EXT = {
            'application/pdf': '.pdf',
            'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
            'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp',
            'application/zip': '.zip',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
        };

        try {
            const downloadsDir = path.join(app.getPath('userData'), 'OrbitDownloads');
            if (!fs.existsSync(downloadsDir)) fs.mkdirSync(downloadsDir, { recursive: true });

            // -----------------------------------------------------------------
            // Auth strategy:
            //   1. Publisher tokens (if passed)
            //   2. Consumer's stored Drive OAuth (if they've linked their Drive)
            //   3. Public usercontent URL (always works for anyone/reader files)
            // -----------------------------------------------------------------
            let drive = null;

            if (publisherTokens?.access_token) {
                let { access_token, refresh_token, token_expiry } = publisherTokens;
                const isExpired = !token_expiry || new Date(token_expiry) < new Date(Date.now() + 60000);
                if (isExpired && refresh_token) {
                    try {
                        const r = await axios.post(
                            'https://oauth2.googleapis.com/token',
                            new URLSearchParams({ client_id: OAUTH_CLIENT_ID, grant_type: 'refresh_token', refresh_token }).toString(),
                            { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
                        );
                        access_token = r.data.access_token;
                    } catch (e) {
                        console.warn('[Download] Publisher token refresh failed:', e.message);
                    }
                }
                const oAuth = new google.auth.OAuth2(OAUTH_CLIENT_ID);
                oAuth.setCredentials({ access_token, refresh_token });
                drive = google.drive({ version: 'v3', auth: oAuth });
            } else {
                // Try consumer's stored Drive credentials
                try {
                    const { getOAuthClient } = require('./googleAuth.cjs');
                    const auth = getOAuthClient();
                    const creds = auth && auth.credentials;
                    if (creds && (creds.access_token || creds.refresh_token)) {
                        drive = google.drive({ version: 'v3', auth });
                    }
                } catch (e) {
                    console.warn('[Download] Consumer Drive auth unavailable, will use public URL:', e.message);
                }
            }

            send({ status: 'started', progress: 0 });

            let totalBytes = null;
            let downloadStream;
            let resolvedMime = mimeType || null;

            if (drive) {
                // -- Drive API path --
                try {
                    const meta = await drive.files.get({ fileId: driveFileId, fields: 'size,mimeType' });
                    totalBytes = meta.data.size ? parseInt(meta.data.size, 10) : null;
                    if (!resolvedMime && meta.data.mimeType) resolvedMime = meta.data.mimeType;
                } catch (e) {
                    console.warn('[Download] Drive metadata fetch failed:', e.message);
                }
                const driveRes = await drive.files.get({ fileId: driveFileId, alt: 'media' }, { responseType: 'stream' });
                downloadStream = driveRes.data;
            } else {
                // -- Public URL path (handles virus scan interstitial) --
                console.log('[Download] Using public usercontent URL (no Drive auth)');
                let publicUrl = `https://drive.google.com/uc?id=${driveFileId}&export=download`;
                let pubRes = await axios.get(publicUrl, {
                    responseType: 'stream',
                    maxRedirects: 10,
                    timeout: 120000,
                    headers: { 'User-Agent': 'Mozilla/5.0' },
                });

                let ctHeader = pubRes.headers['content-type'] || '';
                if (ctHeader.includes('text/html')) {
                    const chunks = [];
                    for await (const chunk of pubRes.data) chunks.push(Buffer.from(chunk));
                    const text = Buffer.concat(chunks).toString('utf-8');
                    const match = text.match(/confirm=([0-9A-Za-z_-]+)/);
                    if (match) {
                        const confirmToken = match[1];
                        console.log('[Download] Bypassing Google virus scan...');
                        const cookies = pubRes.headers['set-cookie'] || [];
                        pubRes = await axios.get(`${publicUrl}&confirm=${confirmToken}`, {
                            responseType: 'stream',
                            timeout: 120000,
                            headers: { 'User-Agent': 'Mozilla/5.0', 'Cookie': cookies.join('; ') }
                        });
                        ctHeader = pubRes.headers['content-type'] || '';
                    } else {
                        const finalUrl = pubRes.request?.res?.responseUrl || '';
                        let exportUrl = null;
                        if (finalUrl.includes('/document/d/')) {
                            exportUrl = `https://docs.google.com/document/d/${driveFileId}/export?format=pdf`;
                        } else if (finalUrl.includes('/presentation/d/')) {
                            exportUrl = `https://docs.google.com/presentation/d/${driveFileId}/export/pdf`;
                        } else if (finalUrl.includes('/spreadsheets/d/')) {
                            exportUrl = `https://docs.google.com/spreadsheets/d/${driveFileId}/export?format=pdf`;
                        }

                        if (exportUrl) {
                            console.log(`[Download] Detected Google Workspace file. Trying PDF export...`);
                            pubRes = await axios.get(exportUrl, {
                                responseType: 'stream',
                                timeout: 120000,
                                headers: { 'User-Agent': 'Mozilla/5.0' },
                            });
                            ctHeader = pubRes.headers['content-type'] || '';
                        } else if (text.includes('Too many users')) {
                            throw new Error('Google Drive view/download rate limit exceeded for this file.');
                        } else if (finalUrl.includes('accounts.google.com/')) {
                            throw new Error('File is private. The publisher needs to change permissions to "Anyone with the link can view".');
                        } else {
                            const snippet = text.substring(0, 100).replace(/\n/g, ' ');
                            throw new Error(`Failed to bypass Google limit: Redirected to ${finalUrl} | HTML: ${snippet}`);
                        }
                    }
                }

                if (pubRes.headers['content-length']) totalBytes = parseInt(pubRes.headers['content-length'], 10);
                const finalCt = ctHeader.split(';')[0];
                if (!resolvedMime && finalCt && finalCt !== 'text/html') resolvedMime = finalCt;
                downloadStream = pubRes.data;
            }

            // Determine file extension (use resolved mime from response if needed)
            const ext = MIME_EXT[resolvedMime] || '';
            const safeTitle = (title || resourceId).replace(/[^a-zA-Z0-9 _\-]/g, '_').trim();
            const fileName = `${safeTitle}${ext}`;
            const filePath = path.join(downloadsDir, fileName);

            if (totalBytes) send({ status: 'progress', progress: 0, receivedBytes: 0, totalBytes });

            await new Promise((resolve, reject) => {
                let receivedBytes = 0;
                const writeStream = fs.createWriteStream(filePath);
                downloadStream.on('data', (chunk) => {
                    receivedBytes += chunk.length;
                    const progress = totalBytes ? Math.round((receivedBytes / totalBytes) * 100) : null;
                    send({ status: 'progress', progress, receivedBytes, totalBytes });
                });
                downloadStream.on('error', (err) => { writeStream.destroy(); reject(err); });
                downloadStream.pipe(writeStream);
                writeStream.on('finish', resolve);
                writeStream.on('error', reject);
            });

            const stats = fs.statSync(filePath);
            resourceCache.saveDownload({
                id: resourceId,
                title: title || null,
                drive_id: driveFileId,
                publisher_id: publisherId || null,
                mime_type: resolvedMime || null,
                file_path: filePath,
                file_size: stats.size,
            });

            send({ status: 'complete', progress: 100, filePath, fileSize: stats.size });
            return { success: true, filePath };

        } catch (err) {
            console.error('[Download] Error:', err.message);
            send({ status: 'error', error: err.message });
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('get-downloads', () => {
        try {
            return { success: true, downloads: resourceCache.getAllDownloads() };
        } catch (err) {
            return { success: false, error: err.message, downloads: [] };
        }
    });

    ipcMain.handle('open-downloaded-file', async (_event, { filePath }) => {
        try {
            const err = await shell.openPath(filePath);
            if (err) return { success: false, error: err };
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('remove-download', (_event, { resourceId }) => {
        try {
            resourceCache.removeDownload(resourceId);
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    ipcMain.handle('auth:start-server', async () => {
        await startAuthServer(mainWindow);
    });

    ipcMain.handle('auth:stop-server', () => {
        stopAuthServer();
    });

    // Handle Google Drive OAuth in the System Browser
    ipcMain.handle('google-drive-system-auth', async (event, userEmail) => {
        return new Promise((resolve, reject) => {
            let serverPort;

            // ── PKCE: generate verifier + challenge (memory-only) ─────────────
            const crypto = require('crypto');
            let codeVerifier = crypto.randomBytes(64).toString('base64url');
            const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

            const tempServer = http.createServer(async (req, res) => {
                const reqUrl = req.url;
                if (!reqUrl) return;

                // Safely get port, if null (server closing), ignore request
                const address = tempServer.address();
                const port = address ? address.port : serverPort;
                if (!port) return;

                const dynamicRedirectUri = `http://127.0.0.1:${port}`;
                const parsedUrl = new URL(reqUrl, dynamicRedirectUri);
                const code = parsedUrl.searchParams.get('code');
                const error = parsedUrl.searchParams.get('error');

                if (code || error) {
                    res.writeHead(200, { 'Content-Type': 'text/html' });
                    res.end(`
                        <html>
                          <body style="background:#111;color:#fff;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;">
                            <h2>Authentication ${code ? 'Complete' : 'Failed'}</h2>
                            <p>You can close this tab and return to Orbit.</p>
                            <script>setTimeout(() => window.close(), 1000);</script>
                          </body>
                        </html>
                    `);

                    try {
                        tempServer.close();
                    } catch (e) { }

                    if (code) {
                        try {
                            const axios = require('axios');
                            const { getEnv } = require('./env.cjs');
                            
                            const clientId = getEnv().PRIMARY_GOOGLE_CLIENT_ID;

                            const tokenResponse = await axios.post("https://oauth2.googleapis.com/token", new URLSearchParams({
                                client_id: clientId,
                                code_verifier: codeVerifier,
                                code: code,
                                grant_type: 'authorization_code',
                                redirect_uri: dynamicRedirectUri
                            }).toString(), {
                                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
                            });

                            codeVerifier = null; // zero immediately after use

                            // Save tokens locally so getDriveClient() works!
                            googleAuth.saveTokens(getAccount(), tokenResponse.data);

                            resolve({ success: true, tokenData: tokenResponse.data });
                        } catch (err) {
                            codeVerifier = null; // zero on error
                            reject(new Error("Failed to exchange token: " + (err.response?.data?.error_description || err.message)));
                        }
                    } else {
                        codeVerifier = null; // zero on OAuth error
                        reject(new Error(error || 'Authentication denied'));
                    }
                } else {
                    // Ignore favicon.ico or other rogue requests
                    res.writeHead(404);
                    res.end();
                }
            });

            tempServer.listen(0, '127.0.0.1', () => {
                serverPort = tempServer.address().port;
                const dynamicRedirectUri = `http://127.0.0.1:${serverPort}`;

                // Dynamically fetch Client ID for Orbit Google Drive Integration
                const { getEnv } = require('./env.cjs');
                const clientId = getEnv().PRIMARY_GOOGLE_CLIENT_ID;

                const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?` +
                    `client_id=${clientId}&` +
                    `redirect_uri=${encodeURIComponent(dynamicRedirectUri)}&` +
                    `response_type=code&` +
                    `scope=${encodeURIComponent('https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata')}&` +
                    `access_type=offline&` +
                    `code_challenge=${codeChallenge}&` +
                    `code_challenge_method=S256` +
                    (userEmail ? `&login_hint=${encodeURIComponent(userEmail)}` : '');

                shell.openExternal(authUrl);
            });

            // Timeout after 2 minutes
            setTimeout(() => {
                try {
                    tempServer.close();
                    reject(new Error("Timeout waiting for Google Auth"));
                } catch (e) { }
            }, 120000);
        });
    });

    // ============================================
    // PUTER AI IPC HANDLERS (BYOC)
    // ============================================
    const PUTER_TOKEN_KEY = 'puter_auth_token';
    const PUTER_USERNAME_KEY = 'puter_username';

    ipcMain.handle('puter:get-status', () => {
        const token = globalStore.get(PUTER_TOKEN_KEY);
        const username = globalStore.get(PUTER_USERNAME_KEY, null);
        return { isSignedIn: !!token, username };
    });

    ipcMain.handle('puter:sign-out', () => {
        globalStore.delete(PUTER_TOKEN_KEY);
        globalStore.delete(PUTER_USERNAME_KEY);
        return { success: true };
    });

    ipcMain.handle('puter:sign-in', async () => {
        return new Promise((resolve) => {
            const http = require('http');
            const { shell } = require('electron');

            // Random ephemeral port to avoid collisions
            const port = 18451 + Math.floor(Math.random() * 1000);
            const REDIRECT_URI = `http://localhost:${port}/`;

            // This is the EXACT url pattern used by Puter's node SDK to trigger headless system browser auth
            const authUrl = `https://puter.com/?action=authme&redirectURL=${encodeURIComponent(REDIRECT_URI)}`;

            let server;
            let timeoutId;
            let hasResolved = false;

            const safeResolve = (data) => {
                if (hasResolved) return;
                hasResolved = true;
                clearTimeout(timeoutId);
                try { if (server) server.close(); } catch (e) { }
                resolve(data);
            };

            server = http.createServer(async (req, res) => {
                const urlObj = new URL(req.url, REDIRECT_URI);
                const token = urlObj.searchParams.get('token') || urlObj.searchParams.get('access_token');

                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(`
                    <html>
                        <head>
                            <title>Authentication Successful</title>
                            <style>
                                body { font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background-color: #09090b; color: #fff; }
                                .box { text-align: center; border: 1px solid #27272a; padding: 40px; border-radius: 12px; background: #18181b; }
                                h2 { color: #34d399; margin-top: 0; }
                            </style>
                        </head>
                        <body>
                            <div class="box">
                                <h2>✅ Signed in to Orbit via Puter</h2>
                                <p>You can close this tab and return to the Orbit app.</p>
                            </div>
                            <script>setTimeout(() => window.close(), 3000);</script>
                        </body>
                    </html>
                `);

                if (!token) {
                    return safeResolve({ success: false, error: 'No token in callback URL' });
                }

                // Exchange/verify token
                let username = null;
                try {
                    const userResp = await fetch('https://api.puter.com/whoami', {
                        headers: { 'Authorization': `Bearer ${token}` }
                    });
                    if (userResp.ok) {
                        const userData = await userResp.json();
                        username = userData.username || userData.email || null;
                    }
                } catch (e) {
                    console.error('[Puter] Failed to fetch profile metadata');
                }

                globalStore.set(PUTER_TOKEN_KEY, token);
                if (username) globalStore.set(PUTER_USERNAME_KEY, username);

                safeResolve({ success: true, username });
            });

            server.listen(port, '127.0.0.1', () => {
                console.log(`[Main] Ephemeral auth server listening on port ${port}. Launching official Puter auth URL...`);
                shell.openExternal(authUrl);

                // 5-minute timeout incase user closes browser or aborts
                timeoutId = setTimeout(() => {
                    safeResolve({ success: false, error: 'Sign-in timed out' });
                }, 300000);
            });

            server.on('error', (err) => {
                safeResolve({ success: false, error: `Failed to start local auth server: ${err.message}` });
            });
        });
    });

    ipcMain.handle('puter:chat', async (event, { model, messages }) => {
        const token = globalStore.get(PUTER_TOKEN_KEY);
        if (!token) {
            if (!event.sender.isDestroyed()) event.sender.send('puter:error', 'PUTER_NOT_SIGNED_IN');
            return;
        }

        try {
            const response = await fetch('https://api.puter.com/puterai/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ model, messages, stream: true })
            });

            if (!response.ok) {
                if (response.status === 401 || response.status === 403) {
                    // Token expired — evict it so the UI shows Sign In again
                    globalStore.delete(PUTER_TOKEN_KEY);
                    globalStore.delete(PUTER_USERNAME_KEY);
                    if (!event.sender.isDestroyed()) event.sender.send('puter:error', 'PUTER_AUTH_EXPIRED');
                } else {
                    const errText = await response.text().catch(() => '');
                    if (!event.sender.isDestroyed()) event.sender.send('puter:error', `Puter API error ${response.status}: ${errText.slice(0, 200)}`);
                }
                return;
            }

            // Parse SSE stream
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop();

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed || !trimmed.startsWith('data: ')) continue;
                    const dataStr = trimmed.slice(6);
                    if (dataStr === '[DONE]') {
                        if (!event.sender.isDestroyed()) event.sender.send('puter:done');
                        return;
                    }
                    try {
                        const data = JSON.parse(dataStr);
                        const content = data.choices?.[0]?.delta?.content;
                        if (content) {
                            if (!event.sender.isDestroyed()) event.sender.send('puter:token', content);
                        }
                    } catch (e) { }
                }
            }
            if (!event.sender.isDestroyed()) event.sender.send('puter:done');
        } catch (err) {
            if (!event.sender.isDestroyed()) event.sender.send('puter:error', err.message);
        }
    });


    // ————————————————————————————————————————————————————————————————————————————————————————————————————
    const getAccount = () => globalStore.get('currentAccount') || 'Account 1';
    const getKnownAccounts = () => globalStore.get('knownAccounts') || [getAccount()];
    // Assign IDs to all existing accounts on startup (migration for accounts created before ID system)
    getKnownAccounts().forEach(name => getOrCreateAccountId(name));
    const getAccountId = () => getOrCreateAccountId(getAccount());
    keyManager.init(getAccountId);
    googleAuth.init(getAccount);
    dbModule.init(getAccount);
    initGeminiChat(getAccount);

    // Migrate any legacy global data to the current account's folder (once)
    keyManager.migrateLegacyKey().catch(() => { });
    googleAuth.migrateLegacyTokens();

    Store.initRenderer();
    setupGeminiChat();

    // ─ Account password IPC ─────────────────────────────────────────────────────────────────────────────
    ipcMain.handle('account-has-password', async (_, { accountName }) => {
        const id = getOrCreateAccountId(accountName ?? getAccount());
        return accPwd.hasPassword(id);
    });

    ipcMain.handle('account-verify-password', async (_, { accountName, password }) => {
        const id = getOrCreateAccountId(accountName || getAccount());
        return accPwd.verifyPassword(id, password);
    });

    ipcMain.handle('account-set-password', async (_, { accountName, newPassword, currentPassword }) => {
        const id = getOrCreateAccountId(accountName || getAccount());
        return accPwd.setPassword(id, newPassword, currentPassword || null);
    });

    ipcMain.handle('account-remove-password', async (_, { accountName, password }) => {
        const id = getOrCreateAccountId(accountName || getAccount());
        return accPwd.removePassword(id, password);
    });

    // ─ Emergency: clear a stuck/orphaned password without verification ──────────────────────
    ipcMain.handle('account-clear-password', async (_, { accountName }) => {
        try {
            const keytar = require('keytar');
            const id = getOrCreateAccountId(accountName || getAccount());
            let d = true;
            while (d) { try { d = await keytar.deletePassword('OrbitPassword', `password::${id}`); } catch (e) { d = false; } }
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    // ─ Chat delete confirmation logic with "Don't show again" per account ──────────────────────
    ipcMain.handle('get-chat-account-name', () => {
        return globalStore.get('currentAccount') || 'Account 1';
    });

    ipcMain.handle('confirm-delete-session', async (_, { accountName }) => {
        const targetAccount = accountName || globalStore.get('currentAccount') || 'Account 1';
        const dismissedStore = new Store({
            name: 'dismissed-dialogs',
            cwd: path.join('Data', targetAccount)
        });
        const dismissedDialogs = dismissedStore.get('dismissed', {});

        if (dismissedDialogs['delete-chat-confirmation']) {
            return true;
        }

        const { response, checkboxChecked } = await dialog.showMessageBox(mainWindow, {
            type: 'warning',
            title: 'Orbit',
            message: 'Delete this chat? This cannot be undone.',
            buttons: ['OK', 'Cancel'],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
            checkboxLabel: "Don't show again",
            checkboxChecked: false
        });

        if (response === 0) { // OK
            if (checkboxChecked) {
                dismissedDialogs['delete-chat-confirmation'] = true;
                dismissedStore.set('dismissed', dismissedDialogs);
            }
            return true;
        }
        return false;
    });

    // ─ Cross-account API key detection ────────────────────────────────────────────────────────────────
    // Returns other accounts that have a key for the SAME provider, and whether the key matches `currentKey`.
    ipcMain.handle('detect-api-key-accounts', async (_, { currentKey, provider }) => {
        const known = getKnownAccounts().filter(n => n !== getAccount());
        const pairs = known.map(n => ({ name: n, id: getOrCreateAccountId(n) }));
        const currentSuffix = (currentKey || '').slice(-4);
        const results = [];

        for (const pair of pairs) {
            let key = null;
            if (!provider || provider === 'gemini') {
                // Gemini uses the original slot format
                key = await keyManager.getApiKeyForAccount(pair.id);
            } else {
                // Non-Gemini providers use the provider-specific slot
                key = await keyManager.getProviderKeyForAccount(provider, pair.id);
            }
            if (key) {
                results.push({
                    accountName: pair.name,
                    sameKey: key.slice(-4) === currentSuffix && currentSuffix.length === 4,
                    hasPassword: await accPwd.hasPassword(pair.id)
                });
            }
        }
        return results;
    });

    // Retrieve another account's Gemini key (existing, unchanged behaviour).
    ipcMain.handle('get-api-key-for-account', async (_, { accountName, password }) => {
        const id = getOrCreateAccountId(accountName);
        const hasPwd = await accPwd.hasPassword(id);
        if (hasPwd) {
            const ok = await accPwd.verifyPassword(id, password);
            if (!ok) return { success: false, error: 'Incorrect password' };
        }
        const key = await keyManager.getApiKeyForAccount(id);
        if (!key) return { success: false, error: 'No key found' };
        return { success: true, key };
    });

    // Retrieve another account's provider-specific key (for non-Gemini providers).
    ipcMain.handle('get-provider-key-for-account', async (_, { accountName, provider, password }) => {
        const id = getOrCreateAccountId(accountName);
        const hasPwd = await accPwd.hasPassword(id);
        if (hasPwd) {
            const ok = await accPwd.verifyPassword(id, password);
            if (!ok) return { success: false, error: 'Incorrect password' };
        }
        let key = null;
        if (!provider || provider === 'gemini') {
            key = await keyManager.getApiKeyForAccount(id);
        } else {
            key = await keyManager.getProviderKeyForAccount(provider, id);
        }
        if (!key) return { success: false, error: 'No key found' };
        return { success: true, key };
    });

    // ─ Cross-account Google account detection ────────────────────────────────────────────────────────
    ipcMain.handle('detect-google-accounts', async () => {
        const known = getKnownAccounts().filter(n => n !== getAccount());
        const accounts = await googleAuth.listLinkedAccounts(known);
        const results = [];
        for (const acc of accounts) {
            const id = getOrCreateAccountId(acc.accountName);
            results.push({
                ...acc,
                hasPassword: await accPwd.hasPassword(id)
            });
        }
        return results;
    });



    ipcMain.handle('copy-google-auth-to-current', async (_, { fromAccount, password }) => {
        const id = getOrCreateAccountId(fromAccount);
        const hasPwd = await accPwd.hasPassword(id);
        if (hasPwd) {
            const ok = await accPwd.verifyPassword(id, password);
            if (!ok) return { success: false, error: 'Incorrect password' };
        }
        const copied = googleAuth.copyTokensToCurrentAccount(fromAccount);
        return { success: copied };
    });


    // ─ Clear in-memory chat context (called before account switch) ──────────────────────────
    // Prevents old account's conversation from leaking into new session.
    const { clearChatContext } = require('./geminiChat.cjs');
    ipcMain.handle('clear-chat-context', async () => {
        if (typeof clearChatContext === 'function') clearChatContext();
        return { success: true };
    });

    // Process any pending account operations (rename/delete) that require restart
    await processPendingActions();
    // Refresh currentAccount after potential changes
    currentAccount = globalStore.get('currentAccount') || 'Account 1';

    // Purge any orphaned password entries from the OS credential vault.
    // This cleans up hashes left behind when the app data folder is deleted
    // or accounts are removed outside the normal flow.
    const knownAccounts = globalStore.get('knownAccounts') || [];
    // Purge using IDs — the permanent keytar slot identifiers
    const knownIds = knownAccounts.map(n => getOrCreateAccountId(n));
    await accPwd.purgeOrphanedPasswords(knownIds);
    await keyManager.purgeOrphanedApiKeys(knownIds);

    // AUTO-SCAN FOR ABANDONED DATA: Run every 20 app opens
    const appOpenCount = globalStore.get('appOpenCount') || 0;
    const newCount = appOpenCount + 1;
    globalStore.set('appOpenCount', newCount);

    if (appOpenCount % 3 === 0) {
        try {
            backupLocalDbSilently();
        } catch (e) {
            console.error('[Main] Backup on boot failed:', e);
        }
    }

    // --- YT Player IPC Handlers ---
    ipcMain.handle('open-yt-player', (event, url) => {
        createYTWindow(url);
        return true;
    });
    ipcMain.handle('close-yt-player', (event) => {
        if (ytWindow && !ytWindow.isDestroyed()) {
            ytWindow.close();
        }
        return true;
    });
    ipcMain.handle('toggle-yt-player-fullscreen', (event) => {
        if (ytWindow && !ytWindow.isDestroyed()) {
            ytWindow.setFullScreen(!ytWindow.isFullScreen());
        }
        return true;
    });

    if (newCount % 20 === 0) {
        // Run scan and cleanup silently in background
        setTimeout(async () => {
            try {
                const scanResult = await performAbandonedDataScan();
                if (scanResult.success && scanResult.items && scanResult.items.length > 0) {
                    // Auto-delete all abandoned items
                    await performAbandonedDataCleanup(scanResult.items);
                }
            } catch (e) {
                console.error('[Auto-Scan] Failed:', e);
            }
        }, 3000); // Wait 3 seconds after app startup to avoid blocking
    }


    // Initialize Focus Manager (Crash Recovery + State Load)
    FocusManager = require('./focusManager.cjs');
    focusManager = new FocusManager();
    PacManager = require('./pacManager.cjs');
    pacManager = new PacManager();
    try {
        await focusManager.init(currentAccount);
        await pacManager.init(currentAccount);
    } catch (error) {
        if (error.message === 'DNS_CORRUPTION_DETECTED') {
            // Show interactive "Fix it" dialog
            let fixed = false;
            while (!fixed) {
                const { response } = await dialog.showMessageBox({
                    type: 'error',
                    title: 'Orbit found an Error',
                    message: 'Bad/Corrupted Network Configuration Detected',
                    detail: "Websites may stop loading and the internet may seem broken. You can't start the app with a Corrupted Network Configuration. Click on 'Fix it' and Approve the Admin Permission.",
                    buttons: ['Fix it'],
                    defaultId: 0,
                    cancelId: -1, // No cancel button, only close (X) button
                    noLink: true
                });

                if (response === 0) {
                    // User clicked "Fix it", try to restore DNS
                    try {
                        await focusManager.stopFocusMode(true);
                        fixed = true; // Success, exit loop
                    } catch (fixError) {
                        // UAC rejected, show error and loop back
                        dialog.showErrorBox(
                            'Bad Network Configuration',
                            "Bad Network Configuration found. Please Approve the Admin Permission UAC prompt by clicking 'Yes' to fix it. You can't start the app with a Corrupted Network Configuration."
                        );
                    }
                } else {
                    // User closed the dialog (X button), exit app
                    console.log('[Main] User closed DNS corruption dialog, exiting...');
                    app.exit(1);
                    return;
                }
            }
        } else if (error.message === 'DNS_RESTORATION_FAILED') {
            dialog.showErrorBox(
                'Bad Network Configuration',
                "Bad Network Configuration found. Websites may stop loading and the internet may seem broken. You can't start the app with a Corrupted Network Configuration. Please try starting the app again and Approve the Admin Permission UAC prompt by clicking 'Yes' to fix it."
            );
            console.error('[Main] DNS restoration failed, exiting app...');
            app.exit(1);
            return;
        } else {
            throw error;
        }
    }
    emitProgress('network:check');

    // Double-flag conflict resolution: prioritize pending update over cache wipe
    if (globalStore.get('updatePending')) {
        const currentVersion = app.getVersion();
        const downloadedVersion = globalStore.get('downloadedVersion');

        // Simple semver check to prevent downgrades
        const isNewer = (v1, v2) => {
            if (!v1 || !v2) return false;
            const p1 = v1.replace(/^v/, '').split('.').map(Number);
            const p2 = v2.replace(/^v/, '').split('.').map(Number);
            for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
                const n1 = p1[i] || 0, n2 = p2[i] || 0;
                if (n1 > n2) return true;
                if (n1 < n2) return false;
            }
            return false;
        };

        // Version regression guard
        if (downloadedVersion && !isNewer(downloadedVersion, currentVersion)) {
            console.log(`[Updater] Aborting update: downloaded version ${downloadedVersion} is not strictly newer than current version ${currentVersion}`);
            globalStore.delete('updatePending');
            globalStore.delete('downloadedVersion');
            globalStore.delete('retryUpdateOnNextLaunch');
            wipeUpdateCache().catch(console.error);
            // Continue normal startup...
        } else {
            const splashWindow = new BrowserWindow({
                width: 400,
                height: 250,
                frame: false,
                transparent: true,
                alwaysOnTop: true,
                resizable: false,
                show: false,
                webPreferences: {
                    nodeIntegration: false,
                    contextIsolation: true
                }
            });

            await splashWindow.loadFile(path.join(__dirname, '../public/updating.html'));

            splashWindow.once('ready-to-show', () => {
                splashWindow.show();
                // Call silent force-restart shortly after splash renders
                setTimeout(() => {
                    globalStore.delete('updatePending');
                    globalStore.delete('downloadedVersion');
                    autoUpdater.quitAndInstall(true, true);
                }, 500);
            });

            return; // Abort normal app startup
        }
    } else if (globalStore.get('retryUpdateOnNextLaunch')) {
        // Clean up partial downloads from a previously failed attempt
        globalStore.delete('retryUpdateOnNextLaunch');
        await wipeUpdateCache().catch(console.error);
    }

    emitProgress('window:create');
    // Navigate main window to app
    createWindow({ initialSplash: false });

    // Register network monitor IPC handlers
    if (mainWindow) {
        initNetworkMonitor(ipcMain, mainWindow);
    }

    // Silent update check on startup — delayed 15s to keep boot ultra-lightweight
    setTimeout(() => {
        checkInternetAndUpdate();
    }, 15000);

    // Background update check every 3 hours
    updaterIntervalId = setInterval(checkInternetAndUpdate, 3 * 60 * 60 * 1000);

    // Listen for renderer console messages to debug blank screen
    if (mainWindow) {
        mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
            if (level >= 2) { // 2 = warning, 3 = error
                console.log(`[Renderer Error/Warn] ${message} (Source: ${sourceId}:${line})`);
            }
        });
    }

    }).catch(err => {
        console.error(`[${Date.now()}] Boot error:`, err);
    });

    // FCM Background Fallback: The Deno Backend may push to the OS tray.
    // Ensure the renderer doesn't receive duplicate events via the old proxy,
    // so we completely remove the proxy and let the renderer handle FCM natively via Firebase SDK.


    // Register media keys (global shortcuts)
    if (typeof registerMediaKeys === 'function') {
        registerMediaKeys();
    }

    ipcMain.handle('get-user-data-path', () => app.getPath('userData'));

    // Note open mode handlers (explicit main process sync)
    ipcMain.handle('get-note-open-mode', () => {
        return globalStore.get('jee_study_manager_open_mode', 'windowed');
    });

    ipcMain.handle('set-note-open-mode', (event, mode) => {
        globalStore.set('jee_study_manager_open_mode', mode);
        return true;
    });

    // Custom confirmation dialog with proper 'Orbit' title and "Don't show again" option
    // Preferences stored per-user in their account folder
    ipcMain.handle('show-confirm-dialog', async (event, message, dialogId = null, type = 'warning') => {
        const win = BrowserWindow.fromWebContents(event.sender);

        // If dialogId provided, check if user dismissed this dialog before
        if (dialogId) {
            const dismissedStore = new Store({
                name: 'dismissed-dialogs',
                cwd: `Data/${currentAccount || 'Account 1'}`
            });
            const dismissedDialogs = dismissedStore.get('dismissed', {});
            if (dismissedDialogs[dialogId]) {
                console.log(`[Dialog] Skipping dismissed dialog: ${dialogId}`);
                return true; // Auto-confirm
            }
        }

        const result = await dialog.showMessageBox(win, {
            type: type,
            title: 'Orbit',
            message: message,
            buttons: ['OK', 'Cancel'],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
            checkboxLabel: dialogId ? "Don't show this warning again" : undefined,
            checkboxChecked: false
        });

        // If OK clicked and checkbox checked, save preference
        if (result.response === 0 && result.checkboxChecked && dialogId) {
            const dismissedStore = new Store({
                name: 'dismissed-dialogs',
                cwd: `Data/${currentAccount || 'Account 1'}`
            });
            const dismissedDialogs = dismissedStore.get('dismissed', {});
            dismissedDialogs[dialogId] = true;
            dismissedStore.set('dismissed', dismissedDialogs);
            console.log(`[Dialog] Dismissed permanently: ${dialogId}`);
        }

        return result.response === 0; // Returns true if OK clicked
    });

    // Reset all dismissed dialog preferences for current user
    ipcMain.handle('reset-dialog-preferences', async () => {
        const dismissedStore = new Store({
            name: 'dismissed-dialogs',
            cwd: `Data/${currentAccount || 'Account 1'}`
        });
        dismissedStore.set('dismissed', {});
        console.log('[Dialog] Reset all dismissed dialog preferences');
        return true;
    });
});

// Account switching handler
ipcMain.handle('account-switched', async (event, accountName) => {
    console.log('[Main] Switched account to:', accountName);

    // 1. TEARDOWN
    await closeAuxiliaryWindows();
    if (pacManager) await pacManager.stopFocusMode();
    if (focusManager) await focusManager.stopFocusMode();

    // 2. SWITCH
    currentAccount = accountName;
    if (focusManager) await focusManager.setAccount(accountName);
    if (pacManager) await pacManager.setAccount(accountName);
    return true;
});

// Delete account folder handler (SOFT RESTART)
ipcMain.handle('delete-account-folder', async (event, accountName) => {
    console.log('[Main IPC] delete-account-folder called for:', accountName);
    if (!accountName) return false;

    // 1. TEARDOWN
    await closeAuxiliaryWindows();
    if (pacManager) await pacManager.stopFocusMode();
    if (focusManager) await focusManager.stopFocusMode();

    // 2. Try Soft Action first
    const success = await executeAccountAction('DELETE', accountName);
    if (success) {
        console.log('[Main IPC] Soft Delete successful. Reloading...');
        currentAccount = globalStore.get('currentAccount') || 'Account 1';
        if (focusManager) await focusManager.setAccount(currentAccount);
        if (pacManager) await pacManager.setAccount(currentAccount);
        if (mainWindow) {
            if (isDev) mainWindow.loadURL('http://localhost:5174');
            else mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
        }
        return true;
    }

    // 3. Fallback to Hard Restart if locked
    console.log('[Main IPC] Soft Delete failed (likely locked). Falling back to Hard Restart...');
    globalStore.set('pendingAction', { type: 'DELETE', accountName });
    app.relaunch();
    app.quit();
    return true;
});

// Hard Reset account (SOFT RESTART)
ipcMain.handle('hard-reset-account', async (event, accountName, options = {}) => {
    console.log('[Main IPC] hard-reset-account called for:', accountName, 'options:', options);
    if (!accountName) return false;

    // 1. TEARDOWN
    await closeAuxiliaryWindows();
    if (pacManager) await pacManager.stopFocusMode();
    if (focusManager) await focusManager.stopFocusMode();

    // 2. Try Soft Action first
    const success = await executeAccountAction('RESET', accountName, null, options);
    if (success) {
        console.log('[Main IPC] Soft Reset successful. Reloading...');
        currentAccount = globalStore.get('currentAccount') || 'Account 1';
        if (focusManager) await focusManager.setAccount(currentAccount);
        if (pacManager) await pacManager.setAccount(currentAccount);
        if (mainWindow) {
            if (isDev) mainWindow.loadURL('http://localhost:5174');
            else mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
        }
        return true;
    }

    // 3. Fallback to Hard Restart
    console.log('[Main IPC] Soft Reset failed. Falling back to Hard Restart...');
    globalStore.set('pendingAction', { type: 'RESET', accountName });
    app.relaunch();
    app.quit();
    return true;
});

// Rename account folder handler (SOFT RESTART)
ipcMain.handle('rename-account-folder', async (event, oldName, newName) => {
    console.log('[Main IPC] rename-account-folder called:', oldName, '->', newName);
    if (!oldName || !newName) return { success: false, error: 'Invalid names' };

    // 1. TEARDOWN
    await closeAuxiliaryWindows();
    if (pacManager) await pacManager.stopFocusMode();
    if (focusManager) await focusManager.stopFocusMode();

    // 2. Try Soft Action first
    const success = await executeAccountAction('RENAME', oldName, newName);
    if (success) {
        console.log('[Main IPC] Soft Rename successful. Reloading...');
        currentAccount = globalStore.get('currentAccount') || 'Account 1';
        if (focusManager) await focusManager.setAccount(currentAccount);
        if (pacManager) await pacManager.setAccount(currentAccount);
        if (mainWindow) {
            if (isDev) mainWindow.loadURL('http://localhost:5174');
            else mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
        }
        return { success: true };
    }

    // 3. Fallback
    console.log('[Main IPC] Soft Rename failed. Falling back to Hard Restart...');
    globalStore.set('pendingAction', { type: 'RENAME', accountName: oldName, newName });
    app.relaunch();
    app.quit();
    return { success: true };
});

// Server-side password gate for rename — ensures the frontend can't be bypassed
ipcMain.handle('check-rename-password', async (event, { accountName, password }) => {
    const id = getOrCreateAccountId(accountName);
    const hasPwd = await accPwd.hasPassword(id);
    if (!hasPwd) return { allowed: true };
    const ok = await accPwd.verifyPassword(id, password);
    return { allowed: ok, requiresPassword: true };
});

// Tool preferences handlers (global sync)
ipcMain.handle('get-tool-preferences', () => {
    return globalStore.get('jee_study_manager_tool_preferences') || {};
});

// ============================================
// CLEANUP HANDLER (Background Process)
// ============================================
// ============================================
// CLEANUP HANDLER (Background Process)
// ============================================
ipcMain.handle('cleanup-orphaned-assets', async (event, { noteDir, usedAssets }) => {
    console.log('[Main Cleanup] Starting cleanup for:', noteDir);
    if (!fs.existsSync(noteDir)) return { success: false, error: 'Directory not found' };

    try {
        const keepSet = new Set(['content.json', 'snapshots', 'cleanup_debug.log', ...usedAssets]);

        // Use async readdir to allow main loop to breathe
        const files = await fs.promises.readdir(noteDir);
        let deletedCount = 0;

        for (const file of files) {
            const filePath = path.join(noteDir, file);
            let stat;
            try { stat = await fs.promises.stat(filePath); } catch (e) { continue; }

            // Skip directories
            if (stat.isDirectory()) continue;

            if (!keepSet.has(file)) {
                try {
                    await fs.promises.unlink(filePath);
                    console.log('[Main Cleanup] Deleted:', file);
                    deletedCount++;
                } catch (err) {
                    console.error('[Main Cleanup] Failed to delete:', file, err.message);
                }
            }
        }
        return { success: true, deletedCount };
    } catch (e) {
        console.error('[Main Cleanup] Error:', e);
        return { success: false, error: e.message };
    }
});

// ============================================
// FOCUS MODE HANDLERS
// ============================================

ipcMain.handle('get-focus-status', async () => {
    return {
        success: true,
        urls: focusManager.getBlocklist(),
        isActive: focusManager.getIsBlocking() || (pacManager && pacManager.getIsBlocking())
    };
});

// Update list without changing active state (unless active, then server updates dynamically)



ipcMain.handle('set-tool-preferences', (event, prefs) => {
    // console.log('[Main] Setting tool preferences:', prefs);
    globalStore.set('jee_study_manager_tool_preferences', prefs);
    return true;
});

ipcMain.handle('get-reset-preferences', () => {
    return globalStore.get('orbit_reset_preferences') || {};
});

ipcMain.handle('set-reset-preferences', (event, prefs) => {
    globalStore.set('orbit_reset_preferences', prefs);
    return true;
});

ipcMain.on('sync-tool-preferences', (event, prefs) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    // Broadcast to all windows except the sender
    BrowserWindow.getAllWindows().forEach(win => {
        if (win !== senderWindow && win.webContents) {
            win.webContents.send('tool-preferences-changed', prefs);
        }
    });
});

// Window control handlers for main window
ipcMain.on('window-minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.minimize();
});
// Legacy alias
ipcMain.on('minimize-window', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.minimize();
});
ipcMain.on('window-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;

    const { screen } = require('electron');
    const currentDisplay = screen.getDisplayMatching(win.getBounds());
    const { x: workAreaX, y: workAreaY, width: workAreaWidth, height: workAreaHeight } = currentDisplay.workArea;

    const windowWidth = Math.round(workAreaWidth * 0.85);
    const windowHeight = workAreaHeight;
    const centerX = Math.round((workAreaWidth - windowWidth) / 2);

    // Check if window is at or near fullscreen size (not just isMaximized flag)
    const bounds = win.getBounds();
    const isAtFullSize = bounds.width >= workAreaWidth * 0.95; // If width is 95%+ of screen

    if (win.isMaximized() || isAtFullSize) {
        // Unmaximize to windowed mode
        if (win.isFullScreen()) win.setFullScreen(false);
        if (win.isSimpleFullScreen()) win.setSimpleFullScreen(false);
        win.setResizable(true);
        if (win.isMaximized()) win.unmaximize();
        win.setBounds({ x: workAreaX + centerX, y: workAreaY, width: windowWidth, height: windowHeight }, false);
    } else {
        win.maximize();
    }
});
ipcMain.on('window-close', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
        if (win === mainWindow) {
            console.log('[Main] Main window closed, quitting app...');
            await closeAuxiliaryWindows();
            app.quit();
        } else {
            win.close();
        }
    }
});
// Legacy alias
ipcMain.on('close-window', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
        if (win === mainWindow) {
            await closeAuxiliaryWindows();
            app.quit();
        } else {
            win.close();
        }
    }
});
ipcMain.handle('window-is-maximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win?.isMaximized();
});

// Explicit set handlers (not toggle) for fullscreen/windowed mode buttons
ipcMain.on('window-set-maximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isMaximized()) {
        win.maximize();
    }
});

ipcMain.on('window-set-unmaximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
        const { screen } = require('electron');
        const currentDisplay = screen.getDisplayMatching(win.getBounds());
        const { x: workAreaX, y: workAreaY, width: workAreaWidth, height: workAreaHeight } = currentDisplay.workArea;

        const windowWidth = Math.round(workAreaWidth * 0.85);
        const windowHeight = workAreaHeight;
        const centerX = Math.round((workAreaWidth - windowWidth) / 2);

        if (win.isFullScreen()) win.setFullScreen(false);
        if (win.isSimpleFullScreen()) win.setSimpleFullScreen(false);
        win.setResizable(true);
        if (win.isMaximized()) win.unmaximize();
        win.setBounds({ x: workAreaX + centerX, y: workAreaY, width: windowWidth, height: windowHeight }, false);
    }
});

// Sync note open mode preference across all open note windows
ipcMain.on('sync-note-open-mode', (event, mode) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    // Broadcast to all windows except the sender
    BrowserWindow.getAllWindows().forEach(win => {
        if (win !== senderWindow && win.webContents) {
            win.webContents.send('note-open-mode-changed', mode);
        }
    });
});

// PDF window handlers
ipcMain.handle('open-pdf-window', (event, bookData) => {
    if (bookData.fileType === 'youtube') {
        createYTWindow(bookData.path);
        return null;
    }
    const isHtml = bookData.path.endsWith('.html') || bookData.path.endsWith('.htm');
    const isPdf = bookData.path.endsWith('.pdf');
    if (!isHtml && !isPdf) {
        // It's a custom file type. Open it using the system default app!
        const { shell } = require('electron');
        shell.openPath(bookData.path);
        return null;
    }
    return createPDFWindow(bookData);
});

ipcMain.on('close-pdf-window', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.close();
});

ipcMain.handle('delete-library-item', async (event, { path: filePath, bookId }) => {
    try {
        if (filePath && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
            console.log(`[Main] Deleted PDF: ${filePath}`);
        }

        const userDataPath = app.getPath('userData');
        const annotationsPath = path.join(userDataPath, 'Data', currentAccount || 'Account 1', 'annotations', `${bookId}.json`);
        if (fs.existsSync(annotationsPath)) {
            fs.unlinkSync(annotationsPath);
            console.log(`[Main] Deleted annotations: ${annotationsPath}`);
        }
        return { success: true };
    } catch (error) {
        console.error('[Main] Error deleting library item:', error);
        return { success: false, error: error.message };
    }
});


// Note window handlers
ipcMain.handle('open-note-window', (event, noteData) => {
    return createNoteWindow(noteData);
});

ipcMain.on('close-note-window', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.close();
});

// Advanced Agentic Note Control IPC
ipcMain.handle('agent-execute-note-command', async (event, { code }) => {
    try {
        // If there is an active note window, execute the JS in its context
        if (noteWindowsByNoteId.size === 0) {
            return { success: false, error: "No Advanced Note window is currently open." };
        }

        // Grab the first active Note Window (assuming the user is looking at it)
        const targetWin = Array.from(noteWindowsByNoteId.values())[0];

        if (!targetWin || targetWin.isDestroyed()) {
            return { success: false, error: "Note window is destroyed." };
        }

        const wrappedCode = `
            (async () => {
                try {
                    if (typeof window.__noteAgentAPI === 'undefined') {
                        throw new Error("This note window is not an Advanced Note or the Agent API hasn't initialized yet.");
                    }
                    const __result = await (async () => { ${code} })();
                    return { success: true, result: __result };
                } catch (e) {
                    return { success: false, error: e.message };
                }
            })()
        `;

        const executionResult = await targetWin.webContents.executeJavaScript(wrappedCode, true);

        if (executionResult && executionResult.success === false) {
            return { success: false, error: executionResult.error };
        }
        return { success: true, result: executionResult?.result };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// Game window handler
let gameWindow = null;
let mindmapWindow = null;

function createMindmapWindow() {
    if (mindmapWindow && !mindmapWindow.isDestroyed()) {
        if (mindmapWindow.isMinimized()) mindmapWindow.restore();
        mindmapWindow.focus();
        return;
    }

    const { screen } = require('electron');
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

    mindmapWindow = new BrowserWindow({
        width: Math.floor(screenWidth * 0.9),
        height: Math.floor(screenHeight * 0.9),
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            webSecurity: false
        },
        autoHideMenuBar: true,
        backgroundColor: '#0f1117',
        show: false,
        titleBarStyle: 'hidden',
        titleBarOverlay: {
            color: '#13151f',
            symbolColor: '#a1a1aa',
            height: 48
        },
        title: 'MindForge — Mind Map Creator',
        icon: path.join(__dirname, '../public/Orbit_Logo.ico')
    });

    mindmapWindow.loadFile(path.join(__dirname, 'mindmap.html'));

    mindmapWindow.once('ready-to-show', () => {
        mindmapWindow.show();
    });

    mindmapWindow.on('closed', () => {
        mindmapWindow = null;
    });
}

function createGameWindow() {
    // Check if game window already exists
    if (gameWindow && !gameWindow.isDestroyed()) {
        if (gameWindow.isMinimized()) gameWindow.restore();
        gameWindow.focus();
        return;
    }

    const { screen } = require('electron');
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

    gameWindow = new BrowserWindow({
        width: screenWidth,
        height: screenHeight,
        x: 0,
        y: 0,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            preload: path.join(__dirname, 'preload.cjs'),
            webSecurity: false
        },
        frame: false,
        backgroundColor: '#000000',
        show: false,
        parent: null,
        fullscreen: true
    });

    // ANIMATION ENGINE: Randomize which animation to show (0-9)
    const TOTAL_ANIMATIONS = 10;
    const currentAnimIndex = Math.floor(Math.random() * TOTAL_ANIMATIONS);

    if (isDev) {
        gameWindow.loadURL(`http://localhost:5174?game=true&anim=${currentAnimIndex}`);
    } else {
        gameWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
            query: { game: 'true', anim: currentAnimIndex.toString() }
        });
    }

    gameWindow.once('ready-to-show', () => {
        gameWindow.show();
    });

    gameWindow.on('closed', () => {
        gameWindow = null;
    });
}

ipcMain.on('close-game-window', () => {
    if (gameWindow && !gameWindow.isDestroyed()) {
        gameWindow.close();
    }
});

// Redirect main window to study section and close game window
ipcMain.on('go-to-study', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('navigate-to-view', 'study');
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
    }
    if (gameWindow && !gameWindow.isDestroyed()) {
        gameWindow.close();
    }
});

ipcMain.on('minimize-game-window', () => {
    if (gameWindow && !gameWindow.isDestroyed()) {
        gameWindow.minimize();
    }
});

ipcMain.handle('open-game-window', () => {
    createGameWindow();
    return true;
});

ipcMain.handle('open-mindmap', () => {
    createMindmapWindow();
    return true;
});

ipcMain.on('close-game-window', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.close();
});

// Minimize PDF window
ipcMain.on('minimize-window', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.minimize();
});

/**
 * Closes all open auxiliary windows (PDFs, Notes, Games, Focus)
 * This is used during account reset/delete/rename to ensure a clean state
 */
async function closeAuxiliaryWindows() {
    console.log('[Main] Closing all auxiliary windows...');
    isForceClosing = true; // Suppress study session confirmation prompt

    // Close PDF Windows
    for (const [id, win] of pdfWindowsByBookId) {
        if (win && !win.isDestroyed()) win.close();
    }
    pdfWindowsByBookId.clear();

    // Close Note Windows
    for (const [id, win] of noteWindowsByNoteId) {
        if (win && !win.isDestroyed()) win.close();
    }
    noteWindowsByNoteId.clear();

    // Close Game Window
    if (gameWindow && !gameWindow.isDestroyed()) {
        gameWindow.close();
        gameWindow = null;
    }

    // Close MindMap Window
    if (mindmapWindow && !mindmapWindow.isDestroyed()) {
        mindmapWindow.close();
        mindmapWindow = null;
    }

    // Close Focus Window
    if (focusWindow && !focusWindow.isDestroyed()) {
        const fw = focusWindow; // Capture ref
        // Use close() instead of destroy() to allow beforeunload events (for logging) to fire.
        // isForceClosing = true at the start of this function ensures prompts are bypassed.
        fw.close();
        focusWindow = null;

        // Robust wait for window to finalize its I/O and close
        await Promise.race([
            new Promise(resolve => {
                if (fw.isDestroyed()) resolve();
                else fw.once('closed', resolve);
            }),
            new Promise(resolve => setTimeout(resolve, 2000)) // 2s safety timeout
        ]);
        console.log('[Main] Focus window closed/finalized.');
    }

    // Tiny delay to ensure other windows have initiated closure
    await new Promise(resolve => setTimeout(resolve, 300));
}

// Request all PDF windows to return their current annotations directly via IPC
// This BYPASSES disk I/O entirely - 100% reliable
ipcMain.handle('get-open-pdf-annotations', async () => {
    const annotationsMap = {}; // { bookId: annotations }

    const promises = [];
    for (const [bookId, window] of pdfWindowsByBookId) {
        if (window && !window.isDestroyed()) {
            const promise = new Promise((resolve) => {
                const channel = `annotations-data-${bookId}`;
                const timeout = setTimeout(() => {
                    ipcMain.removeHandler(channel);
                    resolve({ bookId, annotations: null }); // Timeout - no data
                }, 3000);

                // One-time handler for this book's annotation data
                ipcMain.handleOnce(channel, (event, annotations) => {
                    clearTimeout(timeout);
                    resolve({ bookId, annotations });
                    return true;
                });

                // Request annotations from PDF window
                window.webContents.send('get-annotations-request', bookId);
            });
            promises.push(promise);
        }
    }

    // Wait for all PDF windows to send their annotations
    const results = await Promise.all(promises);
    for (const { bookId, annotations } of results) {
        if (annotations) {
            annotationsMap[bookId] = annotations;
        }
    }

    return annotationsMap;
});

// Legacy flush handler (kept for compatibility, but now also writes to disk)
ipcMain.handle('request-pdf-windows-flush', async () => {
    for (const [bookId, window] of pdfWindowsByBookId) {
        if (window && !window.isDestroyed()) {
            window.webContents.send('flush-annotations', bookId);
        }
    }
    await new Promise(resolve => setTimeout(resolve, 500));
    return true;
});

// Folder selection dialog for PDF export
ipcMain.handle('select-folder', async () => {
    const result = await dialog.showOpenDialog({
        properties: ['openDirectory']
    });
    return result.canceled ? null : result.filePaths[0];
});

// File selection dialog for library import with strict filter
ipcMain.handle('library:pick-file', async (event, extensions, description) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
        properties: ['openFile'],
        filters: [
            { name: description || 'Supported Files', extensions: extensions }
        ]
    });
    return result.canceled ? null : result.filePaths[0];
});

// Write PDF file to disk
ipcMain.handle('save-pdf-file', async (event, filePath, buffer) => {
    try {
        if (!filePath) return { success: false, error: 'No path provided' };
        fs.writeFileSync(filePath, Buffer.from(buffer));
        return { success: true, path: filePath };
    } catch (error) {
        console.error('Error saving PDF:', error);
        return { success: false, error: error.message };
    }
});

// Show save dialog for PDF
ipcMain.handle('show-save-dialog', async (event, defaultName) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(win, {
        title: 'Save PDF',
        defaultPath: defaultName || 'Note.pdf',
        filters: [{ name: 'PDF Files', extensions: ['pdf'] }]
    });
    return result.canceled ? null : result.filePath;
});

// Show save dialog for Mind Map
ipcMain.handle('mindmap:show-save-dialog', async (event, defaultName) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(win, {
        title: 'Save Mind Map',
        defaultPath: defaultName || 'mindmap.html',
        filters: [{ name: 'HTML Files', extensions: ['html'] }]
    });
    return result.canceled ? null : result.filePath;
});

// Write mindmap file to disk
ipcMain.handle('mindmap:write-file', async (event, filePath, data) => {
    try {
        if (!filePath) return { success: false, error: 'No path provided' };
        fs.writeFileSync(filePath, data, 'utf-8');
        return { success: true, path: filePath };
    } catch (error) {
        console.error('Error saving Mind Map:', error);
        return { success: false, error: error.message };
    }
});

// ============================================
// NOTE EDITOR FILE HANDLERS
// ============================================

// Select image file for note editor
ipcMain.handle('select-image-file', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
        properties: ['openFile'],
        filters: [
            { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }
        ]
    });
    return result.canceled ? [] : result.filePaths;
});

// Select audio file for note editor
ipcMain.handle('select-audio-file', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
        properties: ['openFile'],
        filters: [
            { name: 'Audio Files', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'webm'] }
        ]
    });
    return result.canceled ? [] : result.filePaths;
});

// ============================================
// MUSIC IPC HANDLERS
// ============================================

// Select music files via dialog
ipcMain.handle('select-music-files', async () => {
    const result = await dialog.showOpenDialog({
        properties: ['openFile', 'multiSelections'],
        filters: [
            { name: 'Audio Files', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'] }
        ]
    });
    return result.canceled ? [] : result.filePaths;
});

// Copy music file to userData, extract and cache thumbnail
ipcMain.handle('copy-music-file', async (event, sourcePath) => {
    try {
        const userDataPath = app.getPath('userData');
        // Use account-specific path
        const musicDir = path.join(userDataPath, 'Data', currentAccount, 'music');
        const thumbnailsDir = path.join(musicDir, 'thumbnails');

        if (!fs.existsSync(musicDir)) {
            fs.mkdirSync(musicDir, { recursive: true });
        }
        if (!fs.existsSync(thumbnailsDir)) {
            fs.mkdirSync(thumbnailsDir, { recursive: true });
        }

        const timestamp = Date.now();
        const originalName = path.basename(sourcePath);
        const safeFileName = originalName.replace(/[^a-z0-9._-]/gi, '_');
        const destFileName = `${timestamp}_${safeFileName}`;
        const destPath = path.join(musicDir, destFileName);

        fs.copyFileSync(sourcePath, destPath);

        // Extract and cache album art thumbnail
        let thumbnailPath = null;
        try {
            const mm = await import('music-metadata');
            const metadata = await mm.parseFile(destPath);

            if (metadata.common.picture && metadata.common.picture.length > 0) {
                const picture = metadata.common.picture[0];
                // Determine extension from format (e.g., image/jpeg -> jpg)
                let ext = 'jpg';

                if (picture.format) {
                    if (picture.format.includes('png')) ext = 'png';
                    else if (picture.format.includes('gif')) ext = 'gif';
                    else if (picture.format.includes('webp')) ext = 'webp';
                }

                const thumbnailFileName = `${timestamp}_${safeFileName.replace(/\.[^.]+$/, '')}.${ext}`;
                thumbnailPath = path.join(thumbnailsDir, thumbnailFileName);
                fs.writeFileSync(thumbnailPath, picture.data);
            }
        } catch (thumbErr) {
            console.warn('Failed to extract thumbnail:', thumbErr.message);
        }

        return { success: true, path: destPath, thumbnailPath, originalFileName: path.basename(originalName, path.extname(originalName)) };
    } catch (error) {
        console.error('Error copying music file:', error);
        return { success: false, error: error.message };
    }
});

// Extract thumbnail from source path without copying file (for linked defaults)
ipcMain.handle('extract-music-thumbnail', async (event, sourcePath) => {
    try {
        const userDataPath = app.getPath('userData');
        const thumbnailsDir = path.join(userDataPath, 'Data', currentAccount, 'music', 'thumbnails');

        if (!fs.existsSync(thumbnailsDir)) {
            fs.mkdirSync(thumbnailsDir, { recursive: true });
        }

        const originalName = path.basename(sourcePath);
        const safeFileName = originalName.replace(/[^a-z0-9._-]/gi, '_');

        // Check for existing thumbnail to prevent duplicates on reset/reload
        try {
            const files = fs.readdirSync(thumbnailsDir);
            const baseNameNoExt = safeFileName.replace(/\.[^.]+$/, '');

            // Look for a file that follows the pattern: {timestamp}_{safeFileNameNoExt}.{ext}
            // We use a regex to ensure exact match of the filename part after the timestamp
            const existing = files.find(f => {
                const match = f.match(/^\d+_(.+)\.[^.]+$/);
                return match && match[1] === baseNameNoExt;
            });

            if (existing) {
                console.log(`[Main] Found existing thumbnail for ${originalName}: ${existing}`);
                return { success: true, thumbnailPath: path.join(thumbnailsDir, existing) };
            }
        } catch (e) {
            // ignore readdir error
        }

        const timestamp = Date.now();

        // Extract and cache album art thumbnail
        let thumbnailPath = null;
        try {
            const mm = await import('music-metadata');
            const metadata = await mm.parseFile(sourcePath);

            if (metadata.common.picture && metadata.common.picture.length > 0) {
                const picture = metadata.common.picture[0];
                let ext = 'jpg';
                if (picture.format) {
                    if (picture.format.includes('png')) ext = 'png';
                    else if (picture.format.includes('gif')) ext = 'gif';
                    else if (picture.format.includes('webp')) ext = 'webp';
                }

                const thumbnailFileName = `${timestamp}_${safeFileName.replace(/\.[^.]+$/, '')}.${ext}`;
                thumbnailPath = path.join(thumbnailsDir, thumbnailFileName);
                fs.writeFileSync(thumbnailPath, picture.data);
            }
        } catch (thumbErr) {
            console.warn('Failed to extract thumbnail:', thumbErr.message);
        }

        return { success: true, thumbnailPath };
    } catch (error) {
        console.error('Error extracting thumbnail:', error);
        return { success: false, error: error.message };
    }
});

// Read music metadata using music-metadata
ipcMain.handle('read-music-metadata', async (event, filePath) => {
    try {
        const mm = await import('music-metadata');
        const metadata = await mm.parseFile(filePath);

        // No need to extract base64 here anymore - thumbnail is cached on copy
        return {
            success: true,
            metadata: {
                title: (metadata.common.title && metadata.common.title.trim()) ? metadata.common.title : '', // Return empty if no title - frontend will use originalFileName
                artist: '', // Artist detection disabled per user request
                album: metadata.common.album || 'Unknown Album',
                duration: metadata.format.duration || 0,
                albumArt: null // Thumbnail path is returned by copy-music-file
            }
        };
    } catch (error) {
        console.error('Error reading music metadata:', error);
        return {
            success: false,
            metadata: {
                title: '', // Return empty - frontend will use originalFileName fallback
                artist: 'Unknown Artist',
                album: 'Unknown Album',
                duration: 0,
                albumArt: null
            }
        };
    }
});

// Delete music file and its thumbnail from userData
ipcMain.handle('delete-music-file', async (event, filePath, thumbnailPath) => {
    try {
        // Delete music file - SAFETY CHECK
        // Only delete if it's inside our Data directory
        const userDataPath = app.getPath('userData');
        const dataDir = path.join(userDataPath, 'Data');

        // Normalize paths for comparison
        const normalizedFilePath = path.normalize(filePath);
        const normalizedDataDir = path.normalize(dataDir);

        if (normalizedFilePath.startsWith(normalizedDataDir)) {
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        } else {
            console.log('Skipping deletion of external file:', filePath);
        }

        // Delete thumbnail if path provided
        if (thumbnailPath && fs.existsSync(thumbnailPath)) {
            fs.unlinkSync(thumbnailPath);
        }

        return { success: true };
    } catch (error) {
        console.error('Error deleting music file:', error);
        return { success: false, error: error.message };
    }
});




// Compute SHA-256 hash of a music file using streams (never loads whole file)
ipcMain.handle('hash-music-file', async (event, filePath) => {
    try {
        const crypto = require('crypto');
        const hash = crypto.createHash('sha256');

        let fileSize = 0;
        try { fileSize = fs.statSync(filePath).size; } catch (e) { /* ignore */ }

        let bytesRead = 0;

        return await new Promise((resolve) => {
            const stream = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 }); // 256KB chunks
            stream.on('data', (chunk) => {
                hash.update(chunk);
                bytesRead += chunk.length;
                // Send real-time progress to renderer
                if (!event.sender.isDestroyed()) {
                    const progress = fileSize > 0 ? Math.round((bytesRead / fileSize) * 100) : 0;
                    event.sender.send('hash-progress', { bytesRead, fileSize, progress });
                }
            });
            stream.on('end', () => {
                resolve({ success: true, hash: hash.digest('hex') });
            });
            stream.on('error', (err) => {
                console.error('[Main] hash-music-file error:', err.message);
                resolve({ success: false, error: err.message });
            });
        });
    } catch (error) {
        console.error('[Main] hash-music-file exception:', error);
        return { success: false, error: error.message };
    }
});

// ============================================
// NOTE ASSETS HANDLERS (Images/Audio)
// ============================================

// Helper to get note assets directory (Account Aware)
const getNoteAssetsDir = (userDataPath, noteData) => {
    return path.join(userDataPath, 'Data', currentAccount, 'notes', noteData.notebookId, noteData.noteId, 'assets');
};

// Ensure assets directory exists
ipcMain.handle('ensure-note-assets-dir', async (event, noteData) => {
    try {
        const userDataPath = app.getPath('userData');
        const assetsDir = getNoteAssetsDir(userDataPath, noteData);
        if (!fs.existsSync(assetsDir)) {
            fs.mkdirSync(assetsDir, { recursive: true });
        }
        return { success: true, path: assetsDir };
    } catch (error) {
        console.error('Error creating assets dir:', error);
        return { success: false, error: error.message };
    }
});

// Copy asset file to note assets folder
ipcMain.handle('copy-asset-to-note', async (event, sourcePath, noteData) => {
    try {
        const win = BrowserWindow.fromWebContents(event.sender);
        if (win && (win.isCleanedUp || win.isCleaningUp || win.isDestroyed())) {
            console.log('[Assets] Blocked late copy request during cleanup/close');
            return { success: false, error: 'Window closing' };
        }

        const userDataPath = app.getPath('userData');
        const assetsDir = getNoteAssetsDir(userDataPath, noteData);

        if (!fs.existsSync(assetsDir)) {
            fs.mkdirSync(assetsDir, { recursive: true });
        }

        const ext = path.extname(sourcePath);
        const originalBasename = path.basename(sourcePath); // Exact filename from system
        const timestamp = Date.now();
        const safeName = path.basename(sourcePath, ext).replace(/[^a-z0-9]/gi, '_').substring(0, 50);
        const destFileName = `${timestamp}_${safeName}${ext}`;
        const destPath = path.join(assetsDir, destFileName);

        fs.copyFileSync(sourcePath, destPath);
        return { success: true, path: destPath, fileName: destFileName, originalName: originalBasename };
    } catch (error) {
        console.error('Error copying asset:', error);
        return { success: false, error: error.message };
    }
});

// Save audio buffer (from recording)
ipcMain.handle('save-audio-buffer', async (event, arrayBuffer, noteData) => {
    try {
        const userDataPath = app.getPath('userData');
        const assetsDir = getNoteAssetsDir(userDataPath, noteData);

        if (!fs.existsSync(assetsDir)) {
            fs.mkdirSync(assetsDir, { recursive: true });
        }

        const timestamp = Date.now();
        const destFileName = `recording_${timestamp}.webm`;
        const destPath = path.join(assetsDir, destFileName);

        const buffer = Buffer.from(arrayBuffer);
        fs.writeFileSync(destPath, buffer);

        return { success: true, path: destPath, fileName: destFileName };
    } catch (error) {
        console.error('Error saving audio buffer:', error);
        return { success: false, error: error.message };
    }
});

// ============================================
// FOCUS MODE URL BLOCKLIST (Admin Relaunch Approach)
// When blocking is enabled, app relaunches as admin to write registry
// ============================================

const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

// Registry paths for different browsers (using reg.exe format)
const BROWSER_REG_PATHS = {
    chrome: 'HKCU\\Software\\Policies\\Google\\Chrome\\URLBlocklist',
    edge: 'HKCU\\Software\\Policies\\Microsoft\\Edge\\URLBlocklist',
    brave: 'HKCU\\Software\\Policies\\BraveSoftware\\Brave\\URLBlocklist'
};

// Check if running as admin
const isRunningAsAdmin = () => {
    try {
        // Try to access a protected registry key - if it works, we're admin
        require('child_process').execSync(
            'reg query "HKCU\\Software\\Policies\\Google\\Chrome\\URLBlocklist" 2>nul || reg add "HKCU\\Software\\Policies\\Google\\Chrome\\URLBlocklist" /f',
            { stdio: 'pipe' }
        );
        return true;
    } catch (e) {
        return false;
    }
};

// Process pending blocklist action on startup (if running as admin)
const processPendingBlocklistAction = () => {
    const pendingBlocklist = globalStore.get('pendingBlocklistAction');
    if (!pendingBlocklist) return;

    console.log('[Focus] Processing pending blocklist action:', pendingBlocklist.type);

    try {
        if (pendingBlocklist.type === 'SET') {
            const urls = pendingBlocklist.urls || [];

            for (const [browser, regPath] of Object.entries(BROWSER_REG_PATHS)) {
                try {
                    // Delete existing key
                    require('child_process').execSync(`reg delete "${regPath}" /f 2>nul`, { stdio: 'pipe' });
                } catch (e) { }

                // Create new entries
                urls.forEach((url, i) => {
                    try {
                        require('child_process').execSync(
                            `reg add "${regPath}" /v ${i + 1} /t REG_SZ /d "${url}" /f`,
                            { stdio: 'pipe' }
                        );
                    } catch (e) {
                        console.error(`[Focus] Failed to add ${url} to ${browser}:`, e.message);
                    }
                });
            }

            // Save active blocklist
            globalStore.set('activeBlocklist', urls);
            console.log('[Focus] Blocklist set successfully:', urls);

        } else if (pendingBlocklist.type === 'CLEAR') {
            for (const [browser, regPath] of Object.entries(BROWSER_REG_PATHS)) {
                try {
                    require('child_process').execSync(`reg delete "${regPath}" /f 2>nul`, { stdio: 'pipe' });
                } catch (e) { }
            }
            globalStore.delete('activeBlocklist');
            console.log('[Focus] Blocklist cleared successfully');
        }
    } catch (err) {
        console.error('[Focus] Error processing blocklist action:', err);
    } finally {
        globalStore.delete('pendingBlocklistAction');
    }
};

// Call this at startup
processPendingBlocklistAction();

// Set URL Blocklist - saves pending action and relaunches as admin
ipcMain.handle('set-url-blocklist', async (event, urls) => {
    try {
        if (!urls || urls.length === 0) {
            return { success: false, error: 'No URLs provided' };
        }

        console.log('[Focus] Saving blocklist and preparing to relaunch as admin...');
        console.log('[Focus] URLs to block:', urls);

        // Save pending action
        globalStore.set('pendingBlocklistAction', { type: 'SET', urls });

        // Relaunch as admin using VBScript (most reliable UAC trigger)
        const exePath = process.execPath;
        const appDir = process.cwd();
        console.log('[Focus] Executable path:', exePath);
        console.log('[Focus] App directory:', appDir);

        // Create a VBScript to launch with elevation
        const os = require('os');
        const tempDir = os.tmpdir();
        const vbsPath = path.join(tempDir, `elevate_${Date.now()}.vbs`);

        const isDev = !app.isPackaged;

        // VBScript that triggers UAC properly
        // In VBScript, we use Chr(34) for quotes in paths to avoid escaping issues
        let vbsContent;
        if (isDev) {
            vbsContent = `Set objShell = CreateObject("Shell.Application")
objShell.ShellExecute "${exePath}", Chr(34) & "${appDir}" & Chr(34), "", "runas", 1`;
        } else {
            vbsContent = `Set objShell = CreateObject("Shell.Application")
objShell.ShellExecute "${exePath}", "", "", "runas", 1`;
        }

        fs.writeFileSync(vbsPath, vbsContent, 'utf8');
        console.log('[Focus] VBScript path:', vbsPath);
        console.log('[Focus] VBScript content:', vbsContent);

        // First show the dialog, then launch VBS when user is ready
        dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'Admin Permission Required',
            message: 'Click OK to trigger the Windows security prompt.\n\nThen click "Yes" on the UAC Prompt dialog that appears.',
            detail: 'After approving, the app will restart with admin privileges.',
            buttons: ['OK - Launch UAC Prompt']
        }).then(async () => {
            console.log('[Focus] User ready, launching VBS...');

            // Use shell.openExternal with file:// URL
            const { shell } = require('electron');
            const fileUrl = `file:///${vbsPath.replace(/\\/g, '/')}`;
            console.log('[Focus] Opening:', fileUrl);

            try {
                await shell.openExternal(fileUrl);
                console.log('[Focus] VBS launched successfully');

                // Give time for UAC to appear and user to click
                setTimeout(() => {
                    console.log('[Focus] Quitting...');
                    app.quit();
                }, 5000);
            } catch (err) {
                console.error('[Focus] Launch failed:', err);
            }
        });

        return { success: true, message: 'Relaunching with admin privileges...' };
    } catch (error) {
        console.error('[Focus] Error setting URL blocklist:', error.message);
        return { success: false, error: error.message };
    }
});

// Get current blocklist from store
ipcMain.handle('get-url-blocklist', async () => {
    try {
        const urls = globalStore.get('activeBlocklist') || [];
        return { success: true, urls, isActive: urls.length > 0 };
    } catch (error) {
        return { success: true, urls: [], isActive: false };
    }
});

// Clear blocklist - saves pending action and relaunches as admin
ipcMain.handle('clear-url-blocklist', async () => {
    try {
        console.log('[Focus] Clearing blocklist and preparing to relaunch as admin...');

        // Save pending action
        globalStore.set('pendingBlocklistAction', { type: 'CLEAR' });

        // Relaunch as admin using VBScript
        const exePath = process.execPath;
        const appDir = process.cwd();

        const os = require('os');
        const tempDir = os.tmpdir();
        const vbsPath = path.join(tempDir, `elevate_${Date.now()}.vbs`);

        const isDev = !app.isPackaged;

        // VBScript with proper quoting using Chr(34)
        let vbsContent;
        if (isDev) {
            vbsContent = `Set objShell = CreateObject("Shell.Application")
objShell.ShellExecute "${exePath}", Chr(34) & "${appDir}" & Chr(34), "", "runas", 1`;
        } else {
            vbsContent = `Set objShell = CreateObject("Shell.Application")
objShell.ShellExecute "${exePath}", "", "", "runas", 1`;
        }

        fs.writeFileSync(vbsPath, vbsContent, 'utf8');
        console.log('[Focus] VBScript path:', vbsPath);

        // First show the dialog, then launch VBS when user is ready
        dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'Admin Permission Required',
            message: 'Click OK to trigger the Windows security prompt.\n\nThen click "Yes" on the UAC Prompt dialog that appears.',
            detail: 'After approving, the app will restart with admin privileges.',
            buttons: ['OK - Launch UAC Prompt']
        }).then(async () => {
            console.log('[Focus] User ready, launching VBS...');

            const { shell } = require('electron');
            const fileUrl = `file:///${vbsPath.replace(/\\/g, '/')}`;
            console.log('[Focus] Opening:', fileUrl);

            try {
                await shell.openExternal(fileUrl);
                console.log('[Focus] VBS launched successfully');

                setTimeout(() => {
                    console.log('[Focus] Quitting...');
                    app.quit();
                }, 5000);
            } catch (err) {
                console.error('[Focus] Launch failed:', err);
            }
        });

        return { success: true, message: 'Relaunching with admin privileges...' };
    } catch (error) {
        console.error('[Focus] Error clearing blocklist:', error.message);
        return { success: false, error: error.message };
    }
});

// ============================================
// PROFILE PICTURE HANDLERS
// ============================================

ipcMain.handle('select-profile-picture', async () => {
    const { filePaths } = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['jpg', 'png', 'jpeg', 'webp'] }]
    });
    if (filePaths && filePaths.length > 0) {
        return filePaths[0];
    }
    return null;
});

ipcMain.handle('save-profile-picture', async (event, { accountName, base64Data }) => {
    if (!accountName || !base64Data) return { success: false, error: 'Invalid args' };
    try {
        const userDataPath = app.getPath('userData');
        const accountDir = path.join(userDataPath, 'Data', accountName);
        if (!fs.existsSync(accountDir)) {
            fs.mkdirSync(accountDir, { recursive: true });
        }

        // Remove header if present
        const base64Image = base64Data.split(';base64,').pop();
        const filePath = path.join(accountDir, 'profile.png');

        fs.writeFileSync(filePath, base64Image, { encoding: 'base64' });

        // Notify all windows
        BrowserWindow.getAllWindows().forEach(win => {
            if (win.webContents) {
                win.webContents.send('profile-picture-updated', { accountName, timestamp: Date.now() });
            }
        });

        return { success: true, filePath };
    } catch (e) {
        console.error('Failed to save profile picture:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('get-profile-picture', async (event, accountName) => {
    if (!accountName) return null;
    try {
        const userDataPath = app.getPath('userData');
        const filePath = path.join(userDataPath, 'Data', accountName, 'profile.png');
        if (fs.existsSync(filePath)) {
            const data = fs.readFileSync(filePath, 'base64');
            return `data:image/png;base64,${data}`;
        }
    } catch (e) {
        // console.error('Failed to get profile picture:', e);
    }

    // Fallback: Explicitly read the source file from public folder to ensure freshness
    try {
        const defaultPath = path.join(app.getAppPath(), 'public', 'Student.png');
        // If in dev/scratch, getting to public might need adjustment:
        const devPath = "C:\\Users\\tijil\\.gemini\\antigravity\\scratch\\Orbit\\public\\Student.png";

        let finalPath = defaultPath;
        if (fs.existsSync(devPath)) {
            finalPath = devPath;
        }

        if (fs.existsSync(finalPath)) {
            const data = fs.readFileSync(finalPath, 'base64');
            // Add a timestamp to the data URI is not possible, but the content IS the new data.
            return `data:image/png;base64,${data}`;
        }
    } catch (dErr) {
        console.error('Failed to load default profile picture:', dErr);
    }

    return null;
});

// Register global media key shortcuts
const registerMediaKeys = () => {
    // These will be handled by renderer via IPC
    globalShortcut.register('MediaPlayPause', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('media-key-playpause');
        }
    });
    globalShortcut.register('MediaNextTrack', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('media-key-next');
        }
    });
    globalShortcut.register('MediaPreviousTrack', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('media-key-prev');
        }
    });
};

// Helper for async folder size calculation
const getFolderSize = async (folderPath) => {
    let size = 0;
    try {
        const fsPromises = require('fs').promises;
        // Check if folder exists first
        try {
            await fsPromises.access(folderPath);
        } catch {
            return 0;
        }

        const files = await fsPromises.readdir(folderPath);
        for (const file of files) {
            const filePath = path.join(folderPath, file);
            const stats = await fsPromises.stat(filePath);
            if (stats.isDirectory()) {
                size += await getFolderSize(filePath);
            } else {
                size += stats.size;
            }
        }
    } catch (error) {
        // console.warn('Error measuring folder:', error);
    }
    return size;
};

ipcMain.handle('get-cache-size', async () => {
    try {
        const userDataPath = app.getPath('userData');
        // DEEP MODE: Measure all temporary/cache-like folders
        const cacheDirs = [
            'Cache',
            'Code Cache',
            'GPUCache',
            'Local Storage',
            'Session Storage',
            'blob_storage'
        ];
        let totalSize = 0;

        for (const dir of cacheDirs) {
            totalSize += await getFolderSize(path.join(userDataPath, dir));
        }
        return totalSize;
    } catch (error) {
        console.error('Error calculating cache size:', error);
        return 0;
    }
});

ipcMain.handle('clear-cache', async () => {
    try {
        const { session } = require('electron');
        const fs = require('fs').promises;

        // 1. Standard Web Clear (Await for actual completion)
        try {
            await session.defaultSession.clearCache();
            await session.defaultSession.clearStorageData();
        } catch (e) {
            console.error('Session clear failed:', e);
        }

        const userDataPath = app.getPath('userData');

        // Legacy Cleanup: Find any left-over _TRASH_ folders from previous runs
        let trashRemnants = [];
        try {
            const files = await fs.readdir(userDataPath);
            trashRemnants = files.filter(f => f.includes('_TRASH_'));
        } catch (e) {
            console.warn('Failed to scan for trash remnants:', e);
        }

        // Only delete folders that aren't locked by the process
        const foldersToRemove = [
            'Code Cache',
            'GPUCache',
            'blob_storage',
            ...trashRemnants // Add remnants to the destruction list
        ];

        // 2. Direct Parallel Deletion (No Renaming/Masking)
        // We await this so the UI knows exactly when it's done.
        await Promise.allSettled(foldersToRemove.map(folder => {
            const folderPath = path.join(userDataPath, folder);
            return fs.rm(folderPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        }));

        return { success: true };

    } catch (error) {
        console.error('Error in clear-cache handler:', error);
        return { success: false, error: error.message };
    }
});



// ============================================
// ABANDONED DATA SCANNER
// ============================================

// Internal wrapper functions to call the handlers without IPC
async function performAbandonedDataScan() {
    try {
        const userDataPath = app.getPath('userData');
        const dataPath = path.join(userDataPath, 'Data');

        if (!fs.existsSync(dataPath)) return { success: true, items: [], totalSize: 0 };

        // Call the actual scan logic (will be defined below in the IPC handler)
        // We'll extract the logic to avoid duplication
        return await scanAbandonedDataLogic();
    } catch (error) {
        console.error('[Auto-Scan] Scan failed:', error);
        return { success: false, error: error.message };
    }
}

async function performAbandonedDataCleanup(items) {
    try {
        let clearedSize = 0;
        let successCount = 0;

        for (const item of items) {
            try {
                if (fs.existsSync(item.path)) {
                    const stat = fs.statSync(item.path);
                    if (stat.isDirectory()) {
                        fs.rmSync(item.path, { recursive: true, force: true });
                    } else {
                        fs.unlinkSync(item.path);
                    }
                    clearedSize += item.size || 0;
                    successCount++;
                }
            } catch (e) {
                console.error(`[Auto-Cleanup] Failed to delete ${item.path}:`, e);
            }
        }

        return { success: true, clearedSize, successCount };
    } catch (error) {
        console.error('[Auto-Cleanup] Cleanup failed:', error);
        return { success: false, error: error.message };
    }
}

// Extracted scan logic for reuse by both IPC handler and auto-scan
async function scanAbandonedDataLogic() {
    const userDataPath = app.getPath('userData');
    const dataPath = path.join(userDataPath, 'Data');

    if (!fs.existsSync(dataPath)) return { success: true, items: [], totalSize: 0 };

    let abandonedItems = [];
    let totalSize = 0;

    // Helper: Safe JSON Read
    const readJsonSafe = (p) => {
        try { return JSON.parse(fs.readFileSync(p, 'utf-8')); } catch { return null; }
    };

    // 1. GHOST ACCOUNT SCAN
    const allAccountFolders = fs.readdirSync(dataPath).filter(f => {
        try { return fs.statSync(path.join(dataPath, f)).isDirectory(); } catch { return false; }
    });

    const knownAccounts = globalStore.get('knownAccounts') || [];
    const currentAcct = globalStore.get('currentAccount');
    const validAccountSet = new Set(knownAccounts);
    if (currentAcct) validAccountSet.add(currentAcct);

    const validAccountsToScan = [];

    for (const accountFolder of allAccountFolders) {
        if (accountFolder === 'global') continue;

        if (!validAccountSet.has(accountFolder)) {
            const fullPath = path.join(dataPath, accountFolder);
            const size = await getFolderSize(fullPath);
            abandonedItems.push({
                path: fullPath,
                type: 'Ghost Account',
                account: 'System',
                size: size,
                name: `Account (${accountFolder})`
            });
            totalSize += size;
        } else {
            validAccountsToScan.push(accountFolder);
        }
    }

    // 2. SCAN INSIDE VALID ACCOUNTS
    for (const account of validAccountsToScan) {
        const accountDir = path.join(dataPath, account);

        // A. MUSIC SCAN
        const musicDir = path.join(accountDir, 'music');
        const musicStorePath = path.join(accountDir, 'music.json');
        const musicStore = readJsonSafe(musicStorePath);
        const validTracks = new Set(musicStore?.library?.map(t => t.path && path.basename(t.path)) || []);
        const validThumbnails = new Set(musicStore?.library?.map(t => t.thumbnailPath && path.basename(t.thumbnailPath)) || []);

        if (fs.existsSync(musicDir)) {
            try {
                const files = fs.readdirSync(musicDir);
                for (const file of files) {
                    const filePath = path.join(musicDir, file);
                    const stats = fs.statSync(filePath);
                    if (stats.isDirectory()) continue;

                    if (!validTracks.has(file)) {
                        abandonedItems.push({
                            path: filePath,
                            type: 'Music File',
                            account,
                            size: stats.size,
                            name: file
                        });
                        totalSize += stats.size;
                    }
                }
            } catch (e) { console.error(`[Scan] Error scanning music for ${account}:`, e); }

            const thumbDir = path.join(musicDir, 'thumbnails');
            if (fs.existsSync(thumbDir)) {
                try {
                    const thumbs = fs.readdirSync(thumbDir);
                    for (const thumb of thumbs) {
                        const thumbPath = path.join(thumbDir, thumb);
                        const stats = fs.statSync(thumbPath);

                        if (!validThumbnails.has(thumb)) {
                            abandonedItems.push({
                                path: thumbPath,
                                type: 'Music Thumbnail',
                                account,
                                size: stats.size,
                                name: thumb
                            });
                            totalSize += stats.size;
                        }
                    }
                } catch (e) { console.error(`[Scan] Error scanning thumbnails for ${account}:`, e); }
            }
        }

        // B. ANNOTATIONS SCAN
        const annotationsDir = path.join(accountDir, 'annotations');
        if (fs.existsSync(annotationsDir)) {
            try {
                const libraryStorePath = path.join(accountDir, 'library.json');
                const libraryStore = readJsonSafe(libraryStorePath);
                const validBookIds = new Set(libraryStore?.books?.map(b => b.id) || []);

                const annotationFiles = fs.readdirSync(annotationsDir);
                for (const file of annotationFiles) {
                    if (!file.endsWith('.json')) continue;
                    const bookId = file.replace('.json', '');

                    if (!validBookIds.has(bookId)) {
                        const filePath = path.join(annotationsDir, file);
                        const stats = fs.statSync(filePath);
                        abandonedItems.push({
                            path: filePath,
                            type: 'Ghost Annotation',
                            account,
                            size: stats.size,
                            name: file
                        });
                        totalSize += stats.size;
                    }
                }
            } catch (e) { console.error(`[Scan] Error scanning annotations for ${account}:`, e); }
        }

        // C. NOTE SCAN
        const notesDir = path.join(accountDir, 'notes');
        const notebookStorePath = path.join(accountDir, 'notebooks.json');
        const notebookStore = readJsonSafe(notebookStorePath);

        const validStructure = new Map();
        const validNotes = new Map();

        if (notebookStore?.structure) {
            notebookStore.structure.forEach(nb => {
                validStructure.set(nb.id, new Set(nb.chapters?.map(c => c.id) || []));
                nb.chapters?.forEach(ch => {
                    validNotes.set(ch.id, new Set(ch.notes?.map(n => n.id) || []));
                });
            });
        }

        if (fs.existsSync(notesDir)) {
            try {
                const notebooks = fs.readdirSync(notesDir);
                for (const nid of notebooks) {
                    const nbPath = path.join(notesDir, nid);
                    if (!fs.statSync(nbPath).isDirectory()) continue;

                    if (!validStructure.has(nid)) {
                        const size = await getFolderSize(nbPath);
                        abandonedItems.push({
                            path: nbPath,
                            type: 'Ghost Notebook',
                            account,
                            size,
                            name: `Notebook (${nid})`
                        });
                        totalSize += size;
                        continue;
                    }

                    const chapters = fs.readdirSync(nbPath);
                    for (const cid of chapters) {
                        const chPath = path.join(nbPath, cid);
                        if (!fs.statSync(chPath).isDirectory()) continue;

                        if (!validStructure.get(nid)?.has(cid)) {
                            const size = await getFolderSize(chPath);
                            abandonedItems.push({
                                path: chPath,
                                type: 'Ghost Chapter',
                                account,
                                size,
                                name: `Chapter (${cid})`
                            });
                            totalSize += size;
                            continue;
                        }

                        const notes = fs.readdirSync(chPath);
                        for (const noteId of notes) {
                            const notePath = path.join(chPath, noteId);
                            if (!fs.statSync(notePath).isDirectory()) continue;

                            if (!validNotes.get(cid)?.has(noteId)) {
                                const size = await getFolderSize(notePath);
                                abandonedItems.push({
                                    path: notePath,
                                    type: 'Ghost Note',
                                    account,
                                    size,
                                    name: `Note (${noteId})`
                                });
                                totalSize += size;
                                continue;
                            }

                            // VALID NOTE: SCAN ASSETS
                            const noteKey = `${nid}/${cid}/${noteId}`;
                            if (noteWindowsByNoteId.has(noteKey)) continue;

                            const contentPath = path.join(notePath, 'content.json');
                            const assetsDir = path.join(notePath, 'assets');

                            if (fs.existsSync(assetsDir)) {
                                const assets = fs.readdirSync(assetsDir);
                                if (assets.length === 0) {
                                    abandonedItems.push({
                                        path: assetsDir,
                                        type: 'Empty Assets Folder',
                                        account,
                                        size: 0,
                                        name: `Empty Assets (${noteId})`
                                    });
                                    continue;
                                }

                                if (fs.existsSync(contentPath)) {
                                    const content = readJsonSafe(contentPath);
                                    const validAssets = new Set();
                                    if (content?.content?.objects) {
                                        content.content.objects.forEach(o => {
                                            if ((o.type === 'image' || o.type === 'audio') && o.src) {
                                                const parts = o.src.split(/[/\\]/);
                                                validAssets.add(decodeURIComponent(parts[parts.length - 1]));
                                            }
                                        });
                                    }

                                    for (const asset of assets) {
                                        if (!validAssets.has(asset)) {
                                            const assetPath = path.join(assetsDir, asset);
                                            const size = fs.statSync(assetPath).size;
                                            abandonedItems.push({
                                                path: assetPath,
                                                type: 'Abandoned Asset',
                                                account,
                                                size,
                                                name: `${asset}`
                                            });
                                            totalSize += size;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (e) { console.error(`[Scan] Error scanning notes for ${account}:`, e); }
        }
    }

    // D. BACKUP / RESTORE TEMP FILES SCANNER
    // Covers: userData/Backup Temp/session_*/
    // Possible abandoned items in every scenario:
    //   - Backup cancelled/crashed: snapshot dir + partial .zip
    //   - Restore cancelled/crashed: partial restore.zip + extracted dir
    //   - Session completed but cleanup failed: entire session folder
    //   - Session state missing (app crash mid-session): entire session folder is orphaned
    //   - Partial .zip where session state is 'cancelled' or 'completed'
    try {
        const { BACKUP_TEMP_DIR } = (() => {
            try { return require('./transferSession.cjs'); } catch { return {}; }
        })();
        const backupTempDir = BACKUP_TEMP_DIR || path.join(app.getPath('userData'), 'Backup Temp');

        const tempDirExists = await fs.promises.access(backupTempDir).then(() => true).catch(() => false);
        if (tempDirExists) {
            const entries = await fs.promises.readdir(backupTempDir, { withFileTypes: true });

            for (const entry of entries) {
                if (!entry.isDirectory() || !entry.name.startsWith('session_')) continue;

                const sessionFolder = path.join(backupTempDir, entry.name);
                const sessionId = entry.name.replace('session_', '');
                const sessionStatePath = path.join(sessionFolder, 'session.json');

                // Read session state
                let sessionState = null;
                try {
                    const raw = await fs.promises.readFile(sessionStatePath, 'utf-8');
                    sessionState = JSON.parse(raw);
                } catch { /* no session.json — orphaned */ }

                // Skip ACTIVE sessions (paused or in-progress) — the user may resume these
                const activeStatuses = new Set(['paused', 'active', 'downloading', 'uploading', 'compressing', 'extracting']);
                if (sessionState && activeStatuses.has(sessionState.status)) {
                    console.log(`[Scan] Skipping active session: ${sessionId} (${sessionState.status})`);
                    continue;
                }

                // Anything else is abandoned: no state file, completed, cancelled, or unknown status
                const sessionSize = await getFolderSize(sessionFolder);
                const sessionType = sessionState?.type || 'unknown';
                const sessionLabel = sessionState?.name
                    ? `"${sessionState.name}"`
                    : (sessionType === 'restore' ? 'Restore' : sessionType === 'backup' ? 'Backup' : 'Unknown');
                const statusLabel = sessionState?.status || 'orphaned';

                // Add the whole session folder as one item
                if (sessionSize > 0) {
                    abandonedItems.push({
                        path: sessionFolder,
                        type: 'Backup Temp Files',
                        account: 'System',
                        size: sessionSize,
                        name: `${sessionLabel} session (${statusLabel})`
                    });
                    totalSize += sessionSize;
                } else {
                    // Empty folder — still worth cleaning up
                    abandonedItems.push({
                        path: sessionFolder,
                        type: 'Backup Temp Files',
                        account: 'System',
                        size: 0,
                        name: `Empty ${sessionLabel} session folder`
                    });
                }
            }
        }
    } catch (e) {
        console.error('[Scan] Error scanning backup temp dir:', e);
    }

    // E. JUNK FILE SCANNER (.jnk files anywhere under Data dir)
    const findJnkFiles = async (dir) => {
        let results = [];
        try {
            const list = await fs.promises.readdir(dir, { withFileTypes: true });
            for (const entry of list) {
                const fullPath = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    results = results.concat(await findJnkFiles(fullPath));
                } else if (entry.name.endsWith('.jnk')) {
                    const stat = await fs.promises.stat(fullPath).catch(() => null);
                    results.push({
                        path: fullPath,
                        type: 'Junk File',
                        account: 'System',
                        size: stat?.size || 0,
                        name: entry.name
                    });
                }
            }
        } catch (err) { }
        return results;
    };

    const jnkFiles = await findJnkFiles(dataPath);
    for (const jnk of jnkFiles) {
        if (!abandonedItems.some(item => item.path === jnk.path)) {
            abandonedItems.push(jnk);
            totalSize += jnk.size;
        }
    }

    return { success: true, items: abandonedItems, totalSize };
}




ipcMain.handle('scan-abandoned-data', async () => {
    try {
        return await scanAbandonedDataLogic();
    } catch (error) {
        console.error('[Scan] Critical Error:', error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('clear-abandoned-data', async (event, items) => {
    try {
        let clearedSize = 0;
        let successCount = 0;

        for (const item of items) {
            try {
                if (fs.existsSync(item.path)) {
                    // Safety check for folders vs files
                    const stat = fs.statSync(item.path);
                    if (stat.isDirectory()) {
                        fs.rmSync(item.path, { recursive: true, force: true });
                    } else {
                        fs.unlinkSync(item.path);
                    }
                    clearedSize += item.size;
                    successCount++;
                }
            } catch (e) {
                console.error(`[Clear] Failed to delete ${item.path}:`, e);
            }
        }

        return { success: true, clearedSize, count: successCount };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// --- Google Drive Backup Modules ---
const { authenticateUser, cancelAuthentication, getUserProfile, logout } = require('./googleAuth.cjs');
const { listOrbitBackups } = require('./drive.cjs');
const { createBackup, restoreBackup, deleteBackup } = require('./backupManager.cjs');

// --- Window Control Handlers ---
ipcMain.on('maximize-window', () => {
    if (mainWindow && !mainWindow.isMaximized()) {
        mainWindow.maximize();
    }
});

ipcMain.on('unmaximize-window', () => {
    if (mainWindow && mainWindow.isMaximized()) {
        mainWindow.unmaximize();
    }
});

ipcMain.on('minimize-window', () => {
    if (mainWindow) {
        mainWindow.minimize();
    }
});

// --- Google Drive IPC Handlers ---

ipcMain.handle('google-login', async () => {
    try {
        const tokens = await authenticateUser();
        return { success: true };
    } catch (error) {
        const msg = error?.message || '';
        // CANCELLED / CANCELLED_PREVIOUS / timeout are expected control-flow — not real errors
        const isExpected = msg === 'CANCELLED' || msg === 'CANCELLED_PREVIOUS'
            || msg.includes('Timeout waiting') || msg.includes('Google OAuth Error');
        if (!isExpected) console.error('Login Error:', error.message || error);
        else console.log('Login ended:', msg);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('google-login-cancel', async () => {
    try {
        cancelAuthentication();
        return { success: true };
    } catch (error) {
        console.error('Login Cancel Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('google-logout', async () => {
    try {
        await logout();
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('get-google-user', async () => {
    try {
        const result = await getUserProfile();
        return { success: true, ...result };
    } catch (error) {
        console.error('Get User Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('get-backups', async () => {
    try {
        const account = globalStore.get('currentAccount') || 'Account 1';
        const accountId = getOrCreateAccountId(account);
        const backups = await listOrbitBackups(accountId);
        return { success: true, backups };
    } catch (error) {
        console.error('List Backups Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('create-backup', async (event, { name, description }) => {
    try {
        const account = globalStore.get('currentAccount') || 'Account 1';
        const accountId = getOrCreateAccountId(account);

        // Collect bcrypt password hashes for all known accounts (NOT API keys)
        const getPasswordHashes = async () => {
            const known = globalStore.get('knownAccounts') || [account];
            const hashes = {};
            for (const acc of known) {
                try {
                    const keytar = require('keytar');
                    const hash = await keytar.getPassword('OrbitPassword', `password::${acc}`);
                    if (hash) hashes[acc] = hash;
                } catch { }
            }
            return hashes;
        };

        const result = await createBackup(name, description, (status, progress, canPause) => {
            if (!event.sender.isDestroyed()) {
                event.sender.send('backup-progress', { status, progress, canPause: canPause || false });
            }
        }, null, account, getPasswordHashes, accountId); // ← pass source account, password helper, and account UUID

        if (result.paused) {
            return { success: false, paused: true, sessionId: result.sessionId };
        }
        if (result.cancelled) {
            return { success: false, cancelled: true };
        }
        return { success: result.success, result };
    } catch (error) {
        console.error('Backup Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('restore-backup', async (event, { fileId }) => {
    try {
        // Helper to re-apply bcrypt hashes after restore (never overwrites existing)
        const restorePasswordHashes = async (hashMap) => {
            const keytar = require('keytar');
            for (const [acc, hash] of Object.entries(hashMap)) {
                try {
                    const existing = await keytar.getPassword('OrbitPassword', `password::${acc}`);
                    if (!existing) {
                        // Only restore if account doesn't already have a password
                        try { await keytar.deletePassword('OrbitPassword', `password::${acc}`); } catch (e) { }
                        await keytar.setPassword('OrbitPassword', `password::${acc}`, hash);
                        console.log('[Restore] Restored password hash for account:', acc);
                    } else {
                        console.log('[Restore] Skipped password restore for account (already set):', acc);
                    }
                } catch (e) {
                    console.warn('[Restore] Failed to restore hash for', acc, e.message);
                }
            }
        };

        const result = await restoreBackup(fileId, (status, progress, canPause) => {
            if (!event.sender.isDestroyed()) {
                event.sender.send('restore-progress', { status, progress, canPause: canPause || false });
            }
        }, null, restorePasswordHashes);

        if (result.paused) {
            return { success: false, paused: true, sessionId: result.sessionId };
        }

        if (result.cancelled) {
            return { success: false, cancelled: true };
        }

        if (result.success) {
            // Switch to the account from which the backup was originally taken
            if (result.sourceAccount) {
                globalStore.set('currentAccount', result.sourceAccount);
                // Ensure the account exists in knownAccounts list
                const known = globalStore.get('knownAccounts') || [];
                if (!known.includes(result.sourceAccount)) {
                    globalStore.set('knownAccounts', [...known, result.sourceAccount]);
                }
                console.log('[Restore] Switching to source account:', result.sourceAccount);
            }
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.reload();
            }
            return { success: true, restoredAccount: result.sourceAccount || null };
        } else {
            throw new Error(result.error);
        }
    } catch (error) {
        console.error('Restore Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('cancel-transfer', async () => {
    try {
        const { cancelTransfer } = require('./backupManager.cjs');
        const success = cancelTransfer();
        return { success };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('pause-transfer', async () => {
    try {
        const { pauseTransfer } = require('./backupManager.cjs');
        const success = pauseTransfer();
        return { success };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('resume-transfer', async () => {
    try {
        const { resumeTransfer } = require('./backupManager.cjs');
        const success = resumeTransfer();
        return { success };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('delete-backup', async (event, { fileId }) => {
    try {
        const result = await deleteBackup(fileId);
        return result;
    } catch (error) {
        console.error('Delete Backup Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('get-data-size', async () => {
    try {
        const { getDataSize } = require('./backupManager.cjs');
        return getDataSize();
    } catch (error) {
        console.error('Get Data Size Error:', error.message || error);
        return "Unknown";
    }
});



// === NEW SESSION-BASED IPC HANDLERS ===

ipcMain.handle('get-pending-session', async () => {
    try {
        const { getPendingSession } = require('./backupManager.cjs');
        const session = getPendingSession();
        return { success: true, session };
    } catch (error) {
        console.error('Get Pending Session Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('resume-session', async (event, { sessionId }) => {
    try {
        const { resumeSession } = require('./backupManager.cjs');
        const { loadSessionState } = require('./transferSession.cjs');

        // Read session type BEFORE resuming (session may be cleaned up after)
        const sessionInfo = loadSessionState(sessionId);
        const sessionType = sessionInfo?.type;

        const result = await resumeSession(sessionId, (status, progress, canPause) => {
            if (!event.sender.isDestroyed()) {
                const eventName = sessionType === 'backup' ? 'backup-progress' : 'restore-progress';
                event.sender.send(eventName, { status, progress, canPause: canPause || false });
            }
        });

        if (result.paused) {
            return { success: false, paused: true, sessionId: result.sessionId };
        }

        if (result.cancelled) {
            return { success: false, cancelled: true };
        }

        // Reload the window for completed restores
        if (result.success && sessionType === 'restore') {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.reload();
            }
        }

        return { success: result.success };
    } catch (error) {
        console.error('Resume Session Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('force-cancel-session', async (event, { sessionId }) => {
    try {
        const { forceCancelSession } = require('./backupManager.cjs');
        const success = forceCancelSession(sessionId);
        return { success };
    } catch (error) {
        console.error('Force Cancel Session Error:', error.message || error);
        return { success: false, error: error.message };
    }
});

// === GRACEFUL SHUTDOWN ===

// Redirect to Study Session (Focus Window) or Study Section (Main Window)
ipcMain.on('go-to-study', () => {
    const allWindows = BrowserWindow.getAllWindows();
    const focusWindow = allWindows.find(w => {
        const url = w.webContents.getURL();
        return url.includes('mode=focus');
    });

    if (focusWindow) {
        if (focusWindow.isMinimized()) focusWindow.restore();
        focusWindow.show();
        focusWindow.focus();
    } else if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        // Optional: Send event to main window to switch tab if needed
        // mainWindow.webContents.send('switch-to-study-tab'); 
    }
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Robust Exit Handling to restore DNS
// Robust Exit Handling to restore DNS
async function performExitCleanup() {
    console.log('[Main] Performing Exit/DNS cleanup...');
    // disableFocusLock(); // Removed feature

    const isBlocking = (focusManager && focusManager.getIsBlocking()) || (pacManager && pacManager.getIsBlocking());
    if (isBlocking) {
        console.log('[Main] Focus Mode active on exit. Restoring DNS/PAC...');
        try {
            if (pacManager && pacManager.getIsBlocking()) await pacManager.stopFocusMode();
            if (focusManager && focusManager.getIsBlocking()) await focusManager.stopFocusMode(true);
            console.log('[Main] Settings restored.');
        } catch (e) {
            console.error('[Main] Failed to restore settings on exit:', e);
        }
    }
}

// UNIFIED before-quit handler: DNS cleanup FIRST, then graceful shutdown
app.on('before-quit', async (event) => {
    event.preventDefault();

    // 1. ALWAYS perform DNS cleanup first and wait for it
    await performExitCleanup();

    // 2. Handle backup transfer graceful shutdown
    try {
        const { pauseTransfer } = require('./backupManager.cjs');
        const { getActiveSession, pauseSession: pauseSessionState } = require('./transferSession.cjs');

        const activeSession = getActiveSession();
        if (activeSession && activeSession.status === 'active') {
            console.log('[GracefulShutdown] Pausing active transfer before quit...');

            // Trigger pause
            pauseTransfer();
            pauseSessionState(activeSession.sessionId);

            // Wait a moment for state to save, then quit
            setTimeout(() => {
                console.log('[GracefulShutdown] State saved, quitting...');
                app.exit(0);
            }, 2500);
            return; // Don't exit immediately, wait for timeout
        }
    } catch (error) {
        console.error('[GracefulShutdown] Error:', error);
    }

    // 3. No active transfer - exit now
    console.log('[GracefulShutdown] No active transfer, quitting immediately.');
    app.exit(0);
});

// --- NOTIFICATIONS ---
ipcMain.handle('show-notification', (event, { title, body }) => {
    const { Notification } = require('electron');
    if (Notification.isSupported()) {
        new Notification({
            title,
            body,
            icon: path.join(__dirname, 'icon.png'),
            silent: false
        }).show();
        return true;
    }
    return false;
});

// --- THUMBNAIL UPLOAD (Cloudinary via Main Process) ---

ipcMain.handle('upload-thumbnail', async (event, { filePath }) => {
    try {
        const { uploadThumbnail } = require('./thumbnailManager.cjs');
        const result = await uploadThumbnail(filePath);
        return { success: true, ...result };
    } catch (error) {
        console.error('[Thumbnail] Upload failed:', error.message);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('delete-thumbnail', async (event, { thumbnailUrl }) => {
    try {
        const { deleteThumbnail } = require('./thumbnailManager.cjs');
        await deleteThumbnail(thumbnailUrl);
        return { success: true };
    } catch (error) {
        console.error('[Thumbnail] Delete failed:', error.message);
        return { success: false, error: error.message };
    }
});

// Read a local file as a base64 data URL (for thumbnail preview in renderer)
ipcMain.handle('read-file-as-base64', async (event, { filePath }) => {
    try {
        const buf = await fs.promises.readFile(filePath);
        const ext = path.extname(filePath).toLowerCase().replace('.', '');
        const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
            : ext === 'png' ? 'image/png'
                : ext === 'webp' ? 'image/webp'
                    : 'application/octet-stream';
        return { success: true, dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// --- PUBLISHING RESOURCES ---
ipcMain.handle('dialog:openFile', async () => {
    const result = await dialog.showOpenDialog({
        properties: ['openFile'],
        title: 'Select File to Publish',
        filters: [{ name: 'Supported Documents', extensions: ['md', 'docx', 'pdf'] }]
    });
    if (result.canceled) return null;
    return result.filePaths[0];
});

ipcMain.handle('dialog:openImageFile', async () => {
    const result = await dialog.showOpenDialog({
        properties: ['openFile'],
        title: 'Select Thumbnail Image',
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (result.canceled) return null;
    return result.filePaths[0];
});


// ============================================
// UNIFIED PUBLISH HANDLER
// ============================================
ipcMain.handle('publish-resource', async (event, { filePath, thumbnailPath, title, description, category, tags, publisherTokens, publisherId, accessToken, isGoogleDrive, googleDriveAccountCount }) => {
    const { randomUUID } = require('crypto');
    const { uploadThumbnail, deleteThumbnail } = require('./thumbnailManager.cjs');
    const { twoStageCompress } = require('./compressor.cjs');
    const { google } = require('googleapis');
    const fs = require('fs');
    const path = require('path');
    const { loadSecret } = require('./secretVault.cjs');
    const { createClient: createTursoClient } = require('@libsql/client');

    const env = getEnv();
    const OAUTH_CLIENT_ID = env.PRIMARY_GOOGLE_CLIENT_ID || '';
    if (!OAUTH_CLIENT_ID) {
        return { success: false, error: 'Missing PRIMARY_GOOGLE_CLIENT_ID in Credentials.env.' };
    }
    const MAX_RETRIES = GEMINI_MAX_RETRIES; // Same limit as API call retries

    const SUPABASE_URL = vaultManager.getSupabaseUrl() ? vaultManager.getSupabaseUrl().replace(/\/$/, '') : null;
    const SUPABASE_ANON_KEY = vaultManager.getSupabaseAnonKey();

    // --- Authenticated Supabase Client ---
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
        return { success: false, error: 'Supabase URL or Anon Key is missing. Check your credentials.' };
    }
    const userSupabase = createSupabaseClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${accessToken}` } }
    });

    // --- Determine Google Drive credentials based on mode ---
    let actualTokens = null;
    let publishFolderId = null;

    if (isGoogleDrive) {
        const { generateRandomInt } = require('./random.cjs');
        const y = generateRandomInt(googleDriveAccountCount || 5);
        
        const cfAccountId = loadSecret('cloudflare_account_id');
        const cfDbId = loadSecret('cloudflare_d1_database_id');
        const cfApiToken = loadSecret('cloudflare_api_token');
        
        if (!cfAccountId || !cfDbId || !cfApiToken) {
            return { success: false, error: 'Missing Cloudflare API tokens for D1 Drive Mode.' };
        }

        try {
            // Using D1 HTTP API to fetch drive tokens
            const queryRes = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cfAccountId}/d1/database/${cfDbId}/query`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${cfApiToken}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    params: [String(y)],
                    sql: "SELECT refresh_token, access_token, folder_id FROM google_credentials WHERE account_id = ?;"
                })
            });
            const d1Response = await queryRes.json();
            if (!d1Response.success || !d1Response.result?.[0]?.results?.length) {
                return { success: false, error: `Failed to fetch Drive credentials for account ${y} from D1.` };
            }
            const row = d1Response.result[0].results[0];
            actualTokens = {
                access_token: row.access_token,
                refresh_token: row.refresh_token
            };
            publishFolderId = row.folder_id;
        } catch (err) {
            return { success: false, error: 'Error querying D1: ' + err.message };
        }
    } else {
        return { success: false, error: 'Publishing is currently only configured for Google Drive mode.' };
    }

    if (!actualTokens?.refresh_token || !publishFolderId) {
        return { success: false, error: 'Incomplete credentials or folder configuration retrieved from D1.' };
    }

    // --- 1. Setup oAuth client with auto-refresh ---
    const oAuth = new google.auth.OAuth2(OAUTH_CLIENT_ID);
    oAuth.setCredentials({
        access_token: actualTokens.access_token,
        refresh_token: actualTokens.refresh_token
    });

    let access_token = actualTokens.access_token;
    try {
        const tokenRes = await oAuth.getAccessToken();
        if (tokenRes && tokenRes.token) {
            access_token = tokenRes.token;
        }
    } catch (err) {
        console.error('[Publish] Initial token refresh check failed:', err.message);
        if (err.message.includes('invalid_grant') || err.message.includes('No access, refresh token')) {
            return { success: false, error: 'Google Drive session expired for account D1.' };
        }
    }

    const drive = google.drive({ version: 'v3', auth: oAuth });

    // --- Progress helpers ---
    const STEPS = thumbnailPath
        ? { prepare: 1, driveUpload: 2, thumbUpload: 3, dbInsert: 4, notify: 5, done: 6 }
        : { prepare: 1, driveUpload: 2, dbInsert: 3, notify: 4, done: 5 };

    const total = Math.max(...Object.values(STEPS));

    const progress = (step, message, status) => {
        try {
            if (event.sender && !event.sender.isDestroyed()) {
                event.sender.send('publish-progress', { step, total, message, status });
            }
        } catch (_) { /* renderer may have closed */ }
    };

    // --- Retry loop (handles UUID collisions) ---
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        const uuid = randomUUID();
        let uploadedDriveFileId = null;
        let thumbnailUploaded = false;

        try {
            // ── Step: Prepare ──────────────────────────────────────────────────────────
            progress(STEPS.prepare, 'Preparing your resource…', 'active');
            let finalFilePath = filePath;
            try {
                progress(STEPS.prepare, 'Compressing file...', 'active');
                finalFilePath = await twoStageCompress(filePath, uuid);
            } catch (compErr) {
                console.warn('[Publish] Compression failed, proceeding with original:', compErr.message);
            }
            progress(STEPS.prepare, 'Preparing your resource…', 'done');

            // ── Step: Google Drive ─────────────────────────────────────────────────────
            progress(STEPS.driveUpload, 'Uploading file to Google Drive…', 'active');
            const extension = path.extname(finalFilePath);
            const driveFileName = extension ? `${uuid}${extension}` : uuid;
            console.log(`[Publish] Uploading to Drive: ${driveFileName}`);

            const uploadResponse = await drive.files.create({
                requestBody: {
                    name: driveFileName,
                    parents: [publishFolderId],
                    appProperties: { orbitId: uuid }
                },
                media: { body: fs.createReadStream(finalFilePath) },
                fields: 'id',
                uploadType: 'multipart'
            });

            const driveFileId = uploadResponse.data.id;
            if (finalFilePath !== filePath && fs.existsSync(finalFilePath)) {
                fs.unlinkSync(finalFilePath);
            }
            uploadedDriveFileId = driveFileId;
            console.log(`[Publish] Drive upload complete. File ID: ${driveFileId}`);

            // -- Step: Grant public reader permission ----------------------------
            try {
                const permListRes = await drive.permissions.list({
                    fileId: driveFileId,
                    fields: "permissions(id,type,role)",
                });
                const alreadyPublic = (permListRes.data.permissions || []).some(
                    p => p.type === "anyone" && p.role === "reader"
                );
                if (!alreadyPublic) {
                    await drive.permissions.create({
                        fileId: driveFileId,
                        requestBody: { role: "reader", type: "anyone" },
                        fields: "id",
                    });
                }
            } catch (permErr) {
                console.warn("[Publish] Failed to set public reader permission:", permErr.message);
            }
            progress(STEPS.driveUpload, 'File uploaded to Google Drive ✓', 'done');

            // ── Step: Thumbnail (conditional) ──────────────────────────────────────────
            if (thumbnailPath) {
                progress(STEPS.thumbUpload, 'Uploading thumbnail…', 'active');
                try {
                    await uploadThumbnail(thumbnailPath, uuid);
                    thumbnailUploaded = true;
                    progress(STEPS.thumbUpload, 'Thumbnail uploaded ✓', 'done');
                } catch (thumbError) {
                    console.error('[Publish] Thumbnail upload failed, rolling back...', thumbError);
                    throw new Error(`Thumbnail upload failed: ${thumbError.message}`);
                }
            }

            // ── Step: Supabase INSERT ──────────────────────────────────────────────────
            progress(STEPS.dbInsert, 'Registering resource…', 'active');

            const now = new Date().toISOString();
            const { data: resourceData, error: insertError } = await userSupabase
                .from('resources_orl')
                .insert({
                    id: uuid,
                    publisher_id: publisherId,
                    title: title.trim(),
                    description: description?.trim() || null,
                    drive_id: driveFileId,
                    category: category,
                    tags: Array.isArray(tags) ? tags.join(',') : tags,
                    likes: 0,
                    dislikes: 0,
                    views: 0,
                    "currently_present_in_r2?": !isGoogleDrive,
                    created_at: now,
                    updated_at: now
                })
                .select('id')
                .single();

            if (insertError) {
                if (insertError.code === '23505' && attempt < MAX_RETRIES) {
                    console.log(`[Publish] UUID collision on attempt ${attempt + 1}, regenerating...`);
                    if (uploadedDriveFileId) await drive.files.delete({ fileId: uploadedDriveFileId }).catch(() => { });
                    if (thumbnailUploaded) await deleteThumbnail(uuid).catch(() => { });
                    continue; // next iteration with a fresh UUID
                }
                throw new Error(`Database insert failed: ${insertError.message}`);
            }

            progress(STEPS.dbInsert, 'Resource registered ✓', 'done');
            console.log(`[Publish] Resource published successfully. ID: ${uuid}`);

            // ── Step: Publisher Notification (Nostr) ──────────────────────────────────
            try {
                const { data: profile } = await userSupabase
                    .from('users')
                    .select('name')
                    .eq('id', publisherId)
                    .single();
                const publisherName = profile?.name || 'A user';

                const sfCfg = vaultManager.getTursoConfig('followers');
                const sfUrl = sfCfg?.url || '';

                if (!sfUrl) {
                    console.log('[Publish] No Turso SF URL in vault; skipping follower notifications.');
                    progress(STEPS.notify, 'Notification relay unavailable', 'done');
                } else {
                    const tursoSF = createTursoClient({ url: sfUrl, authToken: sfCfg?.token || '' });
                    const countRes = await tursoSF.execute({
                        sql: 'SELECT count FROM follower_count WHERE following_id = ?',
                        args: [publisherId]
                    });

                    if (!(countRes.rows.length > 0 && countRes.rows[0].count > 0)) {
                        progress(STEPS.notify, 'No followers to notify', 'done');
                    } else {
                        const followRes = await tursoSF.execute({
                            sql: 'SELECT follower_id FROM follows WHERE following_id = ?',
                            args: [publisherId]
                        });
                        const followerIds = followRes.rows.map(r => r.follower_id);

                        if (followerIds.length === 0) {
                            progress(STEPS.notify, 'No followers found', 'done');
                        } else {
                            const tursoDiscovery = getTursoDiscoveryClient();
                            if (!tursoDiscovery) {
                                progress(STEPS.notify, 'Discovery client unavailable', 'done');
                            } else {
                                const placeholders = followerIds.map(() => '?').join(',');
                                const deviceRes = await tursoDiscovery.execute({
                                    sql: `SELECT user_id, device_id FROM devices WHERE user_id IN (${placeholders})`,
                                    args: followerIds
                                });

                                const receivers = deviceRes.rows.map(r => ({
                                    userId: r.user_id,
                                    deviceId: r.device_id
                                }));

                                if (receivers.length === 0) {
                                    progress(STEPS.notify, 'No active follower devices', 'done');
                                } else {
                                    console.log(`[Publish] Broadcasting Nostr notification to ${receivers.length} follower devices.`);
                                    progress(STEPS.notify, 'Notifying Followers about the Publish', 'active');
                                    event.sender.send('send-publisher-notification', {
                                        receivers,
                                        sharePayload: {
                                            type: 'publisher-notification',
                                            message: `${publisherName} Published a Resource`,
                                            publisher_id: publisherId,
                                            publisher_name: publisherName,
                                            resource_title: title.trim(),
                                            resource_id: uuid
                                        }
                                    });
                                }
                            }
                        }
                    }
                }
            } catch (notifErr) {
                console.warn('[Publish] Failed to send publisher notifications:', notifErr.message);
            }

            progress(STEPS.done, 'Resource published successfully!', 'done');
            return { success: true, drive_id: uploadedDriveFileId, uuid };

        } catch (err) {
            // Non-collision error — rollback
            console.error('[Publish] Error on attempt', attempt + 1, ':', err.message);
            
            // Cleanup temp file
            if (typeof finalFilePath !== 'undefined' && finalFilePath !== filePath && fs.existsSync(finalFilePath)) {
                fs.unlinkSync(finalFilePath);
            }

            // Rollback Drive file if uploaded
            if (uploadedDriveFileId) {
                console.log('[Publish] Rolling back Drive upload:', uploadedDriveFileId);
                await drive.files.delete({ fileId: uploadedDriveFileId }).catch(() => { });
            }
            
            // Rollback Thumbnail if uploaded
            if (thumbnailUploaded) {
                console.log('[Publish] Rolling back Thumbnail upload:', uuid);
                await deleteThumbnail(uuid).catch(() => { });
            }

            const isThumbErr = err.message.includes('Thumbnail upload failed');
            const errorStep = isThumbErr ? STEPS.thumbUpload : (uploadedDriveFileId ? STEPS.dbInsert : STEPS.driveUpload);

            progress(errorStep, err.message, 'error');

            return { success: false, error: err.message };
        }
    }

    const msg = 'Publish failed: max UUID collision retries exceeded.';
    progress(STEPS.dbInsert, msg, 'error');
    return { success: false, error: msg };
});

// ============================================
// CLOUDFLARE D1 IPC BRIDGE
// Allows the renderer to seamlessly perform D1 queries.
// ============================================
/*
ipcMain.handle('d1-query', async (event, payload) => {
    try {
        const env = typeof getEnv === 'function' ? getEnv() : process.env;
        const { CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID, CLOUDFLARE_API_TOKEN } = env;

        if (!CLOUDFLARE_ACCOUNT_ID || !D1_DATABASE_ID || !CLOUDFLARE_API_TOKEN) {
            return { success: false, error: 'Missing Cloudflare credentials' };
        }

        const d1Url = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/d1/database/${D1_DATABASE_ID}/query`;

        const statements = Array.isArray(payload) ? payload : [payload];
        let aggregatedResults = [];

        for (const stmt of statements) {
            const response = await fetch(d1Url, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${CLOUDFLARE_API_TOKEN}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(stmt)
            });

            if (!response.ok) {
                throw new Error(`D1 API HTTP error: ${response.statusText}`);
            }

            const data = await response.json();
            if (!data.success) {
                throw new Error(`D1 Query error: ${JSON.stringify(data.errors)}`);
            }
            
            aggregatedResults.push(data.result?.[0] || data.result);
        }

        return { success: true, result: aggregatedResults };
    } catch (err) {
        console.error('[D1 IPC Bridge Error]', err);
        return { success: false, error: err.message };
    }
});
*/

// ============================================
// RESOURCE LIBRARY EVENTS
// ============================================
ipcMain.handle('log-resource-event', async (event, { resourceId, eventType }) => {
    try {
        // Decode user ID from vault JWT — supabase.auth is not available under custom auth
        const jwt = vaultManager.getJWT();
        if (!jwt) return { success: false, error: 'Unauthorized' };
        const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
        const userId = payload.sub;
        if (!userId) return { success: false, error: 'Unauthorized: missing sub in JWT' };

        const SUPABASE_URL = vaultManager.getSupabaseUrl() ? vaultManager.getSupabaseUrl().replace(/\/$/, '') : null;
        const SUPABASE_ANON_KEY = vaultManager.getSupabaseAnonKey();

        if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return { success: false, error: 'Supabase config missing' };

        const userSupabase = createSupabaseClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            global: { headers: { Authorization: `Bearer ${jwt}` } }
        });

        const { error } = await userSupabase
            .from('resource_events')
            .insert({ user_id: userId, resource_id: resourceId, event_type: eventType });
        if (error) throw new Error(error.message);
        return { success: true };
    } catch (err) {
        console.error('[Resource Event]', err);
        return { success: false, error: err.message };
    }
});

// ============================================================================
// ============================================================================
// PUBLISHER ACCOUNT PHOTOS
// Now delegated to userDpFetcher — uses user_dp_cache (resource-cache.db)
// with 5-day TTL, 10,000-row LRU cap, avatar SVG fallback via userNameFetcher.
// ============================================================================
ipcMain.handle('get-publisher-photos', async (event, { publisherIds }) => {
    if (!publisherIds || publisherIds.length === 0) return { success: true, photos: {} };

    try {
        // Build batch requests at PUBLISHER_PHOTO_SIZE (32 px) for card display.
        // userDpFetcher handles local cache, Turso fallback, and avatar SVG.
        const { PUBLISHER_PHOTO_SIZE } = require('./values.cjs');
        const requests = publisherIds.map(pid => ({
            userId: pid,
            size: PUBLISHER_PHOTO_SIZE,
            userName: null, // will be resolved by userNameFetcher if needed
        }));

        const dpMap = await fetchUserDpBatch(requests);

        // Resolve names for all publishers (local cache first)
        const nameMap = await fetchUserNameBatch(publisherIds);

        const photos = {};
        for (const pid of publisherIds) {
            photos[pid] = {
                name: nameMap.get(pid) || null,
                dataUrl: dpMap.get(pid) || null,
            };
        }

        return { success: true, photos };
    } catch (err) {
        console.warn('[PublisherPhotos] Batch fetch failed (non-fatal):', err.message);
        return { success: true, photos: {} };
    }
});

// RESOURCE LIBRARY FEED â€” Sovereign Pipeline
//
// Flow (D1-only, no Supabase):
//   Step 1 (1 D1 read)  : Fetch the single user_feed blob â†’ JSON array of â‰¤200 UUIDs
//   Step 2 (local)      : Diff vs resource-cache.db â†’ find missingIds
//   Step 3 (1 D1 read)  : Batch-fetch missing metadata from orbit-resources
//                         (thumbnail_index is stored in orbit-resources during publish)
//
// Thumbnails are NOT fetched here. The renderer calls 'get-resource-thumbnails'
// separately to batch-fetch all missing thumbnails in a single binary-train request.
// ============================================================================

// D1 has a hard limit of 100 bound parameters per query.
// Helper: chunk an array into groups of at most `size`.
function chunkArray(arr, size) {
    const chunks = [];
    for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
    return chunks;
}

ipcMain.handle('get-home-feed', async (event, { userId }) => {
    try {
        if (!userId) return { success: false, error: 'Unauthorized: Missing User ID' };

        const env = typeof getEnv === 'function' ? getEnv() : process.env;
        const CLOUDFLARE_ACCOUNT_ID = env.CLOUDFLARE_ACCOUNT_ID;
        const D1_DATABASE_ID = env.D1_DATABASE_ID;
        const CLOUDFLARE_API_TOKEN = env.CLOUDFLARE_API_TOKEN;

        if (!CLOUDFLARE_ACCOUNT_ID || !D1_DATABASE_ID || !CLOUDFLARE_API_TOKEN) {
            console.warn('[Get Home Feed] Missing Cloudflare D1 credentials. Returning empty feed.');
            return { success: true, resources: [], missingThumbnailIds: [] };
        }

        const d1Url = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/d1/database/${D1_DATABASE_ID}/query`;

        // â”€â”€ Helper: single D1 POST â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        async function d1Query(sql, params = []) {
            const res = await fetch(d1Url, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ sql, params }),
                signal: AbortSignal.timeout(D1_QUERY_TIMEOUT_MS)
            });
            if (!res.ok) throw new Error(`D1 HTTP error: ${res.statusText}`);
            const data = await res.json();
            if (!data.success) throw new Error(`D1 query error: ${JSON.stringify(data.errors)}`);
            return data.result?.[0]?.results || [];
        }

        // â”€â”€ Step 1: Fetch the single-blob feed row â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        const feedRows = await d1Query(`SELECT resource_ids FROM user_feed WHERE user_id = ?`, [userId]);
        let orderedUuids = [];
        if (feedRows[0]?.resource_ids) {
            try { orderedUuids = JSON.parse(feedRows[0].resource_ids); } catch { orderedUuids = []; }
        }

        // â”€â”€ Fallback: chronological discovery feed when user has no personalised feed
        if (orderedUuids.length === 0) {
            console.log('[Get Home Feed] No precomputed feed — falling back to chronological discovery feed.');
            const fallback = await d1Query(`SELECT id FROM "orbit-resources" ORDER BY created_at DESC LIMIT ${FEED_FALLBACK_DISCOVERY_LIMIT}`);
            orderedUuids = fallback.map(r => r.id);
        }

        if (orderedUuids.length === 0) {
            return { success: true, resources: [], missingThumbnailIds: [] };
        }

        // â”€â”€ Step 1b: Validate feed UUIDs against D1 â€” evict stale local rows â”€â”€â”€â”€â”€
        // Chunked into batches to respect D1's parameter limit.
        {
            let liveIdSet = new Set();
            let validationOk = true;
            try {
                const chunks = chunkArray(orderedUuids, D1_BATCH_CHUNK_SIZE);
                for (const chunk of chunks) {
                    const placeholders = chunk.map(() => '?').join(',');
                    const rows = await d1Query(
                        `SELECT id FROM "orbit-resources" WHERE id IN (${placeholders})`,
                        chunk
                    );
                    rows.forEach(r => liveIdSet.add(r.id));
                }
            } catch (e) {
                console.warn('[Get Home Feed] Validation query failed; showing cached feed as-is.', e.message);
                validationOk = false;
            }
            if (validationOk) {
                const staleIds = orderedUuids.filter(id => !liveIdSet.has(id));
                if (staleIds.length > 0) {
                    console.log(`[Get Home Feed] Evicting ${staleIds.length} stale resource(s) from local cache.`);
                    resourceCache.evictResources(staleIds);
                }
                orderedUuids = orderedUuids.filter(id => liveIdSet.has(id));
                console.log(`[Get Home Feed] ${liveIdSet.size} live resource(s) after D1 validation.`);
            }
        }

        if (orderedUuids.length === 0) {
            return { success: true, resources: [], missingThumbnailIds: [] };
        }

        // ——— Step 2: Diff UUIDs against local resource-cache.db ————————————————————
        const cachedIds = resourceCache.getCachedIds(orderedUuids);
        const missingIds = orderedUuids.filter(id => !cachedIds.has(id));
        console.log(`[Get Home Feed] ${orderedUuids.length} in feed | ${cachedIds.size} cached | ${missingIds.length} to fetch from D1`);

        // ——— Step 3: Batch-fetch missing resource metadata from D1 —————————————————
        // thumbnail_index is stored in orbit-resources (written during publish).
        // Chunked into batches to respect D1's parameter limit.
        if (missingIds.length > 0) {
            const allNewResources = [];
            const chunks = chunkArray(missingIds, D1_BATCH_CHUNK_SIZE);
            for (const chunk of chunks) {
                const placeholders = chunk.map(() => '?').join(',');
                const rows = await d1Query(
                    `SELECT * FROM "orbit-resources" WHERE id IN (${placeholders})`,
                    chunk
                );
                allNewResources.push(...rows);
            }
            if (allNewResources.length > 0) {
                resourceCache.saveResources(allNewResources);
                console.log(`[Get Home Feed] Saved ${allNewResources.length} new resource(s) to local cache.`);
            }
        }

        // â”€â”€ Assemble ordered list from local cache â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        const resources = resourceCache.getResourcesByIds(orderedUuids);

        // Which ids still need thumbnails (blob not cached yet, not sentinelled)
        const missingThumbnailIds = resourceCache.getMissingThumbnailIds(orderedUuids);

        return { success: true, resources, missingThumbnailIds };
    } catch (err) {
        console.error('[Get Home Feed]', err);
        return { success: false, error: err.message };
    }
});

// ============================================================================
// RESOURCE THUMBNAIL FETCHER — Turso + Local LRU Cache
//
// Pipeline (Hybrid-Sync Architecture):
//   Phase 1: Differential Scan  — serve from local SQLite vault instantly (0 Turso reads)
//   Phase 2: UUID → thumbnail_index mapping for items missing from local vault
//   Phase 3: Single Turso batch fetch for all missing indexes
//   Phase 4: Hydrate local vault + trigger Silent Reaper pruning every 100 inserts
//   Phase 5: Return merged { uuid: dataUrl } result to renderer
// ============================================================================

// ── Silent Reaper state (module-level RAM counter, never persisted) ──────────
let _thumbInsertCount = 0;     // new inserts since last prune
// THUMB_VAULT_CAP and THUMB_PRUNE_TRIGGER imported from values.cjs above

ipcMain.handle('get-resource-thumbnails', async (event, { uuids }) => {
    console.log(`\n[Thumbnails] ==== get-resource-thumbnails ====`);
    console.log(`[Thumbnails] Received ${uuids?.length ?? 0} id(s)`);

    if (!uuids || uuids.length === 0) return { success: true, thumbnails: {} };

    try {
        const thumbnails = {};

        // ── Phase 1: Local Differential Scan ────────────────────────────────
        // Check which UUIDs are already in the local vault (O(1) per ID via PK index).
        const cachedIds = resourceCache.getLocalThumbIds(uuids);
        const missingUuids = uuids.filter(id => !cachedIds.has(id));
        console.log(`[Thumbnails] Phase 1: cached=${cachedIds.size}, missing=${missingUuids.length}`);

        // Serve cached blobs immediately — no Turso read needed.
        if (cachedIds.size > 0) {
            const blobs = resourceCache.getLocalThumbBlobs([...cachedIds]);
            for (const [id, blob] of Object.entries(blobs)) {
                if (blob) thumbnails[id] = `data:image/webp;base64,${blob.toString('base64')}`;
            }
            // Batch-bump usage scores for all served items in one SQL statement.
            resourceCache.bumpUsageScores([...cachedIds]);
        }

        if (missingUuids.length === 0) {
            console.log(`[Thumbnails] ==== Done (all cached): ${Object.keys(thumbnails).length} ====`);
            return { success: true, thumbnails };
        }

        console.log(`[Thumbnails] Phase 2: ${missingUuids.length} ID(s) to fetch from Turso`);

        // ── Phase 3: Turso Batch Fetch ────────────────────────────────────────
        // One single query fetches all missing thumbnails — no Worker overhead.
        const turso = await getThumbnailTursoClient();
        const ph3 = missingUuids.map(() => '?').join(',');

        let tursoRows;
        try {
            const result = await turso.execute({
                sql: `SELECT id, data FROM thumbnails WHERE id IN (${ph3})`,
                args: missingUuids,
            });
            tursoRows = result.rows;
            console.log(`[Thumbnails] Phase 3: Turso returned ${tursoRows.length} row(s)`);
        } catch (err) {
            console.warn(`[Thumbnails] Turso fetch failed: ${err.message} — returning partial cache`);
            return { success: true, thumbnails };
        }

        // ── Phase 4: Hydrate local vault + Silent Reaper ─────────────────────
        let newInserts = 0;
        for (const row of tursoRows) {
            const uuid = row.id;
            if (!uuid || !row.data) continue;

            // libsql may return data as Uint8Array — normalise to Node Buffer.
            const buffer = Buffer.isBuffer(row.data)
                ? row.data
                : Buffer.from(row.data);

            resourceCache.saveThumbnail(uuid, buffer);
            thumbnails[uuid] = `data:image/webp;base64,${buffer.toString('base64')}`;
            newInserts++;
        }

        // Silent Reaper: trigger a batch prune every THUMB_PRUNE_TRIGGER new inserts.
        // setImmediate ensures it runs after the IPC reply is sent (non-blocking).
        _thumbInsertCount += newInserts;
        if (_thumbInsertCount >= THUMB_PRUNE_TRIGGER) {
            _thumbInsertCount = 0;
            setImmediate(() => resourceCache.pruneLocalThumbs(THUMB_VAULT_CAP));
        }

        console.log(`[Thumbnails] ==== Done: ${newInserts} from Turso, ${Object.keys(thumbnails).length} total ====`);
        return { success: true, thumbnails };

    } catch (err) {
        console.error('[Thumbnails] UNHANDLED ERROR:', err);
        return { success: false, error: err.message, thumbnails: {} };
    }
});

// ============================================
// PUBLISHER FINDER : Turso DB IPC Handlers
// ============================================
// (Duplicate createTursoClient require removed)
/**
 * Returns a fresh Turso client for the main resources/publishers DB.
 * Token decrypted in-scope; plaintext never stored.
 */
async function getTursoClient() {
    const cfg = vaultManager.getTursoConfig('users');
    if (!cfg?.url) { console.error('[Turso] CRITICAL: turso_users config missing from vault.'); return null; }
    return createTursoClient({ url: cfg.url, authToken: cfg.token || '' });
}

/**
 * Returns a Turso client pointed at the thumbnail storage DB
 * (orbit-resource-thumbnails-storage), using the dedicated
 * TURSO_THUMBNAILS_URL / TURSO_THUMBNAILS_TOKEN keys.
 */
/**
 * Returns a fresh Turso client for the thumbnails DB.
 * Token decrypted in-scope; plaintext never stored.
 */
async function getThumbnailTursoClient() {
    const cfg = vaultManager.getTursoConfig('thumbnails');
    if (!cfg?.url) { console.error('[TursoThumbs] CRITICAL: turso_thumbnails config missing from vault.'); return null; }
    return createTursoClient({ url: cfg.url, authToken: cfg.token || '' });
}

ipcMain.handle('publisher:browse', async (event, payload = {}) => {
    try {
        const client = await getTursoClient();
        const res = await client.execute({
            sql: `SELECT publisher_id, name, short_code FROM publishers ORDER BY publisher_id ASC LIMIT ${PUBLISHER_LIST_LIMIT}`,
            args: []
        });
        const rows = res.rows;
        resourceCache.saveUserNames(rows.map(r => ({ userId: r.publisher_id, name: r.name, source: 'turso_publishers' })));
        const dpSize = payload?.size || 40;
        const dpMap = await fetchUserDpBatch(rows.map(r => ({ userId: r.publisher_id, size: dpSize, userName: r.name })));
        return rows.map(r => ({ ...r, dp: dpMap.get(r.publisher_id) || null }));
    } catch (err) {
        console.error('[Turso] Browse Error:', err);
        throw err;
    }
});

// ============================================================================
// ============================================================================
// NATIVE FILE PICKER (multi-select; renderer sandbox lacks file.path)
// ============================================================================

ipcMain.handle('dialog:pick-files', async () => {
    const { dialog } = require('electron');
    const fs = require('fs');
    const pathMod = require('path');

    const { canceled, filePaths } = await dialog.showOpenDialog({
        properties: ['openFile', 'multiSelections'],
        title: 'Select files to share'
    });

    if (canceled || !filePaths || filePaths.length === 0) {
        return { canceled: true, files: [] };
    }

    const files = await Promise.all(filePaths.map(async (fp) => {
        const { size: fileSize } = await fs.promises.stat(fp);
        return { filePath: fp, fileName: pathMod.basename(fp), fileSize };
    }));

    return { canceled: false, files };
});

// Keep old single-file handler for backward compat
ipcMain.handle('dialog:pick-file', async () => {
    const { dialog } = require('electron');
    const fs = require('fs');

    const { canceled, filePaths } = await dialog.showOpenDialog({
        properties: ['openFile'],
        title: 'Select a file to share'
    });

    if (canceled || !filePaths || filePaths.length === 0) {
        return { canceled: true };
    }

    const filePath = filePaths[0];
    const fileName = require('path').basename(filePath);
    const { size: fileSize } = await fs.promises.stat(filePath);

    return { canceled: false, filePath, fileName, fileSize };
});

// ============================================================================
// PDF VIEWER : Read local file as bytes for PdfViewer component
// ============================================================================

ipcMain.handle('pdf:read-file', async (event, filePath) => {
    const fs = require('fs');
    try {
        const buffer = await fs.promises.readFile(filePath);
        return { success: true, data: buffer }; // Electron serializes Buffer → Uint8Array in renderer
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// Read a local text file as a UTF-8 string (used by ResourceMdViewer and ResourceHtmlViewer)
ipcMain.handle('read-text-file', async (event, filePath) => {
    const fs = require('fs');
    try {
        const content = await fs.promises.readFile(filePath, 'utf-8');
        return { success: true, content };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// ============================================================================
// FILE SHARING : Drive Upload -> Firestore -> Notify
// ============================================================================

ipcMain.handle('share-file', async (event, { files, keepDays, senderId, senderName, receiverIds }) => {
    try {
        const { getDriveClient, getSharedFolderId, getSharedManifest, saveSharedManifest } = require('./drive.cjs');
        const axios = require('axios');
        const fs = require('fs');
        const pathMod = require('path');
        const crypto = require('crypto');

        // -- 1. Drive client + auth
        const drive = await getDriveClient();
        const folderId = await getSharedFolderId(drive);
        const { getOAuthClient } = require('./googleAuth.cjs');
        const auth = getOAuthClient();
        const accessToken = (await auth.getAccessToken()).token;

        // -- 2. Upload all files
        const uploadedFiles = [];
        for (const { filePath, fileName, fileSize } of files) {
            const fileBuffer = await fs.promises.readFile(filePath);
            const mimeType = 'application/octet-stream';
            const boundary = '-------orbit_boundary_' + Date.now();
            const firstDelimiter = `--${boundary}\r\n`;
            const delimiter = `\r\n--${boundary}\r\n`;
            const closeDelimiter = `\r\n--${boundary}--`;

            const metadataBody = JSON.stringify({ name: fileName, parents: [folderId] });
            const multipartBody = Buffer.concat([
                Buffer.from(firstDelimiter +
                    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
                    metadataBody + delimiter +
                    `Content-Type: ${mimeType}\r\n\r\n`),
                fileBuffer,
                Buffer.from(closeDelimiter)
            ]);

            const uploadRes = await axios.post(
                'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
                multipartBody,
                {
                    headers: {
                        'Authorization': `Bearer ${accessToken}`,
                        'Content-Type': `multipart/related; boundary="${boundary}"`
                    },
                    maxContentLength: Infinity,
                    maxBodyLength: Infinity,
                    timeout: 0
                }
            );

            const driveFileId = uploadRes.data.id;
            const driveLink = uploadRes.data.webViewLink;

            await drive.permissions.create({
                fileId: driveFileId,
                requestBody: { role: 'reader', type: 'anyone' }
            });

            uploadedFiles.push({ driveFileId, driveLink, fileName, fileSize });
        }

        // -- 3. Compute expiry
        const days = Math.max(14, Math.min(90, keepDays || 30));
        const expiresAt = new Date(Date.now() + days * 86400000).toISOString();

        // Generate a random UUID for the share
        const shareId = crypto.randomUUID();

        const fileNames = uploadedFiles.map(f => f.fileName);
        const driveLinks = uploadedFiles.map(f => f.driveLink);

        // -- 4. Publish P2P Nostr Signaling
        if (mainWindow && !mainWindow.isDestroyed()) {
            const sharePayload = {
                id: shareId,
                senderId,
                senderName,
                fileCount: uploadedFiles.length,
                fileNames,
                driveLinks,
                expiresAt
            };
            mainWindow.webContents.send('send-nostr-share', { receiverIds, sharePayload });
        }

        // -- 5. [REMOVED] Deno Librarian Sync
        // Orbit is now fully decentralized via P2P Nostr relays.

        // -- 6. Update Shared_Files.json in Drive appDataFolder
        try {
            const sharedManifest = await getSharedManifest();
            const entries = sharedManifest.shares || [];
            entries.push({
                shareId: shareId,
                files: uploadedFiles,
                expiresAt,
                receiverIds,
                sharedAt: new Date().toISOString()
            });
            await saveSharedManifest({ shares: entries });
        } catch (manifestErr) {
            console.warn('[share-file] Could not update Shared_Files.json:', manifestErr.message);
        }

        return { success: true, docId: shareId, uploadedFiles };

    } catch (err) {
        let errorMsg = err.message;
        if (err.response && err.response.data) {
            errorMsg += ' - ' + JSON.stringify(err.response.data);
        }
        console.error('[share-file] Error:', err.message, err.response?.data || '');
        return { success: false, error: errorMsg };
    }
});

// ============================================================================
// SMART SEARCH SHARED HELPERS
// ============================================================================

/**
 * Extracts overlapping 3-letter trigrams from a string.
 * e.g. "tijil" => ["tij", "iji", "jil"]
 */
function buildTrigrams(str) {
    const s = str.toLowerCase().trim();
    if (s.length < 3) return [s]; // fallback: return the raw token for short inputs
    const grams = [];
    for (let i = 0; i <= s.length - 3; i++) {
        grams.push(s.slice(i, i + 3));
    }
    return [...new Set(grams)]; // deduplicate
}

/**
 * Constructs an FTS5-compatible OR MATCH string from trigrams.
 * Short inputs (<3 chars) use a caret-prefix exact match instead.
 * e.g. "tijil" => '"tij" OR "iji" OR "jil"'
 * e.g. "ti"   => '^ti'
 */
function buildFuzzyMatchArg(input, columnFilter = null) {
    const s = input.trim();
    let matchExpr;
    if (s.length < 3) {
        // Exact prefix search for very short inputs — avoids noise
        matchExpr = `^${s}`;
    } else {
        const grams = buildTrigrams(s);
        matchExpr = grams.map(g => `"${g}"`).join(' OR ');
    }
    // Wrap in column filter if targeting a specific column (e.g., email)
    return columnFilter ? `{${columnFilter}} : ${matchExpr}` : matchExpr;
}

/**
 * Dice Coefficient similarity between two strings.
 * Returns a value in [0, 1]. 1.0 = identical.
 * Operates on character bigrams for speed and simplicity.
 */
function diceCoefficient(a, b) {
    const s1 = a.toLowerCase();
    const s2 = b.toLowerCase();
    if (s1 === s2) return 1.0;
    if (s1.length < 2 || s2.length < 2) return 0.0;

    const getBigrams = (str) => {
        const bigrams = new Map();
        for (let i = 0; i < str.length - 1; i++) {
            const bg = str.slice(i, i + 2);
            bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
        }
        return bigrams;
    };

    const bigrams1 = getBigrams(s1);
    const bigrams2 = getBigrams(s2);
    let intersection = 0;
    for (const [bg, count] of bigrams1) {
        const found = bigrams2.get(bg) || 0;
        intersection += Math.min(count, found);
    }
    return (2.0 * intersection) / (s1.length - 1 + s2.length - 1);
}

/**
 * Filters rows against the original query using Dice Coefficient.
 * Drops anything below the similarity threshold.
 * @param {Array}  rows      - Turso rows
 * @param {string} query     - Original user input
 * @param {string} field     - Which row field to compare against (name, email, etc.)
 * @param {number} threshold - Minimum similarity (0.0–1.0). Default 0.4 (40%).
 */
function filterBySimilarity(rows, query, field, threshold = 0.4) {
    const q = query.toLowerCase();
    return rows
        .map(row => {
            const target = (row[field] || '').toLowerCase();
            const score = diceCoefficient(q, target);
            return { row, score };
        })
        .filter(({ score }) => score >= threshold)
        .sort((a, b) => b.score - a.score)  // Best match first
        .map(({ row }) => row);
}

// ============================================================================

ipcMain.handle('publisher:search', async (event, payload) => {
    const isObject = typeof payload === 'object' && payload !== null;
    const rawQuery = isObject ? payload.query : payload;
    const manualMode = isObject ? payload.mode : null;

    if (!rawQuery || rawQuery.trim() === '') return [];

    const client = await getTursoClient();
    const q = rawQuery.trim();

    // Mode resolution: manual pill → regex sniff → default Name
    let mode = 'Name';
    if (manualMode) {
        mode = manualMode;
    } else {
        if (/^\d+$/.test(q)) mode = 'UID';
    }

    try {
        if (mode === 'UID') {
            // Strict exact lookup — SQLite query planner uses the index on short_code automatically
            if (!/^\d{8}$/.test(q)) {
                // Not yet 8 digits — caller should already gate this, but be safe
                return [];
            }
            const res = await client.execute({
                sql: `SELECT publisher_id, name, short_code
                      FROM publishers
                      WHERE short_code = ?
                      LIMIT 1`,
                args: [q]
            });
            if (!res.rows || res.rows.length === 0) {
                return [{ __notFound: true }];
            }
            const finalRows = [res.rows[0]];
            const dpSize = isObject && payload.size ? payload.size : 40;
            resourceCache.saveUserNames(finalRows.map(r => ({ userId: r.publisher_id, name: r.name, source: 'turso_publishers' })));
            const dpMap = await fetchUserDpBatch(finalRows.map(r => ({ userId: r.publisher_id, size: dpSize, userName: r.name })));
            return finalRows.map(r => ({ ...r, dp: dpMap.get(r.publisher_id) || null }));
        }

        // Name — fuzzy OR-trigram FTS + JS Dice post-filter
        const field = 'name';
        const colFilter = null;
        const matchArg = buildFuzzyMatchArg(q, colFilter);

        const res = await client.execute({
            sql: `SELECT publisher_id, name, short_code
                  FROM publishers_fts
                  WHERE publishers_fts MATCH ?
                  ORDER BY rank
                  LIMIT ${SHORT_CODE_SUGGESTION_LIMIT}`,
            args: [matchArg]
        });

        // Post-process: drop rows below 40% Dice similarity
        const finalRows = filterBySimilarity(res.rows, q, field, 0.4);
        const dpSize = isObject && payload.size ? payload.size : 40;
        resourceCache.saveUserNames(finalRows.map(r => ({ userId: r.publisher_id, name: r.name, source: 'turso_publishers' })));
        const dpMap = await fetchUserDpBatch(finalRows.map(r => ({ userId: r.publisher_id, size: dpSize, userName: r.name })));
        return finalRows.map(r => ({ ...r, dp: dpMap.get(r.publisher_id) || null }));

    } catch (e) {
        console.error('[Turso] Publisher Search Error:', e);
        throw e;
    }
});


// ============================================
// FRIENDS (Local Store)
// ============================================
ipcMain.handle('friends:get', () => {
    if (!currentUserId) return [];
    return globalStore.get(`friends_${currentUserId}`) || [];
});

ipcMain.handle('friends:add', (event, user) => {
    if (!currentUserId || !user || !user.id) return false;
    const key = `friends_${currentUserId}`;
    const friends = globalStore.get(key) || [];
    if (!friends.find(f => f.id === user.id)) {
        friends.push(user);
        globalStore.set(key, friends);
        return true;
    }
    return false;
});

ipcMain.handle('friends:remove', (event, userId) => {
    if (!currentUserId || !userId) return false;
    const key = `friends_${currentUserId}`;
    let friends = globalStore.get(key) || [];
    const initialLen = friends.length;
    friends = friends.filter(f => f.id !== userId);
    if (friends.length !== initialLen) {
        globalStore.set(key, friends);
        return true;
    }
    return false;
});

// ============================================
// RESOURCE SEARCH : Full-Text Search via Supabase
// ============================================

ipcMain.handle('resources:search', async (event, { searchText } = {}) => {
    try {
        const { searchResources } = require('./resourceSearch.cjs');
        const ids = await searchResources(searchText);
        return { success: true, ids };
    } catch (err) {
        console.error('[ResourceSearch] IPC handler error:', err.message);
        return { success: false, ids: [], error: err.message };
    }
});

// ============================================
// USER FINDER : Turso DB IPC Handlers
// ============================================

ipcMain.handle('user:browse', async (event, payload = {}) => {
    try {
        const client = await getTursoClient();
        const res = await client.execute({
            sql: `SELECT id, name, short_code FROM profiles ORDER BY id ASC LIMIT ${PUBLISHER_LIST_LIMIT}`,
            args: []
        });
        const rows = res.rows;
        const dpSize = payload?.size || 40;
        const dpMap = await fetchUserDpBatch(rows.map(r => ({ userId: r.id, size: dpSize, userName: r.name })));
        return rows.map(r => ({ ...r, dp: dpMap.get(r.id) || null }));
    } catch (err) {
        console.error('[Turso] User Browse Error:', err);
        throw err;
    }
});

ipcMain.handle('user:search', async (event, payload) => {
    const isObject = typeof payload === 'object' && payload !== null;
    const rawQuery = isObject ? payload.query : payload;
    const manualMode = isObject ? payload.mode : null;

    if (!rawQuery || rawQuery.trim() === '') return [];

    const client = await getTursoClient();
    const q = rawQuery.trim();

    // Mode resolution: manual pill → regex sniff → default Name
    let mode = 'Name';
    if (manualMode) {
        mode = manualMode;
    } else {
        if (/^\d+$/.test(q)) mode = 'UID';
    }

    try {
        if (mode === 'UID') {
            // Strict exact lookup — short_code is INTEGER, equality check only
            if (!/^\d{8}$/.test(q)) {
                return [];
            }
            const res = await client.execute({
                sql: `SELECT id, name, short_code
                      FROM profiles
                      WHERE short_code = ?
                      LIMIT 1`,
                args: [q]
            });
            if (!res.rows || res.rows.length === 0) {
                return [{ __notFound: true }];
            }
            const finalRows = [res.rows[0]];
            const dpSize = isObject && payload.size ? payload.size : 40;
            resourceCache.saveUserNames(finalRows.map(r => ({ userId: r.id, name: r.name, source: 'turso_users' })));
            const dpMap = await fetchUserDpBatch(finalRows.map(r => ({ userId: r.id, size: dpSize, userName: r.name })));
            return finalRows.map(r => ({ ...r, dp: dpMap.get(r.id) || null }));
        }

        // Name — fuzzy OR-trigram FTS + JS Dice post-filter
        const field = 'name';
        const colFilter = null;
        const matchArg = buildFuzzyMatchArg(q, colFilter);

        const res = await client.execute({
            sql: `SELECT id, name, short_code
                  FROM profiles_fts
                  WHERE profiles_fts MATCH ?
                  ORDER BY rank
                  LIMIT ${SHORT_CODE_SUGGESTION_LIMIT}`,
            args: [matchArg]
        });

        // Post-process: drop rows below 40% Dice similarity
        const finalRows = filterBySimilarity(res.rows, q, field, 0.4);
        const dpSize = isObject && payload.size ? payload.size : 40;
        resourceCache.saveUserNames(finalRows.map(r => ({ userId: r.id, name: r.name, source: 'turso_users' })));
        const dpMap = await fetchUserDpBatch(finalRows.map(r => ({ userId: r.id, size: dpSize, userName: r.name })));
        return finalRows.map(r => ({ ...r, dp: dpMap.get(r.id) || null }));

    } catch (e) {
        console.error('[Turso] User Search Error:', e);
        throw e;
    }
});

// End of file cleanup
app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

// ============================================================================
// NOTIFICATIONS DB — IPC Handlers
// ============================================================================

{
    const ndb = require('./notificationsDb.cjs');

    ipcMain.handle('notifications:insert', async (_, payload) => {
        try {
            const inserted = ndb.insertNotification(payload);
            return { success: true, inserted };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:get', async (_, id) => {
        try {
            return { success: true, notification: ndb.getNotification(id) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:list', async (_, opts) => {
        try {
            return { success: true, notifications: ndb.listNotifications(opts || {}) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:dismiss', async (_, id) => {
        try {
            return { success: true, changed: ndb.dismissNotification(id) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:undismiss', async (_, id) => {
        try {
            return { success: true, changed: ndb.undismissNotification(id) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:soft-delete', async (_, id) => {
        try {
            return { success: true, changed: ndb.softDeleteNotification(id) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:pin', async (_, id) => {
        try {
            return { success: true, changed: ndb.pinNotification(id) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:unpin', async (_, id) => {
        try {
            return { success: true, changed: ndb.unpinNotification(id) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:mark-all-read', async () => {
        try {
            return { success: true, changed: ndb.markAllRead() };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:delete', async (_, id) => {
        try {
            return { success: true, changed: ndb.deleteNotification(id) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:delete-dismissed', async () => {
        try {
            return { success: true, deleted: ndb.deleteAllDismissed() };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:delete-soft-deleted', async () => {
        try {
            return { success: true, deleted: ndb.deleteAllSoftDeleted() };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('notifications:count', async (_, opts) => {
        try {
            return { success: true, count: ndb.countNotifications(opts || {}) };
        } catch (e) {
            return { success: false, error: e.message };
        }
    });
}

// ============================================================================
// READ RECEIPTS DB - IPC Handlers
// ============================================================================


// Close resource cache cleanly on quit
app.on('will-quit', () => {
    if (updaterIntervalId) clearInterval(updaterIntervalId);

    // If closing while downloading, prepare for clean retry next time
    if (isDownloadingUpdate) {
        globalStore.set('retryUpdateOnNextLaunch', true);
        wipeUpdateCache().catch(console.error);
    }

    // Kill only the Ollama instance Orbit spawned — leave any user-started instances alone.
    const { killSpawnedOllama } = require('./ollama.cjs');
    killSpawnedOllama();
    resourceCache.closeResourceCache();
    require('./notificationsDb.cjs').closeNotificationsDb();
});

// ============================================================================
// AUTO-UPDATER — IPC Bridge & Event Forwarding
// autoDownload is enabled (set at top of file); updates download automatically.
//
// GITHUB PUBLISHING NOTE:
// To auto-publish releases to GitHub during build, ensure the GH_TOKEN 
// environment variable is set to a valid Personal Access Token (PAT).
// 
// VERSION DETECTION FLOW:
// electron-builder automatically generates a `latest.yml` file alongside the 
// release binaries on GitHub. When `autoUpdater.checkForUpdates()` is called, 
// the updater fetches this `latest.yml` file from the GitHub releases page, 
// parses the version inside, and compares it to the running app's version 
// to determine if an update is available.
// ============================================================================

// Helper: safely send a message to the main window renderer
function sendToRenderer(channel, payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
    }
}

// Wipe partial downloads to ensure clean recovery
async function wipeUpdateCache() {
    const cacheDirs = [
        path.join(process.env.LOCALAPPDATA || '', 'orbit-updater'),
        path.join(process.env.LOCALAPPDATA || '', 'Orbit-updater'),
        path.join(app.getPath('userData'), '__update__')
    ];

    for (const dir of cacheDirs) {
        if (!dir || dir === '\\' || dir === '/') continue;
        try { // Cache wipe safety: individual try-catch ensures partial locks don't abort entire wipe
            if (fs.existsSync(dir)) {
                await fs.promises.rm(dir, { recursive: true, force: true });
                console.log(`[Updater] Wiped cache directory: ${dir}`);
            }
        } catch (err) {
            console.error(`[Updater] Failed to wipe cache dir ${dir}:`, err.message);
        }
    }
}

// Lightweight internet connectivity check before update check
async function checkInternetAndUpdate() {
    if (isCheckingForUpdates) return { success: false, error: 'Check already in progress' };

    isCheckingForUpdates = true;
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3000);
        // Use a known-good URL for connectivity test
        await fetch('https://1.1.1.1', { method: 'HEAD', signal: controller.signal });
        clearTimeout(timeoutId);

        const result = await autoUpdater.checkForUpdates();
        return { success: true, updateInfo: result?.updateInfo ?? null };
    } catch (err) {
        // Silent fail on network error or timeout
        console.log('[Updater] Skipping update check: No internet connection');
        return { success: false, error: 'No internet connection' };
    } finally {
        isCheckingForUpdates = false;
    }
}

// --- autoUpdater events → renderer ---

autoUpdater.on('checking-for-update', () => {
    sendToRenderer('updater:checking-for-update');
});

autoUpdater.on('update-available', (info) => {
    isDownloadingUpdate = true;
    sendToRenderer('updater:update-available', info);
});

autoUpdater.on('update-not-available', (info) => {
    sendToRenderer('updater:update-not-available', info);
});

autoUpdater.on('download-progress', (progressObj) => {
    sendToRenderer('updater:download-progress', progressObj);
});

autoUpdater.on('update-downloaded', (info) => {
    isDownloadingUpdate = false;
    globalStore.set('updatePending', true);
    if (info && info.version) globalStore.set('downloadedVersion', info.version);
    sendToRenderer('updater:update-downloaded', info);
});

autoUpdater.on('error', (err) => {
    if (isDownloadingUpdate) {
        globalStore.set('retryUpdateOnNextLaunch', true);
        wipeUpdateCache().catch(console.error);
        isDownloadingUpdate = false;
    } else {
        console.log(`[Updater] Silent error during check: ${err.message}`);
    }
    sendToRenderer('updater:error', { message: err.message });
});

// --- Renderer-initiated IPC handlers ---

ipcMain.handle('check-for-updates', async () => {
    try {
        const result = await autoUpdater.checkForUpdates();
        return { success: true, updateInfo: result?.updateInfo ?? null };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

ipcMain.handle('check-internet-and-update', async () => {
    return await checkInternetAndUpdate();
});

ipcMain.handle('quit-and-install', () => {
    autoUpdater.quitAndInstall();
});

// Initialize Data Exchange Receiver and P2P IPC Handlers
global.nodeRequire = require;
import('../src/data_exchange/index.js').then(({ startReceiver, onData, sendData, openPersistentConnection, closePersistentConnection }) => {
    const deviceId = getOrCreateMachineId();
    if (deviceId) {
        try {
            startReceiver(deviceId);
            onData((payload) => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('p2p-receive-data', payload);
                }
            });
            console.log('[Main] Data Exchange Receiver initialized with Device ID:', deviceId);
        } catch (e) {
            console.error(`[DataExchange] Failed to start receiver: ${e.message}`);
        }
    }

    ipcMain.handle('p2p-send-data', async (event, { target, data, sender }) => {
        try {
            await sendData(target, data, sender);
            return { success: true };
        } catch (err) {
            throw err;
        }
    });

    // ── Call Signaling: Persistent Hyperswarm socket ─────────────────────────
    ipcMain.handle('call:send-signal', async (event, { target, data, sender }) => {
        try {
            const handle = await openPersistentConnection(target, sender, (envelope) => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('call:receive-signal', envelope);
                }
            });
            handle.send(data);
            return { success: true };
        } catch (err) {
            console.error('[Call] call:send-signal error:', err.message);
            throw err;
        }
    });

    ipcMain.handle('call:hangup', async (event, { target }) => {
        try {
            closePersistentConnection(target);
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });
    // Game Session: Persistent Hyperswarm socket
    // One long-lived connection per session: DICE/MOVE/PING/CHAT all go over it.
    const _gameConns = new Map(); // targetDeviceId -> handle

    ipcMain.handle('game:open-connection', async (event, { target, sender }) => {
        try {
            if (_gameConns.has(target)) return { success: true, cached: true };
            const handle = await openPersistentConnection(target, sender, (envelope) => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('p2p-receive-data', envelope);
                }
            });
            _gameConns.set(target, handle);
            return { success: true };
        } catch (err) {
            console.error('[Game] game:open-connection error:', err.message);
            throw err;
        }
    });

    ipcMain.handle('game:send-data', async (event, { target, data, sender }) => {
        try {
            const handle = _gameConns.get(target);
            if (handle) {
                handle.send(data);
                return { success: true, via: 'persistent' };
            }
            await sendData(target, data, sender);
            return { success: true, via: 'fire-and-forget' };
        } catch (err) {
            throw err;
        }
    });

    ipcMain.handle('game:close-connection', async (event, { target }) => {
        try {
            const handle = _gameConns.get(target);
            if (handle) { handle.close(); _gameConns.delete(target); }
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    // ── Office Converter: .docx/.pptx → PDF via silent COM automation ──────────
    registerOfficeConverterIpc(ipcMain);

    // ── Code Space: AI-powered Monaco editor (standalone BrowserWindow) ──────────
    registerCodeSpaceIpc(ipcMain);

    ipcMain.on('get-supabase-url', (event) => {
        event.returnValue = vaultManager.getSupabaseUrl();
    });

    ipcMain.on('get-supabase-anon-key', (event) => {
        event.returnValue = vaultManager.getSupabaseAnonKey();
    });

    // ── Turso personal-tracks DB credentials ─────────────────────────────────
    // Read from Credentials.env (user will populate TURSO_DB_URL + TURSO_AUTH_TOKEN).
    // Returns { url, token } or { url: null, token: null } if not yet configured.
    ipcMain.on('get-turso-personal-config', (event) => {
        try {
            const { getEnv } = require('./env.cjs');
            const env = getEnv();
            event.returnValue = {
                url:   env['TURSO_DB_URL']    || null,
                token: env['TURSO_AUTH_TOKEN'] || null,
            };
        } catch (e) {
            console.warn('[Main] get-turso-personal-config error:', e.message);
            event.returnValue = { url: null, token: null };
        }
    });

}).catch(err => {
    console.error('[Main] Failed to initialize data exchange:', err);
});
