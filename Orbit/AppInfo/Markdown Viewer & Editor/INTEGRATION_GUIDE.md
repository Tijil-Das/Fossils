# Integration Guide — Markdown Viewer & Editor

Two standalone React modules for your Electron/Windows app:

- **`viewer/MarkdownViewer.jsx`** — read-only, GitHub-style renderer
- **`editor/MarkdownEditor.jsx`** — Word-style WYSIWYG editor that reads/writes Markdown

---

## 1. Install dependencies

Run inside your Electron app's renderer/React project:

```bash
npm install react-markdown remark-gfm remark-math remark-frontmatter \
  rehype-katex rehype-slug rehype-raw react-syntax-highlighter mermaid js-yaml katex \
  @tiptap/react @tiptap/core @tiptap/starter-kit tiptap-markdown \
  @tiptap/extension-underline @tiptap/extension-text-style @tiptap/extension-color \
  @tiptap/extension-highlight @tiptap/extension-font-family @tiptap/extension-text-align \
  @tiptap/extension-link @tiptap/extension-image @tiptap/extension-placeholder \
  @tiptap/extension-table @tiptap/extension-table-row @tiptap/extension-table-header \
  @tiptap/extension-table-cell @tiptap/extension-task-list @tiptap/extension-task-item \
  @tiptap/extension-character-count @tiptap/extension-code-block-lowlight lowlight
```

Copy the `md-modules/` folder (viewer + editor + their `.css`) into your `src/` directory, e.g. `src/md-modules/`.

