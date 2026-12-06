import { useState, useEffect, useRef, useCallback } from 'react';
import { Document, Page } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import './PdfViewer.css';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
const MIN_SCALE = 0.3;
const MAX_SCALE = 3.0;
const SCALE_STEP = 0.15;
const DEFAULT_SCALE = 1.0;

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

// ─────────────────────────────────────────────────────────────────────────────
// Loading overlay
// ─────────────────────────────────────────────────────────────────────────────
function LoadingOverlay({ message = 'Loading document…' }) {
    return (
        <div className="pdfv-overlay">
            <div className="pdfv-spinner" />
            <p className="pdfv-overlay-msg">{message}</p>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Error card
// ─────────────────────────────────────────────────────────────────────────────
function ErrorCard({ message }) {
    return (
        <div className="pdfv-overlay">
            <div className="pdfv-error-card">
                <span className="pdfv-error-icon">⚠</span>
                <p className="pdfv-error-title">Could not load PDF</p>
                <p className="pdfv-error-msg">{message}</p>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// PdfViewer
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Standalone, display-only PDF viewer.
 *
 * Props:
 *   filePath  {string}               — Absolute local file path. When provided,
 *                                      the file is read from disk via Electron IPC.
 *   fileData  {ArrayBuffer|Uint8Array} — Pre-loaded bytes. Takes priority over
 *                                      filePath when both are given (no IPC call).
 *   onClose   {function}             — Optional. If provided, an × button is shown.
 *   className {string}               — Optional extra CSS class on the root element.
 */
export default function PdfViewer({ filePath, fileData: fileDataProp, onClose, className = '' }) {
    // ── Document data ────────────────────────────────────────────────────────
    const [fileData, setFileData]   = useState(null);   // { data: Uint8Array } fed to <Document>
    const [loadingFile, setLoadingFile] = useState(false);
    const [fileError, setFileError] = useState(null);   // IPC-level error (file not found etc.)

    // ── PDF state ────────────────────────────────────────────────────────────
    const [numPages, setNumPages]       = useState(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [scale, setScale]             = useState(DEFAULT_SCALE);
    const [isSpread, setIsSpread]       = useState(false);

    // ── Jump-to-page input state ─────────────────────────────────────────────
    const [pageInput, setPageInput]   = useState('1');
    const pageInputRef = useRef(null);

    // ─── Step 1: Resolve file data ───────────────────────────────────────────
    useEffect(() => {
        // Reset state when source changes
        setFileData(null);
        setFileError(null);
        setNumPages(null);
        setCurrentPage(1);
        setPageInput('1');

        if (fileDataProp) {
            // Caller already has the bytes — skip IPC
            const bytes = fileDataProp instanceof Uint8Array
                ? fileDataProp
                : new Uint8Array(fileDataProp);
            setFileData({ data: bytes });
            return;
        }

        if (!filePath) return;

        setLoadingFile(true);
        window.electron.readPdfFile(filePath).then((result) => {
            if (!result.success) {
                setFileError(result.error || 'Failed to read file.');
            } else {
                // result.data is a Uint8Array (Electron serialises Node Buffer automatically)
                setFileData({ data: result.data });
            }
        }).catch((err) => {
            setFileError(err.message || 'Unknown error reading file.');
        }).finally(() => {
            setLoadingFile(false);
        });
    }, [filePath, fileDataProp]);

    // ─── Sync page input with currentPage ────────────────────────────────────
    useEffect(() => {
        setPageInput(String(currentPage));
    }, [currentPage]);

    // ─── Document load handlers ───────────────────────────────────────────────
    const onDocumentLoadSuccess = useCallback(({ numPages: n }) => {
        setNumPages(n);
        setCurrentPage(1);
        setPageInput('1');
    }, []);

    const onDocumentLoadError = useCallback((err) => {
        setFileError(err?.message || 'Could not parse PDF. The file may be corrupted.');
    }, []);

    // ─── Navigation ──────────────────────────────────────────────────────────
    const step = isSpread ? 2 : 1;

    const goToPrev = useCallback(() => {
        setCurrentPage(p => clamp(p - step, 1, numPages || 1));
    }, [step, numPages]);

    const goToNext = useCallback(() => {
        setCurrentPage(p => clamp(p + step, 1, numPages || 1));
    }, [step, numPages]);

    const handlePageInputCommit = useCallback(() => {
        const parsed = parseInt(pageInput, 10);
        if (!isNaN(parsed) && numPages) {
            setCurrentPage(clamp(parsed, 1, numPages));
        } else {
            setPageInput(String(currentPage));
        }
    }, [pageInput, numPages, currentPage]);

    const handlePageInputKeyDown = useCallback((e) => {
        if (e.key === 'Enter') {
            handlePageInputCommit();
            pageInputRef.current?.blur();
        } else if (e.key === 'Escape') {
            setPageInput(String(currentPage));
            pageInputRef.current?.blur();
        }
    }, [handlePageInputCommit, currentPage]);

    // ─── Zoom ─────────────────────────────────────────────────────────────────
    const zoomIn    = () => setScale(s => clamp(parseFloat((s + SCALE_STEP).toFixed(2)), MIN_SCALE, MAX_SCALE));
    const zoomOut   = () => setScale(s => clamp(parseFloat((s - SCALE_STEP).toFixed(2)), MIN_SCALE, MAX_SCALE));
    const zoomReset = () => setScale(DEFAULT_SCALE);

    // ─── Spread page B ────────────────────────────────────────────────────────
    const spreadPageB = isSpread && numPages && currentPage < numPages ? currentPage + 1 : null;

    // ─── Render ───────────────────────────────────────────────────────────────
    return (
        <div className={`pdfv-root ${className}`}>
            {/* ── Control bar ── */}
            <div className="pdfv-bar">
                {/* Zoom controls */}
                <div className="pdfv-bar-group">
                    <button
                        className="pdfv-btn"
                        onClick={zoomOut}
                        disabled={scale <= MIN_SCALE}
                        title="Zoom out"
                        aria-label="Zoom out"
                    >
                        −
                    </button>
                    <span className="pdfv-zoom-label">
                        {Math.round(scale * 100)}%
                    </span>
                    <button
                        className="pdfv-btn"
                        onClick={zoomIn}
                        disabled={scale >= MAX_SCALE}
                        title="Zoom in"
                        aria-label="Zoom in"
                    >
                        +
                    </button>
                    <button
                        className="pdfv-btn pdfv-btn-text"
                        onClick={zoomReset}
                        title="Reset zoom"
                        aria-label="Reset zoom"
                    >
                        Reset
                    </button>
                </div>

                {/* Page navigation */}
                <div className="pdfv-bar-group">
                    <button
                        className="pdfv-btn"
                        onClick={goToPrev}
                        disabled={currentPage <= 1}
                        title="Previous page"
                        aria-label="Previous page"
                    >
                        ‹
                    </button>

                    <span className="pdfv-page-info">
                        <input
                            ref={pageInputRef}
                            className="pdfv-page-input"
                            type="text"
                            inputMode="numeric"
                            value={pageInput}
                            onChange={e => setPageInput(e.target.value)}
                            onBlur={handlePageInputCommit}
                            onKeyDown={handlePageInputKeyDown}
                            aria-label="Current page"
                        />
                        <span className="pdfv-page-total">
                            / {numPages ?? '—'}
                        </span>
                    </span>

                    <button
                        className="pdfv-btn"
                        onClick={goToNext}
                        disabled={!numPages || currentPage >= numPages}
                        title="Next page"
                        aria-label="Next page"
                    >
                        ›
                    </button>
                </div>

                {/* Spread + close */}
                <div className="pdfv-bar-group">
                    <button
                        className={`pdfv-btn pdfv-btn-text ${isSpread ? 'pdfv-btn-active' : ''}`}
                        onClick={() => setIsSpread(s => !s)}
                        title="Toggle spread view"
                        aria-label="Toggle spread view"
                        aria-pressed={isSpread}
                    >
                        Spread
                    </button>

                    {onClose && (
                        <button
                            className="pdfv-btn pdfv-btn-close"
                            onClick={onClose}
                            title="Close"
                            aria-label="Close viewer"
                        >
                            ✕
                        </button>
                    )}
                </div>
            </div>

            {/* ── Document area ── */}
            <div className="pdfv-stage">
                {/* IPC-level loading (reading bytes from disk) */}
                {loadingFile && <LoadingOverlay message="Reading file…" />}

                {/* IPC-level error (file not found, permission denied, etc.) */}
                {!loadingFile && fileError && <ErrorCard message={fileError} />}

                {/* PDF Document */}
                {!loadingFile && !fileError && fileData && (
                    <Document
                        file={fileData}
                        onLoadSuccess={onDocumentLoadSuccess}
                        onLoadError={onDocumentLoadError}
                        loading={<LoadingOverlay />}
                        error={<ErrorCard message="Could not load PDF. The file may be corrupted." />}
                        noData={<ErrorCard message="No PDF data provided." />}
                    >
                        <div className={`pdfv-pages ${isSpread ? 'pdfv-pages--spread' : ''}`}>
                            <Page
                                pageNumber={currentPage}
                                scale={scale}
                                renderTextLayer={false}
                                renderAnnotationLayer={false}
                                loading={<div className="pdfv-page-placeholder" />}
                                error={<ErrorCard message={`Page ${currentPage} failed to render.`} />}
                            />
                            {spreadPageB && (
                                <Page
                                    pageNumber={spreadPageB}
                                    scale={scale}
                                    renderTextLayer={false}
                                    renderAnnotationLayer={false}
                                    loading={<div className="pdfv-page-placeholder" />}
                                    error={<ErrorCard message={`Page ${spreadPageB} failed to render.`} />}
                                />
                            )}
                        </div>
                    </Document>
                )}
            </div>
        </div>
    );
}
