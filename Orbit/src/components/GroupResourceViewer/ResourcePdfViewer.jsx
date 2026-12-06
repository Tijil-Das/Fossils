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

import { useState, useEffect, useRef, useCallback, useImperativeHandle, forwardRef } from 'react';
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

const ResourcePdfViewer = forwardRef(function ResourcePdfViewer({ filePath, onAskDoubtFromSelection }, ref) {
    const [fileData, setFileData] = useState(null);
    const [loadingFile, setLoadingFile] = useState(false);
    const [fileError, setFileError] = useState(null);

    const [numPages, setNumPages] = useState(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [scale, setScale] = useState(DEFAULT_SCALE);
    const [isSpread, setIsSpread] = useState(false);
    const [pageInput, setPageInput] = useState('1');
    const pageInputRef = useRef(null);
    const stageRef = useRef(null);
    const [tooltip, setTooltip] = useState(null); // { x, y, citation }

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

    // Text-selection citation for PDFs — captures page + excerpt
    useEffect(() => {
        if (!onAskDoubtFromSelection) return;
        const stage = stageRef.current;
        if (!stage) return;
        const handleMouseUp = (e) => {
            if (e.target.closest?.('.grv-ask-tooltip')) return;
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed) { setTooltip(null); return; }
            const selText = sel.toString().trim();
            if (!selText || selText.length < 3) { setTooltip(null); return; }
            if (!sel.rangeCount) return;
            const range = sel.getRangeAt(0);
            if (!stage.contains(range.commonAncestorContainer)) { setTooltip(null); return; }
            // Citation: "p{page}:{excerpt80}"
            const excerpt = selText.slice(0, 80);
            const citation = `p${currentPage}:${excerpt}`;
            const rect = range.getBoundingClientRect();
            const containerRect = stage.getBoundingClientRect();
            setTooltip({
                x: rect.left - containerRect.left + rect.width / 2,
                y: rect.top  - containerRect.top  - 8,
                citation
            });
        };
        stage.addEventListener('mouseup', handleMouseUp);
        return () => stage.removeEventListener('mouseup', handleMouseUp);
    }, [onAskDoubtFromSelection, currentPage]);

    // Expose navigateToCitation: jumps to the stored page number
    useImperativeHandle(ref, () => ({
        navigateToCitation(citation) {
            if (!citation) return;
            if (citation.startsWith('p') && citation.includes(':')) {
                const pg = parseInt(citation.slice(1, citation.indexOf(':')), 10);
                if (!isNaN(pg) && numPages && pg >= 1 && pg <= numPages) {
                    setCurrentPage(pg);
                    setPageInput(String(pg));
                    // Scroll stage to top
                    stageRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                }
            }
        }
    }), [numPages]);

    const spreadPageB = isSpread && numPages && currentPage < numPages ? currentPage + 1 : null;

    return (
        <div className="grv-pdf-root" style={{ position: 'relative' }}>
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
            <div className="grv-pdf-stage" ref={stageRef}>
                {tooltip && onAskDoubtFromSelection && (
                    <button
                        className="grv-ask-tooltip"
                        style={{ left: tooltip.x, top: tooltip.y }}
                        onMouseDown={e => {
                            e.preventDefault();
                            onAskDoubtFromSelection(tooltip.citation);
                            setTooltip(null);
                            window.getSelection()?.removeAllRanges();
                        }}
                    >
                        Ask a Doubt
                    </button>
                )}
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
                                renderTextLayer={true}
                                renderAnnotationLayer={false}
                                loading={<div className="grv-pdf-placeholder" />}
                            />
                            {spreadPageB && (
                                <Page
                                    pageNumber={spreadPageB}
                                    scale={scale}
                                    renderTextLayer={true}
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
});

export default ResourcePdfViewer;
