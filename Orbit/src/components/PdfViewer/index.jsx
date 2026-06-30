/**
 * PdfViewer/index.jsx
 *
 * Public entry point for the PdfViewer module.
 *
 * The pdfjs worker is configured here at module-import time (not inside a
 * component or useEffect) so it is ready before the first render. Vite
 * resolves the `new URL(...)` at build time and bundles the worker file
 * locally — no CDN fetch, fully offline-capable.
 */

import { pdfjs } from 'react-pdf';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
).toString();

export { default } from './PdfViewer';
