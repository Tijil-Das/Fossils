const http = require('http');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const util = require('util');
const { exec } = require('child_process');

const execPromise = util.promisify(exec);

class PacManager {
    constructor() {
        this.userDataPath = null;
        this.orbitDataPath = null;
        this.statePath = null;
        
        this.server = null;
        this.port = 0; // Let OS assign a free port
        this.blocklist = [];
        this.isActive = false;
    }

    async init(accountName = 'Account 1') {
        this.userDataPath = app.getPath('userData');
        this.orbitDataPath = path.join(this.userDataPath, 'Data', accountName);
        
        if (!fs.existsSync(this.orbitDataPath)) {
            fs.mkdirSync(this.orbitDataPath, { recursive: true });
        }
        
        this.statePath = path.join(this.orbitDataPath, 'pac-state.json');
        
        // Recover from a crash if needed
        await this.checkAndRecover();
    }

    async setAccount(accountName) {
        if (this.isActive) {
            console.log('[PacManager] Stopping active PAC Blocker before account switch...');
            await this.stopFocusMode();
        }

        this.orbitDataPath = path.join(this.userDataPath, 'Data', accountName);
        
        if (!fs.existsSync(this.orbitDataPath)) {
            fs.mkdirSync(this.orbitDataPath, { recursive: true });
        }
        
        this.statePath = path.join(this.orbitDataPath, 'pac-state.json');
    }

    _loadState() {
        try {
            if (fs.existsSync(this.statePath)) {
                return JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
            }
        } catch (e) {
            console.error('[PacManager] Error loading state:', e);
        }
        return { isActive: false };
    }

    _saveState(state) {
        fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2));
    }

    async checkAndRecover() {
        const state = this._loadState();
        if (state.isActive) {
            console.warn('[PacManager] Detected unclean shutdown. Restoring internet access...');
            await this.clearPacRegistry();
            this._saveState({ isActive: false });
        }
    }

    _generatePacScript() {
        // Create a PAC file script that routes blocked domains to a blackhole (127.0.0.1:9999)
        return `
function FindProxyForURL(url, host) {
    var blocked = ${JSON.stringify(this.blocklist)};
    host = host.toLowerCase();
    for (var i = 0; i < blocked.length; i++) {
        var domain = blocked[i].toLowerCase();
        if (host === domain || host.substring(host.length - domain.length - 1) === "." + domain) {
            return "PROXY 127.0.0.1:9999";
        }
    }
    return "DIRECT";
}
        `.trim();
    }

    async _startServer() {
        return new Promise((resolve, reject) => {
            this.server = http.createServer((req, res) => {
                if (req.url === '/proxy.pac') {
                    res.writeHead(200, {
                        'Content-Type': 'application/x-ns-proxy-autoconfig',
                        'Cache-Control': 'no-store'
                    });
                    res.end(this._generatePacScript());
                } else {
                    res.writeHead(404);
                    res.end();
                }
            });

            this.server.on('error', (err) => {
                reject(err);
            });

            // Listen on random port
            this.server.listen(0, '127.0.0.1', () => {
                this.port = this.server.address().port;
                console.log(`[PacManager] PAC Server listening on 127.0.0.1:${this.port}`);
                resolve();
            });
        });
    }

    _stopServer() {
        if (this.server) {
            this.server.close();
            this.server = null;
        }
    }

    async _refreshWinInet() {
        // The Instant Trigger (Bypassing the Restart)
        // Send a System Signal to wininet.dll to refresh internet settings across all active browsers
        const psScript = `
$code = @"
using System.Runtime.InteropServices;
public class WinInet {
    [DllImport("wininet.dll", SetLastError = true, CharSet = CharSet.Auto)]
    public static extern bool InternetSetOption(System.IntPtr hInternet, int dwOption, System.IntPtr lpBuffer, int dwBufferLength);
}
"@
Add-Type -TypeDefinition $code
[WinInet]::InternetSetOption([System.IntPtr]::Zero, 39, [System.IntPtr]::Zero, 0)
[WinInet]::InternetSetOption([System.IntPtr]::Zero, 37, [System.IntPtr]::Zero, 0)
        `.trim();

        // Save PS script to temp file, then execute
        const tempScriptPath = path.join(app.getPath('temp'), `refresh_proxy_${Date.now()}.ps1`);
        fs.writeFileSync(tempScriptPath, psScript);

        try {
            // ExecutionPolicy Bypass allows running this script locally
            await execPromise(`powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File "${tempScriptPath}"`);
        } catch (e) {
            console.error('[PacManager] Failed to refresh WinInet:', e);
        } finally {
            try { fs.unlinkSync(tempScriptPath); } catch (e) { }
        }
    }

    async setPacRegistry(pacUrl) {
        // Update the User’s Map (Registry Injection)
        // Set AutoConfigURL for HKEY_CURRENT_USER
        const regPath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
        await execPromise(`reg add "${regPath}" /v AutoConfigURL /t REG_SZ /d "${pacUrl}" /f`);
        await this._refreshWinInet();
    }

    async clearPacRegistry() {
        const regPath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
        try {
            await execPromise(`reg delete "${regPath}" /v AutoConfigURL /f`);
        } catch (e) {
            // It might already be deleted
        }
        await this._refreshWinInet();
    }

    async startFocusMode(urls) {
        if (this.isActive) return;

        this.blocklist = urls || [];
        
        try {
            await this._startServer();
            const pacUrl = `http://127.0.0.1:${this.port}/proxy.pac`;
            await this.setPacRegistry(pacUrl);
            
            this.isActive = true;
            this._saveState({ isActive: true });
            console.log('[PacManager] PAC Blocker Enabled.');
        } catch (e) {
            console.error('[PacManager] Failed to start PAC Blocker:', e);
            this._stopServer();
            throw e;
        }
    }

    async stopFocusMode() {
        if (!this.isActive) {
            // Ensure we try to clean up even if we think it's not active
            await this.clearPacRegistry();
            return;
        }

        console.log('[PacManager] Stopping PAC Blocker...');
        await this.clearPacRegistry();
        this._stopServer();
        
        this.isActive = false;
        this._saveState({ isActive: false });
        console.log('[PacManager] PAC Blocker Disabled.');
    }

    setBlocklist(urls) {
        this.blocklist = urls || [];
        console.log('[PacManager] Blocklist updated (Dynamic PAC).');
        // No need to refresh wininet, browsers will re-fetch or use the updated logic automatically when the PAC is accessed.
    }

    getIsBlocking() {
        return this.isActive;
    }
}

module.exports = PacManager;
