/**
 * editorManager.js
 *
 * Manages the Monaco Editor instance(s):
 *  - Main editor (single-file editing)
 *  - Diff editor (applyDiff / patch review)
 *  - Decorations (AI-highlighted lines)
 *  - Language detection by file extension
 *  - Theme configuration (VS Code Dark+)
 *
 * Exposed as window.EditorManager for use by app.js.
 */

(function (global) {
    'use strict';

    // ── Language map (extension → Monaco language ID) ──────────────────────
    const LANGUAGE_MAP = {
        js:   'javascript', mjs: 'javascript', cjs: 'javascript',
        ts:   'typescript', tsx: 'typescript',
        jsx:  'javascript',
        py:   'python',
        html: 'html', htm: 'html',
        css:  'css', scss: 'scss', less: 'less',
        json: 'json', jsonc: 'jsonc',
        md:   'markdown', mdx: 'markdown',
        yaml: 'yaml', yml: 'yaml',
        xml:  'xml', svg: 'xml',
        sh:   'shell', bash: 'shell', zsh: 'shell',
        bat:  'bat', cmd: 'bat',
        ps1:  'powershell',
        c:    'c', h: 'c',
        cpp:  'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp',
        cs:   'csharp',
        java: 'java',
        go:   'go',
        rs:   'rust',
        rb:   'ruby',
        php:  'php',
        swift: 'swift',
        kt:   'kotlin',
        sql:  'sql',
        graphql: 'graphql', gql: 'graphql',
        toml: 'ini',
        ini:  'ini',
        env:  'ini',
        dockerfile: 'dockerfile',
        txt:  'plaintext',
    };

    /**
     * getLanguageId(filePath)
     * @param {string} filePath
     * @returns {string} Monaco language identifier
     */
    function getLanguageId(filePath) {
        if (!filePath) return 'plaintext';
        const basename = filePath.split(/[/\\]/).pop().toLowerCase();
        // Special filenames
        if (basename === 'dockerfile') return 'dockerfile';
        if (basename === '.env' || basename.startsWith('.env.')) return 'ini';
        if (basename === 'makefile') return 'makefile';
        const ext = basename.includes('.') ? basename.split('.').pop() : '';
        return LANGUAGE_MAP[ext] || 'plaintext';
    }

    // ── File icon map (extension → emoji icon) ──────────────────────────────
    const ICON_MAP = {
        js: '🟨', mjs: '🟨', cjs: '🟨',
        ts: '🔷', tsx: '🔷',
        jsx: '⚛️',
        py: '🐍',
        html: '🌐', htm: '🌐',
        css: '🎨', scss: '🎨', less: '🎨',
        json: '{}', jsonc: '{}',
        md: '📝', mdx: '📝',
        yaml: '📋', yml: '📋',
        xml: '📄', svg: '🖼️',
        sh: '🖥️', bash: '🖥️',
        bat: '🖥️', ps1: '🖥️',
        c: '©️', h: '©️',
        cpp: '➕', cc: '➕',
        cs: '#️⃣',
        java: '☕',
        go: '🐹',
        rs: '🦀',
        rb: '💎',
        php: '🐘',
        sql: '🗃️',
        dockerfile: '🐳',
        env: '🔐', ini: '⚙️', toml: '⚙️',
    };

    function getFileIcon(filePath) {
        if (!filePath) return '📄';
        const basename = filePath.split(/[/\\]/).pop().toLowerCase();
        if (basename === 'dockerfile') return '🐳';
        if (basename.startsWith('.env')) return '🔐';
        const ext = basename.includes('.') ? basename.split('.').pop() : '';
        return ICON_MAP[ext] || '📄';
    }

    // ── Monaco editor & diff editor instances ───────────────────────────────
    let _editor     = null;   // monaco.editor.IStandaloneCodeEditor
    let _diffEditor = null;   // monaco.editor.IStandaloneDiffEditor
    let _monaco     = null;   // monaco namespace (set after AMD load)

    // Decoration registry: decorationId (string) → Monaco decorations array
    const _decorations = new Map();

    // Change listeners
    const _onDidChangeContent = [];
    const _onDidChangeCursor  = [];

    // ── Monaco initialization ────────────────────────────────────────────────

    /**
     * init(monacoRef, containerEl, onContentChange, onCursorChange)
     *
     * Creates the main Monaco editor inside `containerEl`.
     *
     * @param {object}   monacoRef         — the monaco global namespace
     * @param {HTMLElement} containerEl    — DOM element to mount editor
     * @param {Function} onContentChange   — called on every content change
     * @param {Function} onCursorChange    — called on cursor position change
     */
    function init(monacoRef, containerEl, onContentChange, onCursorChange) {
        _monaco = monacoRef;

        // Define the VS Code Dark+ theme
        _monaco.editor.defineTheme('orbit-dark', {
            base: 'vs-dark',
            inherit: true,
            rules: [
                { token: 'comment',     foreground: '6A9955', fontStyle: 'italic' },
                { token: 'keyword',     foreground: '569CD6' },
                { token: 'string',      foreground: 'CE9178' },
                { token: 'number',      foreground: 'B5CEA8' },
                { token: 'type',        foreground: '4EC9B0' },
                { token: 'function',    foreground: 'DCDCAA' },
                { token: 'variable',    foreground: '9CDCFE' },
                { token: 'operator',    foreground: 'D4D4D4' },
                { token: 'delimiter',   foreground: 'D4D4D4' },
                { token: 'class',       foreground: '4EC9B0' },
                { token: 'interface',   foreground: '4EC9B0' },
            ],
            colors: {
                'editor.background':              '#1E1E1E',
                'editor.foreground':              '#D4D4D4',
                'editorLineNumber.foreground':    '#858585',
                'editorLineNumber.activeForeground': '#C6C6C6',
                'editor.selectionBackground':     '#264F78',
                'editor.lineHighlightBackground': '#2A2D2E',
                'editorCursor.foreground':        '#AEAFAD',
                'editor.findMatchBackground':     '#515C6A',
                'editor.findMatchHighlightBackground': '#3A3D41',
                'editorBracketMatch.background':  '#0D3A58',
                'editorBracketMatch.border':      '#888888',
                'editorGutter.background':        '#1E1E1E',
                'scrollbarSlider.background':     '#424242AA',
                'scrollbarSlider.hoverBackground':'#555555AA',
                'minimap.background':             '#1E1E1E',
            },
        });

        _editor = _monaco.editor.create(containerEl, {
            value:       '',
            language:    'plaintext',
            theme:       'orbit-dark',

            // Features
            minimap:             { enabled: true, scale: 1 },
            lineNumbers:         'on',
            rulers:              [],
            wordWrap:            'off',
            tabSize:             4,
            insertSpaces:        true,
            autoIndent:          'full',
            formatOnType:        true,
            formatOnPaste:       true,
            bracketPairColorization: { enabled: true },
            matchBrackets:       'always',
            folding:             true,
            foldingStrategy:     'indentation',
            showFoldingControls: 'mouseover',
            scrollBeyondLastLine: false,
            smoothScrolling:     true,
            cursorBlinking:      'smooth',
            cursorSmoothCaretAnimation: 'on',
            fontFamily:          "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
            fontLigatures:       true,
            fontSize:            14,
            lineHeight:          22,
            letterSpacing:       0,
            renderWhitespace:    'selection',
            renderControlCharacters: false,
            renderIndentGuides:  true,
            scrollbar: {
                vertical:             'auto',
                horizontal:           'auto',
                verticalScrollbarSize: 10,
                horizontalScrollbarSize: 10,
            },

            // IntelliSense / autocomplete (Monaco's built-in language services)
            quickSuggestions:    { other: true, comments: false, strings: false },
            suggestOnTriggerCharacters: true,
            acceptSuggestionOnEnter: 'on',
            snippetSuggestions:  'inline',
            wordBasedSuggestions: 'matchingDocuments',
            parameterHints:      { enabled: true },

            // Multi-cursor
            multiCursorModifier: 'ctrlCmd',
            columnSelection:     false,

            // Find widget
            find: {
                addExtraSpaceOnTop:    true,
                autoFindInSelection:   'never',
                seedSearchStringFromSelection: 'selection',
            },

            // Accessibility
            accessibilitySupport: 'off',

            // Performance
            largeFileOptimizations: true,
        });

        // Event listeners
        _editor.onDidChangeModelContent(() => {
            _onDidChangeContent.forEach(fn => fn());
            if (onContentChange) onContentChange(_editor.getValue());
        });

        _editor.onDidChangeCursorPosition((e) => {
            const pos = { line: e.position.lineNumber, column: e.position.column };
            _onDidChangeCursor.forEach(fn => fn(pos));
            if (onCursorChange) onCursorChange(pos);
        });

        // Keyboard shortcut: Ctrl+S — handled by app.js via onDidChangeContent
        _editor.addCommand(
            _monaco.KeyMod.CtrlCmd | _monaco.KeyCode.KeyS,
            () => global.dispatchEvent(new CustomEvent('cs:save-request'))
        );

        // Keyboard shortcut: Ctrl+B — toggle sidebar
        _editor.addCommand(
            _monaco.KeyMod.CtrlCmd | _monaco.KeyCode.KeyB,
            () => global.dispatchEvent(new CustomEvent('cs:toggle-sidebar'))
        );
    }

    // ── Model management ─────────────────────────────────────────────────────

    /**
     * openModel(filePath, content)
     *
     * Creates a Monaco ITextModel for the given file (or retrieves an existing one)
     * and sets it as the active editor model.
     *
     * @param {string} filePath
     * @param {string} content
     * @returns {monaco.editor.ITextModel}
     */
    function openModel(filePath, content) {
        if (!_editor || !_monaco) throw new Error('Editor not initialised');
        const uri      = _monaco.Uri.file(filePath);
        const language = getLanguageId(filePath);

        // Reuse existing model if already created
        let model = _monaco.editor.getModel(uri);
        if (!model) {
            model = _monaco.editor.createModel(content, language, uri);
        } else {
            // Sync content if changed externally
            if (model.getValue() !== content) {
                model.setValue(content);
            }
        }

        _editor.setModel(model);
        return model;
    }

    /**
     * getModelContent(filePath?)
     *
     * @param {string} [filePath] If omitted, returns current model's content.
     * @returns {string|null}
     */
    function getModelContent(filePath) {
        if (!_monaco) return null;
        if (filePath) {
            const uri   = _monaco.Uri.file(filePath);
            const model = _monaco.editor.getModel(uri);
            return model ? model.getValue() : null;
        }
        return _editor ? _editor.getValue() : null;
    }

    /**
     * setModelContent(content, filePath?)
     *
     * @param {string} content
     * @param {string} [filePath]
     */
    function setModelContent(content, filePath) {
        if (!_monaco) return;
        if (filePath) {
            const uri   = _monaco.Uri.file(filePath);
            const model = _monaco.editor.getModel(uri);
            if (model) {
                model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], () => null);
                return;
            }
        }
        if (_editor) _editor.setValue(content);
    }

    /**
     * disposeModel(filePath)
     * Releases a model from Monaco's model registry when a tab is closed.
     * @param {string} filePath
     */
    function disposeModel(filePath) {
        if (!_monaco) return;
        const uri   = _monaco.Uri.file(filePath);
        const model = _monaco.editor.getModel(uri);
        if (model) model.dispose();
    }

    /**
     * markModelDirty(filePath, isDirty)
     * Models track their own dirty state via onDidChangeModelContent.
     * This helper checks if a model differs from a saved snapshot.
     *
     * @param {string} filePath
     * @param {string} savedContent
     * @returns {boolean}
     */
    function isModelDirty(filePath, savedContent) {
        const current = getModelContent(filePath);
        return current !== null && current !== savedContent;
    }

    // ── Cursor / Selection ───────────────────────────────────────────────────

    function getCursorPosition() {
        if (!_editor) return { line: 1, column: 1 };
        const pos = _editor.getPosition();
        return { line: pos.lineNumber, column: pos.column };
    }

    function getSelection() {
        if (!_editor) return null;
        const sel = _editor.getSelection();
        if (!sel || sel.isEmpty()) return null;
        return {
            text:      _editor.getModel()?.getValueInRange(sel) || '',
            startLine: sel.startLineNumber,
            startCol:  sel.startColumn,
            endLine:   sel.endLineNumber,
            endCol:    sel.endColumn,
        };
    }

    // ── Text insertion / replacement ─────────────────────────────────────────

    /**
     * insertTextAtCursor(text)
     * Inserts `text` at the current cursor position.
     * @param {string} text
     */
    function insertTextAtCursor(text) {
        if (!_editor) return;
        const pos  = _editor.getPosition();
        const range = new _monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column);
        _editor.executeEdits('ai-insert', [{ range, text }]);
        _editor.focus();
    }

    /**
     * replaceRange(range, text)
     * @param {{ startLine, startCol, endLine, endCol }} range (1-indexed)
     * @param {string} text
     */
    function replaceRange(range, text) {
        if (!_editor) return;
        const monacoRange = new _monaco.Range(
            range.startLine, range.startCol,
            range.endLine,   range.endCol
        );
        _editor.executeEdits('ai-replace', [{ range: monacoRange, text }]);
        _editor.focus();
    }

    // ── Diff Editor ──────────────────────────────────────────────────────────

    /**
     * openDiffEditor(containerEl, originalContent, modifiedContent, filePath)
     *
     * Creates (or reuses) a Monaco diff editor to show original vs modified.
     *
     * @param {HTMLElement} containerEl
     * @param {string} originalContent
     * @param {string} modifiedContent
     * @param {string} filePath          — used for language detection
     * @returns {monaco.editor.IStandaloneDiffEditor}
     */
    function openDiffEditor(containerEl, originalContent, modifiedContent, filePath) {
        if (!_monaco) throw new Error('Monaco not initialised');
        const language = getLanguageId(filePath);

        if (!_diffEditor) {
            _diffEditor = _monaco.editor.createDiffEditor(containerEl, {
                theme:               'orbit-dark',
                readOnly:            false,
                renderSideBySide:    true,
                originalEditable:    false,
                enableSplitViewResizing: true,
                fontSize:            14,
                fontFamily:          "'JetBrains Mono', Consolas, monospace",
                lineNumbers:         'on',
                minimap:             { enabled: false },
                scrollBeyondLastLine: false,
                ignoreTrimWhitespace: false,
            });
        }

        const originalModel  = _monaco.editor.createModel(originalContent,  language);
        const modifiedModel  = _monaco.editor.createModel(modifiedContent,   language);
        _diffEditor.setModel({ original: originalModel, modified: modifiedModel });

        return _diffEditor;
    }

    /**
     * getModifiedContent()
     * Returns the current content of the "modified" pane in the diff editor.
     * @returns {string|null}
     */
    function getModifiedContent() {
        if (!_diffEditor) return null;
        return _diffEditor.getModifiedEditor().getValue();
    }

    /**
     * closeDiffEditor()
     * Disposes the diff editor models and hides the diff container.
     */
    function closeDiffEditor() {
        if (!_diffEditor) return;
        const m = _diffEditor.getModel();
        if (m) {
            m.original?.dispose();
            m.modified?.dispose();
        }
        // Don't dispose the editor instance itself — reuse it next time
    }

    // ── Decorations (AI highlights) ──────────────────────────────────────────

    /**
     * applyDecorations(filePath, ranges, className, decorationId)
     *
     * Applies line-level highlight decorations to the editor.
     * If the given `filePath` is currently active, applies immediately.
     * Otherwise queues them for when the file is opened.
     *
     * @param {string} filePath
     * @param {Array<{ start: number, end: number }>} ranges  (1-indexed)
     * @param {string} className  — CSS class suffix: 'ai-highlight', 'ai-suggestion', etc.
     * @param {string} decorationId
     */
    function applyDecorations(filePath, ranges, className, decorationId) {
        if (!_editor || !_monaco) return;

        const lineClass  = className + '-line';
        const glyphClass = className + '-glyph';

        const decorations = ranges.flatMap(r => {
            const items = [];
            for (let ln = r.start; ln <= r.end; ln++) {
                items.push({
                    range: new _monaco.Range(ln, 1, ln, 1),
                    options: {
                        isWholeLine:    true,
                        className:      lineClass,
                        glyphMarginClassName: glyphClass,
                        overviewRuler:  {
                            color:     className === 'ai-highlight' ? '#ffd700' :
                                       className === 'ai-suggestion' ? '#007acc' :
                                       className === 'ai-error'      ? '#dc5050' : '#48b869',
                            position:  _monaco.editor.OverviewRulerLane.Right,
                        },
                    },
                });
            }
            return items;
        });

        // deltaDecorations returns new IDs
        const ids = _editor.deltaDecorations([], decorations);
        _decorations.set(decorationId, ids);
    }

    /**
     * clearDecorations(decorationId)
     *
     * @param {string} decorationId  — use '__ALL__' to clear everything
     */
    function clearDecorations(decorationId) {
        if (!_editor) return;
        if (decorationId === '__ALL__') {
            for (const ids of _decorations.values()) {
                _editor.deltaDecorations(ids, []);
            }
            _decorations.clear();
        } else {
            const ids = _decorations.get(decorationId);
            if (ids) {
                _editor.deltaDecorations(ids, []);
                _decorations.delete(decorationId);
            }
        }
    }

    // ── Find & Replace ───────────────────────────────────────────────────────

    /** Trigger Monaco's built-in find widget */
    function openFindWidget() {
        if (_editor) _editor.getAction('actions.find')?.run();
    }

    /** Trigger Monaco's built-in find+replace widget */
    function openReplaceWidget() {
        if (_editor) _editor.getAction('editor.action.startFindReplaceAction')?.run();
    }

    // ── Layout ───────────────────────────────────────────────────────────────

    /** Call when the container element is resized */
    function layout() {
        if (_editor) _editor.layout();
        if (_diffEditor) _diffEditor.layout();
    }

    /** Focus the main editor */
    function focus() {
        if (_editor) _editor.focus();
    }

    // ── Public API ───────────────────────────────────────────────────────────

    global.EditorManager = {
        // Init
        init,

        // Language / icons
        getLanguageId,
        getFileIcon,

        // Models
        openModel,
        getModelContent,
        setModelContent,
        disposeModel,
        isModelDirty,

        // Cursor / selection
        getCursorPosition,
        getSelection,

        // Text manipulation
        insertTextAtCursor,
        replaceRange,

        // Diff editor
        openDiffEditor,
        getModifiedContent,
        closeDiffEditor,

        // Decorations
        applyDecorations,
        clearDecorations,

        // Find/Replace
        openFindWidget,
        openReplaceWidget,

        // Layout / focus
        layout,
        focus,

        // Monaco instance accessor (for advanced usage)
        getMonaco:  () => _monaco,
        getEditor:  () => _editor,
    };

})(window);
