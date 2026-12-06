'use strict';

/**
 * codeSpaceWindow.cjs
 *
 * Creates and manages the Code Space BrowserWindow.
 * This is the ONLY entry point to open the Code Space editor.
 *
 * Usage (from main process or any main-process module):
 *
 *   const { createCodeSpaceWindow } = require('./codeSpace/codeSpaceWindow.cjs');
 *   const win = createCodeSpaceWindow();         // opens or focuses existing
 *   const win = createCodeSpaceWindow('/path');  // opens workspace folder directly
 *
 * Security:
 *   - contextIsolation: true
 *   - nodeIntegration: false (renderer)
 *   - Dedicated preload using contextBridge
 *   - webSecurity: true (default)
 */

const { BrowserWindow, app } = require('electron');
const path = require('path');

// Singleton reference — only one Code Space window at a time.
let _codeSpaceWindow = null;

/**
 * createCodeSpaceWindow(workspacePath?)
 *
 * Opens the Code Space editor in its own BrowserWindow.
 * If a window is already open, it is focused and returned immediately.
 *
 * @param {string|null} [workspacePath=null]
 *   Optional absolute path to a folder to open as the initial workspace.
 *   If omitted the user can open a folder from within the editor.
 *
 * @returns {BrowserWindow} The Code Space window instance.
 */
function createCodeSpaceWindow(workspacePath = null) {
    // If already open, focus and return
    if (_codeSpaceWindow && !_codeSpaceWindow.isDestroyed()) {
        if (_codeSpaceWindow.isMinimized()) _codeSpaceWindow.restore();
        _codeSpaceWindow.focus();

        // If a new workspace path was supplied, tell the renderer to open it
        if (workspacePath) {
            _codeSpaceWindow.webContents.send('cs:open-workspace', workspacePath);
        }
        return _codeSpaceWindow;
    }

    const preloadPath = path.join(__dirname, 'preload.cjs');
    const htmlPath    = path.join(__dirname, 'codespace.html');

    _codeSpaceWindow = new BrowserWindow({
        width:  1400,
        height: 900,
        minWidth:  800,
        minHeight: 500,
        title: 'Code Space — Orbit',
        backgroundColor: '#1e1e1e',  // VS Code dark background — prevents white flash
        show: false,                  // show after ready-to-show for smooth open
        frame: true,
        webPreferences: {
            preload:          preloadPath,
            contextIsolation: true,
            nodeIntegration:  false,
            sandbox:          false,  // must be false so preload can use require()
            webSecurity:      true,
            // Allow loading monaco from node_modules via file:// in the preload
            additionalArguments: workspacePath
                ? [`--cs-workspace=${workspacePath}`]
                : [],
        },
    });

    // Load the standalone HTML — no Vite / dev server dependency
    _codeSpaceWindow.loadFile(htmlPath);

    // Show gracefully once content is painted
    _codeSpaceWindow.once('ready-to-show', () => {
        _codeSpaceWindow.show();
        // In dev mode, open DevTools (comment out for production)
        if (process.env.NODE_ENV === 'development') {
            // _codeSpaceWindow.webContents.openDevTools();
        }
    });

    // Clean up singleton reference on close
    _codeSpaceWindow.on('closed', () => {
        _codeSpaceWindow = null;
    });

    return _codeSpaceWindow;
}

/**
 * getCodeSpaceWindow()
 *
 * Returns the current Code Space BrowserWindow, or null if it is not open.
 * Useful for the AI API layer to target the correct webContents.
 *
 * @returns {BrowserWindow|null}
 */
function getCodeSpaceWindow() {
    if (_codeSpaceWindow && !_codeSpaceWindow.isDestroyed()) {
        return _codeSpaceWindow;
    }
    return null;
}

/**
 * isCodeSpaceOpen()
 *
 * @returns {boolean} true if the Code Space window is currently open.
 */
function isCodeSpaceOpen() {
    return _codeSpaceWindow !== null && !_codeSpaceWindow.isDestroyed();
}

module.exports = { createCodeSpaceWindow, getCodeSpaceWindow, isCodeSpaceOpen };
