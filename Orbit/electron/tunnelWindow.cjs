'use strict';

/**
 * tunnelWindow.cjs
 *
 * Single-use 3-minute Cloudflare Quick Tunnel → local HTTP server bridge.
 * Uses the `cloudflared` npm package (JacobLinCool/node-cloudflared), which
 * bundles and auto-installs the cloudflared binary as a postinstall step —
 * no manual downloads, no PATH dependency, works in packaged Electron apps.
 *
 * Flow:
 *  1. Starts a local HTTP server on port 3000.
 *  2. Creates a Quick Tunnel via Tunnel.quick() pointed at http://localhost:3000.
 *  3. Waits for the `url` event and calls onTunnelReady(url) immediately.
 *  4. Every incoming POST body on the HTTP server is passed to onResponseReceived(data).
 *  5. Exactly 3 minutes after onTunnelReady() fires, everything is shut down cleanly.
 *
 * Usage:
 *   const { startTunnelWindow } = require('./tunnelWindow.cjs');
 *
 *   startTunnelWindow(
 *     (url)  => sendViafcm(url),           // hand off tunnel URL (e.g., to FCM send)
 *     (data) => handleAndroidData(data)    // handle POST payload from Android browser
 *   );
 *
 * The `cloudflared` package must be listed in dependencies (package.json).
 * Its postinstall script downloads the platform binary on `npm install`.
 * electron-builder includes it automatically inside node_modules — nothing else needed.
 */

const http = require('http');

// The `cloudflared` package exposes `Tunnel` (EventEmitter) and `bin` (binary path).
// We require it lazily so this module doesn't crash if cloudflared isn't installed yet
// (e.g., during a first-run before `npm install` completes).
let _cloudflaredPkg = null;
function getCloudflaredPkg() {
    if (!_cloudflaredPkg) {
        try {
            _cloudflaredPkg = require('cloudflared');
        } catch (e) {
            throw new Error(
                '[TunnelWindow] The `cloudflared` npm package is not installed. ' +
                'Run `npm install` and ensure `cloudflared` is in dependencies. ' +
                `Original error: ${e.message}`
            );
        }
    }
    return _cloudflaredPkg;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const TUNNEL_PORT = 3000;
const WINDOW_MS   = 3 * 60 * 1000; // 3 minutes exactly

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * startTunnelWindow(onTunnelReady, onResponseReceived)
 *
 * @param {(url: string) => void} onTunnelReady
 *   Called once with the public *.trycloudflare.com HTTPS URL as soon as the
 *   tunnel is established. Use this to send the URL to the Android device via FCM.
 *
 * @param {(data: object|string) => void} onResponseReceived
 *   Called once per POST request received from the Android browser.
 *   `data` is the parsed JSON body, or the raw string if JSON parsing fails.
 */
function startTunnelWindow(onTunnelReady, onResponseReceived) {
    let tunnel         = null;
    let httpServer     = null;
    let shutdownTimer  = null;
    let isShutdown     = false;

    // ── Cleanup ───────────────────────────────────────────────────────────────

    function shutdown(reason) {
        if (isShutdown) return;
        isShutdown = true;
        console.log('[TunnelWindow] Shutting down. Reason:', reason);

        if (shutdownTimer) {
            clearTimeout(shutdownTimer);
            shutdownTimer = null;
        }

        // Stop the Cloudflare tunnel (kills the cloudflared child process)
        if (tunnel) {
            try { tunnel.stop(); } catch (_) {}
            tunnel = null;
        }

        // Stop the HTTP server
        if (httpServer) {
            httpServer.close(() => {
                console.log('[TunnelWindow] HTTP server closed.');
            });
            httpServer = null;
        }
    }

    // ── HTTP server ───────────────────────────────────────────────────────────

    httpServer = http.createServer((req, res) => {
        // CORS preflight — browsers send this before the actual POST
        if (req.method === 'OPTIONS') {
            res.writeHead(204, {
                'Access-Control-Allow-Origin':  '*',
                'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type',
            });
            return res.end();
        }

        // Health-check / ignore non-POST
        if (req.method !== 'POST') {
            res.writeHead(200, {
                'Content-Type': 'text/plain',
                'Access-Control-Allow-Origin': '*',
            });
            return res.end('Orbit Tunnel OK');
        }

        // Collect POST body
        let body = '';
        req.on('data', (chunk) => { body += chunk.toString(); });
        req.on('end', () => {
            // Respond immediately so the browser isn't left hanging
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
            });
            res.end(JSON.stringify({ ok: true }));

            // Parse and forward
            let parsed;
            try   { parsed = JSON.parse(body); }
            catch { parsed = body; }

            console.log('[TunnelWindow] POST received — forwarding to onResponseReceived.');
            try   { onResponseReceived(parsed); }
            catch (err) { console.error('[TunnelWindow] onResponseReceived threw:', err.message); }
        });

        req.on('error', (err) => {
            console.warn('[TunnelWindow] Request stream error:', err.message);
        });
    });

    httpServer.on('error', (err) => {
        console.error('[TunnelWindow] HTTP server error:', err.message);
        shutdown('http-server-error');
    });

    httpServer.listen(0, '127.0.0.1', () => {
        const assignedPort = httpServer.address().port;
        console.log(`[TunnelWindow] HTTP server up on http://127.0.0.1:${assignedPort}`);

        // ── Cloudflare Quick Tunnel ───────────────────────────────────────────
        let pkg;
        try {
            pkg = getCloudflaredPkg();
        } catch (err) {
            console.error(err.message);
            shutdown('cloudflared-not-installed');
            return;
        }

        const { Tunnel } = pkg;

        // Tunnel.quick() starts `cloudflared tunnel --url http://localhost:<port>`
        // and returns an EventEmitter.
        // Tunnel.quick() takes a full URL string, not a port number
        tunnel = Tunnel.quick(`http://localhost:${assignedPort}`);

        // ── URL ready ─────────────────────────────────────────────────────────
        tunnel.once('url', (url) => {
            console.log('[TunnelWindow] Tunnel URL ready:', url);

            try   { onTunnelReady(url); }
            catch (err) { console.error('[TunnelWindow] onTunnelReady threw:', err.message); }

            // Start the 3-minute countdown only after URL is confirmed
            console.log('[TunnelWindow] 3-minute window started.');
            shutdownTimer = setTimeout(() => {
                shutdown('3-minute-window-expired');
            }, WINDOW_MS);
        });

        // ── Connection confirmed ──────────────────────────────────────────────
        tunnel.once('connected', (info) => {
            console.log('[TunnelWindow] Tunnel connected:', info);
        });

        // ── Tunnel errors ─────────────────────────────────────────────────────
        tunnel.on('error', (err) => {
            console.error('[TunnelWindow] Tunnel error:', err);
            shutdown('tunnel-error');
        });

        // ── Tunnel process exited ─────────────────────────────────────────────
        tunnel.on('exit', (code) => {
            console.log(`[TunnelWindow] cloudflared exited with code ${code}.`);
            // Only treat as an error if we haven't already triggered shutdown
            if (!isShutdown) {
                shutdown('cloudflared-unexpected-exit');
            }
        });
    });
}

module.exports = { startTunnelWindow };
