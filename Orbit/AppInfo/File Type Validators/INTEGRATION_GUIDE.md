# File Type Validators — Integration Guide

Content-based file type validation for `.docx`, `.pptx`, `.html`, and `.md`.
These modules look at actual file bytes/structure — never the file
extension — to decide whether a file really is what it claims to be.

## 1. What's in this package

```
file-type-validators/
├── index.js                      ← main entry point, use this
├── package.json
├── shared/
│   ├── binarySniffer.js          ← magic-byte detection, binary-vs-text heuristics
│   ├── textUtils.js              ← safe file head reading, UTF-8 decoding
│   └── zipReader.js              ← dependency-free ZIP central-directory parser
├── validators/
│   ├── docxValidator.js
│   ├── pptxValidator.js
│   ├── htmlValidator.js
│   └── mdValidator.js
└── test/
    └── smoke-test.js             ← run with `npm test`
```

Zero npm dependencies — everything is built on Node's `fs` and `zlib`.
Copy the whole folder into your Electron app (e.g. as
`src/main/file-type-validators/` or as a local workspace package) and
require it from your **main process** code (see §4 on why).

## 2. The API

### `validateFileType(filePath, expectedType)` — the one you'll use

```js
const { validateFileType } = require('./file-type-validators');

const ok = await validateFileType('/path/to/upload.docx', 'docx');
// ok === true  -> file content genuinely matches a Word document
// ok === false -> mismatch, corrupt, or unreadable
```

- `filePath`: absolute path to the file on disk.
- `expectedType`: one of `'docx' | 'pptx' | 'html' | 'htm' | 'md' | 'markdown'`
  (case-insensitive, leading dot optional — `'.DOCX'` works fine).
- Returns `Promise<boolean>`. **Never throws** for file-related problems
  (missing file, corrupt content, permission errors all resolve to
  `false`). It only throws if you pass an `expectedType` it doesn't
  recognize — that's a typo in your code, not a validation outcome.

This is the function to wire into your upload/import pipeline. Use it
exactly the way you described: "ask with a file and an expected type,
get a boolean back."

### Per-type functions — use if you don't already know the expected type

```js
const { isDocx, isPptx, isHtml, isMarkdown } = require('./file-type-validators');

await isDocx('/path/to/file');   // Promise<boolean>
await isPptx('/path/to/file');
await isHtml('/path/to/file');
await isMarkdown('/path/to/file');
```

Useful if you're sniffing an unknown upload to figure out what it is,
rather than confirming it matches an expectation. Note these are not
mutually exclusive checks across calls in the strict sense, but in
practice a file will only validate `true` for one of these four given
the disjoint detection logic.

### `getMarkdownConfidence(filePath)` — optional, richer signal for `.md`

Markdown is the one format here with no fixed signature or required
syntax (see §3 caveat). If a boolean isn't enough, use:

```js
const { getMarkdownConfidence } = require('./file-type-validators');

const result = await getMarkdownConfidence('/path/to/file.md');
// { isMarkdown: true, confidence: 'high' | 'medium' | 'low', matched: ['atx-heading', 'link', ...] }
```

