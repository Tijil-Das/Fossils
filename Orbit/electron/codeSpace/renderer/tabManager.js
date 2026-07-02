/**
 * tabManager.js
 *
 * Manages the multi-file tab bar and per-tab state.
 *
 * Each "tab" tracks:
 *   - filePath       (string)     — absolute path
 *   - savedContent   (string)     — content at last save (for dirty tracking)
 *   - isNew          (boolean)    — unsaved "Untitled" file
 *   - scrollState    (object)     — editor scroll position for restoring
 *
 * Exposed as window.TabManager for use by app.js.
 */

(function (global) {
    'use strict';

    // ── State ────────────────────────────────────────────────────────────────
    const _tabs = [];              // Array<Tab>
    let   _activeFilePath = null;  // currently focused tab

    // Callbacks
    let _onTabSwitch   = null;   // (filePath, content) => void
    let _onTabClose    = null;   // (filePath) => void
    let _onDirtyChange = null;   // () => void

    // DOM reference
    let _tabBarEl = null;

    // ── Tab object shape ─────────────────────────────────────────────────────
    function makeTab(filePath, content, isNew = false) {
        return { filePath, savedContent: content, isNew, scrollState: null };
    }

    // ── Init ─────────────────────────────────────────────────────────────────

    /**
     * init(tabBarEl, { onTabSwitch, onTabClose, onDirtyChange })
     * @param {HTMLElement} tabBarEl
     * @param {object} callbacks
     */
    function init(tabBarEl, { onTabSwitch, onTabClose, onDirtyChange } = {}) {
        _tabBarEl      = tabBarEl;
        _onTabSwitch   = onTabSwitch   || null;
        _onTabClose    = onTabClose    || null;
        _onDirtyChange = onDirtyChange || null;
        render();
    }

    // ── Tab operations ───────────────────────────────────────────────────────

    /**
     * openTab(filePath, content)
     *
     * Opens a file in the tab bar. If already open, switches to it.
     *
     * @param {string} filePath
     * @param {string} content
     */
    function openTab(filePath, content) {
        const existing = _tabs.find(t => t.filePath === filePath);
        if (existing) {
            _switchTo(filePath);
            return;
        }
        _tabs.push(makeTab(filePath, content));
        _switchTo(filePath);
    }

    /**
     * closeTab(filePath)
     * Removes the tab. Switches to the nearest remaining tab.
     * @param {string} filePath
     */
    function closeTab(filePath) {
        const idx = _tabs.findIndex(t => t.filePath === filePath);
        if (idx === -1) return;

        _tabs.splice(idx, 1);

        if (_onTabClose) _onTabClose(filePath);

        if (_activeFilePath === filePath) {
            if (_tabs.length > 0) {
                const next = _tabs[Math.min(idx, _tabs.length - 1)];
                _switchTo(next.filePath);
            } else {
                _activeFilePath = null;
                if (_onTabSwitch) _onTabSwitch(null, null);
                render();
            }
        } else {
            render();
        }
    }

    /**
     * switchToTab(filePath)
     * @param {string} filePath
     */
    function switchToTab(filePath) {
        _switchTo(filePath);
    }

    /**
     * renameTab(oldPath, newPath, savedContent)
     * Updates tab when a file is renamed/saved-as.
     */
    function renameTab(oldPath, newPath, savedContent) {
        const tab = _tabs.find(t => t.filePath === oldPath);
        if (!tab) return;
        tab.filePath     = newPath;
        tab.savedContent = savedContent !== undefined ? savedContent : tab.savedContent;
        tab.isNew        = false;
        if (_activeFilePath === oldPath) _activeFilePath = newPath;
        render();
    }

    // ── Dirty state ──────────────────────────────────────────────────────────

    /**
     * markSaved(filePath, content)
     * Updates the saved snapshot for a file after a successful save.
     * @param {string} filePath
     * @param {string} content
     */
    function markSaved(filePath, content) {
        const tab = _tabs.find(t => t.filePath === filePath);
        if (tab) {
            tab.savedContent = content;
            tab.isNew        = false;
        }
        render();
        if (_onDirtyChange) _onDirtyChange();
    }

    /**
     * isTabDirty(filePath, currentContent)
     * @param {string} filePath
     * @param {string} currentContent
     * @returns {boolean}
     */
    function isTabDirty(filePath, currentContent) {
        const tab = _tabs.find(t => t.filePath === filePath);
        if (!tab) return false;
        return tab.savedContent !== currentContent;
    }

    /**
     * getSavedContent(filePath)
     * @returns {string|null}
     */
    function getSavedContent(filePath) {
        const tab = _tabs.find(t => t.filePath === filePath);
        return tab ? tab.savedContent : null;
    }

    // ── Scroll state ─────────────────────────────────────────────────────────

    function saveScrollState(filePath, state) {
        const tab = _tabs.find(t => t.filePath === filePath);
        if (tab) tab.scrollState = state;
    }

    function getScrollState(filePath) {
        const tab = _tabs.find(t => t.filePath === filePath);
        return tab ? tab.scrollState : null;
    }

    // ── Accessors ────────────────────────────────────────────────────────────

    function getActiveFilePath()  { return _activeFilePath; }
    function getOpenTabs()        { return _tabs.map(t => t.filePath); }
    function getTabCount()        { return _tabs.length; }
    function hasTab(filePath)     { return _tabs.some(t => t.filePath === filePath); }

    // ── Internal ─────────────────────────────────────────────────────────────

    function _switchTo(filePath) {
        const tab = _tabs.find(t => t.filePath === filePath);
        if (!tab) return;
        _activeFilePath = filePath;
        render();
        if (_onTabSwitch) _onTabSwitch(filePath, tab.savedContent);
    }

    // ── Rendering ────────────────────────────────────────────────────────────

    function render() {
        if (!_tabBarEl) return;
        _tabBarEl.innerHTML = '';

        _tabs.forEach(tab => {
            const isActive = tab.filePath === _activeFilePath;
            const name     = tab.filePath
                ? tab.filePath.split(/[/\\]/).pop()
                : 'Untitled';
            const icon     = global.EditorManager
                ? global.EditorManager.getFileIcon(tab.filePath)
                : '📄';

            const el = document.createElement('div');
            el.className = 'tab' + (isActive ? ' active' : '');
            el.dataset.path = tab.filePath || '';
            el.title = tab.filePath || 'Untitled';

            // Build inner HTML safely
            const iconSpan  = document.createElement('span');
            iconSpan.className = 'tab-icon';
            iconSpan.textContent = icon;

            const nameSpan  = document.createElement('span');
            nameSpan.className = 'tab-name' + (_isDirtyByPath(tab) ? ' dirty-tab' : '');
            nameSpan.textContent = name;

            const closeBtn  = document.createElement('span');
            closeBtn.className = 'tab-close';
            closeBtn.textContent = '×';
            closeBtn.title = 'Close';

            el.append(iconSpan, nameSpan, closeBtn);

            // Click to switch
            el.addEventListener('mousedown', (e) => {
                if (e.button === 1) {
                    // Middle-click = close
                    e.preventDefault();
                    closeTab(tab.filePath);
                }
            });
            el.addEventListener('click', (e) => {
                if (!e.target.classList.contains('tab-close')) {
                    switchToTab(tab.filePath);
                }
            });

            // Close button
            closeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                closeTab(tab.filePath);
            });

            _tabBarEl.appendChild(el);
        });
    }

    /**
     * _isDirtyByPath(tab)
     * Checks dirty state using EditorManager if available.
     */
    function _isDirtyByPath(tab) {
        if (!global.EditorManager) return false;
        const current = global.EditorManager.getModelContent(tab.filePath);
        if (current === null) return false;
        return current !== tab.savedContent;
    }

    /**
     * refreshDirtyIndicators()
     * Re-renders tabs to update dirty dot indicators.
     * Called periodically or on content change.
     */
    function refreshDirtyIndicators() {
        render();
    }

    // ── Public API ───────────────────────────────────────────────────────────

    global.TabManager = {
        init,

        openTab,
        closeTab,
        switchToTab,
        renameTab,

        markSaved,
        isTabDirty,
        getSavedContent,

        saveScrollState,
        getScrollState,

        getActiveFilePath,
        getOpenTabs,
        getTabCount,
        hasTab,

        refreshDirtyIndicators,
        render,
    };

})(window);
