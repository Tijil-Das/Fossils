/**
 * findReplace.js
 *
 * Thin wrapper that exposes keyboard shortcut helpers for Monaco's
 * built-in Find and Find+Replace widgets.
 *
 * Monaco already provides a fully-featured Find widget (Ctrl+F)
 * and Find+Replace widget (Ctrl+H) — this module just ensures those
 * key bindings are registered and provides a programmatic API.
 *
 * Exposed as window.FindReplace for use by app.js.
 */

(function (global) {
    'use strict';

    /**
     * openFind()
     * Opens Monaco's built-in Find widget (Ctrl+F equivalent).
     */
    function openFind() {
        if (global.EditorManager) {
            global.EditorManager.openFindWidget();
        }
    }

    /**
     * openFindReplace()
     * Opens Monaco's built-in Find+Replace widget (Ctrl+H equivalent).
     */
    function openFindReplace() {
        if (global.EditorManager) {
            global.EditorManager.openReplaceWidget();
        }
    }

    /**
     * bindKeys()
     * Binds Ctrl+F and Ctrl+H to open the respective widgets.
     * Called during app init AFTER Monaco is loaded.
     * (Monaco registers these internally, this is a belt-and-suspenders safety net
     *  for when the editor container doesn't have focus.)
     */
    function bindKeys() {
        document.addEventListener('keydown', (e) => {
            const ctrl = e.ctrlKey || e.metaKey;
            if (ctrl && e.key === 'f' && !e.shiftKey) {
                e.preventDefault();
                openFind();
            }
            if (ctrl && e.key === 'h') {
                e.preventDefault();
                openFindReplace();
            }
        });
    }

    global.FindReplace = {
        openFind,
        openFindReplace,
        bindKeys,
    };

})(window);
