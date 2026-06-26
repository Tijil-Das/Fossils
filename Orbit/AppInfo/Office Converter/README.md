# Office Converter — `officeConverter.cjs`

> **Location:** `electron/officeConverter.cjs`
> Converts `.docx` → PDF and `.pptx` → PDF by silently driving the machine's
> own Microsoft Word / PowerPoint installation through COM automation.
> No window, no taskbar flash, no dialogs — ever visible to the user.

---

## Overview

This module is an Electron main-process service. It embeds a PowerShell script
at runtime, passes it to a completely hidden `powershell.exe` process, and gets
back a structured JSON result. The renderer communicates with it exclusively
through IPC.

```
Renderer  ──IPC──►  main.cjs  ──require──►  officeConverter.cjs
                                                    │
                                          spawns powershell.exe
                                          (windowsHide, -WindowStyle Hidden)
                                                    │
                                          Word / PowerPoint COM object
                                          (Visible=$false, DisplayAlerts=0)
                                                    │
                                          ExportAsFixedFormat → .pdf
```

---

## Silence Stack

Every layer is locked down so Office is completely invisible:

| Layer | Technique |
|---|---|
| OS / window manager | `spawn({ windowsHide: true })` |
| PowerShell itself | `-NonInteractive -NoProfile -WindowStyle Hidden` |
| Word window | `$word.Visible = $false` |
| Word dialogs | `$word.DisplayAlerts = 0` (wdAlertsNone) |
| Document window | `Documents.Open(… Visible=$false)` |
| PowerPoint window | `Presentations.Open(… WithWindow=$false)` |
| PowerPoint dialogs | `$ppt.DisplayAlerts = 0` |
| PDF viewer after export | `OpenAfterExport = $false` |

---

## Quality / Optimization Mode

### `.docx` → PDF (auto-selected)

Before Word is launched, the module inspects the `.docx` ZIP archive using
`adm-zip` to check whether the `word/media/` folder contains any files.

| Document type | `OptimizeFor` value | Word constant | Result |
|---|---|---|---|
| **Text-only** (no embedded images) | `0` | `wdExportOptimizeForOnScreen` | **Minimum size** — equivalent to the "Minimum size (publishing online)" toggle in Word's Save As dialog |
| **Has images / media** | `1` | `wdExportOptimizeForPrint` | **Standard** — full print-quality rendering |

This check is zero-cost: `adm-zip` reads only the ZIP central directory; no
Word process is started for the detection step.

### `.pptx` → PDF (always minimum size)

PowerPoint always exports with `ppFixedFormatIntentScreen` (value `1`), which
is the screen/online optimized minimum-size mode — equivalent to the
"Minimum size (publishing online)" toggle in PowerPoint's Publish as PDF dialog.

---

## Error Codes

Every failure returns `{ success: false, errorCode: string, error: string }`.

| `errorCode` | Meaning |
|---|---|
| `WORD_NOT_FOUND` | `Word.Application` COM class is not registered — Word is not installed |
| `POWERPOINT_NOT_FOUND` | `PowerPoint.Application` COM class is not registered |
| `WORD_NOT_LICENSED` | Word launched but `Application.Path` is empty, or the export error message contains activation/trial/reduced keywords — Word is in Reduced Functionality Mode |
| `POWERPOINT_NOT_LICENSED` | Same as above for PowerPoint |
| `FILE_NOT_FOUND` | The `inputPath` does not exist on disk |
| `UNSUPPORTED_FORMAT` | File extension is neither `.docx` nor `.pptx` |
| `CONVERSION_FAILED` | Office COM object started successfully but `ExportAsFixedFormat` threw an exception (corrupt file, locked file, out of disk space, etc.) |
| `TIMEOUT` | The PowerShell process was killed because it exceeded `timeoutMs` (default: 120 000 ms) |

> **Note on unlicensed Office:** A deactivated or trial-expired Word/PowerPoint
> will still register its COM class and will still open. The reduced-functionality
> check catches this at two points:
> 1. `Application.Path` being empty (the most reliable early signal).
> 2. The exception message from `ExportAsFixedFormat` (regex match on
>    `reduc|activ|licen|trial`), surfaced as `WORD_NOT_LICENSED` /
>    `POWERPOINT_NOT_LICENSED` instead of the generic `CONVERSION_FAILED`.

---

## IPC Channels

Registered automatically when `registerOfficeConverterIpc(ipcMain)` is called
inside the `app.whenReady()` block in `main.cjs`.

### `office:docx-to-pdf`

| Field | Type | Required | Description |
|---|---|---|---|
| `inputPath` | `string` | ✅ | Absolute path to the `.docx` file |
| `outputPath` | `string` | ❌ | Absolute path for the output `.pdf`. Defaults to same directory as input, same stem |
| `timeoutMs` | `number` | ❌ | Kill timeout in milliseconds. Default: `120000` |

**Returns:** `ConversionResult`

### `office:pptx-to-pdf`

