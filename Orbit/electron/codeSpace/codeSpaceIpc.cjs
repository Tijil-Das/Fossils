'use strict';

/**
 * codeSpaceIpc.cjs
 *
 * Registers all ipcMain.handle() handlers for the Code Space module.
 * All channels use the "cs:" prefix to avoid collision with main-app channels.
 *
 * Call registerCodeSpaceIpc(ipcMain) once from main.cjs after app.whenReady().
 *
 * Channels registered:
 *
 *  FILE SYSTEM
 *   cs:read-file          — read file content as UTF-8 string
 *   cs:write-file         — write/overwrite file content
 *   cs:create-file        — create a new empty file (errors if exists)
 *   cs:rename-file        — rename / move a file or folder
 *   cs:delete-file        — move file/folder to trash
 *   cs:list-dir           — list directory entries (shallow)
 *   cs:open-folder-dialog — show native folder picker, returns chosen path
 *   cs:file-exists        — check if a path exists
 *   cs:mkdir              — create directory (recursive)
 *
 *  EDITOR STATE (renderer → main → AI agent can poll via codeSpaceApi.cjs)
 *   cs:report-state       — renderer pushes current editor state snapshot
 *   cs:get-state          — main process / AI agent requests latest state
 *
 *  AI AUTOMATION (main → renderer)
 *   cs:insert-text        — renderer receives text-insert command
 *   cs:replace-range      — renderer receives range-replace command
 *   cs:open-file          — renderer opens a file path in the editor
 *   cs:apply-diff         — renderer opens diff view for a file
 *   cs:decorate-lines     — renderer applies highlight decorations
 *   cs:clear-decorations  — renderer removes specific decorations
 *   cs:open-workspace     — renderer opens a workspace folder
 */

const { dialog, shell } = require('electron');
const fs   = require('fs');
const path = require('path');

// Latest editor state snapshot pushed from the renderer
let _latestEditorState = {
    activeFilePath: null,
    openTabs:       [],
    cursorPosition: { line: 1, column: 1 },
    selection:      null,
    workspacePath:  null,
};

/**
 * registerCodeSpaceIpc(ipcMain)
 *
 * @param {Electron.IpcMain} ipcMain
 */
function registerCodeSpaceIpc(ipcMain) {

    // ── FILE SYSTEM ──────────────────────────────────────────────────────────

    /**
     * cs:read-file
     * @param {{ filePath: string, encoding?: string }} args
     * @returns {string} File content
     */
    ipcMain.handle('cs:read-file', async (_event, { filePath, encoding = 'utf-8' }) => {
        try {
            return { ok: true, content: fs.readFileSync(filePath, encoding) };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    /**
     * cs:write-file
     * @param {{ filePath: string, content: string }} args
     * @returns {{ ok: boolean, error?: string }}
     */
    ipcMain.handle('cs:write-file', async (_event, { filePath, content }) => {
        try {
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            fs.writeFileSync(filePath, content, 'utf-8');
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    /**
     * cs:create-file
     * @param {{ filePath: string }} args
     * @returns {{ ok: boolean, error?: string }}
     */
    ipcMain.handle('cs:create-file', async (_event, { filePath }) => {
        try {
            if (fs.existsSync(filePath)) return { ok: false, error: 'File already exists.' };
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
            fs.writeFileSync(filePath, '', 'utf-8');
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    /**
     * cs:rename-file
     * @param {{ oldPath: string, newPath: string }} args
     * @returns {{ ok: boolean, error?: string }}
     */
    ipcMain.handle('cs:rename-file', async (_event, { oldPath, newPath }) => {
        try {
            fs.renameSync(oldPath, newPath);
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    /**
     * cs:delete-file
     * Moves the file/folder to the system trash (recoverable).
     * @param {{ filePath: string }} args
     * @returns {{ ok: boolean, error?: string }}
     */
    ipcMain.handle('cs:delete-file', async (_event, { filePath }) => {
        try {
            await shell.trashItem(filePath);
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    /**
     * cs:list-dir
     * @param {{ dirPath: string }} args
     * @returns {{ ok: boolean, entries?: Array<{ name, isDir, size? }>, error?: string }}
     */
    ipcMain.handle('cs:list-dir', async (_event, { dirPath }) => {
        try {
            const raw = fs.readdirSync(dirPath, { withFileTypes: true });
            const entries = raw.map(dirent => {
                const fullPath = path.join(dirPath, dirent.name);
                let size = undefined;
                if (dirent.isFile()) {
                    try { size = fs.statSync(fullPath).size; } catch {}
                }
                return {
                    name:   dirent.name,
                    isDir:  dirent.isDirectory(),
                    isFile: dirent.isFile(),
                    path:   fullPath,
                    size,
                };
            });
            // Sort: dirs first, then files, both alphabetically
            entries.sort((a, b) => {
                if (a.isDir && !b.isDir) return -1;
                if (!a.isDir && b.isDir) return 1;
                return a.name.localeCompare(b.name);
            });
            return { ok: true, entries };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    /**
     * cs:open-folder-dialog
     * Shows a native folder-picker dialog.
     * @returns {{ ok: boolean, folderPath?: string, canceled?: boolean }}
     */
    ipcMain.handle('cs:open-folder-dialog', async (_event) => {
        const result = await dialog.showOpenDialog({
            properties: ['openDirectory'],
            title: 'Open Workspace Folder',
        });
        if (result.canceled || result.filePaths.length === 0) {
            return { ok: true, canceled: true };
        }
        return { ok: true, canceled: false, folderPath: result.filePaths[0] };
    });

    /**
     * cs:file-exists
     * @param {{ filePath: string }} args
     * @returns {{ exists: boolean }}
     */
    ipcMain.handle('cs:file-exists', async (_event, { filePath }) => {
        return { exists: fs.existsSync(filePath) };
    });

    /**
     * cs:mkdir
     * @param {{ dirPath: string }} args
     * @returns {{ ok: boolean, error?: string }}
     */
    ipcMain.handle('cs:mkdir', async (_event, { dirPath }) => {
        try {
            fs.mkdirSync(dirPath, { recursive: true });
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    // ── EDITOR STATE ─────────────────────────────────────────────────────────

    /**
     * cs:report-state
     * Renderer pushes its current state snapshot to main process.
     * AI agents call codeSpaceApi.getState() to read it synchronously.
     *
     * @param {object} state - { activeFilePath, openTabs, cursorPosition, selection, workspacePath }
     */
    ipcMain.handle('cs:report-state', async (_event, state) => {
        _latestEditorState = { ..._latestEditorState, ...state };
        return { ok: true };
    });

    /**
     * cs:get-state
     * Returns the latest editor state snapshot.
     * @returns {object} _latestEditorState
     */
    ipcMain.handle('cs:get-state', async (_event) => {
        return { ok: true, state: _latestEditorState };
    });

    console.log('[CodeSpace] IPC handlers registered.');
}

/**
 * getLatestEditorState()
 *
 * Direct in-process accessor for the latest editor state.
 * Used by codeSpaceApi.cjs to avoid round-trip IPC overhead.
 *
 * @returns {object}
 */
function getLatestEditorState() {
    return _latestEditorState;
}

module.exports = { registerCodeSpaceIpc, getLatestEditorState };