> **Electron note:** `navigator.clipboard.writeText` (used by the viewer's Copy button) requires your renderer to run with `contextIsolation` + a normal web context — this works out of the box in standard Electron + React/Vite/CRA setups. No extra permission is needed for clipboard **write**.

---

## 2. Viewer — `MarkdownViewer`

### Import & basic usage

```jsx
import MarkdownViewer from './md-modules/viewer/MarkdownViewer';

function PreviewPane({ markdownText, fileName }) {
  return (
    <MarkdownViewer
      content={markdownText}
      fileName={fileName}
      theme="light"          // or "dark"
      showToc={true}         // sidebar table of contents
      showToolbar={true}     // top bar (search, theme, font size, print)
      onThemeChange={(t) => console.log('theme switched to', t)}
    />
  );
}
```

### Loading a `.md` file from disk (Electron main → renderer)

```js
// renderer side, after the user picks a file (e.g. via your own file dialog/IPC)
const text = await window.api.readFile(filePath); // your preload-exposed IPC call
setMarkdownText(text);
```

```js
// preload.js
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  readFile: (path) => ipcRenderer.invoke('read-file', path),
});
```

```js
// main.js
const fs = require('fs/promises');
ipcMain.handle('read-file', (_e, filePath) => fs.readFile(filePath, 'utf-8'));
```

### Props reference

| Prop            | Type                | Default    | Description |
|-----------------|---------------------|------------|--------------|
| `content`       | `string`            | `''`       | Raw markdown source (required) |
| `theme`         | `'light' \| 'dark'` | `'light'`  | Color theme |
| `showToc`       | `boolean`           | `true`     | Show table-of-contents sidebar |
| `showToolbar`   | `boolean`           | `true`     | Show top toolbar |
| `fileName`      | `string`            | `''`       | Displayed in toolbar |
| `onThemeChange` | `(theme) => void`   | —          | Fired when user clicks the theme toggle |

### Features included
GFM tables/strikethrough/task-lists, syntax-highlighted + **copyable** code blocks (per-block Copy button, line numbers, language label), auto table of contents with scroll-spy, heading anchors, in-document find (Ctrl/Cmd-style search bar, next/prev), light/dark/print themes, font-size zoom, KaTeX math (`$...$`, `$$...$$`), Mermaid diagrams (` ```mermaid `), GitHub-style alert callouts (`> [!NOTE]`, `[!WARNING]`, etc.), YAML frontmatter panel, image click-to-zoom lightbox, safe external links, word count/read time, raw-source toggle, print/export-to-PDF (via system print dialog), scroll progress bar.

---

## 3. Editor — `MarkdownEditor`

### Import & basic usage

```jsx
import MarkdownEditor from './md-modules/editor/MarkdownEditor';

function EditPane() {
  return (
    <MarkdownEditor
      initialContent={'# My Document\n\nStart typing…'}
      theme="light"
      autosaveKey="doc-draft-123"      // localStorage key; pass null to disable autosave
      onChange={(markdown) => console.log('live markdown:', markdown)}
      onSave={(markdown) => saveToDisk(markdown)}
    />
  );
}
```

### Saving to disk (Ctrl+S triggers `onSave`)

```js
async function saveToDisk(markdown) {
  await window.api.writeFile(currentFilePath, markdown); // your preload IPC call
}
```

```js
// main.js
ipcMain.handle('write-file', (_e, filePath, content) => fs.writeFile(filePath, content, 'utf-8'));
```

### Getting the current document on demand (e.g. from a parent "Export" button)

Use a `ref` to access the underlying Tiptap instance via the exposed `onChange` markdown string instead — simplest pattern is to keep the latest markdown in parent state via `onChange`, then use that state wherever you need it (custom export, send to API, etc.).

```jsx
const [doc, setDoc] = useState('');
<MarkdownEditor onChange={setDoc} />
// `doc` always holds the latest markdown string
```

### Props reference

| Prop             | Type                  | Default        | Description |
|------------------|-----------------------|----------------|--------------|
| `initialContent` | `string`              | `''`           | Markdown to load on mount |
| `theme`          | `'light' \| 'dark'`   | `'light'`      | Color theme |
| `autosaveKey`    | `string \| null`      | `'mde-draft'`  | `localStorage` key for draft autosave; `null` disables |
| `onChange`       | `(markdown) => void`  | —              | Debounced (400ms), fires on every edit with current markdown |
| `onSave`         | `(markdown) => void`  | —              | Fires on the Save button or Ctrl/Cmd+S |
| `placeholder`    | `string`              | built-in copy  | Empty-state placeholder text |

### Features included
Word-style page layout (toggle "page view" vs full-width), font family/size, headings H1–H4, bold/italic/underline/strike/inline-code/highlight, text color picker, alignment (left/center/right/justify), bullet/ordered/task lists, blockquote, fenced+highlighted code blocks, horizontal rule, link insert/edit, image insert (drag-drop or file picker, base64-embedded), full table editor (insert, add/delete row & column, merge/split cells), undo/redo, floating bubble menu on text selection, in-editor find & replace, live word/character count, autosave to `localStorage`, Markdown-native import (`.md`/`.markdown`) and export (`.md` only, plus print-to-PDF via the system dialog), Markdown typing shortcuts (`# `, `* `, `1. `, `> `, `` ``` ``), dark/light theme.

> Output is always a clean Markdown string (via `tiptap-markdown`) — so files you save are plain, portable `.md`, not a proprietary format.

---

## 4. Wiring both together (typical app shell)

```jsx
import { useState } from 'react';
import MarkdownViewer from './md-modules/viewer/MarkdownViewer';
import MarkdownEditor from './md-modules/editor/MarkdownEditor';

export default function App() {
  const [mode, setMode] = useState('edit'); // 'edit' | 'preview'
  const [markdown, setMarkdown] = useState('# Untitled\n');
  const [filePath, setFilePath] = useState(null);

  const handleSave = async (md) => {
    const path = filePath ?? (await window.api.showSaveDialog());
    if (!path) return;
    await window.api.writeFile(path, md);
    setFilePath(path);
  };

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: 8 }}>
        <button onClick={() => setMode('edit')}>Edit</button>
        <button onClick={() => setMode('preview')}>Preview</button>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        {mode === 'edit' ? (
          <MarkdownEditor initialContent={markdown} onChange={setMarkdown} onSave={handleSave} />
        ) : (
          <MarkdownViewer content={markdown} fileName={filePath || 'Untitled.md'} />
        )}
      </div>
    </div>
  );
}
```

Both components are fully self-contained (own CSS, own state) — drop them into any panel, modal, or tab and they'll behave like independent widgets. Mount both side-by-side for a live split-pane editor, or swap between them as a single tab.

---

## 5. Notes for packaging with electron-builder

- All dependencies above are pure JS/React (no native modules), so no extra `electron-rebuild` step is needed.
- `mermaid` and `katex` add noticeable bundle size (~600KB combined, minified) — fine for a desktop app, but lazy-load the viewer module (`React.lazy`) if startup time matters.
- Local images inserted in the editor are embedded as base64 data URIs, so saved `.md` files stay portable across machines without broken relative paths.
