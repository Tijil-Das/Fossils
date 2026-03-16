const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const FocusDnsServer = require('./dnsServer.cjs');
const dnsSwitcher = require('./dnsSwitcher.cjs');

class FocusManager {
    constructor() {
        this.userDataPath = null;
        this.orbitDataPath = null;
        this.statePath = null;
        this.blocklistPath = null;

        this.dnsServer = null;
        this.isBlocking = false;
        this.isSessionActive = false; // Separate from blocking
    }

    _loadState() {
        try {
            if (fs.existsSync(this.statePath)) {
                return JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
            }
        } catch (e) { console.error('Error loading state:', e); }
        return { isActive: false, startTime: null, backups: [], port: null };
    }

    _saveState(state) {
        fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2));
    }

    _loadBlocklist() {
        try {
            if (fs.existsSync(this.blocklistPath)) {
                return JSON.parse(fs.readFileSync(this.blocklistPath, 'utf8'));
            }
        } catch (e) { }
        return [];
    }

    async init(accountName = 'Account 1') {
        this.userDataPath = app.getPath('userData');
        await this.setAccount(accountName);

        // 1. Crash Recovery check - DETECT but don't auto-fix
        const state = this._loadState();
        if (state.isActive) {
            console.warn('[FocusManager] Detected unclean shutdown (Focus Mode active). DNS corruption detected.');
            // Don't auto-fix, let main.cjs handle it with user interaction
            throw new Error('DNS_CORRUPTION_DETECTED');
        }
    }

    async setAccount(accountName) {
        // If currently blocking, stop before switching to prevent leaks
        if (this.isBlocking) {
            console.log('[FocusManager] Stopping active Focus Mode before account switch...');
            await this.stopFocusMode();
        }

        // Set new paths - STRICTLY per account
        this.orbitDataPath = path.join(this.userDataPath, 'Data', accountName);

        if (!fs.existsSync(this.orbitDataPath)) {
            fs.mkdirSync(this.orbitDataPath, { recursive: true });
        }

        this.statePath = path.join(this.orbitDataPath, 'focus-state.json');
        this.blocklistPath = path.join(this.orbitDataPath, 'blocklist.json');
    }

    /**
     * Enables Focus Mode
     * 1. Get Adapters & Backup
     * 2. Start DNS Server
     * 3. Switch System DNS
     * 4. Save State
     */
    async startFocusMode() {
        if (this.isBlocking) return; // Keep existing check for `isBlocking`

        try {
            const currentState = this._loadState();
            if (currentState.isActive && this.dnsServer) {
                console.log('[FocusManager] Already active. Skipping start.');
                return;
            }

            console.log('[FocusManager] Starting Focus Mode...');

            // 1. Get Network Adapters (Snapshots for backup)
            const adapters = await dnsSwitcher.getActiveAdapters();
            if (adapters.length === 0) {
                throw new Error('No active network adapters found.');
            }

            // Extract Upstreams for fallback
            // We prioritize IPv4 upstreams from the first active adapter
            let upstreams = [];
            const primaryAdapter = adapters.find(a => a.ipv4Dns.length > 0);
            if (primaryAdapter) {
                upstreams = primaryAdapter.ipv4Dns;
            }

            // 2. Start DNS Server
            const blocklist = this._loadBlocklist();
            this.dnsServer = new FocusDnsServer(blocklist, upstreams);
            // Bind logic
            // TODO: Try port 53 if we are admin?
            // Node script run as user might fail to bind 53.
            // User requested "High Port" (e.g. 5353) and "Proper Routing".
            // Since we are using `netsh ... set dns ... 127.0.0.1`, Windows sends to 53.
            // We should TRY 53. If failure, we fail gracefully or warn.

            // MODIFY DnsServer to prioritize 53?
            // Let's assume the user accepts 53 usage given the technical constraints we verified.
            // We will pass a request to `bindServer`?

            // Actually, dnsServer currently binds 5353-5356.
            // I should update dnsServer to accept port override, or update it to try 53.
            // For now, let's start it and see what port we get.

            const port = await this.dnsServer.start();
            console.log(`[FocusManager] DNS Server running on port ${port}`);

            let dnsSwitched = false;

            if (port === 53) {
                // 4. Switch System DNS
                const adapterNames = adapters.map(a => a.name);
                await dnsSwitcher.setDnsToLocalhost(adapterNames);
                dnsSwitched = true;
            } else {
                console.warn(`[FocusManager] DNS Server bound to port ${port}. Windows requires port 53 for blocking.`);
                console.warn('[FocusManager] Continuing in "Timer Only" mode (Blocking disabled). Run as Administrator to enable blocking.');
            }

            // 3. Save State (Before switching, for safety)
            const state = {
                isActive: true,
                startTime: Date.now(),
                backups: dnsSwitched ? adapters : [],
                port: port
            };
            this._saveState(state);

            this.isBlocking = true;
            console.log('[FocusManager] Focus Mode Enabled.');

        } catch (e) {
            console.error('[FocusManager] Failed to start Focus Mode:', e);
            // Rollback
            await this.stopFocusMode(true);
            throw e;
        }
    }

    /**
     * Disables Focus Mode
     * 1. Restore System DNS
     * 2. Stop DNS Server
     * 3. Clear State
     */
    async stopFocusMode(force = false) {
        try {
            const state = this._loadState();

            if (state.isActive || force) {
                if (state.backups && state.backups.length > 0) {
                    console.log('[FocusManager] Restoring DNS settings...');
                    await dnsSwitcher.restoreDns(state.backups);
                }
            }

            if (this.dnsServer) {
                this.dnsServer.close();
                this.dnsServer = null;
            }

            this.isBlocking = false;
            this._saveState({ isActive: false, backups: [] });
            console.log('[FocusManager] Focus Mode Disabled.');

        } catch (e) {
            console.error('[FocusManager] Error stopping Focus Mode:', e);
            // CRITICAL: Propagate error so Main Process knows we failed (e.g. User rejected UAC)
            throw e;
        }
    }

    getIsBlocking() {
        return this.isBlocking;
    }

    getIsSessionActive() {
        return this.isSessionActive;
    }

    startSession() {
        this.isSessionActive = true;
        console.log('[FocusManager] Session Started.');
    }

    stopSession() {
        this.isSessionActive = false;
        console.log('[FocusManager] Session Stopped.');
    }

    addToBlocklist(domain) {
        const list = this._loadBlocklist();
        if (!list.includes(domain)) {
            list.push(domain);
            fs.writeFileSync(this.blocklistPath, JSON.stringify(list, null, 2));
            if (this.dnsServer) this.dnsServer.updateBlocklist(list);
        }
    }

    removeFromBlocklist(domain) {
        let list = this._loadBlocklist();
        list = list.filter(d => d !== domain);
        fs.writeFileSync(this.blocklistPath, JSON.stringify(list, null, 2));
        if (this.dnsServer) this.dnsServer.updateBlocklist(list);
    }

    getBlocklist() {
        return this._loadBlocklist();
    }
    // --- Public API for Main Process ---

    setBlocklist(urls) {
        if (!Array.isArray(urls)) return;
        const normalized = urls.map(u => u.trim().toLowerCase()).filter(u => u.length > 0);

        // Save to disk
        fs.writeFileSync(this.blocklistPath, JSON.stringify(normalized, null, 2));

        // Update running server if active
        if (this.dnsServer) {
            this.dnsServer.setBlocklist(normalized); // DnsServer has setBlocklist
        }
    }

    getIsBlocking() {
        return this.isBlocking;
    }
}

// Export class, let main process instantiate
module.exports = FocusManager;
