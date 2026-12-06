const { ipcRenderer, shell } = require('electron');

// contextIsolation is false, so we assign directly to window
window.electron = {
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    on: (channel, func) => {
        const subscription = (event, ...args) => func(...args);
        ipcRenderer.on(channel, subscription);
        return () => ipcRenderer.removeListener(channel, subscription);
    },
    send: (channel, data) => ipcRenderer.send(channel, data),
    sendSync: (channel, data) => ipcRenderer.sendSync(channel, data),
    removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
    showNotification: (title, body) => ipcRenderer.invoke('show-notification', { title, body }),
    openExternal: (url) => shell.openExternal(url),
    startAuthServer: () => ipcRenderer.invoke('auth:start-server'),
    stopAuthServer: () => ipcRenderer.invoke('auth:stop-server'),
    onAuthCallback: (callback) => ipcRenderer.on('auth-callback', (_event, code) => callback(code)),
    onP2PData: (callback) => {
        const subscription = (event, payload) => callback(payload);
        ipcRenderer.on('p2p-receive-data', subscription);
        return () => ipcRenderer.removeListener('p2p-receive-data', subscription);
    },
    sendP2PData: (payload) => ipcRenderer.invoke('p2p-send-data', payload),
    openGameConnection: (payload) => ipcRenderer.invoke('game:open-connection', payload),
    sendGameData: (payload) => ipcRenderer.invoke('game:send-data', payload),
    closeGameConnection: (payload) => ipcRenderer.invoke('game:close-connection', payload),

    // EXPOSE FULL INSTANCE for checks like (window.electron && window.electron.ipcRenderer)
    ipcRenderer: ipcRenderer,

    /**
     * Secure API key management (Gemini-only, unchanged).
     * - save / delete / hasKey are safe to call from the renderer.
     * - There is intentionally NO `get` method: the key value never leaves
     *   the main process and is never sent over IPC.
     */
    apiKey: {
        /** Save (or replace) the API key in the OS credential vault. */
        save: (key) => ipcRenderer.invoke('set-gemini-api-key', key),
        /** Delete the stored API key. */
        delete: () => ipcRenderer.invoke('delete-gemini-api-key'),
        /** Check whether a key is stored, without exposing the value. */
        hasKey: () => ipcRenderer.invoke('has-gemini-api-key'),
    },

    /**
     * Universal AI provider management (new).
     * Supports any provider without changing the existing Gemini flow.
     */
    aiProvider: {
        /** Get the currently active provider ID (e.g. 'gemini', 'groq'). */
        get: () => ipcRenderer.invoke('get-ai-provider'),
        /** Set the active provider (switches immediately, no key needed). */
        set: (provider) => ipcRenderer.invoke('set-ai-provider', provider),
        /** Save a key for a specific provider and set it as active. */
        setKey: (provider, key) => ipcRenderer.invoke('set-ai-provider-key', { provider, key }),
        /** Get a provider's stored key (for masked display only). */
        getKey: (provider) => ipcRenderer.invoke('get-ai-provider-key', provider),
        /** Get a provider's raw key (unmasked) for editing. */
        getRawKey: (provider) => ipcRenderer.invoke('get-raw-ai-provider-key', provider),
        /** Check if a provider has a key. */
        hasKey: (provider) => ipcRenderer.invoke('has-ai-provider-key', provider),
        /** Delete a provider's stored key. */
        deleteKey: (provider) => ipcRenderer.invoke('delete-ai-provider-key', provider),
        /** Get the static list of all supported providers. */
        list: () => ipcRenderer.invoke('get-all-providers'),
        /** Validate a provider key (format check + live connectivity test). */
        validate: (provider, key) => ipcRenderer.invoke('validate-provider-key', { provider, key }),
        /** Check if ANY provider has a key saved (used for chat panel state). */
        hasAnyKey: () => ipcRenderer.invoke('has-any-provider-key'),
    },

    /**
     * Publisher Search System (Turso/D1 Bridge)
     * Keeps database secrets shielded strictly within the main process scope.
     */
    publisherFinder: {
        browse: () => ipcRenderer.invoke('publisher:browse'),
        search: (query) => ipcRenderer.invoke('publisher:search', query)
    },

    /**
     * User Directory Search System
     */
    userFinder: {
        browse: () => ipcRenderer.invoke('user:browse'),
        search: (query) => ipcRenderer.invoke('user:search', query)
    },

    /**
     * Resource Full-Text Search (Supabase FTS)
     * Returns { success, ids: string[] } — ordered by FTS rank.
     */
    resourceSearch: (searchText) => ipcRenderer.invoke('resources:search', { searchText }),

    /**
     * File Sharing Bridge — uploads to Drive Shared folder, writes Firestore doc, notifies.
     * payload: { files: [{filePath, fileName, fileSize}], keepDays, senderId, senderName, receiverIds }
     */
    shareFile: (payload) => ipcRenderer.invoke('share-file', payload),

    /**
     * Opens the native OS file picker (multi-select) and returns
     * { canceled, files: [{filePath, fileName, fileSize}] }.
     */
    pickFiles: () => ipcRenderer.invoke('dialog:pick-files'),

    /**
     * Opens the picker again and appends to an existing list.
     * Returns { canceled, files: [{filePath, fileName, fileSize}] }.
     */
    pickMoreFiles: (payload) => ipcRenderer.invoke('dialog:pick-files', payload),

    /**
     * PdfViewer — reads a local file from disk and returns { success, data: Uint8Array } or { success: false, error }.
     */
    readPdfFile: (filePath) => ipcRenderer.invoke('pdf:read-file', filePath),

    /**
     * GroupResourceViewer — fetches a group resource from Google Drive to a temp file.
     * Returns { success: true, tempPath, resType } | { success: false, error }
     */
    fetchResourceFromDrive: (payload) => ipcRenderer.invoke('fetch-resource-from-drive', payload),

    /**
     * GroupResourceViewer — reads a local text file (MD, HTML) as a UTF-8 string.
     * Returns { success: true, content } | { success: false, error }
     */
    readTextFile: (filePath) => ipcRenderer.invoke('read-text-file', filePath),

    /**
     * Planner → Android Phone notifications via Cloudflare tunnel + FCM.
     *
     * notifyPlanner({ accountName, title, body })
     *   Opens a 3-minute tunnel window, sends FCM push to the connected Android
     *   with the tunnel URL, and waits for the phone's Accept POST.
     *   Returns { success, tunnelUrl?, reason?, error? }.
     *   reason: 'no-phone' | 'fcm-error' | 'tunnel-error'
     *
     * onAck(cb)
     *   Fires when the Android phone POSTs to the tunnel URL (i.e. user clicked Accept).
     *   Returns a cleanup function.
     */
    phone: {
        notifyPlanner: (payload) => ipcRenderer.invoke('phone:notify-planner', payload),
        onAck: (cb) => {
            const sub = (_e, data) => cb(data);
            ipcRenderer.on('planner:android-ack', sub);
            return () => ipcRenderer.removeListener('planner:android-ack', sub);
        },
    },
};

