/**
 * ResourcePDFViewer — A clean, read-only PDF viewer for library resources.
 *
 * Intentionally stripped of all editing tools (no annotations, bookmarks,
 * strokes, eraser, etc.). Designed for browsing, not studying.
 *
 * Props:
 *   src       string  — file:// or orbit-stream:// URL
 *   onClose   func    — called when the viewer should be dismissed (optional)
 */

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import {
    ChevronLeft, ChevronRight, ZoomIn, ZoomOut,
    RotateCw, Loader2, AlertCircle, Maximize2, Minimize2,
} from 'lucide-react';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';

// Use same worker config as PDFReader.jsx (must be top level, single line for Vite)
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

const ZOOM_STEP = 0.15;
const ZOOM_MIN  = 0.5;
const ZOOM_MAX  = 3.0;

export default function ResourcePDFViewer({ src, onClose }) {
    const [numPages,    setNumPages]   = useState(null);
    const [pageNumber,  setPageNumber] = useState(1);
    const [scale,       setScale]      = useState(1.2);
    const [renderScale, setRenderScale] = useState(1.2);
    const [rotation,    setRotation]   = useState(0);
    const [inputPage,   setInputPage]  = useState('1');
    const [loadError,   setLoadError]  = useState(null);
    const [isFullscreen, setIsFullscreen] = useState(false);

    const containerRef = useRef(null);

    // ── Memoized Options ────────────────────────────────────────────────────
    // CRITICAL: Options must be memoized. Inline objects cause react-pdf to
    // destroy and recreate the Web Worker on every state change (zoom, page).
    const documentOptions = useMemo(() => ({
        cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/standard_fonts/',
    }), []);

    // ── Keyboard shortcuts ──────────────────────────────────────────────────
    useEffect(() => {
        const handler = (e) => {
            if (e.target.tagName === 'INPUT') return;
            if (e.key === 'ArrowLeft'  || e.key === 'ArrowUp')    goPage(-1);
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown')   goPage(1);
            if (e.key === '=' || e.key === '+')                    zoomIn();
            if (e.key === '-')                                      zoomOut();
            if (e.key === 'r' || e.key === 'R')                    rotate();
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    });

    // ── Debounced Render Scale ──────────────────────────────────────────────
    const renderScaleTimeoutRef = useRef(null);
    useEffect(() => {
        if (renderScaleTimeoutRef.current) clearTimeout(renderScaleTimeoutRef.current);
        renderScaleTimeoutRef.current = setTimeout(() => {
            setRenderScale(scale);
        }, 150);
        return () => clearTimeout(renderScaleTimeoutRef.current);
    }, [scale]);

    // ── Navigation ──────────────────────────────────────────────────────────
    const goPage = useCallback((delta) => {
        setPageNumber(p => {
            const next = Math.max(1, Math.min(numPages || 1, p + delta));
            setInputPage(String(next));
            return next;
        });
    }, [numPages]);

    const handlePageInput = (e) => {
        setInputPage(e.target.value);
    };

    const commitPageInput = () => {
        const n = parseInt(inputPage, 10);
        if (!isNaN(n) && n >= 1 && n <= (numPages || 1)) {
            setPageNumber(n);
        } else {
            setInputPage(String(pageNumber));
        }
    };

    // ── Zoom ────────────────────────────────────────────────────────────────
    const zoomIn  = () => setScale(s => Math.min(ZOOM_MAX, +(s + ZOOM_STEP).toFixed(2)));
    const zoomOut = () => setScale(s => Math.max(ZOOM_MIN, +(s - ZOOM_STEP).toFixed(2)));
    const rotate  = () => setRotation(r => (r + 90) % 360);

    // ── Document callbacks ───────────────────────────────────────────────────
    const onDocumentLoadSuccess = ({ numPages }) => {
        setNumPages(numPages);
        setPageNumber(1);
        setInputPage('1');
        setLoadError(null);
    };

    const onDocumentLoadError = (err) => {
        console.error('[ResourcePDFViewer] Load error:', err);
        setLoadError(err?.message || 'Failed to load PDF');
    };

    // ── Fullscreen ───────────────────────────────────────────────────────────
    const toggleFullscreen = () => {
        if (!document.fullscreenElement) {
            containerRef.current?.requestFullscreen().catch(() => {});
            setIsFullscreen(true);
        } else {
            document.exitFullscreen().catch(() => {});
            setIsFullscreen(false);
        }
    };

    useEffect(() => {
        const handler = () => setIsFullscreen(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', handler);
        return () => document.removeEventListener('fullscreenchange', handler);
    }, []);

    if (!src) {
        return (
            <div className="flex-1 flex items-center justify-center text-zinc-500">
                <p className="text-sm">No source URL provided.</p>
            </div>
        );
    }

    return (
        <div
            ref={containerRef}
            className="flex flex-col h-full w-full bg-[#1a1a1f] select-none"
            style={{ minHeight: 0 }}
        >
            {/* ── Toolbar ── */}
            <div
                className="flex items-center gap-3 px-4 py-2 border-b border-white/8 flex-shrink-0"
                style={{ background: 'rgba(14, 14, 20, 0.95)' }}
            >
                {/* Page navigation */}
                <button
                    onClick={() => goPage(-1)}
                    disabled={pageNumber <= 1}
                    className="flex items-center justify-center w-7 h-7 rounded-md
                               text-zinc-400 hover:text-white hover:bg-white/10
                               transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                >
                    <ChevronLeft size={16} />
                </button>

                <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                    <input
                        type="text"
                        value={inputPage}
                        onChange={handlePageInput}
                        onBlur={commitPageInput}
                        onKeyDown={e => { if (e.key === 'Enter') { e.target.blur(); } }}
                        className="w-10 text-center bg-zinc-800/80 border border-zinc-700/50
                                   rounded-md py-0.5 text-white focus:outline-none
                                   focus:border-indigo-500/60 transition-colors"
                    />
                    <span className="text-zinc-600">/</span>
                    <span>{numPages ?? '—'}</span>
                </div>

                <button
                    onClick={() => goPage(1)}
                    disabled={!numPages || pageNumber >= numPages}
                    className="flex items-center justify-center w-7 h-7 rounded-md
                               text-zinc-400 hover:text-white hover:bg-white/10
                               transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                >
                    <ChevronRight size={16} />
                </button>

                <div className="flex-1" />

                {/* Zoom */}
                <button
                    onClick={zoomOut}
                    disabled={scale <= ZOOM_MIN}
                    className="flex items-center justify-center w-7 h-7 rounded-md
                               text-zinc-400 hover:text-white hover:bg-white/10
                               transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                    title="Zoom out ( - )"
                >
                    <ZoomOut size={15} />
                </button>

                <span className="text-xs text-zinc-500 w-12 text-center tabular-nums">
                    {Math.round(scale * 100)}%
                </span>

                <button
                    onClick={zoomIn}
                    disabled={scale >= ZOOM_MAX}
                    className="flex items-center justify-center w-7 h-7 rounded-md
                               text-zinc-400 hover:text-white hover:bg-white/10
                               transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                    title="Zoom in ( + )"
                >
                    <ZoomIn size={15} />
                </button>

                <div className="w-px h-4 bg-white/10 mx-1" />

                <button
                    onClick={rotate}
                    className="flex items-center justify-center w-7 h-7 rounded-md
                               text-zinc-400 hover:text-white hover:bg-white/10 transition-all"
                    title="Rotate ( R )"
                >
                    <RotateCw size={15} />
                </button>

                <button
                    onClick={toggleFullscreen}
                    className="flex items-center justify-center w-7 h-7 rounded-md
                               text-zinc-400 hover:text-white hover:bg-white/10 transition-all"
                    title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                >
                    {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
            </div>

            {/* ── PDF Canvas ── */}
            <div
                className="flex-1 overflow-auto flex flex-col items-center py-6 gap-6"
                style={{ background: '#252530' }}
                onWheel={e => {
                    if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        e.deltaY < 0 ? zoomIn() : zoomOut();
                    }
                }}
            >
                {loadError ? (
                    <div className="flex flex-col items-center justify-center h-full gap-4 text-red-400">
                        <AlertCircle size={48} />
                        <p className="text-sm text-center max-w-xs">{loadError}</p>
                        <p className="text-xs text-zinc-500">
                            Try downloading the file and opening it locally.
                        </p>
                    </div>
                ) : (
                    <Document
                        file={src}
                        onLoadSuccess={onDocumentLoadSuccess}
                        onLoadError={onDocumentLoadError}
                        loading={
                            <div className="flex flex-col items-center justify-center py-20 gap-3 text-zinc-500">
                                <Loader2 className="animate-spin" size={32} />
                                <span className="text-sm">Loading PDF…</span>
                            </div>
                        }
                        options={documentOptions}
                    >
                        <Page
                            pageNumber={pageNumber}
                            scale={renderScale}
                            rotate={rotation}
                            renderTextLayer
                            renderAnnotationLayer={false}
                            className="shadow-2xl"
                            loading={
                                <div className="flex items-center justify-center"
                                     style={{ width: Math.round(595 * scale), height: Math.round(842 * scale), background: 'rgba(255,255,255,0.04)', borderRadius: 4 }}>
                                    <Loader2 className="animate-spin text-zinc-600" size={24} />
                                </div>
                            }
                        />
                    </Document>
                )}
            </div>

            {/* ── Page progress bar ── */}
            {numPages && (
                <div className="h-0.5 flex-shrink-0 bg-zinc-800">
                    <div
                        className="h-full bg-indigo-500/60 transition-all duration-300"
                        style={{ width: `${(pageNumber / numPages) * 100}%` }}
                    />
                </div>
            )}
        </div>
    );
}
