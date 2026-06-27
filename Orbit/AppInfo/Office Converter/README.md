# Office Converter — `officeConverter.cjs`

> **Location:** `electron/officeConverter.cjs`
> Converts `.docx` → PDF and `.pptx` → PDF using a **two-layer pipeline**:
> local Microsoft Office COM automation first, cloud Cloudflare Worker as a
> silent automatic fallback.

---

## Pipeline Overview

```
convertDocxToPdf() / convertPptxToPdf()
          │
          ▼
  ┌───────────────────────────────────────────┐
  │  Layer 1 — Local (COM via PowerShell)     │
  │  Word / PowerPoint hidden in background   │
  └───────────────────────────────────────────┘
          │ success → return { success, outputPath, via:'local' }
          │
          │ any failure (not installed, not licensed,
          │              COM error, timeout, …)
          ▼
  ┌───────────────────────────────────────────┐
  │  Layer 2 — Cloud (Cloudflare Worker)      │
  │  POST raw file buffer → receive PDF       │
  └───────────────────────────────────────────┘
          │ success → return { success, outputPath, via:'cloud' }
          │
          │ cloud also fails
          ▼
  Return final combined error to UI:
  "Microsoft Office is not installed locally, and the Cloud Fallback
   server also failed to process the document: <reason>"
```

The renderer/UI **never sees a failure** unless both layers fail. All
layer-switching is transparent and logged to the main-process console only.

---

## Layer 1 — Local COM Automation

### Silence Stack

| Layer | Technique |
|---|---|
| OS / window manager | `spawn({ windowsHide: true })` |
| PowerShell process | `-NonInteractive -NoProfile -WindowStyle Hidden` |
| Word window | `$word.Visible = $false` |
| Word dialogs | `$word.DisplayAlerts = 0` (wdAlertsNone) |
| Document window | `Documents.Open(… Visible=$false)` |
| PowerPoint window | `Presentations.Open(… WithWindow=$false)` |
| PowerPoint dialogs | `$ppt.DisplayAlerts = 0` |
| PDF viewer after export | `OpenAfterExport = $false` |

### Quality / Optimization Mode

**`.docx` → PDF (auto-selected)**

Before Word is launched, `adm-zip` inspects the `.docx` ZIP archive to check
whether `word/media/` contains any files. No Word process is started for this.

| Document type | `OptimizeFor` | Word constant | Result |
|---|---|---|---|
| Text-only (no images) | `0` | `wdExportOptimizeForOnScreen` | **Minimum size** (online publishing) |
| Has images / media | `1` | `wdExportOptimizeForPrint` | **Standard** (print quality) |

**`.pptx` → PDF (always minimum size)**

Always uses `ppFixedFormatIntentScreen` (value `1`) — equivalent to the
"Minimum size (publishing online)" option in PowerPoint.

---

## Layer 2 — Cloud Fallback

### Trigger condition
Any Layer 1 failure — Office not installed, not licensed, COM exception,
PowerShell timeout, or any other error — silently triggers the cloud path.

### Endpoint configuration
Set the URL in `public/Credentials.env`:
```env
CLOUDFLARE_WORKER_URL=https://your-worker.workers.dev/convert
```

### Request specification

| Property | Value |
|---|---|
| Method | `POST` |
| Body | Raw file buffer (`application/octet-stream`) |
| Query `filename` | Basename of the input file, e.g. `document.docx` — **always present** |
| Query `pptx` | `true` — **only for `.pptx` files**, omitted for `.docx` |
| Expected response | Raw PDF binary buffer (`application/pdf`) on 2xx |
| Timeout | 180 seconds |

**Example URLs the module will call:**
```
POST https://your-worker.workers.dev/convert?filename=report.docx
POST https://your-worker.workers.dev/convert?filename=slides.pptx&pptx=true
```

The returned PDF buffer is written directly to the resolved output path.
No temporary files are created.

---

## Error Codes

| `errorCode` | Layer | Meaning |
|---|---|---|
| `WORD_NOT_FOUND` | Local | `Word.Application` COM class not registered |
| `POWERPOINT_NOT_FOUND` | Local | `PowerPoint.Application` COM class not registered |
| `WORD_NOT_LICENSED` | Local | Word in reduced-functionality / deactivated mode |
| `POWERPOINT_NOT_LICENSED` | Local | PowerPoint in reduced-functionality / deactivated mode |
| `FILE_NOT_FOUND` | Pre-flight | Input file does not exist (no fallback attempted) |
| `UNSUPPORTED_FORMAT` | Pre-flight | Extension is not `.docx` / `.pptx` (no fallback attempted) |
| `CONVERSION_FAILED` | Local | COM export threw an exception |
| `TIMEOUT` | Local | PowerShell process killed (default: 120 s) |
| `CLOUD_FALLBACK_FAILED` | Final | Both local **and** cloud failed |

> **Note:** `FILE_NOT_FOUND` and `UNSUPPORTED_FORMAT` are pre-flight errors.
> The cloud fallback is **not** attempted for these — they indicate a caller
> bug, not an Office availability issue.

---

## IPC Channels

### `office:docx-to-pdf`

