/**
 * app.js — Code Space Renderer Bootstrap
 *
 * Wires together:
 *  - Monaco Editor (AMD loaded from node_modules)
 *  - EditorManager, TabManager, FileTree, FindReplace
 *  - IPC bridges (via window.codeSpaceAPI from preload.cjs)
 *  - Auto-save, Save, Save As
 *  - Status bar
 *  - Keyboard shortcuts
 *  - AI automation IPC listeners
 *
 * Execution order:
 *  1. Wait for Monaco AMD loader to be ready
 *  2. require(['vs/editor/editor.main'], initMonaco)
 *  3. initApp() — bind UI, IPC listeners, open initial workspace
 */

(function () {
    'use strict';

    const api = window.codeSpaceAPI;

    // ── DOM references ───────────────────────────────────────────────────────
    const $  = id => document.getElementById(id);

    const loadingOverlay    = $('loading-overlay');
    const tabBarEl          = $('tab-bar');
    const editorContainerEl = $('monaco-editor-root');
    const diffContainerEl   = $('monaco-diff-root');
    const noTabsEl          = $('no-tabs-placeholder');
    const diffBanner        = $('diff-banner');
    const diffFileLabel     = $('diff-file-label');
    const fileTreeEl        = $('file-tree');
    const workspaceLabel    = $('sidebar-workspace-name');
    const sidebar           = $('sidebar');
    const statusCursor      = $('status-cursor');
    const statusLanguage    = $('status-language');
    const statusErrors      = $('status-errors');
    const toastContainer    = $('toast-container');

    // ── App state ────────────────────────────────────────────────────────────
    let _autoSaveEnabled = false;
    let _autoSaveTimer   = null;
    let _isDiffMode      = false;
    let _diffFilePath    = null;
    let _diffOrigContent = null;
    let _pendingDecorations = [];  // queued decorations for files not yet open

    // ── Toast ────────────────────────────────────────────────────────────────

    /**
     * showToast(message, type?)
     * @param {string} message
     * @param {'info'|'success'|'error'|'warning'} [type='info']
     */
    function showToast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        toastContainer.appendChild(toast);
        setTimeout(() => toast.remove(), 3000);
    }
    // Make globally accessible (fileTree.js uses it)
    window.showToast = showToast;

    // ── Save helpers ─────────────────────────────────────────────────────────

    async function saveFile(filePath) {
        if (!filePath) {
            await saveFileAs();
            return;
        }
        const content = EditorManager.getModelContent(filePath);
        if (content === null) return;
        const result = await api.writeFile(filePath, content);
        if (result.ok) {
            TabManager.markSaved(filePath, content);
            updateStatusBar();
            showToast('Saved', 'success');
        } else {
            showToast('Save failed: ' + result.error, 'error');
        }
    }

    async function saveFileAs() {
        // Use electron's save dialog via IPC
        // We'll ask for a path from a new file prompt (simplified)
        // In a full implementation, add a cs:save-dialog IPC channel
        const activeFile = TabManager.getActiveFilePath();
        if (!activeFile) return;
        showToast('Save As: use Ctrl+S after renaming the file in the sidebar.', 'info');
    }

    // ── Auto-save ────────────────────────────────────────────────────────────

    function scheduleAutoSave(filePath) {
        if (!_autoSaveEnabled || !filePath) return;
        clearTimeout(_autoSaveTimer);
        _autoSaveTimer = setTimeout(() => saveFile(filePath), 1000);
    }

    function toggleAutoSave() {
        _autoSaveEnabled = !_autoSaveEnabled;
        const btn = $('autosave-toggle');
        btn.textContent = `Auto-Save: ${_autoSaveEnabled ? 'On' : 'Off'}`;
        btn.classList.toggle('active', _autoSaveEnabled);
        showToast(`Auto-Save ${_autoSaveEnabled ? 'enabled' : 'disabled'}`, 'info');
    }

    // ── Status bar updates ───────────────────────────────────────────────────

    function updateStatusBar() {
        const active  = TabManager.getActiveFilePath();
        const pos     = EditorManager.getCursorPosition();
        const sel     = EditorManager.getSelection();
        const langId  = active ? EditorManager.getLanguageId(active) : 'plaintext';

        if (statusCursor) {
            statusCursor.textContent = `Ln ${pos.line}, Col ${pos.column}`;
        }
        if (statusLanguage) {
            statusLanguage.textContent = langId.charAt(0).toUpperCase() + langId.slice(1);
        }
        if (sel && statusCursor) {
            const chars = sel.text.length;
            const lines = sel.endLine - sel.startLine + 1;
            statusCursor.textContent += ` (${chars} selected${lines > 1 ? ', ' + lines + ' lines' : ''})`;
        }

        // Push state snapshot to main process
        _pushStateToMain();
    }

    function _pushStateToMain() {
        const state = {
            activeFilePath: TabManager.getActiveFilePath(),
            openTabs:       TabManager.getOpenTabs(),
            cursorPosition: EditorManager.getCursorPosition(),
            selection:      EditorManager.getSelection(),
            workspacePath:  FileTree.getWorkspacePath(),
        };
        api.reportState(state);
    }

    // ── Tab switch handler ───────────────────────────────────────────────────

    async function onTabSwitch(filePath, _savedContent) {
        if (!filePath) {
            // No tabs open
            editorContainerEl.style.display = 'none';
            noTabsEl.style.display          = 'flex';
            updateStatusBar();
            return;
        }

        noTabsEl.style.display          = 'none';
        editorContainerEl.style.display = 'block';

        // Read from disk or use existing model
        const existingContent = EditorManager.getModelContent(filePath);
        let content = existingContent;

        if (content === null) {
            const result = await api.readFile(filePath);
            if (!result.ok) {
                showToast('Failed to read file: ' + result.error, 'error');
                return;
            }
            content = result.content;
        }

        EditorManager.openModel(filePath, content);

        // Apply any pending decorations for this file
        _applyPendingDecorations(filePath);

        updateStatusBar();
        EditorManager.focus();
    }

    // ── Open file in editor ──────────────────────────────────────────────────

    async function openFileInEditor(filePath) {
        if (TabManager.hasTab(filePath)) {
            TabManager.switchToTab(filePath);
            return;
        }
        const result = await api.readFile(filePath);
        if (!result.ok) {
            showToast('Cannot open file: ' + result.error, 'error');
            return;
        }
        TabManager.openTab(filePath, result.content);
        // onTabSwitch is called by TabManager's callback
    }

    // ── Diff view ────────────────────────────────────────────────────────────

    /**
     * openDiffView(filePath, diffText)
     * Applies a unified diff to the file and opens the diff editor.
     * @param {string} filePath
     * @param {string} diffText  — unified diff/patch string
     */
    async function openDiffView(filePath, diffText) {
        // Read original content
        let original;
        const existing = EditorManager.getModelContent(filePath);
        if (existing !== null) {
            original = existing;
        } else {
            const result = await api.readFile(filePath);
            if (!result.ok) {
                showToast('Diff: cannot read original file: ' + result.error, 'error');
                return;
            }
            original = result.content;
        }

        // Apply patch to get modified content
        const modified = _applyUnifiedDiff(original, diffText);

        // Switch to diff UI
        _isDiffMode    = true;
        _diffFilePath  = filePath;
        _diffOrigContent = original;

        editorContainerEl.style.display = 'none';
        diffContainerEl.style.display   = 'block';
        diffContainerEl.style.position  = 'absolute';
        diffContainerEl.style.inset     = '0';
        diffBanner.classList.add('visible');
        if (diffFileLabel) diffFileLabel.textContent = filePath;

        EditorManager.openDiffEditor(diffContainerEl, original, modified, filePath);
    }

    function closeDiffView(accept) {
        if (!_isDiffMode) return;

        if (accept) {
            const modified = EditorManager.getModifiedContent();
            if (modified !== null && _diffFilePath) {
                EditorManager.setModelContent(modified, _diffFilePath);
                TabManager.refreshDirtyIndicators();
            }
        }

        EditorManager.closeDiffEditor();

        diffContainerEl.style.display   = 'none';
        editorContainerEl.style.display = 'block';
        diffBanner.classList.remove('visible');
        _isDiffMode     = false;
        _diffFilePath   = null;
        _diffOrigContent = null;

        EditorManager.layout();
        EditorManager.focus();
    }

    /**
     * _applyUnifiedDiff(original, diffText)
     * Minimal unified diff applicator.
     * For a production implementation, use a library like `diff` or `patch`.
     *
     * This simple version handles single-file unified diffs (lines starting with
     * +/-/@@). It does NOT handle binary files or complex edge cases.
     *
     * @param {string} original
     * @param {string} diffText
     * @returns {string} patched content
     */
    function _applyUnifiedDiff(original, diffText) {
        try {
            const origLines  = original.split('\n');
            const diffLines  = diffText.split('\n');
            const result     = [];
            let   origIdx    = 0;  // 0-indexed into origLines

            for (let i = 0; i < diffLines.length; i++) {
                const line = diffLines[i];

                if (line.startsWith('@@')) {
                    // Parse @@ -start,count +start,count @@
                    const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
                    if (!m) continue;
                    const origStart = parseInt(m[1], 10) - 1;  // convert to 0-indexed
                    // Copy unchanged lines up to this hunk
                    while (origIdx < origStart) {
                        result.push(origLines[origIdx++]);
                    }
                } else if (line.startsWith('-')) {
                    // Remove this line from original
                    origIdx++;
                } else if (line.startsWith('+')) {
                    // Add this line from diff
                    result.push(line.slice(1));
                } else if (line.startsWith(' ')) {
                    // Context line — copy from original
                    result.push(origLines[origIdx++]);
                }
                // Ignore header lines (--- +++ diff --git etc.)
            }
            // Copy remaining lines
            while (origIdx < origLines.length) {
                result.push(origLines[origIdx++]);
            }
            return result.join('\n');
        } catch (err) {
            console.error('[CodeSpace] Diff apply failed:', err);
            return original;  // fallback: show original unchanged
        }
    }

    // ── Decorations ──────────────────────────────────────────────────────────

    function _applyPendingDecorations(filePath) {
        const pending = _pendingDecorations.filter(d => d.filePath === filePath);
        pending.forEach(d => {
            EditorManager.applyDecorations(d.filePath, d.ranges, d.className, d.decorationId);
        });
        _pendingDecorations = _pendingDecorations.filter(d => d.filePath !== filePath);
    }

    // ── AI IPC listeners (main → renderer) ──────────────────────────────────

    function setupAiListeners() {
        // Open a file
        api.onOpenFile(async ({ filePath }) => {
            await openFileInEditor(filePath);
        });

        // Open workspace folder
        api.onOpenWorkspace(async (workspacePath) => {
            await FileTree.setWorkspace(workspacePath);
        });

        // Insert text at cursor
        api.onInsertText(({ text }) => {
            EditorManager.insertTextAtCursor(text);
            scheduleAutoSave(TabManager.getActiveFilePath());
        });

        // Replace range
        api.onReplaceRange(({ range, text }) => {
            EditorManager.replaceRange(range, text);
            scheduleAutoSave(TabManager.getActiveFilePath());
        });

        // Apply diff / open diff view
        api.onApplyDiff(async ({ filePath, diffText }) => {
            await openDiffView(filePath, diffText);
        });

        // Decorate lines
        api.onDecorateLines(({ filePath, ranges, className, decorationId }) => {
            const active = TabManager.getActiveFilePath();
            if (active === filePath) {
                EditorManager.applyDecorations(filePath, ranges, className, decorationId);
            } else {
                // Queue for when the file is opened
                _pendingDecorations.push({ filePath, ranges, className, decorationId });
            }
        });

        // Clear decorations
        api.onClearDecorations(({ decorationId }) => {
            EditorManager.clearDecorations(decorationId);
        });

        // File changed on disk (AI agent wrote it directly)
        api.onFileChangedOnDisk(({ filePath, content }) => {
            const existing = EditorManager.getModelContent(filePath);
            if (existing !== null) {
                // File is open — sync the model
                EditorManager.setModelContent(content, filePath);
                showToast(`File updated by AI: ${filePath.split(/[/\\]/).pop()}`, 'info');
            }
            // Refresh file tree in case new files appeared
            FileTree.refresh();
        });

        // Generic FS change (create/rename/delete) — refresh tree
        api.onFsChanged(async () => {
            await FileTree.refresh();
        });
    }

    // ── Keyboard shortcuts (top-level) ───────────────────────────────────────

    function setupKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            const ctrl = e.ctrlKey || e.metaKey;

            // Ctrl+S — Save
            if (ctrl && e.key === 's' && !e.shiftKey) {
                e.preventDefault();
                saveFile(TabManager.getActiveFilePath());
            }
            // Ctrl+K Ctrl+O — Open Folder
            if (ctrl && e.key === 'k') {
                // wait for second key
                const handler = (e2) => {
                    if (e2.key === 'o' || e2.key === 'O') {
                        e2.preventDefault();
                        handleOpenFolder();
                    }
                    document.removeEventListener('keydown', handler);
                };
                document.addEventListener('keydown', handler, { once: true });
            }
            // Ctrl+B — Toggle sidebar
            if (ctrl && e.key === 'b') {
                e.preventDefault();
                toggleSidebar();
            }
            // Escape — close context menu
            if (e.key === 'Escape') {
                const ctx = document.getElementById('context-menu');
                if (ctx) { ctx.className = ''; ctx.innerHTML = ''; }
            }
        });

        // Ctrl+S dispatched from Monaco command
        window.addEventListener('cs:save-request', () => {
            saveFile(TabManager.getActiveFilePath());
        });

        // Toggle sidebar from Monaco command
        window.addEventListener('cs:toggle-sidebar', toggleSidebar);
    }

    // ── Sidebar resize ───────────────────────────────────────────────────────

    function setupSidebarResize() {
        const resizeHandle = $('sidebar-resize');
        if (!resizeHandle) return;
        let dragging = false;
        let startX   = 0;
        let startW   = 0;

        resizeHandle.addEventListener('mousedown', (e) => {
            dragging = true;
            startX   = e.clientX;
            startW   = sidebar.offsetWidth;
            resizeHandle.classList.add('dragging');
            document.body.style.cursor = 'col-resize';
        });

        document.addEventListener('mousemove', (e) => {
            if (!dragging) return;
            const newWidth = Math.max(120, Math.min(600, startW + (e.clientX - startX)));
            sidebar.style.width = newWidth + 'px';
            EditorManager.layout();
        });

        document.addEventListener('mouseup', () => {
            if (dragging) {
                dragging = false;
                resizeHandle.classList.remove('dragging');
                document.body.style.cursor = '';
                EditorManager.layout();
            }
        });
    }

    function toggleSidebar() {
        sidebar.classList.toggle('collapsed');
        setTimeout(() => EditorManager.layout(), 50);
    }

    // ── Open folder ──────────────────────────────────────────────────────────

    async function handleOpenFolder() {
        const result = await api.openFolderDialog();
        if (result.ok && !result.canceled && result.folderPath) {
            await FileTree.setWorkspace(result.folderPath);
        }
    }

    // ── Window resize ────────────────────────────────────────────────────────

    function setupResizeObserver() {
        const observer = new ResizeObserver(() => EditorManager.layout());
        observer.observe(document.getElementById('editor-container'));
    }

    // ── UI button bindings ───────────────────────────────────────────────────

    function setupButtonBindings() {
        $('btn-open-folder').addEventListener('click', handleOpenFolder);

        $('btn-save').addEventListener('click', () => {
            saveFile(TabManager.getActiveFilePath());
        });

        $('btn-save-as').addEventListener('click', saveFileAs);

        $('autosave-toggle').addEventListener('click', toggleAutoSave);

        $('btn-toggle-sidebar').addEventListener('click', toggleSidebar);

        $('btn-new-file').addEventListener('click', async () => {
            const ws = FileTree.getWorkspacePath();
            if (!ws) { showToast('Open a folder first.', 'warning'); return; }
            const name = prompt('New file name:');
            if (!name?.trim()) return;
            const path = api.joinPath(ws, name.trim());
            const result = await api.createFile(path);
            if (result.ok) {
                await FileTree.refresh();
                await openFileInEditor(path);
            } else {
                showToast('Error: ' + result.error, 'error');
            }
        });

        $('btn-new-folder').addEventListener('click', async () => {
            const ws = FileTree.getWorkspacePath();
            if (!ws) { showToast('Open a folder first.', 'warning'); return; }
            const name = prompt('New folder name:');
            if (!name?.trim()) return;
            const path = api.joinPath(ws, name.trim());
            const result = await api.mkdir(path);
            if (result.ok) {
                await FileTree.refresh();
                showToast('Folder created', 'success');
            } else {
                showToast('Error: ' + result.error, 'error');
            }
        });

        $('btn-refresh-tree').addEventListener('click', () => FileTree.refresh());

        // Diff banner buttons
        $('btn-diff-accept').addEventListener('click', () => closeDiffView(true));
        $('btn-diff-reject').addEventListener('click', () => closeDiffView(false));
        $('btn-diff-close').addEventListener('click',  () => closeDiffView(false));
    }

    // ── Monaco init ──────────────────────────────────────────────────────────

    function waitForMonacoLoader(retries = 50) {
        return new Promise((resolve, reject) => {
            const check = () => {
                if (window.__monacoLoaderReady && typeof require !== 'undefined') {
                    resolve();
                } else if (retries-- > 0) {
                    setTimeout(check, 100);
                } else {
                    reject(new Error('Monaco loader did not load in time.'));
                }
            };
            check();
        });
    }

    async function initMonaco() {
        await waitForMonacoLoader();

        // Configure AMD require paths for Monaco
        require.config({
            paths: { 'vs': window.__MONACO_VS_PATH__ },
        });

        return new Promise((resolve, reject) => {
            require(['vs/editor/editor.main'], (monaco) => {
                if (!monaco) return reject(new Error('Monaco failed to load.'));
                resolve(monaco);
            });
        });
    }

    // ── App bootstrap ────────────────────────────────────────────────────────

    async function initApp() {
        try {
            // 1. Load Monaco
            const monaco = await initMonaco();

            // 2. Init EditorManager with the monaco instance
            EditorManager.init(
                monaco,
                editorContainerEl,
                // onContentChange
                (content) => {
                    const active = TabManager.getActiveFilePath();
                    TabManager.refreshDirtyIndicators();
                    scheduleAutoSave(active);
                    updateStatusBar();
                },
                // onCursorChange
                (pos) => {
                    if (statusCursor) statusCursor.textContent = `Ln ${pos.line}, Col ${pos.column}`;
                    _pushStateToMain();
                }
            );

            // 3. Init TabManager
            TabManager.init(tabBarEl, {
                onTabSwitch:   onTabSwitch,
                onTabClose:    (filePath) => {
                    EditorManager.disposeModel(filePath);
                    if (TabManager.getTabCount() === 0) {
                        noTabsEl.style.display          = 'flex';
                        editorContainerEl.style.display = 'none';
                    }
                },
                onDirtyChange: () => updateStatusBar(),
            });

            // 4. Init FileTree
            FileTree.init(fileTreeEl, workspaceLabel, {
                onOpenFile: openFileInEditor,
            });

            // 5. Bind Find/Replace keys
            FindReplace.bindKeys();

            // 6. Wire up UI
            setupButtonBindings();
            setupKeyboardShortcuts();
            setupSidebarResize();
            setupResizeObserver();

            // 7. Wire up AI IPC listeners
            setupAiListeners();

            // 8. Show initial state
            noTabsEl.style.display          = 'flex';
            editorContainerEl.style.display = 'none';
            diffContainerEl.style.display   = 'none';

            // 9. Check for initial workspace path (passed via additionalArguments)
            const initialWorkspace = api.getInitialWorkspace();
            if (initialWorkspace) {
                await FileTree.setWorkspace(initialWorkspace);
            }

            // 10. Hide loading overlay
            loadingOverlay.classList.add('hidden');
            setTimeout(() => {
                if (loadingOverlay.parentNode) loadingOverlay.remove();
            }, 400);

            console.log('[CodeSpace] App initialized successfully.');

        } catch (err) {
            console.error('[CodeSpace] Initialization failed:', err);
            if (loadingOverlay) {
                loadingOverlay.innerHTML = `
                    <div style="color:#f48771;font-size:14px;text-align:center;padding:20px;">
                        <div style="font-size:32px;margin-bottom:12px;">⚠️</div>
                        <div>Code Space failed to load</div>
                        <div style="color:#9d9d9d;font-size:12px;margin-top:8px;">${err.message}</div>
                    </div>
                `;
            }
        }
    }

    // ── Entry point ──────────────────────────────────────────────────────────

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initApp);
    } else {
        initApp();
    }

})();
