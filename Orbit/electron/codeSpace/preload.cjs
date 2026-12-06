'use strict';

/**
 * preload.cjs — Code Space preload script
 *
 * Exposes the "codeSpaceAPI" object to the renderer via contextBridge.
 * contextIsolation is ON — the renderer has no direct access to Node.js.
 *
 * Channel naming convention: all channels prefixed with "cs:"
 *
 * This preload is DEDICATED to the Code Space window — it is completely
 * separate from the main Orbit app's preload.cjs.
 */

const { contextBridge, ipcRenderer } = require('electron');

// ── Helper to subscribe to a push channel ──────────────────────────────────
function onChannel(channel, callback) {
    const handler = (_event, ...args) => callback(...args);
    ipcRenderer.on(channel, handler);
    // Return unsubscribe function
    return () => ipcRenderer.removeListener(channel, handler);
}

// ── Expose the API ─────────────────────────────────────────────────────────
contextBridge.exposeInMainWorld('codeSpaceAPI', {

    // ── FILE SYSTEM (invoke = request/response) ──────────────────────────

    /**
     * readFile(filePath, encoding?)
     * @returns {Promise<{ ok, content?, error? }>}
     */
    readFile: (filePath, encoding = 'utf-8') =>
        ipcRenderer.invoke('cs:read-file', { filePath, encoding }),

    /**
     * writeFile(filePath, content)
     * @returns {Promise<{ ok, error? }>}
     */
    writeFile: (filePath, content) =>
        ipcRenderer.invoke('cs:write-file', { filePath, content }),

    /**
     * createFile(filePath)
     * @returns {Promise<{ ok, error? }>}
     */
    createFile: (filePath) =>
        ipcRenderer.invoke('cs:create-file', { filePath }),

    /**
     * renameFile(oldPath, newPath)
     * @returns {Promise<{ ok, error? }>}
     */
    renameFile: (oldPath, newPath) =>
        ipcRenderer.invoke('cs:rename-file', { oldPath, newPath }),

    /**
     * deleteFile(filePath)
     * Moves to trash (recoverable).
     * @returns {Promise<{ ok, error? }>}
     */
    deleteFile: (filePath) =>
        ipcRenderer.invoke('cs:delete-file', { filePath }),

    /**
     * listDir(dirPath)
     * @returns {Promise<{ ok, entries?, error? }>}
     */
    listDir: (dirPath) =>
        ipcRenderer.invoke('cs:list-dir', { dirPath }),

    /**
     * openFolderDialog()
     * Shows native folder picker.
     * @returns {Promise<{ ok, canceled, folderPath? }>}
     */
    openFolderDialog: () =>
        ipcRenderer.invoke('cs:open-folder-dialog'),

    /**
     * fileExists(filePath)
     * @returns {Promise<{ exists: boolean }>}
     */
    fileExists: (filePath) =>
        ipcRenderer.invoke('cs:file-exists', { filePath }),

    /**
     * mkdir(dirPath)
     * @returns {Promise<{ ok, error? }>}
     */
    mkdir: (dirPath) =>
        ipcRenderer.invoke('cs:mkdir', { dirPath }),

    // ── EDITOR STATE (push to main on changes) ───────────────────────────

    /**
     * reportState(state)
     * Renderer calls this to push state to main process.
     * @param {{ activeFilePath, openTabs, cursorPosition, selection, workspacePath }} state
     * @returns {Promise<{ ok }>}
     */
    reportState: (state) =>
        ipcRenderer.invoke('cs:report-state', state),

    // ── AI COMMAND LISTENERS (main → renderer push channels) ────────────

    /**
     * onOpenFile(callback)
     * Main process / AI agent requests the renderer to open a file.
     * @param {(data: { filePath }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onOpenFile: (callback) => onChannel('cs:open-file', callback),

    /**
     * onOpenWorkspace(callback)
     * @param {(workspacePath: string) => void} callback
     * @returns {() => void} unsubscribe
     */
    onOpenWorkspace: (callback) => onChannel('cs:open-workspace', callback),

    /**
     * onInsertText(callback)
     * @param {(data: { text }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onInsertText: (callback) => onChannel('cs:insert-text', callback),

    /**
     * onReplaceRange(callback)
     * @param {(data: { range, text }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onReplaceRange: (callback) => onChannel('cs:replace-range', callback),

    /**
     * onApplyDiff(callback)
     * @param {(data: { filePath, diffText }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onApplyDiff: (callback) => onChannel('cs:apply-diff', callback),

    /**
     * onDecorateLines(callback)
     * @param {(data: { filePath, ranges, className, decorationId }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onDecorateLines: (callback) => onChannel('cs:decorate-lines', callback),

    /**
     * onClearDecorations(callback)
     * @param {(data: { decorationId }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onClearDecorations: (callback) => onChannel('cs:clear-decorations', callback),

    /**
     * onFileChangedOnDisk(callback)
     * Triggered when AI agent writes a file directly. Renderer should reload model.
     * @param {(data: { filePath, content }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onFileChangedOnDisk: (callback) => onChannel('cs:file-changed-on-disk', callback),

    /**
     * onFsChanged(callback)
     * Generic file-system-change event (create/rename/delete/mkdir).
     * @param {(data: { type, filePath?, oldPath?, newPath?, dirPath? }) => void} callback
     * @returns {() => void} unsubscribe
     */
    onFsChanged: (callback) => onChannel('cs:fs-changed', callback),

    // ── UTILITY ──────────────────────────────────────────────────────────

    /**
     * getInitialWorkspace()
     * Returns the workspace path passed via additionalArguments on window creation.
     * @returns {string|null}
     */
    getInitialWorkspace: () => {
        const arg = process.argv.find(a => a.startsWith('--cs-workspace='));
        return arg ? arg.slice('--cs-workspace='.length) : null;
    },

    /**
     * platform
     * Exposes process.platform to the renderer (for path separator logic, etc.)
     */
    platform: process.platform,

    /**
     * pathSep
     * OS path separator.
     */
    pathSep: require('path').sep,

    /**
     * joinPath(...parts)
     * Safe path joining from renderer context.
     */
    joinPath: (...parts) => require('path').join(...parts),

    /**
     * basename(filePath)
     * Returns the basename of a path.
     */
    basename: (filePath) => require('path').basename(filePath),

    /**
     * dirname(filePath)
     */
    dirname: (filePath) => require('path').dirname(filePath),

    /**
     * extname(filePath)
     */
    extname: (filePath) => require('path').extname(filePath),
});