/**
 * Network Monitor Bridge
 * ─────────────────────────────────────────────────────────────────────────────
 * Controls the lightweight internet connectivity monitor (networkMonitor.cjs).
 *
 * start(sessionId)        – Begin monitoring for a named session (e.g. 'live-room').
 *                           Immediately checks connectivity:
 *                             • Online  → 'net:online' event fires.
 *                             • Offline → 'net:offline' event fires; call openSettings()
 *                               then retry() after user enables internet.
 *
 * stop(sessionId)         – Stop monitoring and clean up all resources.
 *
 * retry(sessionId)        – Called after user enables internet. Re-runs the gate check.
 *                           Resolves { ok, online }.
 *
 * check()                 – One-off connectivity probe. Returns { online: bool }.
 *
 * openSettings()          – Opens OS network/WiFi settings from within the app.
 *
 * Events (subscribe via on/off):
 *   'net:online'          { sessionId } – Internet available. Start your main process.
 *   'net:offline'         { sessionId } – No internet. Show "enable internet" UI.
 *   'net:lost'            { sessionId } – Connection dropped mid-session.
 *   'net:restored'        (not emitted; gate re-runs via retry() instead)
 */
window.networkMonitor = {
    /** Start monitoring for a session. */
    start: (sessionId) => ipcRenderer.invoke('net:start', { sessionId }),
    /** Stop monitoring and release all resources for a session. */
    stop:  (sessionId) => ipcRenderer.invoke('net:stop',  { sessionId }),
    /** Re-run the connectivity gate after user enables internet. */
    retry: (sessionId) => ipcRenderer.invoke('net:retry', { sessionId }),
    /** One-off check — returns { online: bool }. */
    check: ()          => ipcRenderer.invoke('net:check'),
    /** Open OS network/WiFi settings page (fallback). */
    openSettings: ()   => ipcRenderer.invoke('net:open-settings'),

    /**
     * In-app network management — covers WiFi, Ethernet, USB tethering,
     * Bluetooth PAN, Mobile Broadband. No external settings app needed.
     *
     * networkStatus()           – All physical adapters + saved WiFi profiles.
     *                             { adapters: [{name, description, status, type}],
     *                               savedWifiProfiles: string[] }
     *                             type: 'wifi'|'ethernet'|'usb'|'bluetooth'|'cellular'|'other'
     *                             status: 'Up'|'Disconnected'|'Disabled'
     * adapterEnable(name)       – Enable any disabled adapter by name in-app.
     *                             Returns { ok, error? }
     * wifiConnect(profileName)  – Connect to a saved WiFi profile in-app.
     *                             Returns { ok, online?, error? }
     */
    networkStatus: ()            => ipcRenderer.invoke('net:network-status'),
    adapterEnable: (adapterName) => ipcRenderer.invoke('net:adapter-enable', { adapterName }),
    wifiConnect:   (profileName) => ipcRenderer.invoke('net:wifi-connect',   { profileName }),

    /**
     * Subscribe to network events. Returns a cleanup function.
     * channel: 'net:online' | 'net:offline' | 'net:lost'
     */
    on: (channel, callback) => {
        const allowed = ['net:online', 'net:offline', 'net:lost'];
        if (!allowed.includes(channel)) return () => {};
        const sub = (_event, data) => callback(data);
        ipcRenderer.on(channel, sub);
        return () => ipcRenderer.removeListener(channel, sub);
    },
};


