/**
 * fileTree.js
 *
 * File tree sidebar renderer.
 * Renders a recursive, collapsible directory tree using IPC to list directories.
 *
 * Features:
 *  - Click to open files in editor
 *  - Click to expand/collapse directories
 *  - Right-click context menu: new file, new folder, rename, delete
 *  - Inline rename input
 *  - Highlights files that are currently open in tabs (dirty dot)
 *
 * Exposed as window.FileTree for use by app.js.
 */

(function (global) {
    'use strict';

    const api = global.codeSpaceAPI;

    // ── State ────────────────────────────────────────────────────────────────
    let _workspacePath  = null;
    let _treeEl         = null;
    let _workspaceLabel = null;
    let _expandedDirs   = new Set();   // Set of directory paths that are expanded
    let _selectedPath   = null;

    // Callbacks
    let _onOpenFile     = null;   // (filePath) => void

    // ── Init ─────────────────────────────────────────────────────────────────

    /**
     * init(treeEl, workspaceNameEl, { onOpenFile })
     * @param {HTMLElement} treeEl
     * @param {HTMLElement} workspaceNameEl
     * @param {object} callbacks
     */
    function init(treeEl, workspaceNameEl, { onOpenFile } = {}) {
        _treeEl         = treeEl;
        _workspaceLabel = workspaceNameEl;
        _onOpenFile     = onOpenFile || null;
    }

    // ── Workspace management ─────────────────────────────────────────────────

    /**
     * setWorkspace(dirPath)
     * Sets the root workspace folder and re-renders the tree.
     * @param {string} dirPath
     */
    async function setWorkspace(dirPath) {
        _workspacePath = dirPath;
        _expandedDirs.clear();
        _expandedDirs.add(dirPath);  // root is expanded by default
        if (_workspaceLabel) {
            _workspaceLabel.textContent = dirPath.split(/[/\\]/).pop() || dirPath;
            _workspaceLabel.title       = dirPath;
        }
        await refresh();
    }

    /**
     * refresh()
     * Re-renders the entire tree from the current workspace root.
     */
    async function refresh() {
        if (!_treeEl || !_workspacePath) return;
        _treeEl.innerHTML = '';
        await _renderDir(_workspacePath, 0, _treeEl);
    }

    // ── Rendering ────────────────────────────────────────────────────────────

    async function _renderDir(dirPath, depth, parentEl) {
        const result = await api.listDir(dirPath);
        if (!result.ok || !result.entries) return;

        for (const entry of result.entries) {
            const itemEl = _makeTreeItem(entry, depth);
            parentEl.appendChild(itemEl);

            if (entry.isDir && _expandedDirs.has(entry.path)) {
                // Create a container for children
                const childContainer = document.createElement('div');
                childContainer.dataset.parentPath = entry.path;
                parentEl.appendChild(childContainer);
                await _renderDir(entry.path, depth + 1, childContainer);
            }
        }
    }

    function _makeTreeItem(entry, depth) {
        const el = document.createElement('div');
        el.className = 'tree-item ' + (entry.isDir ? 'dir' : 'file');
        el.dataset.path  = entry.path;
        el.dataset.isDir = entry.isDir ? '1' : '0';
        el.style.paddingLeft = (8 + depth * 16) + 'px';

        if (entry.path === _selectedPath) el.classList.add('selected');

        // Toggle arrow (dirs only)
        const toggleEl = document.createElement('span');
        toggleEl.className = 'tree-toggle';
        if (entry.isDir) {
            toggleEl.textContent = _expandedDirs.has(entry.path) ? '▾' : '▸';
        } else {
            toggleEl.textContent = '';
        }

        // Icon
        const iconEl = document.createElement('span');
        iconEl.className = 'tree-icon';
        if (entry.isDir) {
            iconEl.textContent = _expandedDirs.has(entry.path) ? '📂' : '📁';
        } else {
            iconEl.textContent = global.EditorManager
                ? global.EditorManager.getFileIcon(entry.path)
                : '📄';
        }

        // Name
        const nameEl = document.createElement('span');
        nameEl.className = 'tree-name';
        nameEl.textContent = entry.name;

        el.append(toggleEl, iconEl, nameEl);

        // ── Click handlers ───────────────────────────────────────────────────

        el.addEventListener('click', async (e) => {
            e.stopPropagation();
            _selectedPath = entry.path;
            _updateSelectedClass();

            if (entry.isDir) {
                await _toggleDir(entry.path, el);
            } else {
                if (_onOpenFile) _onOpenFile(entry.path);
            }
        });

        // ── Right-click context menu ─────────────────────────────────────────
        el.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            _selectedPath = entry.path;
            _updateSelectedClass();
            _showContextMenu(e.clientX, e.clientY, entry);
        });

        return el;
    }

    async function _toggleDir(dirPath, itemEl) {
        if (_expandedDirs.has(dirPath)) {
            // Collapse — remove child container
            _expandedDirs.delete(dirPath);
            const childContainer = _treeEl.querySelector(`[data-parent-path="${CSS.escape(dirPath)}"]`);
            if (childContainer) childContainer.remove();
            // Update icons
            const toggle = itemEl.querySelector('.tree-toggle');
            const icon   = itemEl.querySelector('.tree-icon');
            if (toggle) toggle.textContent = '▸';
            if (icon)   icon.textContent   = '📁';
        } else {
            // Expand
            _expandedDirs.add(dirPath);
            const toggle = itemEl.querySelector('.tree-toggle');
            const icon   = itemEl.querySelector('.tree-icon');
            if (toggle) toggle.textContent = '▾';
            if (icon)   icon.textContent   = '📂';

            const childContainer = document.createElement('div');
            childContainer.dataset.parentPath = dirPath;
            itemEl.insertAdjacentElement('afterend', childContainer);

            // Determine depth from item padding
            const currentDepth = Math.round((parseInt(itemEl.style.paddingLeft) - 8) / 16);
            await _renderDir(dirPath, currentDepth + 1, childContainer);
        }
    }

    function _updateSelectedClass() {
        _treeEl.querySelectorAll('.tree-item.selected').forEach(el => el.classList.remove('selected'));
        const el = _treeEl.querySelector(`[data-path="${CSS.escape(_selectedPath)}"]`);
        if (el) el.classList.add('selected');
    }

    // ── Context Menu ─────────────────────────────────────────────────────────

    let _ctxMenuEl = null;

    function _showContextMenu(x, y, entry) {
        if (!_ctxMenuEl) _ctxMenuEl = document.getElementById('context-menu');
        if (!_ctxMenuEl) return;

        _ctxMenuEl.innerHTML = '';
        _ctxMenuEl.className = 'visible';

        const items = [];

        if (entry.isDir) {
            items.push({ label: '📄 New File',   action: () => _createNew('file',   entry.path) });
            items.push({ label: '📁 New Folder', action: () => _createNew('folder', entry.path) });
            items.push({ separator: true });
        }

        if (_onOpenFile && !entry.isDir) {
            items.push({ label: '↗ Open', action: () => _onOpenFile(entry.path) });
            items.push({ separator: true });
        }

        items.push({ label: '✏️ Rename', action: () => _startRename(entry) });
        items.push({ label: '🗑️ Delete', action: () => _confirmDelete(entry), danger: true });

        items.forEach(item => {
            if (item.separator) {
                const sep = document.createElement('div');
                sep.className = 'ctx-separator';
                _ctxMenuEl.appendChild(sep);
            } else {
                const el = document.createElement('div');
                el.className = 'ctx-item' + (item.danger ? ' danger' : '');
                el.textContent = item.label;
                el.addEventListener('click', () => {
                    _hideContextMenu();
                    item.action();
                });
                _ctxMenuEl.appendChild(el);
            }
        });

        // Position the menu
        _ctxMenuEl.style.left = x + 'px';
        _ctxMenuEl.style.top  = y + 'px';

        // Close on outside click
        setTimeout(() => {
            document.addEventListener('click', _hideContextMenu, { once: true });
        }, 0);
    }

    function _hideContextMenu() {
        if (_ctxMenuEl) {
            _ctxMenuEl.className = '';
            _ctxMenuEl.innerHTML = '';
        }
    }

    // ── New file / folder ────────────────────────────────────────────────────

    async function _createNew(type, parentDir) {
        const name = prompt(`New ${type} name:`);
        if (!name || !name.trim()) return;
        const newPath = api.joinPath(parentDir, name.trim());
        let result;
        if (type === 'file') {
            result = await api.createFile(newPath);
        } else {
            result = await api.mkdir(newPath);
        }
        if (result.ok) {
            _expandedDirs.add(parentDir);
            await refresh();
            if (type === 'file' && _onOpenFile) _onOpenFile(newPath);
        } else {
            _toast('Error: ' + result.error, 'error');
        }
    }

    // ── Rename ───────────────────────────────────────────────────────────────

    async function _startRename(entry) {
        const itemEl = _treeEl.querySelector(`[data-path="${CSS.escape(entry.path)}"]`);
        if (!itemEl) return;

        const nameEl = itemEl.querySelector('.tree-name');
        const origName = nameEl.textContent;

        const input = document.createElement('input');
        input.className = 'tree-rename-input';
        input.value = origName;
        nameEl.replaceWith(input);
        input.focus();
        input.select();

        const commit = async () => {
            const newName = input.value.trim();
            if (!newName || newName === origName) {
                input.replaceWith(nameEl);
                return;
            }
            const parentDir = api.dirname(entry.path);
            const newPath   = api.joinPath(parentDir, newName);
            const result    = await api.renameFile(entry.path, newPath);
            if (result.ok) {
                await refresh();
            } else {
                _toast('Rename failed: ' + result.error, 'error');
                input.replaceWith(nameEl);
            }
        };

        input.addEventListener('blur',    commit);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter')  commit();
            if (e.key === 'Escape') { input.replaceWith(nameEl); }
        });
    }

    // ── Delete ───────────────────────────────────────────────────────────────

    async function _confirmDelete(entry) {
        const confirmed = confirm(
            `Move "${entry.name}" to Trash?\n\nThis action can be undone from your system's Trash.`
        );
        if (!confirmed) return;
        const result = await api.deleteFile(entry.path);
        if (result.ok) {
            await refresh();
        } else {
            _toast('Delete failed: ' + result.error, 'error');
        }
    }

    // ── Toast helper (delegates to app.js showToast if available) ────────────
    function _toast(msg, type = 'info') {
        if (global.showToast) global.showToast(msg, type);
        else console.warn('[FileTree]', msg);
    }

    // ── Public API ───────────────────────────────────────────────────────────

    global.FileTree = {
        init,
        setWorkspace,
        refresh,
        getWorkspacePath: () => _workspacePath,
    };

})(window);
