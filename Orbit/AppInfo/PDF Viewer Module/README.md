# PDF Viewer Module

A standalone, display-only PDF viewer module built on `react-pdf` (pdfjs-dist).

This is a separate, purpose-built module — not a wrapper around the existing `PDFReader.jsx` (which is the Library book reader with annotations, bookmarks, and drawing tools). This module's scope is intentionally minimal: render a PDF from a file path or in-memory bytes, provide zoom/navigation/spread controls, handle errors.

## Location

```
src/components/PdfViewer/
├── index.jsx       — module entry point; configures the pdfjs worker
├── PdfViewer.jsx   — main component
└── PdfViewer.css   — scoped styles (all classes prefixed with "pdfv-")
```

## Import

```jsx
import PdfViewer from '../PdfViewer';
// or from anywhere using the project alias / relative path
```

---

## Props

| Prop | Type | Required | Description |
|---|---|---|---|
| `filePath` | `string` | One of these two | Absolute local file path (e.g. `C:\Users\...\doc.pdf`). The file is read from disk via Electron IPC. |
| `fileData` | `ArrayBuffer` or `Uint8Array` | One of these two | Pre-loaded bytes. Takes priority over `filePath` — no IPC call is made. Use this when you already have the data in memory (e.g. from a download). |
| `onClose` | `function` | No | Optional. If provided, an × close button is rendered in the control bar. |
| `className` | `string` | No | Optional extra CSS class on the root `div`. |

> Exactly one of `filePath` or `fileData` must be provided.

---

## Usage Examples

### From a file path

```jsx
import PdfViewer from '../PdfViewer';

function MyPanel() {
    const [open, setOpen] = useState(false);

    return open ? (
        <div style={{ width: 900, height: 700 }}>
            <PdfViewer
                filePath="C:\\Users\\tijil\\Downloads\\report.pdf"
                onClose={() => setOpen(false)}
            />
        </div>
    ) : (
        <button onClick={() => setOpen(true)}>Open PDF</button>
    );
}
```

### From an ArrayBuffer already in memory

```jsx
<PdfViewer fileData={myArrayBuffer} />
```

---

## How File Loading Works

```
1. Component mounts with filePath prop
2. useEffect invokes window.electron.readPdfFile(filePath)
   → IPC: renderer → main (pdf:read-file handler in main.cjs)
   → main: fs.promises.readFile(filePath) → Node Buffer
   → Electron serialises Buffer to Uint8Array automatically
3. { success: true, data: Uint8Array } returned to renderer
4. setFileData({ data: Uint8Array }) → passed to <Document file={...}>
5. pdfjs-dist parses and renders pages on canvas
```

If the IPC call fails (file not found, permission denied, etc.), `{ success: false, error }` is returned and an error card is shown.

---

## Controls

| Control | Behaviour |
|---|---|
| **− / +** | Zoom out / in by 15% per click |
| **Reset** | Returns scale to 100% |
| **Zoom % label** | Read-only display of current zoom |
| **‹ / ›** | Previous / next page. In spread mode, advances by 2. |
| **Page input** | Type a page number and press Enter or click away to jump |
| **/ total** | Read-only total page count |
| **Spread** | Toggle two-page side-by-side view |
| **✕** | Close (only shown when `onClose` prop is provided) |

---

## Zoom Limits

| Value | Constant |
|---|---|
| Minimum | 30% (`MIN_SCALE = 0.3`) |
| Maximum | 300% (`MAX_SCALE = 3.0`) |
| Step | 15% (`SCALE_STEP = 0.15`) |
| Default | 100% (`DEFAULT_SCALE = 1.0`) |

---

## Spread View Details

When spread is enabled:
- Page A = `currentPage`, Page B = `currentPage + 1`
- Navigation buttons advance/go back by 2 pages instead of 1
- If the document has an odd total page count and the current page is the last, only page A is shown (no empty slot)

---

## Loading & Error States

| Situation | What the user sees |
|---|---|
| Reading file from disk via IPC | Blue spinner + "Reading file…" |
| pdfjs parsing the PDF bytes | Blue spinner + "Loading document…" |
| File not found / IPC error | Red error card with OS error message |
| Corrupted PDF / pdfjs parse failure | Red error card: "Could not load PDF. The file may be corrupted." |
| Page-level render failure | Inline red error card for that page only |

---

## pdfjs Worker — Offline Setup

The worker is configured in `index.jsx` at module-import time:

```js
import { pdfjs } from 'react-pdf';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
).toString();
```

Vite resolves `new URL(...)` at build time and bundles the worker file locally in the output. The app never fetches any CDN asset at runtime — fully offline-capable.

> This line is in `index.jsx` at module scope (not inside a component or `useEffect`) so the worker is ready before the first render cycle starts.

---

## IPC Handler

Added to `electron/main.cjs`:

```js
ipcMain.handle('pdf:read-file', async (event, filePath) => {
    const fs = require('fs');
    try {
        const buffer = await fs.promises.readFile(filePath);
        return { success: true, data: buffer };
    } catch (err) {
        return { success: false, error: err.message };
    }
});
```

Exposed on `window.electron` in `electron/preload.cjs`:

```js
readPdfFile: (filePath) => ipcRenderer.invoke('pdf:read-file', filePath),
```

---

## Styling

All CSS class names are prefixed with `pdfv-` to avoid collisions with Tailwind or other components.

The component fills whatever space its parent gives it (`width: 100%; height: 100%`). Wrap it in a sized container.

---

## Dependencies

| Package | Purpose | Already installed? |
|---|---|---|
| `react-pdf` | React wrapper for pdfjs-dist | Yes (v10.2.0) |
| `pdfjs-dist` | Bundled as transitive dep of react-pdf | Yes |

No new packages required.
