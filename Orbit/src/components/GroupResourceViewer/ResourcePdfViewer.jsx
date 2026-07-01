/**
 * ResourcePdfViewer.jsx
 *
 * Fork of src/components/PdfViewer/PdfViewer.jsx for the GroupResourceViewer context.
 * Display-only PDF viewer — zoom, page nav, spread toggle, loading/error states.
 * Uses the locally bundled pdfjs worker (configured in PdfViewer/index.jsx which
 * has already set GlobalWorkerOptions; we import from react-pdf directly here).
 *
 * No changes are made to the original PdfViewer module.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';

// Ensure worker is set (idempotent — safe to call multiple times)
if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url
    ).toString();
}

const MIN_SCALE = 0.3;
const MAX_SCALE = 3.0;
const SCALE_STEP = 0.15;
const DEFAULT_SCALE = 1.0;

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

function Spinner({ message = 'Loading…' }) {
    return (
        <div className="grv-center">
            <div className="grv-spinner" />
            <p className="grv-status-msg">{message}</p>
        </div>
    );
}

function ErrCard({ message }) {
    return (
        <div className="grv-center">
            <div className="grv-error-card">
                <span className="grv-error-icon">⚠</span>
                <p className="grv-error-title">Could not render PDF</p>
                <p className="grv-error-msg">{message}</p>
            </div>
        </div>
    );
}

export default function ResourcePdfViewer({ filePath }) {
    const [fileData, setFileData] = useState(null);
    const [loadingFile, setLoadingFile] = useState(false);
    const [fileError, setFileError] = useState(null);

    const [numPages, setNumPages] = useState(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [scale, setScale] = useState(DEFAULT_SCALE);
    const [isSpread, setIsSpread] = useState(false);
    const [pageInput, setPageInput] = useState('1');
    const pageInputRef = useRef(null);

    useEffect(() => {
        if (!filePath) return;
        setFileData(null);
        setFileError(null);
        setNumPages(null);
        setCurrentPage(1);
        setPageInput('1');
        setLoadingFile(true);

        window.electron.readPdfFile(filePath).then((result) => {
            if (!result.success) {
                setFileError(result.error || 'Failed to read file.');
            } else {
                setFileData({ data: result.data });
            }
        }).catch((err) => {
            setFileError(err.message || 'Unknown error.');
        }).finally(() => setLoadingFile(false));
    }, [filePath]);

    useEffect(() => { setPageInput(String(currentPage)); }, [currentPage]);

    const onLoadSuccess = useCallback(({ numPages: n }) => {
        setNumPages(n);
        setCurrentPage(1);
        setPageInput('1');
    }, []);

    const step = isSpread ? 2 : 1;
    const goToPrev = () => setCurrentPage(p => clamp(p - step, 1, numPages || 1));
    const goToNext = () => setCurrentPage(p => clamp(p + step, 1, numPages || 1));

    const commitPage = useCallback(() => {
        const n = parseInt(pageInput, 10);
        if (!isNaN(n) && numPages) setCurrentPage(clamp(n, 1, numPages));
        else setPageInput(String(currentPage));
    }, [pageInput, numPages, currentPage]);

    const spreadPageB = isSpread && numPages && currentPage < numPages ? currentPage + 1 : null;

    return (
        <div className="grv-pdf-root">
            {/* Toolbar */}
            <div className="grv-pdf-bar">
                <div className="grv-pdf-bar-group">
                    <button className="grv-pdf-btn" onClick={() => setScale(s => clamp(parseFloat((s - SCALE_STEP).toFixed(2)), MIN_SCALE, MAX_SCALE))} disabled={scale <= MIN_SCALE}>−</button>
                    <span className="grv-pdf-zoom">{Math.round(scale * 100)}%</span>
                    <button className="grv-pdf-btn" onClick={() => setScale(s => clamp(parseFloat((s + SCALE_STEP).toFixed(2)), MIN_SCALE, MAX_SCALE))} disabled={scale >= MAX_SCALE}>+</button>
                    <button className="grv-pdf-btn grv-pdf-btn-text" onClick={() => setScale(DEFAULT_SCALE)}>Reset</button>
                </div>
                <div className="grv-pdf-bar-group">
                    <button className="grv-pdf-btn" onClick={goToPrev} disabled={currentPage <= 1}>‹</button>
                    <span className="grv-pdf-pageinfo">
                        <input
                            ref={pageInputRef}
                            className="grv-pdf-pageinput"
                            type="text"
                            inputMode="numeric"
                            value={pageInput}
                            onChange={e => setPageInput(e.target.value)}
                            onBlur={commitPage}
                            onKeyDown={e => { if (e.key === 'Enter') { commitPage(); pageInputRef.current?.blur(); } else if (e.key === 'Escape') { setPageInput(String(currentPage)); pageInputRef.current?.blur(); } }}
                        />
                        <span className="grv-pdf-total">/ {numPages ?? '—'}</span>
                    </span>
                    <button className="grv-pdf-btn" onClick={goToNext} disabled={!numPages || currentPage >= numPages}>›</button>
                </div>
                <div className="grv-pdf-bar-group">
                    <button className={`grv-pdf-btn grv-pdf-btn-text ${isSpread ? 'grv-pdf-btn-active' : ''}`} onClick={() => setIsSpread(s => !s)}>Spread</button>
                </div>
            </div>

            {/* Stage */}
            <div className="grv-pdf-stage">
                {loadingFile && <Spinner message="Reading file…" />}
                {!loadingFile && fileError && <ErrCard message={fileError} />}
                {!loadingFile && !fileError && fileData && (
                    <Document
                        file={fileData}
                        onLoadSuccess={onLoadSuccess}
                        onLoadError={err => setFileError(err?.message || 'Could not parse PDF.')}
                        loading={<Spinner />}
                        error={<ErrCard message="Could not load PDF. The file may be corrupted." />}
                    >
                        <div className={`grv-pdf-pages ${isSpread ? 'grv-pdf-pages--spread' : ''}`}>
                            <Page
                                pageNumber={currentPage}
                                scale={scale}
                                renderTextLayer={false}
                                renderAnnotationLayer={false}
                                loading={<div className="grv-pdf-placeholder" />}
                            />
                            {spreadPageB && (
                                <Page
                                    pageNumber={spreadPageB}
                                    scale={scale}
                                    renderTextLayer={false}
                                    renderAnnotationLayer={false}
                                    loading={<div className="grv-pdf-placeholder" />}
                                />
                            )}
                        </div>
                    </Document>
                )}
            </div>
        </div>
    );
}