| Field | Type | Required | Description |
|---|---|---|---|
| `inputPath` | `string` | ✅ | Absolute path to the `.pptx` file |
| `outputPath` | `string` | ❌ | Absolute path for the output `.pdf`. Defaults to same directory |
| `timeoutMs` | `number` | ❌ | Kill timeout in milliseconds. Default: `120000` |

**Returns:** `ConversionResult`

### `ConversionResult` shape

```ts
type ConversionResult =
  | { success: true;  outputPath: string }
  | { success: false; errorCode: string; error: string }
```

---

## Renderer Usage (`window.officeConverter`)

The preload script exposes `window.officeConverter` with two methods.

### Convert `.docx` to PDF

```js
const result = await window.officeConverter.docxToPdf({
    inputPath:  'C:\\Users\\tijil\\Documents\\report.docx',
    // outputPath: 'C:\\Users\\tijil\\Documents\\report.pdf',  // optional
    // timeoutMs:  180_000,                                    // optional, ms
});

if (result.success) {
    console.log('PDF saved at:', result.outputPath);
} else {
    console.error(`[${result.errorCode}]`, result.error);
    // Handle specific codes:
    if (result.errorCode === 'WORD_NOT_FOUND') {
        // Tell the user to install Word
    } else if (result.errorCode === 'WORD_NOT_LICENSED') {
        // Tell the user to activate Word
    } else if (result.errorCode === 'FILE_NOT_FOUND') {
        // Bad path — check the inputPath value
    } else if (result.errorCode === 'TIMEOUT') {
        // File too large or Word hung — retry or notify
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
    console.log('PDF saved at:', result.outputPath);
} else {
    switch (result.errorCode) {
        case 'POWERPOINT_NOT_FOUND':
            // PowerPoint not installed
            break;
        case 'POWERPOINT_NOT_LICENSED':
            // PowerPoint in reduced-functionality mode
            break;
        case 'CONVERSION_FAILED':
            // COM export exception — check result.error for details
            break;
        case 'TIMEOUT':
            // Process exceeded time limit
            break;
    }
}
```

### Calling from the main process directly (no IPC)

```js
const { convertDocxToPdf, convertPptxToPdf } = require('./officeConverter.cjs');

// docx → pdf
const r1 = await convertDocxToPdf(
    'C:\\path\\to\\doc.docx',
    'C:\\path\\to\\doc.pdf',  // null = auto-derive from input path
    120_000                   // timeoutMs (optional)
);

// pptx → pdf
const r2 = await convertPptxToPdf(
    'C:\\path\\to\\slides.pptx'
    // output and timeout are optional
);
```

---

## Main Process Registration

`registerOfficeConverterIpc` is already called in `main.cjs` — no further
setup is needed. This is what it does internally:

```js
// Inside main.cjs (already wired):
const { registerOfficeConverterIpc } = require('./officeConverter.cjs');
// ...
registerOfficeConverterIpc(ipcMain);
// Registers: 'office:docx-to-pdf' and 'office:pptx-to-pdf'
```

---

## Dependencies

| Package | Purpose | Already in `package.json`? |
|---|---|---|
| `adm-zip` | Inspect `.docx` ZIP structure to detect embedded images without opening Word | ✅ Yes |
| `child_process` | Spawn the hidden PowerShell process | Built-in Node.js |
| `path`, `fs` | Path resolution and file existence checks | Built-in Node.js |

**No new packages need to be installed.**

---

## Exported API Summary

```js
// officeConverter.cjs exports:
{
    convertDocxToPdf(inputPath, outputPath?, timeoutMs?): Promise<ConversionResult>,
    convertPptxToPdf(inputPath, outputPath?, timeoutMs?): Promise<ConversionResult>,
    registerOfficeConverterIpc(ipcMain): void,
    docxHasImages(inputPath): boolean,   // utility — checks word/media/ in ZIP
}
```

---

## Output Path Default Behaviour

If `outputPath` is omitted (or `null`/`undefined`), the PDF is saved to the
**same directory** as the input file with the **same filename** and `.pdf` extension:

```
Input:   C:\Users\tijil\Docs\assignment.docx
Output:  C:\Users\tijil\Docs\assignment.pdf
```

If `outputPath` is provided it is used as-is. The parent directory must already
exist — the module does not create missing directories.

---

## Timeout Behaviour

The default timeout is **120 seconds** (2 minutes). If the PowerShell process
does not exit within that window it is killed with `SIGKILL` and the call
returns `{ success: false, errorCode: 'TIMEOUT', … }`.

Pass a custom `timeoutMs` for very large files:

```js
await window.officeConverter.docxToPdf({
    inputPath: 'C:\\huge\\thesis.docx',
    timeoutMs: 300_000,   // 5 minutes
});
```

---

## Files Involved

| File | Role |
|---|---|
| `electron/officeConverter.cjs` | Core module — image detection, PowerShell script builder, hidden spawn runner, result parser, IPC registrar |
| `electron/main.cjs` | Imports the module and calls `registerOfficeConverterIpc(ipcMain)` |
| `electron/preload.cjs` | Exposes `window.officeConverter.docxToPdf` and `window.officeConverter.pptxToPdf` to the renderer process |
