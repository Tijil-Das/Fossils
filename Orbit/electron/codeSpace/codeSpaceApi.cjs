'use strict';

/**
 * codeSpaceApi.cjs
 *
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║             CODE SPACE  —  AI AUTOMATION API LAYER              ║
 * ╚══════════════════════════════════════════════════════════════════╝
 *
 * This is the primary integration surface for AI agents and automation
 * pipelines to interact with the Code Space editor window.
 *
 * All functions in this module run in the MAIN PROCESS.
 * They communicate to the renderer via webContents.send() (for commands)
 * and via ipcMain-cached state (for reads).
 *
 * Usage example (from an AI agent module or main.cjs):
 *
 *   const api = require('./codeSpace/codeSpaceApi.cjs');
 *
 *   // Open a folder, read a file, modify it, and highlight changed lines
 *   await api.openWorkspace('/path/to/project');
 *   const content = await api.getFileContent('/path/to/project/index.js');
 *   await api.insertTextAtCursor('// AI-generated comment\n');
 *   await api.decorateLines('/path/to/project/index.js', [{ start: 1, end: 3 }], 'ai-suggestion');
 *
 * IMPORTANT: Most write/command operations require the Code Space window to
 * be open. If it is not, the functions return { ok: false, error: 'Window not open' }.
 * Use openWindow() to ensure it is open before issuing commands.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FUNCTION INDEX
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  WINDOW MANAGEMENT
 *    openWindow(workspacePath?)    — open or focus the Code Space window
 *    closeWindow()                 — close the window
 *    isOpen()                      — check if window is open
 *
 *  EDITOR STATE (read)
 *    getState()                    — full state snapshot
 *    getActiveFilePath()           — path of the currently focused file
 *    getOpenTabs()                 — array of open tab file paths
 *    getCursorPosition()           — { line, column }
 *    getSelection()                — { text, startLine, startCol, endLine, endCol }
 *
 *  FILE CONTENT (read/write via fs — direct, no round-trip)
 *    getFileContent(filePath)      — read file content as string
 *    writeFileContent(filePath, content) — overwrite file on disk
 *
 *  EDITOR COMMANDS (send to renderer)
 *    openFile(filePath)            — open file in editor tab
 *    openWorkspace(dirPath)        — open folder as workspace in sidebar
 *    insertTextAtCursor(text)      — insert text at current cursor position
 *    replaceRange(range, text)     — replace text in { startLine, startCol, endLine, endCol }
 *    applyDiff(filePath, diffText) — open diff editor view for file + patch
 *
 *  FILE SYSTEM (create/rename/delete via IPC)
 *    createFile(filePath)          — create a new empty file
 *    renameFile(oldPath, newPath)  — rename / move file or folder
 *    deleteFile(filePath)          — move to trash
 *    createFolder(dirPath)         — create a directory (recursive)
 *
 *  DECORATIONS (highlight lines in editor)
 *    decorateLines(filePath, ranges, className) — add decorations
 *    clearDecorations(decorationId)             — remove decorations by ID
 *    clearAllDecorations()                      — remove all decorations
 * ─────────────────────────────────────────────────────────────────────────────
 */

const fs   = require('fs');
const path = require('path');

// Lazy-required to avoid circular dependency at module load time
let _windowModule = null;
let _ipcModule    = null;

function getWindowModule() {
    if (!_windowModule) _windowModule = require('./codeSpaceWindow.cjs');
    return _windowModule;
}
function getIpcModule() {
    if (!_ipcModule) _ipcModule = require('./codeSpaceIpc.cjs');
    return _ipcModule;
}

/**
 * _getWindow()
 * Internal helper — returns the Code Space BrowserWindow or null.
 * @returns {Electron.BrowserWindow|null}
 */
function _getWindow() {
    return getWindowModule().getCodeSpaceWindow();
}

/**
 * _send(channel, payload)
 * Internal helper — send a message to the renderer.
 * @param {string} channel
 * @param {*} payload
 * @returns {{ ok: boolean, error?: string }}
 */
function _send(channel, payload) {
    const win = _getWindow();
    if (!win) return { ok: false, error: 'Code Space window is not open.' };
    win.webContents.send(channel, payload);
    return { ok: true };
}

// ══════════════════════════════════════════════════════════════════════════════
// WINDOW MANAGEMENT
// ══════════════════════════════════════════════════════════════════════════════

/**
 * openWindow(workspacePath?)
 *
 * Opens the Code Space window, or focuses it if already open.
 * Optionally opens a workspace folder on launch.
 *
 * @param {string|null} [workspacePath=null]
 * @returns {Electron.BrowserWindow}
 */