/**
 * Notifications DB Bridge
 * Full CRUD access to orbit-notifications.db (SQLite, global).
 *
 * Every method returns a Promise<{ success, ... }>.
 *
 * insert(payload)       — Insert a new notification; no-op if id already exists.
 *                         payload: { id, senderId?, senderName?, fileCount?,
 *                                    fileNames?, driveLinks?, expiresAt? }
 *                         Returns { success, inserted: bool }
 *
 * get(id)               — Get a single notification by Firestore docId.
 *                         Returns { success, notification: object|null }
 *
 * list(opts?)           — List notifications.
 *                         opts: { dismissedOnly?, undismissedOnly?,
 *                                 includeDeleted?, limit? }
 *                         Returns { success, notifications: object[] }
 *
 * dismiss(id)           — Mark as dismissed (user ✕'d the toast).
 *                         Returns { success, changed: bool }
 *
 * undismiss(id)         — Restore a dismissed notification.
 *                         Returns { success, changed: bool }
 *
 * softDelete(id)        — Soft-delete (Drive file gone/expired). Row kept for history.
 *                         Returns { success, changed: bool }
 *
 * delete(id)            — Hard-delete a notification row.
 *                         Returns { success, changed: bool }
 *
 * deleteAllDismissed()  — Purge all dismissed rows.
 *                         Returns { success, deleted: number }
 *
 * deleteAllSoftDeleted()— Purge all soft-deleted rows.
 *                         Returns { success, deleted: number }
 *
 * count(opts?)          — Count notifications.
 *                         opts: { undismissedOnly?, includeDeleted? }
 *                         Returns { success, count: number }
 */
window.notifications = {
    insert:              (payload) => ipcRenderer.invoke('notifications:insert',             payload),
    get:                 (id)      => ipcRenderer.invoke('notifications:get',                id),
    list:                (opts)    => ipcRenderer.invoke('notifications:list',               opts),
    dismiss:             (id)      => ipcRenderer.invoke('notifications:dismiss',            id),
    undismiss:           (id)      => ipcRenderer.invoke('notifications:undismiss',          id),
    softDelete:          (id)      => ipcRenderer.invoke('notifications:soft-delete',        id),
    pin:                 (id)      => ipcRenderer.invoke('notifications:pin',                id),
    unpin:               (id)      => ipcRenderer.invoke('notifications:unpin',              id),
    markAllRead:         ()        => ipcRenderer.invoke('notifications:mark-all-read'),
    delete:              (id)      => ipcRenderer.invoke('notifications:delete',             id),
    deleteAllDismissed:  ()        => ipcRenderer.invoke('notifications:delete-dismissed'),
    deleteAllSoftDeleted:()        => ipcRenderer.invoke('notifications:delete-soft-deleted'),
    count:               (opts)    => ipcRenderer.invoke('notifications:count',              opts),
};