`confidence: 'low'` means the file passed (it's valid UTF-8 text and
isn't a disqualified other format) but contains no markdown-specific
syntax — so it's just as plausibly a renamed `.txt`. Use this if you
want to flag such files for a second look instead of silently
accepting them.

## 3. What "true" actually means per type — read this before trusting it

| Type | What `true` guarantees | What it can't guarantee |
|---|---|---|
| `.docx` | Real ZIP archive, parseable central directory, contains `[Content_Types].xml` + `word/document.xml`, and the manifest explicitly declares `word/document.xml` as a `wordprocessingml.document` part. | The document body XML is well-formed (we don't deep-validate every internal part — that's what Word/your docx library will do when it opens it). |
| `.pptx` | Same approach, but for `ppt/presentation.xml` + `presentationml.presentation`. | Same caveat as above for slide XML internals. |
| `.html` | File is valid UTF-8 text, is not a known binary format, and has a `<!DOCTYPE html>` or `<html>` root tag with at least one corroborating structural tag (`<head>`, `<body>`, `<title>`, etc). | **Bare HTML fragments** (e.g. just `<div>...</div>` with no `<html>` wrapper) intentionally return `false` — they're too ambiguous to call "an HTML document." If your app needs to accept fragments as a separate category, add a deliberate `isHtmlFragment()` variant rather than loosening this one (see §6). |
| `.md` | File is valid UTF-8 text, is not a known binary format, and is not an unambiguous full HTML document. | **This is the weakest guarantee of the four, structurally** — Markdown has no required syntax (plain prose is valid Markdown), so this validator can only disprove "it's something else," not prove "it's definitely markdown." Use `getMarkdownConfidence()` if you need a stronger signal. |

This is intentional, not a shortcoming: docx/pptx are binary container
formats with a real spec to check against, so they get strong
guarantees. HTML and Markdown are plain text formats without a fixed
signature, so "validation" for them is necessarily heuristic. The
modules are tuned conservatively — false positives (wrongly returning
`true`) are minimized harder than false negatives, per your
requirement that nothing slips through.

## 4. Electron-specific wiring

File system access (`fs`) only works in the **main process** (or a
preload script with Node integration), not in your React renderer
directly. Recommended pattern:

**Main process** (`src/main/ipc/fileValidation.js`):
```js
const { ipcMain } = require('electron');
const { validateFileType } = require('../file-type-validators');

ipcMain.handle('validate-file-type', async (_event, filePath, expectedType) => {
  return validateFileType(filePath, expectedType);
});
```

**Preload** (`src/preload/index.js`):
```js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fileValidator', {
  validateFileType: (filePath, expectedType) =>
    ipcRenderer.invoke('validate-file-type', filePath, expectedType),
});
```

**Renderer (React)**:
```js
const isValid = await window.fileValidator.validateFileType(filePath, 'docx');
if (!isValid) {
  // show "this file doesn't look like a real .docx" in the UI
}
```

Run validation **before** any further processing of an uploaded/dropped
file (parsing it with a docx/pptx library, rendering it, etc.) so a
malformed or mislabeled file is rejected at the door.

## 5. Recommended usage pattern in your import flow

```js
async function handleFileImport(filePath, expectedType) {
  const isValid = await validateFileType(filePath, expectedType);
  if (!isValid) {
    throw new Error(`File does not appear to be a valid ${expectedType.toUpperCase()} file.`);
  }
  // proceed: parse with your docx/pptx/html/md library of choice
}
```

Always pair this with normal extension checking (cheap, instant
first-pass filter) — the validators here are the second line of
defense that catches mislabeled, corrupted, or spoofed files the
extension check can't.

## 6. Extending / common follow-ups

- **Add another type** (e.g. `.xlsx`): copy `pptxValidator.js`, swap
  `MAIN_PART` to `xl/workbook.xml` and the content type to
  `spreadsheetml.sheet`, register it in `index.js`'s `VALIDATORS` map.
- **Accept HTML fragments too**: add a separate `isHtmlFragment()`
  export in `htmlValidator.js` with a lower bar (e.g. any recognizable
  tag), and keep `isHtml()` strict for "full document" semantics — don't
  loosen the existing function, since callers may depend on its
  current strictness.
- **Very large files**: all validators read only a bounded head sample
  (8–32 KB) for html/md, and stream the ZIP central directory (not the
  whole file) for docx/pptx, so performance stays flat regardless of
  file size, with one exception: `readZipEntry` reads a given entry's
  full compressed bytes into memory — fine for `[Content_Types].xml`
  (always tiny) but be aware if you extend these modules to inspect
  larger internal parts.
- **ZIP64 docx/pptx**: extremely large Office files (rare, gigabyte+)
  use ZIP64 central directories, which `zipReader.js` intentionally
  does not support and will resolve as `false` (i.e., a real but huge
  docx might fail validation). If your users routinely work with such
  files, swap `shared/zipReader.js` for a maintained library (`yauzl`
  supports ZIP64) and keep the same `listZipEntries`/`readZipEntry`
  function signatures so the validators above don't need to change.

## 7. Testing

```
cd file-type-validators
npm test
```

This generates real docx/pptx files (via Python's stdlib `zipfile`,
used only for test fixtures — not a runtime dependency) plus a battery
of adversarial files (pptx renamed to `.docx`, PNG bytes renamed to
`.html`, plain text renamed to `.docx`, bare HTML fragments, empty
files, etc.) and asserts each validator gives the correct answer. Run
this after any modification to confirm nothing regressed, and extend
it if you add new types.
