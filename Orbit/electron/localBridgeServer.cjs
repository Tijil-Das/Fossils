const http = require('http');
const { getAllAccounts } = require('./accountStore.cjs');

const PORT = 57482;
const CORS_ORIGIN = 'https://orbit-software-site.pages.dev';

let server = null;

function startBridgeServer() {
    if (server) return; // Already running

    server = http.createServer((req, res) => {
        // Set standard CORS headers
        res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Allow-Private-Network', 'true');

        // Handle preflight OPTIONS request
        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        // Handle logic route
        if (req.method === 'GET' && req.url === '/accounts') {
            try {
                const accounts = getAllAccounts();
                // Omit tokens or sensitive data if they exist. Map to just what UI needs.
                const safeAccounts = accounts.map(acc => ({
                    id: acc.id,
                    name: acc.name,
                    email: acc.email,
                    avatar: acc.avatar,
                    lastUsedAt: acc.lastUsedAt,
                    isCurrentlyActive: acc.isCurrentlyActive
                }));

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    appVersion: "1.0.0", // Use hardcoded as requested, or require process config
                    accounts: safeAccounts
                }));
            } catch (err) {
                console.error('[Bridge Server] Error reading accounts:', err);
                res.writeHead(500);
                res.end(JSON.stringify({ error: "Internal Server Error" }));
            }
            return;
        }

        // Catch-all
        res.writeHead(404);
        res.end();
    });

    server.on('error', (e) => {
        if (e.code === 'EADDRINUSE') {
            console.log(`[Bridge Server] Port ${PORT} already in use. Likely another Orbit instance is running. Skipping.`);
        } else {
            console.error('[Bridge Server] Internal error:', e);
        }
        server = null; // Release so we don't think it's running
    });

    server.listen(PORT, '127.0.0.1', () => {
        console.log(`[Bridge Server] Listening locally on http://127.0.0.1:${PORT}`);
    });
}

function stopBridgeServer() {
    if (server) {
        server.close(() => {
            console.log('[Bridge Server] Stopped.');
        });
        server = null;
    }
}

module.exports = { startBridgeServer, stopBridgeServer };