window.ollama = {
    isInstalled: () => ipcRenderer.invoke('ollama:isInstalled'),
    isRunning: () => ipcRenderer.invoke('ollama:isRunning'),
    startServe: () => ipcRenderer.invoke('ollama:startServe'),
    getModels: () => ipcRenderer.invoke('ollama:getModels'),
    pullModel: (modelName) => ipcRenderer.invoke('ollama:pullModel', modelName),
    chatStream: (modelName, messages) => ipcRenderer.invoke('ollama:chatStream', { modelName, messages }),
    getGpuInfo: () => ipcRenderer.invoke('ollama:getGpuInfo'),
    restartWithGpu: () => ipcRenderer.invoke('ollama:restartWithGpu'),
    onInstallProgress: (callback) => ipcRenderer.on('ollama:installProgress', (event, data) => callback(data)),
    onPullProgress: (callback) => ipcRenderer.on('ollama:pullProgress', (event, data) => callback(data)),
    onToken: (callback) => ipcRenderer.on('ollama:token', (event, token) => callback(token)),
    onDone: (callback) => ipcRenderer.on('ollama:done', () => callback()),
    onError: (callback) => ipcRenderer.on('ollama:error', (event, msg) => callback(msg)),
    removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
    install: () => ipcRenderer.invoke('ollama:installOllama')
};

window.system = {
    getCapability: () => ipcRenderer.invoke('system:getCapability')
};

/**
 * Puter AI — "Bring Your Own Credits" provider.
 * Auth token is stored securely in the main process (electron-store) and never
 * crosses the IPC boundary. The renderer only ever sees { isSignedIn, username }.
 */
window.orbitPuter = {
    /** Open Puter login window; resolves { success, username } on completion. */
    signIn:    ()                  => ipcRenderer.invoke('puter:sign-in'),
    /** Clear stored Puter token. */
    signOut:   ()                  => ipcRenderer.invoke('puter:sign-out'),
    /** Returns { isSignedIn: bool, username: string|null } — never the token. */
    getStatus: ()                  => ipcRenderer.invoke('puter:get-status'),
    /** Start a streaming chat request via the main process. */
    chat:      (model, messages)   => ipcRenderer.invoke('puter:chat', { model, messages }),
    /** Listen for streamed token chunks. */
    onToken:   (cb)                => ipcRenderer.on('puter:token', (_event, tok) => cb(tok)),
    /** Listen for stream completion. */
    onDone:    (cb)                => ipcRenderer.on('puter:done', () => cb()),
    /** Listen for stream errors. */
    onError:   (cb)                => ipcRenderer.on('puter:error', (_event, msg) => cb(msg)),
    /** Remove all listeners for a given puter: channel. */
    removeAllListeners: (channel)  => ipcRenderer.removeAllListeners(channel),
};

window.orbit = {
    getDeviceId: () => ipcRenderer.invoke('get-device-id'),
    clearSession: () => ipcRenderer.invoke('clear-session'),

    friends: {
        get: () => ipcRenderer.invoke('friends:get'),
        add: (user) => ipcRenderer.invoke('friends:add', user),
        remove: (userId) => ipcRenderer.invoke('friends:remove', userId)
    },

    /**
     * Profile picture management — per-account, per-user local cache.
     *
     * dp.load(userId, size, accountName)
     *   Local-first. Reads from disk; hits Turso only on first load per account.
     *
     * dp.pickFile()
     *   Opens native file picker (jpg/jpeg). Returns { canceled, width, height, sizeBytes, base64Preview }.
     *
     * dp.upload(userId, imageBase64, accountName)
     *   Internet check → compress → Turso upload → local cache write.
     *   Returns { success, dataUrl?, reason?, error? }.
     *
     * dp.clear(userId, accountName)
     *   Deletes the local cache file. Call on sign-out to prevent cross-user leaks.
     */
    dp: {
        load:     (userId, size, accountName)        => ipcRenderer.invoke('dp:load',     { userId, size, accountName }),
        pickFile: ()                                  => ipcRenderer.invoke('dp:pick-file'),
        upload:   (userId, imageBase64, accountName)  => ipcRenderer.invoke('dp:upload',   { userId, imageBase64, accountName }),
        clear:    (userId, accountName)               => ipcRenderer.invoke('dp:clear',    { userId, accountName }),
    },
};

/**
 * App Updater Bridge
 * The renderer calls these to control the update lifecycle.
 * All progress events are forwarded from main via updater:* channels.
 */