function openWindow(workspacePath = null) {
    return getWindowModule().createCodeSpaceWindow(workspacePath);
}

/**
 * closeWindow()
 *
 * Closes the Code Space window if it is open.
 * @returns {void}
 */
function closeWindow() {
    const win = _getWindow();
    if (win) win.close();
}

/**
 * isOpen()
 *
 * @returns {boolean} true if the Code Space window is currently open.
 */
function isOpen() {
    return getWindowModule().isCodeSpaceOpen();
}

// ══════════════════════════════════════════════════════════════════════════════
// EDITOR STATE (read from cached IPC snapshot)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * getState()
 *
 * Returns the latest editor state snapshot pushed by the renderer.
 * The renderer pushes state automatically on every significant change
 * (file switch, cursor move, tab open/close).
 *
 * @returns {{ activeFilePath, openTabs, cursorPosition, selection, workspacePath }}
 */
function getState() {
    return getIpcModule().getLatestEditorState();
}

/**
 * getActiveFilePath()
 *
 * @returns {string|null} Absolute path of the currently focused file, or null.
 */
function getActiveFilePath() {
    return getState().activeFilePath;
}

/**
 * getOpenTabs()
 *
 * @returns {string[]} Array of absolute file paths for all open tabs.
 */
function getOpenTabs() {
    return getState().openTabs;
}

/**
 * getCursorPosition()
 *
 * @returns {{ line: number, column: number }}
 */
function getCursorPosition() {
    return getState().cursorPosition;
}

/**
 * getSelection()
 *
 * @returns {{ text: string, startLine: number, startCol: number, endLine: number, endCol: number }|null}
 */
function getSelection() {
    return getState().selection;
}

// ══════════════════════════════════════════════════════════════════════════════
// FILE CONTENT (direct fs access — no round-trip)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * getFileContent(filePath)
 *
 * Reads a file from disk directly (main process fs access).
 * Does NOT require the Code Space window to be open.
 *
 * @param {string} filePath - Absolute path to the file.
 * @returns {{ ok: boolean, content?: string, error?: string }}
 */