| Field | Type | Required | Description |
|---|---|---|---|
| `inputPath` | `string` | ✅ | Absolute path to the `.docx` file |
| `outputPath` | `string` | ❌ | Destination PDF path. Defaults to same dir / same stem |
| `timeoutMs` | `number` | ❌ | Local COM kill timeout (ms). Default: `120000` |

### `office:pptx-to-pdf`

| Field | Type | Required | Description |
|---|---|---|---|
| `inputPath` | `string` | ✅ | Absolute path to the `.pptx` file |
| `outputPath` | `string` | ❌ | Destination PDF path. Defaults to same dir / same stem |
| `timeoutMs` | `number` | ❌ | Local COM kill timeout (ms). Default: `120000` |

### `ConversionResult` shape

```ts
// Success (either layer)
{ success: true;  outputPath: string; via: 'local' | 'cloud' }

// Pre-flight failure (FILE_NOT_FOUND | UNSUPPORTED_FORMAT)
{ success: false; errorCode: string; error: string }

// Both layers failed
{
  success:    false;
  errorCode:  'CLOUD_FALLBACK_FAILED';
  error:      string;   // combined human-readable message
  localError: { errorCode: string; error: string };
  cloudError: string;
}
```

---

## Renderer Usage (`window.officeConverter`)

### Convert `.docx` to PDF

```js
const result = await window.officeConverter.docxToPdf({
    inputPath:  'C:\\Users\\tijil\\Documents\\report.docx',
    // outputPath: 'C:\\Users\\tijil\\Documents\\report.pdf',  // optional
    // timeoutMs:  180_000,                                    // optional, ms
});

if (result.success) {
    console.log(`PDF saved at: ${result.outputPath} (via ${result.via})`);
    // result.via === 'local'  → converted by Word on this machine
    // result.via === 'cloud'  → converted by Cloudflare Worker (Word was unavailable)
} else {
    // Only reaches here if BOTH local AND cloud failed
    console.error(`[${result.errorCode}]`, result.error);

    if (result.errorCode === 'FILE_NOT_FOUND')      { /* bad path */ }
    if (result.errorCode === 'UNSUPPORTED_FORMAT')  { /* wrong extension */ }
    if (result.errorCode === 'CLOUD_FALLBACK_FAILED') {
        // Show result.error — it already contains the full combined explanation
        // result.localError and result.cloudError available for detailed logging
    }
}
```

### Convert `.pptx` to PDF

```js
const result = await window.officeConverter.pptxToPdf({
    inputPath:  'C:\\Users\\tijil\\Documents\\slides.pptx',
    outputPath: 'C:\\Users\\tijil\\Documents\\slides.pdf',  // optional
});

if (result.success) {
    console.log(`PDF saved at: ${result.outputPath} (via ${result.via})`);
} else {
    // result.errorCode, result.error — same shape as docxToPdf above
}
```

### Calling from main process directly (no IPC)

```js
const { convertDocxToPdf, convertPptxToPdf } = require('./officeConverter.cjs');

const r = await convertDocxToPdf(
    'C:\\path\\to\\doc.docx',
    'C:\\path\\to\\doc.pdf',  // null = auto-derive
    120_000                   // local COM timeout (optional)
);
```

---

## Configuration

### `public/Credentials.env`

```env
# Office → PDF cloud fallback (Cloudflare Worker)
# POST /  body: raw file buffer (application/octet-stream)
#          ?filename=document.docx   (always)
#          &pptx=true                (only for .pptx files)
# Response: raw PDF buffer (application/pdf)
CLOUDFLARE_WORKER_URL=https://your-worker.workers.dev/convert
```

If `CLOUDFLARE_WORKER_URL` is empty, the cloud fallback will immediately return
`CLOUD_FALLBACK_FAILED` with a clear message that the URL is not configured.

---

## Dependencies

| Package | Purpose | In `package.json`? |
|---|---|---|
| `adm-zip` | Detect embedded images in `.docx` without opening Word | ✅ Yes |
| `https` / `http` | Upload file buffer to Cloudflare Worker | Built-in Node.js |
| `child_process` | Spawn hidden PowerShell process | Built-in Node.js |
| `path`, `fs` | Path resolution, file read/write | Built-in Node.js |

**No new npm packages required.**

---

## Exported API

```js
// officeConverter.cjs exports:
{
    convertDocxToPdf(inputPath, outputPath?, timeoutMs?): Promise<ConversionResult>,
    convertPptxToPdf(inputPath, outputPath?, timeoutMs?): Promise<ConversionResult>,
    registerOfficeConverterIpc(ipcMain): void,
    docxHasImages(inputPath): boolean,
    cloudFallbackConversion(inputPath, resolvedOutput, isPptx): Promise<ConversionResult>,
}
```

---

## Files Involved

| File | Role |
|---|---|
| `electron/officeConverter.cjs` | Core module — two-layer pipeline, PowerShell builders, cloud HTTP client |
| `electron/env.cjs` | Reads `CLOUDFLARE_WORKER_URL` from `public/Credentials.env` |
| `public/Credentials.env` | Stores `CLOUDFLARE_WORKER_URL` |
| `electron/main.cjs` | Imports module, calls `registerOfficeConverterIpc(ipcMain)` |
| `electron/preload.cjs` | Exposes `window.officeConverter.docxToPdf` / `.pptxToPdf` |