window.updater = {
    /** Ask the main process to check GitHub for a new release. */
    checkForUpdates: ()  => ipcRenderer.invoke('check-for-updates'),
    /** Perform a lightweight internet check before checking for updates. */
    checkInternetAndUpdate: () => ipcRenderer.invoke('check-internet-and-update'),
    /** Quit the app and install the downloaded update. */
    quitAndInstall:  ()  => ipcRenderer.invoke('quit-and-install'),

    // Event listeners — each returns a cleanup function
    onChecking:        (cb) => { const s = (_e, d) => cb(d); ipcRenderer.on('updater:checking-for-update',  s); return () => ipcRenderer.removeListener('updater:checking-for-update',  s); },
    onUpdateAvailable: (cb) => { const s = (_e, d) => cb(d); ipcRenderer.on('updater:update-available',     s); return () => ipcRenderer.removeListener('updater:update-available',     s); },
    onUpToDate:        (cb) => { const s = (_e, d) => cb(d); ipcRenderer.on('updater:update-not-available', s); return () => ipcRenderer.removeListener('updater:update-not-available', s); },
    onProgress:        (cb) => { const s = (_e, d) => cb(d); ipcRenderer.on('updater:download-progress',   s); return () => ipcRenderer.removeListener('updater:download-progress',   s); },
    onDownloaded:      (cb) => { const s = (_e, d) => cb(d); ipcRenderer.on('updater:update-downloaded',   s); return () => ipcRenderer.removeListener('updater:update-downloaded',   s); },
    onError:           (cb) => { const s = (_e, d) => cb(d); ipcRenderer.on('updater:error',               s); return () => ipcRenderer.removeListener('updater:error',               s); },
};

/**
 * Call Signaling Bridge
 * Uses a persistent Hyperswarm socket (not the fire-and-forget sendData).
 * sendSignal – relay WebRTC signal data to target peer
 * hangup     – close the persistent socket for a target
 * onSignal   – subscribe to incoming call signals; returns cleanup fn
 */
window.orbitCall = {
    sendSignal: (payload) => ipcRenderer.invoke('call:send-signal', payload),
    hangup: (target)      => ipcRenderer.invoke('call:hangup', { target }),
    onSignal: (cb) => {
        const sub = (_event, data) => cb(data);
        ipcRenderer.on('call:receive-signal', sub);
        return () => ipcRenderer.removeListener('call:receive-signal', sub);
    },
    /** Returns the STUN/TURN server config from public/Credentials.env */
    getTurnConfig: () => ipcRenderer.invoke('get-turn-config'),
};

/**
 * Office Converter Bridge
 * ─────────────────────────────────────────────────────────────────────────────
 * Converts .docx / .pptx → PDF by silently driving Word / PowerPoint COM
 * automation via an embedded PowerShell script in the main process.
 * No Word / PowerPoint window is ever shown to the user.
 *
 * Both methods return Promise<ConversionResult>:
 *   { success: boolean, outputPath?: string, errorCode?: string, error?: string }
 *
 * Error codes:
 *   WORD_NOT_FOUND          – Word is not installed on this machine
 *   POWERPOINT_NOT_FOUND    – PowerPoint is not installed on this machine
 *   WORD_NOT_LICENSED       – Word is in reduced-functionality / deactivated mode
 *   POWERPOINT_NOT_LICENSED – PowerPoint is in reduced-functionality / deactivated mode
 *   FILE_NOT_FOUND          – The input file path does not exist
 *   UNSUPPORTED_FORMAT      – File is not a .docx or .pptx
 *   CONVERSION_FAILED       – Office started but the export threw an exception
 *   TIMEOUT                 – Office process did not complete in time (default: 120 s)
 *
 * Usage:
 *   const r = await window.officeConverter.docxToPdf({ inputPath: 'C:\\doc.docx' });
 *   if (r.success) console.log('PDF saved at', r.outputPath);
 *   else           console.error(r.errorCode, r.error);
 */
window.officeConverter = {
    /**
     * Convert a .docx file to PDF.
     * Word automatically selects quality mode:
     *   • text-only docs  → minimum size (online optimized)
     *   • docs with images → standard    (print quality)
     *
     * @param {{ inputPath: string, outputPath?: string, timeoutMs?: number }} payload
     * @returns {Promise<{ success: boolean, outputPath?: string, errorCode?: string, error?: string }>}
     */
    docxToPdf: (payload) => ipcRenderer.invoke('office:docx-to-pdf', payload),

    /**
     * Convert a .pptx file to PDF.
     * Always uses minimum-size / screen intent.
     *
     * @param {{ inputPath: string, outputPath?: string, timeoutMs?: number }} payload
     * @returns {Promise<{ success: boolean, outputPath?: string, errorCode?: string, error?: string }>}
     */
    pptxToPdf: (payload) => ipcRenderer.invoke('office:pptx-to-pdf', payload),
};


window.addEventListener('DOMContentLoaded', () => {
    const replaceText = (selector, text) => {
        const element = document.getElementById(selector);
        if (element) element.innerText = text;
    };

    for (const type of ['chrome', 'node', 'electron']) {
        replaceText(`${type}-version`, process.versions[type]);
    }
});