function getFileContent(filePath) {
    try {
        const content = fs.readFileSync(filePath, 'utf-8');
        return { ok: true, content };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

/**
 * writeFileContent(filePath, content)
 *
 * Overwrites a file on disk directly. After writing, notifies the renderer
 * to reload the file model if it is currently open in a tab.
 *
 * @param {string} filePath - Absolute path.
 * @param {string} content  - New file content.
 * @returns {{ ok: boolean, error?: string }}
 */
function writeFileContent(filePath, content) {
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, content, 'utf-8');
        // Notify renderer to refresh if this file is open
        _send('cs:file-changed-on-disk', { filePath, content });
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// EDITOR COMMANDS (renderer-side actions via IPC)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * openFile(filePath)
 *
 * Opens a file in the Code Space editor (creates a new tab or switches to it
 * if already open). The Code Space window must be open.
 *
 * @param {string} filePath - Absolute path.
 * @returns {{ ok: boolean, error?: string }}
 */
function openFile(filePath) {
    return _send('cs:open-file', { filePath });
}

/**
 * openWorkspace(dirPath)
 *
 * Sets the workspace root in the file tree sidebar.
 *
 * @param {string} dirPath - Absolute path to a folder.
 * @returns {{ ok: boolean, error?: string }}
 */
function openWorkspace(dirPath) {
    return _send('cs:open-workspace', dirPath);
}

/**
 * insertTextAtCursor(text)
 *
 * Inserts text at the current cursor position in the active editor.
 * Equivalent to the user typing the text at cursor.
 *
 * @param {string} text - Text to insert.
 * @returns {{ ok: boolean, error?: string }}
 */
function insertTextAtCursor(text) {
    return _send('cs:insert-text', { text });
}

/**
 * replaceRange(range, text)
 *
 * Replaces text within a specific line/column range in the active editor.
 *
 * @param {{ startLine: number, startCol: number, endLine: number, endCol: number }} range
 *   1-indexed line and column numbers (Monaco convention).
 * @param {string} text - Replacement text.
 * @returns {{ ok: boolean, error?: string }}
 */
function replaceRange(range, text) {
    return _send('cs:replace-range', { range, text });
}

/**
 * applyDiff(filePath, diffText)
 *
 * Opens Monaco's inline diff editor showing the original file content on the
 * left and the result of applying `diffText` on the right.
 * `diffText` should be a unified diff string (standard patch format).
 *
 * @param {string} filePath - Absolute path to the file being patched.
 * @param {string} diffText - Unified diff / patch string.
 * @returns {{ ok: boolean, error?: string }}
 */
function applyDiff(filePath, diffText) {
    return _send('cs:apply-diff', { filePath, diffText });
}

// ══════════════════════════════════════════════════════════════════════════════
// FILE SYSTEM OPERATIONS (via IPC to main — consistent with renderer API)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * createFile(filePath)
 *
 * Creates a new empty file. Notifies renderer to refresh file tree.
 *
 * @param {string} filePath
 * @returns {{ ok: boolean, error?: string }}
 */
function createFile(filePath) {
    try {
        if (fs.existsSync(filePath)) return { ok: false, error: 'File already exists.' };
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, '', 'utf-8');
        _send('cs:fs-changed', { type: 'create', filePath });
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

/**
 * renameFile(oldPath, newPath)
 *
 * Renames or moves a file or folder. Notifies renderer to update state.
 *
 * @param {string} oldPath
 * @param {string} newPath
 * @returns {{ ok: boolean, error?: string }}
 */
function renameFile(oldPath, newPath) {
    try {
        fs.renameSync(oldPath, newPath);
        _send('cs:fs-changed', { type: 'rename', oldPath, newPath });
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

/**
 * deleteFile(filePath)
 *
 * Moves a file or folder to the system trash (recoverable).
 * Async — resolves after the trash operation completes.
 *
 * @param {string} filePath
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
async function deleteFile(filePath) {
    const { shell } = require('electron');
    try {
        await shell.trashItem(filePath);
        _send('cs:fs-changed', { type: 'delete', filePath });
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

/**
 * createFolder(dirPath)
 *
 * Creates a directory (and all parents) on disk. Notifies renderer.
 *
 * @param {string} dirPath
 * @returns {{ ok: boolean, error?: string }}
 */
function createFolder(dirPath) {
    try {
        fs.mkdirSync(dirPath, { recursive: true });
        _send('cs:fs-changed', { type: 'mkdir', dirPath });
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// DECORATIONS (highlight lines in the editor)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * decorateLines(filePath, ranges, className)
 *
 * Applies highlight decorations to specific line ranges in the editor.
 * If `filePath` is not the currently active file, the decorations are
 * queued and applied when the file is opened.
 *
 * Returns a decoration ID that can be passed to clearDecorations().
 *
 * @param {string} filePath
 *   Absolute path to the file to decorate.
 * @param {Array<{ start: number, end: number }>} ranges
 *   Array of line ranges (1-indexed, inclusive).
 *   Example: [{ start: 10, end: 12 }, { start: 20, end: 20 }]
 * @param {string} [className='ai-highlight']
 *   CSS class to apply to the decorated lines.
 *   Pre-defined classes: 'ai-highlight' (yellow), 'ai-suggestion' (blue),
 *   'ai-error' (red), 'ai-success' (green).
 * @returns {{ ok: boolean, decorationId?: string, error?: string }}
 */
function decorateLines(filePath, ranges, className = 'ai-highlight') {
    const decorationId = `dec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const result = _send('cs:decorate-lines', { filePath, ranges, className, decorationId });
    if (result.ok) return { ok: true, decorationId };
    return result;
}

/**
 * clearDecorations(decorationId)
 *
 * Removes a specific set of decorations by their ID (returned from decorateLines).
 *
 * @param {string} decorationId
 * @returns {{ ok: boolean, error?: string }}
 */
function clearDecorations(decorationId) {
    return _send('cs:clear-decorations', { decorationId });
}

/**
 * clearAllDecorations()
 *
 * Removes ALL decorations from all editor tabs.
 *
 * @returns {{ ok: boolean, error?: string }}
 */
function clearAllDecorations() {
    return _send('cs:clear-decorations', { decorationId: '__ALL__' });
}

// ══════════════════════════════════════════════════════════════════════════════
// EXPORTS
// ══════════════════════════════════════════════════════════════════════════════

module.exports = {
    // Window management
    openWindow,
    closeWindow,
    isOpen,

    // Editor state
    getState,
    getActiveFilePath,
    getOpenTabs,
    getCursorPosition,
    getSelection,

    // File content
    getFileContent,
    writeFileContent,

    // Editor commands
    openFile,
    openWorkspace,
    insertTextAtCursor,
    replaceRange,
    applyDiff,

    // File system
    createFile,
    renameFile,
    deleteFile,
    createFolder,

    // Decorations
    decorateLines,
    clearDecorations,
    clearAllDecorations,
};
