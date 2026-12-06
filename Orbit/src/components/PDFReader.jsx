import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, X, Maximize2, Minimize2, RotateCw, Pencil, Eraser, Undo, Redo, Type, Minus, Circle, PenTool, Bookmark, BookmarkCheck, ChevronDown, Trash2, Square, Layers, Move, Maximize, Contrast, Edit3, ExternalLink, LayoutGrid } from 'lucide-react';
import { updateBookProgress, getAnnotations, saveAnnotations, updateBook, flushSave } from '../utils/store';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';

// Use local bundled worker instead of CDN for faster loading
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

// Throttle utility for performance - limits function calls to every `limit` ms
const throttle = (fn, limit) => {
    let inThrottle = false;
    let lastArgs = null;
    return (...args) => {
        if (!inThrottle) {
            fn(...args);
            inThrottle = true;
            setTimeout(() => {
                inThrottle = false;
                if (lastArgs) {
                    fn(...lastArgs);
                    lastArgs = null;
                }
            }, limit);
        } else {
            lastArgs = args;
        }
    };
};

// Thumbnail cache - stores rendered page data to avoid re-rendering
const thumbnailCache = new Map();

// Function to clear cache when PDF window closes (not exported to preserve fast refresh)
const clearThumbnailCache = () => {
    thumbnailCache.clear();
};

// Lazy-loading thumbnail component with priority-based rendering
// Only renders PDF when currently in viewport, unmounts when scrolled away to prioritize visible items
const LazyThumbnail = ({ pageNum, fileData, isActive, onClick }) => {
    const cacheKey = `${fileData}-${pageNum}`;
    const isCached = thumbnailCache.has(cacheKey);
    const [inViewport, setInViewport] = useState(isCached); // Initialize with isCached to avoid sync setState
    const [isLoaded, setIsLoaded] = useState(isCached);
    const ref = useRef(null);

    useEffect(() => {
        // If cached, always show (no need to re-render), handled by initial state
        if (isCached) return;

        // Track current viewport visibility (not just first-time visibility)
        const observer = new IntersectionObserver(
            ([entry]) => {
                setInViewport(entry.isIntersecting);
            },
            { rootMargin: '50px' } // Small margin for smoother experience
        );
        if (ref.current) observer.observe(ref.current);
        return () => observer.disconnect();
    }, [isCached]);

    const handleRenderSuccess = () => {
        setIsLoaded(true);
        thumbnailCache.set(cacheKey, true);
    };

    // Show PDF only when in viewport OR already cached/loaded
    const shouldRenderPdf = inViewport || isLoaded;

    return (
        <div
            ref={ref}
            onClick={onClick}
            className={`cursor-pointer p-1.5 rounded-lg transition-all ${isActive ? 'ring-2 ring-blue-500 bg-blue-500/20 scale-105' : 'hover:bg-zinc-700 hover:scale-102'}`}
        >
            <div className="relative bg-zinc-800 rounded-lg overflow-hidden shadow-lg" style={{ width: 120, height: 165 }}>
                {shouldRenderPdf ? (
                    <Document file={fileData} loading={null}>
                        <Page
                            pageNumber={pageNum}
                            width={120}
                            renderTextLayer={false}
                            renderAnnotationLayer={false}
                            onRenderSuccess={handleRenderSuccess}
                            className={`transition-opacity duration-200 ${isLoaded ? 'opacity-100' : 'opacity-0'}`}
                        />
                    </Document>
                ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-500 text-lg font-medium">
                        {pageNum}
                    </div>
                )}
                {!isLoaded && shouldRenderPdf && (
                    <div className="absolute inset-0 flex items-center justify-center bg-zinc-800">
                        <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                    </div>
                )}
            </div>
            <div className={`text-center text-sm mt-1.5 ${isActive ? 'text-blue-400 font-bold' : 'text-zinc-400'}`}>
                {pageNum}
            </div>
        </div>
    );
};

const PDFReader = ({ book, onClose, isPDFWindow = false }) => {
    const [numPages, setNumPages] = useState(null);
    const [pageNumber, setPageNumber] = useState(book.lastReadPage || 1);
    const [scale, setScale] = useState(1.0);
    const [zoomInputValue, setZoomInputValue] = useState('100');
    const [pageInputValue, setPageInputValue] = useState((book.lastReadPage || 1).toString());

    const [isFullscreen, setIsFullscreen] = useState(false);
    const [error, setError] = useState(null);
    const [fileData, setFileData] = useState(null);
    const [renderScale, setRenderScale] = useState(1.0); // Actual rendered scale (lags behind visual scale)

    const [toolbarVisible, setToolbarVisible] = useState(true); // Start visible
    const [hasInteracted, setHasInteracted] = useState(false); // Track if user clicked on PDF
    const [initialGracePeriod, setInitialGracePeriod] = useState(true); // 6-second grace period before auto-hide
    // eslint-disable-next-line no-unused-vars
    const [isOverToolbar, setIsOverToolbar] = useState(false); // Track if cursor is over toolbar
    const hideTimeoutRef = useRef(null);

    const [showToolsPanel, setShowToolsPanel] = useState(false);
    const [showBookmarksPanel, setShowBookmarksPanel] = useState(false);
    const [showObjectsPanel, setShowObjectsPanel] = useState(false);
    const [showSidemap, setShowSidemap] = useState(false);

    const [activeTool, setActiveTool] = useState(null);
    const [penColor, setPenColor] = useState('#ff0000');
    const [penSize, setPenSize] = useState(3);
    const [eraserSize, setEraserSize] = useState(20);
    const [fillShape, setFillShape] = useState(true);
    const [fillColor, setFillColor] = useState('#ff0000');
    const [fillOpacity, setFillOpacity] = useState(50); // 0-100 opacity
    const [lineStyle, setLineStyle] = useState('solid');
    const [invertColors, setInvertColors] = useState(book.invertColors || false); // PDF color inversion
    const [showTextMenu, setShowTextMenu] = useState(null); // Textbox context menu { obj, x, y }

    const [textBgEnabled, setTextBgEnabled] = useState(false);
    const [textBgColor, setTextBgColor] = useState('#ffff00');
    const [textMargin, setTextMargin] = useState('none');
    const [textMarginColor, setTextMarginColor] = useState('#ff0000');
    const [fontSize, setFontSize] = useState(16);
    const [fontColor, setFontColor] = useState('#ff0000');

    const [strokes, setStrokes] = useState({});
    const [undoStack, setUndoStack] = useState([]);
    const [redoStack, setRedoStack] = useState([]);
    const [textInput, setTextInput] = useState(null);
    const [shapeStart, setShapeStart] = useState(null);
    const [shapePreview, setShapePreview] = useState(null);
    const [bezierPoints, setBezierPoints] = useState([]);
    const [draggingPoint, setDraggingPoint] = useState(null);
    const [roughBezier, setRoughBezier] = useState([]);
    const [cursorPos, setCursorPos] = useState({ x: 0, y: 0 });

    const [bookmarks, setBookmarks] = useState([]);
    const [addingBookmark, setAddingBookmark] = useState(false);
    const [bookmarkLabel, setBookmarkLabel] = useState('');
    const [editingBookmarkId, setEditingBookmarkId] = useState(null);

    // Shape editing - drag to move/resize
    const [selectedObject, setSelectedObject] = useState(null);
    const [showShapeMenu, setShowShapeMenu] = useState(null);
    const [dragMode, setDragMode] = useState(null); // 'move' or 'resize-corner'
    const [dragStart, setDragStart] = useState(null);
    const [resizeHandle, setResizeHandle] = useState(null); // 'nw', 'ne', 'sw', 'se'
    const [canvasCursor, setCanvasCursor] = useState('default');

    const containerRef = useRef(null);
    const canvasRef = useRef(null);
    const pageContainerRef = useRef(null);
    const isDrawingRef = useRef(false);
    const currentStrokeRef = useRef([]);
    const lastPointRef = useRef(null);
    const basePageSizeRef = useRef({ width: 0, height: 0 }); // Store page size at scale=1.0
    const textInputRef = useRef(null); // Ref to track latest textInput for click-outside handler
    const textAreaRef = useRef(null); // Ref for textarea focus
    const menuJustClosedRef = useRef(false); // Guard to prevent tool action on menu dismiss click
    const strokesRef = useRef(strokes); // Ref to always have latest strokes for IPC flush handler

    // Keep strokesRef in sync with strokes state (fixes export first-time issue)
    useEffect(() => {
        strokesRef.current = strokes;
    }, [strokes]);

    useEffect(() => { setZoomInputValue(Math.round(scale * 100).toString()); }, [scale]);
    useEffect(() => { setPageInputValue(pageNumber.toString()); }, [pageNumber]);

    // Clear thumbnail cache on component unmount
    useEffect(() => {
        return () => {
            clearThumbnailCache();
        };
    }, []);

    // Debounced render scale update for smooth zoom experience
    // The scale state changes immediately (for CSS transform), but renderScale updates after a delay
    const renderScaleTimeoutRef = useRef(null);
    useEffect(() => {
        if (renderScaleTimeoutRef.current) clearTimeout(renderScaleTimeoutRef.current);
        renderScaleTimeoutRef.current = setTimeout(() => {
            setRenderScale(scale);
        }, 150); // Short delay for smooth experience
        return () => {
            if (renderScaleTimeoutRef.current) clearTimeout(renderScaleTimeoutRef.current);
        };
    }, [scale]);

    // Windows taskbar-like auto-hide: show when cursor at very top
    // Throttled to ~60fps for performance
    const handleMouseMove = useMemo(() => throttle((e) => {
        setCursorPos({ x: e.clientX, y: e.clientY });

        // Check if over toolbar area (top 50px when visible, top 5px when hidden)
        const toolbarTriggerZone = toolbarVisible ? 60 : 5;
        if (e.clientY <= toolbarTriggerZone) {
            setToolbarVisible(true);
            if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
        }
    }, 16), [toolbarVisible]);

    const handleToolbarEnter = () => {
        if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
        setToolbarVisible(true);
        setIsOverToolbar(true);
    };

    const handleToolbarLeave = () => {
        setIsOverToolbar(false);
        // Auto-hide after 0.3 seconds unless a tool is active, panels are open, or still in grace period
        if (!showToolsPanel && !showObjectsPanel && !showBookmarksPanel && !activeTool && hasInteracted && !initialGracePeriod) {
            hideTimeoutRef.current = setTimeout(() => setToolbarVisible(false), 300);
        }
    };

    // 6-second initial grace period before toolbar auto-hide begins
    useEffect(() => {
        const timer = setTimeout(() => setInitialGracePeriod(false), 6000);
        return () => clearTimeout(timer);
    }, []);

    // Keep textInputRef in sync
    // Keep textInputRef in sync and focus when it appears
    useEffect(() => {
        textInputRef.current = textInput;
        if (textInput) {
            // Use requestAnimationFrame AND Ref for reliable focus
            const focusTextarea = () => {
                const el = textAreaRef.current;
                if (el) {
                    el.focus();
                    // Move cursor to end of text for editing
                    el.setSelectionRange(el.value.length, el.value.length);
                } else {
                    // If not yet rendered, try again on next frame
                    requestAnimationFrame(focusTextarea);
                }
            };
            requestAnimationFrame(focusTextarea);
        }
    }, [textInput]);

    useEffect(() => {
        const handleClickOutside = (e) => {
            let anyMenuClosed = false;
            if (showToolsPanel && !e.target.closest('[data-tool-panel]')) { setShowToolsPanel(false); anyMenuClosed = true; }
            if (showBookmarksPanel && !e.target.closest('[data-bookmark-panel]')) { setShowBookmarksPanel(false); anyMenuClosed = true; }
            if (showObjectsPanel && !e.target.closest('[data-objects-panel]')) { setShowObjectsPanel(false); anyMenuClosed = true; }
            if (showShapeMenu && !e.target.closest('[data-shape-menu]')) { setShowShapeMenu(null); anyMenuClosed = true; }
            if (showTextMenu && !e.target.closest('[data-text-menu]')) { setShowTextMenu(null); anyMenuClosed = true; }
            // Set guard to prevent tool action on this click
            if (anyMenuClosed) {
                menuJustClosedRef.current = true;
                requestAnimationFrame(() => { menuJustClosedRef.current = false; });
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [showToolsPanel, showBookmarksPanel, showObjectsPanel, showShapeMenu, showTextMenu]);

    useEffect(() => {
        try {
            const saved = getAnnotations(book.id);
            if (saved && Object.keys(saved).length > 0) setStrokes(saved);
            if (book.pageBookmarks) setBookmarks(book.pageBookmarks);
        } catch (err) { console.error('Error loading:', err); }
    }, [book.id, book.pageBookmarks]);

    const handleDocumentLoad = ({ numPages }) => {
        setNumPages(numPages);
        // Update total pages in store so it appears in the library
        updateBook(book.id, { totalPages: numPages });
    };

    const saveAndClose = () => {
        try {
            saveAnnotations(book.id, strokes);
            updateBook(book.id, { pageBookmarks: bookmarks });
            flushSave(); // CRITICAL: Immediately write to disk before closing
        } catch (err) { console.error('Error saving:', err); }
        onClose();
    };

    // Auto-save on page change
    useEffect(() => {
        try {
            if (Object.keys(strokes).length > 0) {
                saveAnnotations(book.id, strokes);
            }
            if (bookmarks.length > 0) {
                updateBook(book.id, { pageBookmarks: bookmarks });
            }
        } catch (err) { console.error('Error auto-saving:', err); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pageNumber, book.id]);

    // Debounced flush to disk - called after strokes stabilize (500ms after last change)
    // This is separate from the store's debounce to avoid too-frequent disk writes
    const flushTimeoutRef = useRef(null);

    // Save when strokes change (store handles caching, flush after delay for disk sync)
    useEffect(() => {
        if (Object.keys(strokes).length > 0) {
            saveAnnotations(book.id, strokes);
            // Debounce the flush to disk to avoid performance issues during rapid drawing
            if (flushTimeoutRef.current) clearTimeout(flushTimeoutRef.current);
            flushTimeoutRef.current = setTimeout(() => {
                flushSave(); // Sync to disk after 500ms of inactivity
            }, 500);
        }
        return () => {
            if (flushTimeoutRef.current) clearTimeout(flushTimeoutRef.current);
        };
    }, [strokes, book.id]);

    // Save bookmarks when they change
    // Listen for IPC requests from main window (for export sync)
    useEffect(() => {
        if (!isPDFWindow) return; // Only PDF windows need to handle this
        const { ipcRenderer } = window.require('electron');

        // Handler for legacy flush (writes to disk)
        const handleFlush = async () => {
            saveAnnotations(book.id, strokesRef.current);
            flushSave();
        };

        // Handler for direct annotation data request (bypasses disk entirely)
        const handleGetAnnotations = async (_event, bookIdFromMain) => {
            // Send current annotations directly to main process via IPC
            // This is 100% reliable as it transfers data in memory, no disk I/O
            try {
                await ipcRenderer.invoke(
                    `annotations-data-${bookIdFromMain || book.id}`,
                    strokesRef.current
                );
            } catch {
                console.log('Annotation data sent or timed out');
            }
        };

        ipcRenderer.on('flush-annotations', handleFlush);
        ipcRenderer.on('get-annotations-request', handleGetAnnotations);

        return () => {
            ipcRenderer.removeListener('flush-annotations', handleFlush);
            ipcRenderer.removeListener('get-annotations-request', handleGetAnnotations);
        };
    }, [book.id, isPDFWindow]);

    useEffect(() => {
        if (bookmarks.length > 0) {
            updateBook(book.id, { pageBookmarks: bookmarks });
            flushSave(); // Bookmarks change infrequently, flush immediately
        }
    }, [bookmarks, book.id]);

    // Save invertColors preference when it changes
    useEffect(() => {
        updateBook(book.id, { invertColors });
        flushSave();
    }, [invertColors, book.id]);

    useEffect(() => {
        // Accept pre-formed URLs (file://, orbit-stream://) or bare file paths.
        // This is critical for large PDFs (1000+ pages) to avoid memory issues.
        const isFullUrl = book.path.startsWith('file://') || book.path.startsWith('orbit-stream://');
        const fileUrl = isFullUrl ? book.path : `file://${book.path.replace(/\\/g, '/')}`;
        setFileData(fileUrl);
    }, [book.path]);

    const getAllObjects = useCallback(() => {
        const all = [];
        let idx = 1;
        Object.entries(strokes).sort((a, b) => parseInt(a[0]) - parseInt(b[0])).forEach(([page, items]) => {
            items.forEach(item => { all.push({ ...item, page: parseInt(page), index: idx++ }); });
        });
        return all;
    }, [strokes]);


    const redrawCanvas = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Helper to scale coordinates
        const s = (v) => v * scale;

        const pageStrokes = strokes[pageNumber] || [];
        const allObjs = getAllObjects();

        pageStrokes.forEach(item => {
            const objData = allObjs.find(o => o.id === item.id);
            const idx = objData?.index;

            ctx.setLineDash(item.lineStyle === 'dotted' ? [5, 5] : item.lineStyle === 'dashed' ? [10, 10] : []);

            if (item.type === 'stroke' && item.points?.length >= 2) {
                ctx.beginPath();
                ctx.strokeStyle = item.color;
                ctx.lineWidth = item.size * scale;
                ctx.lineCap = 'round';
                ctx.moveTo(s(item.points[0].x), s(item.points[0].y));
                for (let i = 1; i < item.points.length; i++) ctx.lineTo(s(item.points[i].x), s(item.points[i].y));
                ctx.stroke();
            } else if (item.type === 'line') {
                ctx.beginPath();
                ctx.strokeStyle = item.color;
                ctx.lineWidth = item.size * scale;
                ctx.moveTo(s(item.start.x), s(item.start.y));
                ctx.lineTo(s(item.end.x), s(item.end.y));
                ctx.stroke();
            } else if (item.type === 'rect') {
                ctx.beginPath();
                ctx.rect(s(item.start.x), s(item.start.y), s(item.end.x - item.start.x), s(item.end.y - item.start.y));
                if (item.fill) { ctx.fillStyle = item.fillColor; ctx.fill(); }
                ctx.strokeStyle = item.color;
                ctx.lineWidth = item.size * scale;
                ctx.stroke();
            } else if (item.type === 'circle') {
                const rx = Math.abs(item.end.x - item.start.x) / 2;
                const ry = Math.abs(item.end.y - item.start.y) / 2;
                const cx = item.start.x + (item.end.x - item.start.x) / 2;
                const cy = item.start.y + (item.end.y - item.start.y) / 2;
                ctx.beginPath();
                ctx.ellipse(s(cx), s(cy), Math.max(s(rx), 1), Math.max(s(ry), 1), 0, 0, 2 * Math.PI);
                if (item.fill) { ctx.fillStyle = item.fillColor; ctx.fill(); }
                ctx.strokeStyle = item.color;
                ctx.lineWidth = item.size * scale;
                ctx.stroke();
            } else if (item.type === 'bezier' && item.points?.length >= 2) {
                ctx.beginPath();
                ctx.strokeStyle = item.color;
                ctx.lineWidth = item.size * scale;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';

                const pts = item.points;
                ctx.moveTo(s(pts[0].x), s(pts[0].y));

                // Draw smooth curve through points
                for (let i = 0; i < pts.length - 1; i++) {
                    const p0 = pts[i];
                    const p1 = pts[i + 1];
                    // Simple quadratic bezier between midpoints
                    const midX = (p0.x + p1.x) / 2;
                    const midY = (p0.y + p1.y) / 2;
                    if (i === 0) {
                        ctx.lineTo(s(midX), s(midY));
                    } else {
                        const prevP = pts[i];
                        ctx.quadraticCurveTo(s(prevP.x), s(prevP.y), s(midX), s(midY));
                    }
                }
                const last = pts[pts.length - 1];
                ctx.lineTo(s(last.x), s(last.y));
                ctx.stroke();
            } else if (item.type === 'text') {
                ctx.font = `${(item.fontSize || 16) * scale}px Arial`;
                const lineHeight = (item.fontSize || 16) * 1.2 * scale;
                const padding = 4;
                const lines = item.text.split('\n');

                // Calculate dimensions
                let maxWidth = 0;
                lines.forEach(line => {
                    const m = ctx.measureText(line);
                    maxWidth = Math.max(maxWidth, m.width);
                });

                // Use stored width if available (for wrapping), else auto width
                const boxWidth = item.width ? item.width * scale : maxWidth;

                // Wrap text if width is fixed
                const wrappedLines = [];
                if (item.width) {
                    lines.forEach(line => {
                        const words = line.split(' ');
                        let currentLine = words[0];
                        for (let i = 1; i < words.length; i++) {
                            const testLine = currentLine + ' ' + words[i];
                            const m = ctx.measureText(testLine);
                            if (m.width > boxWidth) {
                                wrappedLines.push(currentLine);
                                currentLine = words[i];
                            } else {
                                currentLine = testLine;
                            }
                        }
                        wrappedLines.push(currentLine);
                    });
                } else {
                    wrappedLines.push(...lines);
                }

                const totalHeight = wrappedLines.length * lineHeight;

                if (item.bgEnabled && item.bgColor) {
                    ctx.fillStyle = item.bgColor;
                    ctx.fillRect(s(item.x) - padding, s(item.y) - (item.fontSize || 16) * scale, boxWidth + padding * 2, totalHeight + padding * 2);
                }

                if (item.margin && item.margin !== 'none') {
                    ctx.setLineDash(item.margin === 'dotted' ? [5, 5] : item.margin === 'dashed' ? [10, 10] : []);
                    ctx.strokeStyle = item.marginColor || item.color;
                    ctx.lineWidth = 1;
                    ctx.strokeRect(s(item.x) - padding, s(item.y) - (item.fontSize || 16) * scale, boxWidth + padding * 2, totalHeight + padding * 2);
                    ctx.setLineDash([]);
                }

                ctx.fillStyle = item.color;
                wrappedLines.forEach((line, i) => {
                    ctx.fillText(line, s(item.x), s(item.y) + i * lineHeight);
                });
            }
            ctx.setLineDash([]);

            // Draw index number if Objects panel is open
            if (showObjectsPanel && idx) {
                const pos = getObjectCenter(item);
                ctx.fillStyle = '#fbbf24';
                ctx.font = 'bold 12px Arial';
                ctx.beginPath();
                ctx.arc(s(pos.x), s(pos.y), 12, 0, 2 * Math.PI);
                ctx.fill();
                ctx.fillStyle = '#000';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(idx.toString(), s(pos.x), s(pos.y));
                ctx.textAlign = 'start';
                ctx.textBaseline = 'alphabetic';
            }
        });

        // Shape preview
        if (shapePreview) {
            ctx.setLineDash(lineStyle === 'dotted' ? [5, 5] : lineStyle === 'dashed' ? [10, 10] : []);
            ctx.strokeStyle = penColor;
            ctx.lineWidth = penSize * scale;
            if (shapePreview.type === 'line') {
                ctx.beginPath();
                ctx.moveTo(s(shapePreview.start.x), s(shapePreview.start.y));
                ctx.lineTo(s(shapePreview.end.x), s(shapePreview.end.y));
                ctx.stroke();
            } else if (shapePreview.type === 'rect') {
                ctx.beginPath();
                ctx.rect(s(shapePreview.start.x), s(shapePreview.start.y), s(shapePreview.end.x - shapePreview.start.x), s(shapePreview.end.y - shapePreview.start.y));
                ctx.stroke();
            } else if (shapePreview.type === 'circle') {
                const rx = Math.abs(shapePreview.end.x - shapePreview.start.x) / 2;
                const ry = Math.abs(shapePreview.end.y - shapePreview.start.y) / 2;
                const cx = shapePreview.start.x + (shapePreview.end.x - shapePreview.start.x) / 2;
                const cy = shapePreview.start.y + (shapePreview.end.y - shapePreview.start.y) / 2;
                ctx.beginPath();
                ctx.ellipse(s(cx), s(cy), Math.max(s(rx), 1), Math.max(s(ry), 1), 0, 0, 2 * Math.PI);
                ctx.stroke();
            }
            ctx.setLineDash([]);
        }

        // Live preview of rough bezier while drawing
        if (roughBezier.length > 1) {
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = penColor + '80'; // 50% opacity
            ctx.lineWidth = penSize * scale;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(s(roughBezier[0].x), s(roughBezier[0].y));
            for (let i = 1; i < roughBezier.length; i++) {
                ctx.lineTo(s(roughBezier[i].x), s(roughBezier[i].y));
            }
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // Bezier points
        if (bezierPoints.length > 0) {
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = penColor;
            ctx.lineWidth = penSize * scale;
            ctx.beginPath();
            ctx.moveTo(s(bezierPoints[0].x), s(bezierPoints[0].y));
            bezierPoints.forEach(p => ctx.lineTo(s(p.x), s(p.y)));
            ctx.stroke();
            ctx.setLineDash([]);
            bezierPoints.forEach((pt, i) => {
                ctx.beginPath();
                ctx.arc(s(pt.x), s(pt.y), 6, 0, 2 * Math.PI);
                ctx.fillStyle = i === 0 ? '#0f0' : i === bezierPoints.length - 1 ? '#f00' : '#08f';
                ctx.fill();
            });
        }

        // Bookmarks
        bookmarks.filter(b => b.page === pageNumber).forEach(bm => {
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.moveTo(s(bm.x), s(bm.y) - 20);
            ctx.lineTo(s(bm.x) + 10, s(bm.y));
            ctx.lineTo(s(bm.x) - 10, s(bm.y));
            ctx.closePath();
            ctx.fill();
        });

        // Draw selection box and handles for selected object
        if (selectedObject) {
            const bounds = getObjectBounds(selectedObject);
            if (bounds) {
                ctx.strokeStyle = '#3b82f6';
                ctx.lineWidth = 2;
                ctx.setLineDash([4, 4]);
                ctx.strokeRect(s(bounds.x), s(bounds.y), s(bounds.width), s(bounds.height));
                ctx.setLineDash([]);

                // Draw resize handles (corners) - not for text objects
                if (selectedObject.type !== 'text') {
                    const handleSize = 8;
                    const handles = [
                        { x: bounds.x, y: bounds.y, cursor: 'nw' },
                        { x: bounds.x + bounds.width, y: bounds.y, cursor: 'ne' },
                        { x: bounds.x, y: bounds.y + bounds.height, cursor: 'sw' },
                        { x: bounds.x + bounds.width, y: bounds.y + bounds.height, cursor: 'se' },
                    ];
                    handles.forEach(h => {
                        ctx.fillStyle = '#fff';
                        ctx.strokeStyle = '#3b82f6';
                        ctx.lineWidth = 2;
                        ctx.fillRect(s(h.x) - handleSize / 2, s(h.y) - handleSize / 2, handleSize, handleSize);
                        ctx.strokeRect(s(h.x) - handleSize / 2, s(h.y) - handleSize / 2, handleSize, handleSize);
                    });
                }

                // Draw delete button - increased size for better clickability
                const deleteBtnSize = 24;
                const deleteX = s(bounds.x + bounds.width) + 18;
                const deleteY = s(bounds.y) - 18;

                ctx.fillStyle = '#ef4444';
                ctx.beginPath();
                ctx.arc(deleteX, deleteY, deleteBtnSize / 2, 0, 2 * Math.PI);
                ctx.fill();

                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(deleteX - 4, deleteY - 4);
                ctx.lineTo(deleteX + 4, deleteY + 4);
                ctx.moveTo(deleteX + 4, deleteY - 4);
                ctx.lineTo(deleteX - 4, deleteY + 4);
                ctx.stroke();

                // Draw edit button for text - larger and more visible
                if (selectedObject.type === 'text') {
                    const editBtnSize = 24;
                    const editY = s(bounds.y) + 18;
                    const editX = s(bounds.x + bounds.width) + 18;
                    ctx.fillStyle = '#3b82f6';
                    ctx.beginPath();
                    ctx.arc(editX, editY, editBtnSize / 2, 0, 2 * Math.PI);
                    ctx.fill();
                    // Draw pencil icon (larger and clearer)
                    ctx.strokeStyle = '#fff';
                    ctx.lineWidth = 2.5;
                    ctx.beginPath();
                    ctx.moveTo(editX - 4, editY + 4);
                    ctx.lineTo(editX + 4, editY - 4);
                    ctx.stroke();
                    // Pencil tip
                    ctx.beginPath();
                    ctx.arc(editX - 4, editY + 4, 2, 0, 2 * Math.PI);
                    ctx.fillStyle = '#fff';
                    ctx.fill();
                }
            }
        }
    }, [strokes, pageNumber, shapePreview, bezierPoints, roughBezier, penColor, penSize, bookmarks, lineStyle, showObjectsPanel, getAllObjects, scale, selectedObject]);

    const getObjectCenter = (item) => {
        if (item.type === 'stroke' && item.points?.length > 0) {
            const xs = item.points.map(p => p.x), ys = item.points.map(p => p.y);
            return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
        }
        if (item.type === 'line' || item.type === 'rect' || item.type === 'circle') {
            return { x: (item.start.x + item.end.x) / 2, y: (item.start.y + item.end.y) / 2 };
        }
        if (item.type === 'text') return { x: item.x, y: item.y };
        if (item.type === 'bezier' && item.points?.length >= 2) {
            const xs = item.points.map(p => p.x), ys = item.points.map(p => p.y);
            return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
        }
        return { x: 50, y: 50 };
    };

    const getObjectBounds = (item) => {
        if (!item) return null;
        if (item.type === 'stroke' && item.points?.length > 0) {
            const xs = item.points.map(p => p.x), ys = item.points.map(p => p.y);
            return { x: Math.min(...xs) - 5, y: Math.min(...ys) - 5, width: Math.max(...xs) - Math.min(...xs) + 10, height: Math.max(...ys) - Math.min(...ys) + 10 };
        }
        if (item.type === 'line' || item.type === 'rect' || item.type === 'circle') {
            const minX = Math.min(item.start.x, item.end.x), minY = Math.min(item.start.y, item.end.y);
            const maxX = Math.max(item.start.x, item.end.x), maxY = Math.max(item.start.y, item.end.y);
            return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
        }
        if (item.type === 'text') {
            // Estimate bounds based on text length and font size
            // This is an approximation since we don't have canvas context here easily
            // For better accuracy, we'd need to measure text, but for hit detection this is usually okay
            const h = (item.fontSize || 16);
            const w = item.width || (item.text.length * (h * 0.6));
            const lines = item.text.split('\n').length;
            // If wrapping is enabled (width set), estimate height based on char count
            const estimatedLines = item.width ? Math.ceil((item.text.length * (h * 0.6)) / item.width) : lines;

            return { x: item.x - 5, y: item.y - h, width: w + 10, height: (estimatedLines * h * 1.2) + 10 };
        }
        if (item.type === 'bezier' && item.points?.length >= 2) {
            const xs = item.points.map(p => p.x), ys = item.points.map(p => p.y);
            return { x: Math.min(...xs) - 5, y: Math.min(...ys) - 5, width: Math.max(...xs) - Math.min(...xs) + 10, height: Math.max(...ys) - Math.min(...ys) + 10 };
        }
        return null;
    };

    const getSelectionAction = (x, y, item) => {
        const bounds = getObjectBounds(item);
        if (!bounds) return null;

        // Tolerance in screen pixels (visual size)
        // We divide by scale because x, y and bounds are normalized
        const tolerance = 15 / scale; // Increased for better clickability

        // Check resize handles (not for text - removed per user request)
        if (item.type !== 'text') {
            const handles = [
                { x: bounds.x, y: bounds.y, name: 'resize-nw' },
                { x: bounds.x + bounds.width, y: bounds.y, name: 'resize-ne' },
                { x: bounds.x, y: bounds.y + bounds.height, name: 'resize-sw' },
                { x: bounds.x + bounds.width, y: bounds.y + bounds.height, name: 'resize-se' },
            ];

            for (const h of handles) {
                if (Math.abs(x - h.x) < tolerance && Math.abs(y - h.y) < tolerance) return h.name;
            }
        }

        // Check delete button (positioned to the right of the object, above) - increased hit area
        const deleteBtn = { x: bounds.x + bounds.width + 18 / scale, y: bounds.y - 18 / scale };
        if (Math.abs(x - deleteBtn.x) < tolerance * 1.2 && Math.abs(y - deleteBtn.y) < tolerance * 1.2) return 'delete';

        // Check edit button for text (to the right of object, below delete button) - increased hit area
        if (item.type === 'text') {
            const editBtn = { x: bounds.x + bounds.width + 18 / scale, y: bounds.y + 18 / scale };
            if (Math.abs(x - editBtn.x) < tolerance * 1.2 && Math.abs(y - editBtn.y) < tolerance * 1.2) return 'edit';
        }

        // If clicking inside the selected object bounds, allow move
        if (x >= bounds.x && x <= bounds.x + bounds.width &&
            y >= bounds.y && y <= bounds.y + bounds.height) {
            return 'move';
        }

        return null;
    };

    useEffect(() => { redrawCanvas(); }, [redrawCanvas]);

    // Resize canvas when visual scale changes to keep annotations aligned during zoom
    useEffect(() => {
        const el = pageContainerRef.current?.querySelector('.react-pdf__Page');
        const c = canvasRef.current;
        if (el && c && renderScale > 0) {
            const visualScale = scale / renderScale;
            c.width = el.offsetWidth * visualScale;
            c.height = el.offsetHeight * visualScale;
            redrawCanvas();
        }
    }, [scale, renderScale, redrawCanvas]);

    const getCanvasCoords = (e) => {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return null;
        // Return coordinates normalized to scale 1.0
        return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
    };

    const findObjectAt = (x, y) => {
        const pageStrokes = strokes[pageNumber] || [];
        for (let i = pageStrokes.length - 1; i >= 0; i--) {
            const item = pageStrokes[i];
            // Use bounds for all objects - clicking anywhere in bounds selects
            const bounds = getObjectBounds(item);
            if (bounds) {
                const hit = x >= bounds.x && x <= bounds.x + bounds.width &&
                    y >= bounds.y && y <= bounds.y + bounds.height;
                if (hit) return item;
            }
        }
        return null;
    };

    const eraseAtPoint = (x, y) => {
        setStrokes(prev => {
            const pageStrokes = prev[pageNumber] || [];
            const newStrokes = pageStrokes.filter(item => {
                if (item.type === 'stroke') return !item.points?.some(p => Math.sqrt((p.x - x) ** 2 + (p.y - y) ** 2) < eraserSize);
                const center = getObjectCenter(item);
                return Math.sqrt((center.x - x) ** 2 + (center.y - y) ** 2) > eraserSize;
            });
            return { ...prev, [pageNumber]: newStrokes };
        });
    };

    const handleMouseDown = (e) => {
        const coords = getCanvasCoords(e);
        if (!coords) return;
        const { x, y } = coords;

        // Mark that user has interacted with PDF area (for toolbar auto-hide)
        if (!hasInteracted) setHasInteracted(true);

        // Explicitly check if any menu is open and if the click is outside it (canvas click)
        // If so, just close the menus and return. This ensures the click is consumed by "dismissal" and doesn't trigger tools.
        if (showToolsPanel || showBookmarksPanel || showObjectsPanel || showShapeMenu || showTextMenu) {
            if (showToolsPanel) setShowToolsPanel(false);
            if (showBookmarksPanel) setShowBookmarksPanel(false);
            if (showObjectsPanel) setShowObjectsPanel(false);
            if (showShapeMenu) setShowShapeMenu(null);
            if (showTextMenu) setShowTextMenu(null);
            return;
        }

        // If text input is open and we click outside it, save and close it
        if (textInput && !e.target.closest('.text-input-container')) {
            handleTextSubmit();
            return; // Don't process this click further
        }

        // Right-click shows context menu
        if (e.button === 2) {
            const obj = findObjectAt(x, y);
            if (obj) {
                e.preventDefault();
                setShowShapeMenu({ obj, x: e.clientX, y: e.clientY });
                return;
            }
        }

        // When no tool is active, handle object selection and dragging
        if (!activeTool) {
            // Check if clicking on resize handle or delete button of selected object
            if (selectedObject) {
                const bounds = getObjectBounds(selectedObject);
                if (bounds) {
                    // Use SCREEN coordinates for button hit detection (matches drawing exactly)
                    const rect = canvasRef.current?.getBoundingClientRect();
                    if (rect) {
                        const screenX = e.clientX - rect.left;
                        const screenY = e.clientY - rect.top;

                        // Delete button: drawn at (s(bounds.x + bounds.width) + 18, s(bounds.y) - 18)
                        const deleteBtnX = (bounds.x + bounds.width) * scale + 18;
                        const deleteBtnY = bounds.y * scale - 18;
                        if (Math.abs(screenX - deleteBtnX) < 18 && Math.abs(screenY - deleteBtnY) < 18) {
                            deleteObject(pageNumber, selectedObject.id);
                            setSelectedObject(null);
                            return;
                        }

                        // Edit button for text: drawn at (s(bounds.x + bounds.width) + 18, s(bounds.y) + 18)
                        if (selectedObject.type === 'text') {
                            const editBtnX = (bounds.x + bounds.width) * scale + 18;
                            const editBtnY = bounds.y * scale + 18;
                            // Increased hit area to 24px for better clickability
                            if (Math.abs(screenX - editBtnX) < 24 && Math.abs(screenY - editBtnY) < 24) {
                                // Trigger text editing
                                setTextInput({
                                    id: selectedObject.id,
                                    x: selectedObject.x,
                                    y: selectedObject.y,
                                    text: selectedObject.text,
                                    fontSize: selectedObject.fontSize,
                                    width: selectedObject.width,
                                    color: selectedObject.color,
                                    bgEnabled: selectedObject.bgEnabled,
                                    bgColor: selectedObject.bgColor,
                                    margin: selectedObject.margin,
                                    marginColor: selectedObject.marginColor
                                });
                                setSelectedObject(null);
                                return;
                            }
                        }
                    }
                }

                // Fall back to getSelectionAction for resize handles and move
                const action = getSelectionAction(x, y, selectedObject);
                if (action && action.startsWith('resize-')) {
                    setDragMode('resize');
                    setResizeHandle(action.replace('resize-', ''));
                    setDragStart({ x, y });
                    isDrawingRef.current = true;
                    return;
                }
                if (action === 'move') {
                    setDragMode('move');
                    setDragStart({ x, y });
                    isDrawingRef.current = true;
                    return;
                }
            }

            // Check if clicking on an object
            const obj = findObjectAt(x, y);
            if (obj) {
                e.preventDefault();
                setSelectedObject(obj);
                setDragMode('move');
                setDragStart({ x, y });
                isDrawingRef.current = true;
                return;
            } else {
                // Clicking on empty area deselects
                setSelectedObject(null);
                setDragMode(null);
            }
        }

        if (activeTool === 'pen') {
            isDrawingRef.current = true;
            currentStrokeRef.current = [{ x, y }];
            lastPointRef.current = { x, y };
        } else if (activeTool === 'eraser') {
            isDrawingRef.current = true;
            eraseAtPoint(x, y);
        } else if (['line', 'circle', 'rect'].includes(activeTool)) {
            setShapeStart({ x, y });
            isDrawingRef.current = true;
        } else if (activeTool === 'bezier') {
            if (bezierPoints.length === 0) {
                isDrawingRef.current = true;
                setRoughBezier([{ x, y }]);
            } else {
                for (let i = 0; i < bezierPoints.length; i++) {
                    if (Math.sqrt((bezierPoints[i].x - x) ** 2 + (bezierPoints[i].y - y) ** 2) < 12) {
                        setDraggingPoint(i);
                        isDrawingRef.current = true;
                        return;
                    }
                }
                finishBezier();
            }
        } else if (activeTool === 'text') {
            e.preventDefault(); // Prevent focus stealing
            // Ensure we don't already have input open
            if (!textInput) {
                setTextInput({ x, y, text: '' });
            }
        } else if (addingBookmark) {
            setBookmarks(prev => [...prev, { id: Date.now(), page: pageNumber, x, y, label: bookmarkLabel || `Page ${pageNumber}` }]);
            setAddingBookmark(false);
            setBookmarkLabel('');
        }
    };

    const handleCanvasMouseMove = (e) => {
        const coords = getCanvasCoords(e);
        if (!coords) return;
        const { x, y } = coords;

        // Update cursor style based on hover
        // Show proper cursors when no tool is active for better UX
        if (!activeTool && !dragMode) {
            let newCursor = 'default';
            const obj = findObjectAt(x, y);

            if (selectedObject) {
                const action = getSelectionAction(x, y, selectedObject);
                if (action && action.startsWith('resize-')) {
                    newCursor = `${action.replace('resize-', '')}-resize`;
                } else if (action === 'delete' || action === 'edit') {
                    newCursor = 'pointer';
                } else if (action === 'move') {
                    newCursor = 'move';
                } else if (obj) {
                    newCursor = 'pointer';
                }
            } else if (obj) {
                newCursor = 'pointer';
            }
            if (canvasCursor !== newCursor) setCanvasCursor(newCursor);
        }

        // Handle object dragging (move or resize)
        if (dragMode && isDrawingRef.current && dragStart && selectedObject) {
            const dx = x - dragStart.x;
            const dy = y - dragStart.y;

            setStrokes(prev => {
                const pageStrokes = prev[pageNumber] || [];
                return {
                    ...prev,
                    [pageNumber]: pageStrokes.map(item => {
                        if (item.id !== selectedObject.id) return item;

                        if (dragMode === 'move') {
                            // Move the object
                            if (item.type === 'stroke') {
                                return { ...item, points: item.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
                            }
                            if (['line', 'rect', 'circle'].includes(item.type)) {
                                return { ...item, start: { x: item.start.x + dx, y: item.start.y + dy }, end: { x: item.end.x + dx, y: item.end.y + dy } };
                            }
                            if (item.type === 'text') {
                                return { ...item, x: item.x + dx, y: item.y + dy };
                            }
                            if (item.type === 'bezier') {
                                return { ...item, points: item.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
                            }
                        } else if (dragMode === 'resize') {
                            // Resize the object
                            const bounds = getObjectBounds(item);
                            if (!bounds) return item;

                            // Determine current visual bounds
                            const minX = bounds.x;
                            const maxX = bounds.x + bounds.width;
                            const minY = bounds.y;
                            const maxY = bounds.y + bounds.height;

                            let newMinX = minX, newMaxX = maxX, newMinY = minY, newMaxY = maxY;

                            if (resizeHandle.includes('w')) newMinX += dx;
                            if (resizeHandle.includes('e')) newMaxX += dx;
                            if (resizeHandle.includes('n')) newMinY += dy;
                            if (resizeHandle.includes('s')) newMaxY += dy;

                            const newWidth = newMaxX - newMinX;
                            const newHeight = newMaxY - newMinY;

                            // Prevent collapsing
                            if (newWidth < 5 || newHeight < 5) return item;

                            const scaleX = newWidth / bounds.width;
                            const scaleY = newHeight / bounds.height;

                            if (item.type === 'stroke') {
                                return {
                                    ...item,
                                    points: item.points.map(p => ({
                                        x: newMinX + (p.x - minX) * scaleX,
                                        y: newMinY + (p.y - minY) * scaleY
                                    }))
                                };
                            }

                            if (['rect', 'circle', 'line'].includes(item.type)) {
                                // Determine which point is which (to preserve direction)
                                const startIsLeft = item.start.x === Math.min(item.start.x, item.end.x);
                                const startIsTop = item.start.y === Math.min(item.start.y, item.end.y);

                                let newStart = {
                                    x: startIsLeft ? newMinX : newMaxX,
                                    y: startIsTop ? newMinY : newMaxY
                                };
                                let newEnd = {
                                    x: startIsLeft ? newMaxX : newMinX,
                                    y: startIsTop ? newMaxY : newMinY
                                };
                                return { ...item, start: newStart, end: newEnd };
                            }

                            if (item.type === 'bezier') {
                                return {
                                    ...item,
                                    points: item.points.map(p => ({
                                        x: newMinX + (p.x - minX) * scaleX,
                                        y: newMinY + (p.y - minY) * scaleY
                                    }))
                                };
                            }

                            if (item.type === 'text') {
                                // For text, resize width (height scales with text)
                                return { ...item, x: newMinX + 5, width: newWidth - 10 };
                            }

                            return item;
                        }
                        return item;
                    })
                };
            });

            setDragStart({ x, y });
            // Sync selectedObject with updated strokes to keep selection box in sync
            // Use setTimeout to read after React state update
            setTimeout(() => {
                const currentStrokes = strokes[pageNumber] || [];
                const updated = currentStrokes.find(s => s.id === selectedObject.id);
                if (updated) setSelectedObject(updated);
            }, 0);
            return;
        }

        if (activeTool === 'pen' && isDrawingRef.current) {
            currentStrokeRef.current.push({ x, y });
            const ctx = canvasRef.current?.getContext('2d');
            if (ctx && lastPointRef.current) {
                ctx.beginPath();
                ctx.strokeStyle = penColor;
                ctx.lineWidth = penSize * scale;
                ctx.lineCap = 'round';
                // Draw at scaled coordinates for display
                ctx.moveTo(lastPointRef.current.x * scale, lastPointRef.current.y * scale);
                ctx.lineTo(x * scale, y * scale);
                ctx.stroke();
            }
            lastPointRef.current = { x, y };
        } else if (activeTool === 'eraser' && isDrawingRef.current) {
            eraseAtPoint(x, y);
            redrawCanvas();
        } else if (['line', 'circle', 'rect'].includes(activeTool) && shapeStart && isDrawingRef.current) {
            setShapePreview({ type: activeTool, start: shapeStart, end: { x, y } });
        } else if (activeTool === 'bezier') {
            if (isDrawingRef.current && roughBezier.length > 0 && draggingPoint === null) {
                setRoughBezier(prev => [...prev, { x, y }]);
            } else if (draggingPoint !== null && isDrawingRef.current) {
                setBezierPoints(prev => { const n = [...prev]; n[draggingPoint] = { x, y }; return n; });
            }
        }
    };

    const handleDoubleClick = (e) => {
        const coords = getCanvasCoords(e);
        if (!coords) return;
        const { x, y } = coords;

        const obj = findObjectAt(x, y);
        if (obj && obj.type === 'text') {
            setTextInput({
                id: obj.id,
                x: obj.x,
                y: obj.y,
                text: obj.text,
                fontSize: obj.fontSize,
                width: obj.width,
                color: obj.color,
                bgEnabled: obj.bgEnabled,
                bgColor: obj.bgColor,
                margin: obj.margin,
                marginColor: obj.marginColor
            });
            setSelectedObject(null);
        }
    };

    const handleMouseUp = () => {
        // Stop dragging
        if (dragMode) {
            setDragMode(null);
            setDragStart(null);
            setResizeHandle(null);
            isDrawingRef.current = false;
            return;
        }

        if (activeTool === 'pen' && isDrawingRef.current && currentStrokeRef.current.length > 1) {
            addAnnotation({ type: 'stroke', points: [...currentStrokeRef.current], color: penColor, size: penSize, lineStyle });
            // Keep tool selected - user deselects via toolbar
        }
        if (['line', 'circle', 'rect'].includes(activeTool) && shapeStart && shapePreview) {
            // Compute fill color with opacity
            const computedFillColor = fillColor + Math.round(fillOpacity * 2.55).toString(16).padStart(2, '0');
            addAnnotation({ type: activeTool, start: shapeStart, end: shapePreview.end, color: penColor, size: penSize, fill: fillShape, fillColor: computedFillColor, lineStyle });
            setShapeStart(null);
            setShapePreview(null);
            // Keep tool selected - user deselects via toolbar
        }
        if (activeTool === 'bezier' && isDrawingRef.current && roughBezier.length > 3 && draggingPoint === null) {
            // Calculate total curve length
            let curveLength = 0;
            for (let i = 1; i < roughBezier.length; i++) {
                const dx = roughBezier[i].x - roughBezier[i - 1].x;
                const dy = roughBezier[i].y - roughBezier[i - 1].y;
                curveLength += Math.sqrt(dx * dx + dy * dy);
            }

            // Calculate number of control points based on length (1 point per ~30px, min 3, max 20)
            const pointDensity = 30; // pixels per control point
            const targetPoints = Math.max(3, Math.min(20, Math.ceil(curveLength / pointDensity)));

            const pts = [];
            const step = Math.max(1, Math.floor(roughBezier.length / targetPoints));
            for (let i = 0; i < roughBezier.length; i += step) pts.push(roughBezier[i]);
            // Always include the last point
            if (pts.length > 0 && roughBezier.length > 0) {
                const lastPt = roughBezier[roughBezier.length - 1];
                const existingLast = pts[pts.length - 1];
                if (existingLast.x !== lastPt.x || existingLast.y !== lastPt.y) {
                    pts.push(lastPt);
                }
            }
            setBezierPoints(pts);
            setRoughBezier([]);
        }
        if (draggingPoint !== null) setDraggingPoint(null);
        isDrawingRef.current = false;
        currentStrokeRef.current = [];
        lastPointRef.current = null;
    };

    const addAnnotation = (item) => {
        const enriched = { ...item, id: Date.now() };
        setStrokes(prev => ({ ...prev, [pageNumber]: [...(prev[pageNumber] || []), enriched] }));
        setUndoStack(prev => [...prev, { type: 'add', page: pageNumber, item: enriched }]);
        setRedoStack([]);
    };

    const finishBezier = () => {
        if (bezierPoints.length >= 2) {
            addAnnotation({ type: 'bezier', points: [...bezierPoints], color: penColor, size: penSize, lineStyle });
        }
        setBezierPoints([]);
        // Keep tool selected - user deselects via toolbar
    };

    const handleUndo = () => {
        if (undoStack.length === 0) return;
        const last = undoStack[undoStack.length - 1];
        setUndoStack(prev => prev.slice(0, -1));
        if (last.type === 'add') {
            setStrokes(prev => ({ ...prev, [last.page]: (prev[last.page] || []).filter(s => s.id !== last.item.id) }));
            setRedoStack(prev => [...prev, last]);
        }
    };

    const handleRedo = () => {
        if (redoStack.length === 0) return;
        const last = redoStack[redoStack.length - 1];
        setRedoStack(prev => prev.slice(0, -1));
        if (last.type === 'add') {
            setStrokes(prev => ({ ...prev, [last.page]: [...(prev[last.page] || []), last.item] }));
            setUndoStack(prev => [...prev, last]);
        }
    };

    const handleTextSubmit = () => {
        if (textInput) {
            if (textInput.text.trim()) {
                if (textInput.id) {
                    // Update existing text - preserve all properties, just update text
                    setStrokes(prev => {
                        const page = prev[pageNumber] || [];
                        return {
                            ...prev,
                            [pageNumber]: page.map(item => item.id === textInput.id ? { ...item, text: textInput.text } : item)
                        };
                    });
                } else {
                    // Add new
                    addAnnotation({ type: 'text', x: textInput.x, y: textInput.y, text: textInput.text, color: fontColor, fontSize, bgEnabled: textBgEnabled, bgColor: textBgColor, margin: textMargin, marginColor: textMarginColor });
                }
            } else if (textInput.id) {
                // If editing existing text and cleared it, delete the object
                deleteObject(pageNumber, textInput.id);
            }
        }
        setTextInput(null);
    };

    const deleteObject = (page, id) => setStrokes(prev => ({ ...prev, [page]: (prev[page] || []).filter(s => s.id !== id) }));
    const deleteBookmark = (id) => setBookmarks(prev => prev.filter(b => b.id !== id));
    const updateBookmarkLabel = (id, label) => { setBookmarks(prev => prev.map(b => b.id === id ? { ...b, label } : b)); setEditingBookmarkId(null); };

    const moveObject = (obj, dx, dy) => {
        setStrokes(prev => {
            const page = prev[pageNumber] || [];
            return {
                ...prev, [pageNumber]: page.map(item => {
                    if (item.id !== obj.id) return item;
                    if (item.type === 'stroke') return { ...item, points: item.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
                    if (['line', 'rect', 'circle'].includes(item.type)) return { ...item, start: { x: item.start.x + dx, y: item.start.y + dy }, end: { x: item.end.x + dx, y: item.end.y + dy } };
                    if (item.type === 'text') {
                        if (textInput && textInput.id === item.id) return item; // Don't move if editing
                        return { ...item, x: item.x + dx, y: item.y + dy };
                    }
                    if (item.type === 'bezier') return { ...item, points: item.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
                    return item;
                })
            };
        });
    };

    const resizeObject = (obj, factor) => {
        setStrokes(prev => {
            const page = prev[pageNumber] || [];
            return {
                ...prev, [pageNumber]: page.map(item => {
                    if (item.id !== obj.id) return item;
                    const c = getObjectCenter(item);
                    if (['rect', 'circle'].includes(item.type)) {
                        const nw = (item.end.x - item.start.x) * factor;
                        const nh = (item.end.y - item.start.y) * factor;
                        return { ...item, start: { x: c.x - nw / 2, y: c.y - nh / 2 }, end: { x: c.x + nw / 2, y: c.y + nh / 2 } };
                    }
                    if (item.type === 'stroke' || item.type === 'bezier') {
                        return {
                            ...item,
                            points: item.points.map(p => ({
                                x: c.x + (p.x - c.x) * factor,
                                y: c.y + (p.y - c.y) * factor
                            }))
                        };
                    }
                    return item;
                })
            };
        });
    };


    const changePage = (off) => { setPageNumber(p => { const n = Math.min(Math.max(1, p + off), numPages); updateBookProgress(book.id, n); return n; }); };
    const goToPage = (p) => { setPageNumber(p); updateBookProgress(book.id, p); };
    const toggleFullscreen = () => { if (!document.fullscreenElement) { containerRef.current?.requestFullscreen(); setIsFullscreen(true); } else { document.exitFullscreen(); setIsFullscreen(false); } };
    const handlePageRender = () => {
        const el = pageContainerRef.current?.querySelector('.react-pdf__Page');
        const c = canvasRef.current;
        if (el && c) {
            // Canvas should match the VISUAL size (after CSS transform), not the rendered size
            const visualScale = scale / renderScale;
            c.width = el.offsetWidth * visualScale;
            c.height = el.offsetHeight * visualScale;
            // Calculate base size at scale 1.0 for coordinate normalization
            if (basePageSizeRef.current.width === 0) {
                basePageSizeRef.current = { width: el.offsetWidth / renderScale, height: el.offsetHeight / renderScale };
            }
            redrawCanvas();
        }
    };
    const handleZoomSubmit = () => { const v = parseInt(zoomInputValue); if (!isNaN(v) && v >= 25 && v <= 400) setScale(v / 100); else setZoomInputValue(Math.round(scale * 100).toString()); };
    const handleToolsClick = () => {
        const newState = !showToolsPanel;
        setShowToolsPanel(newState);
        if (newState) {
            setShowBookmarksPanel(false);
            setShowObjectsPanel(false);
        }
    };

    useEffect(() => {
        const handleKey = (e) => {
            if (textInput) return;
            if (e.key === 'ArrowRight') changePage(1);
            if (e.key === 'ArrowLeft') changePage(-1);
            if (e.key === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey) { e.preventDefault(); handleUndo(); }
            if ((e.key === 'y' && (e.ctrlKey || e.metaKey)) || (e.key === 'z' && e.ctrlKey && e.shiftKey)) { e.preventDefault(); handleRedo(); }
            if (e.key === 'Escape') {
                if (activeTool) { setActiveTool(null); setBezierPoints([]); }
                else if (selectedObject) { setSelectedObject(null); }
                else saveAndClose();
            }
            if (e.key === 'Enter' && activeTool === 'bezier' && bezierPoints.length >= 2) finishBezier();
            if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObject) {
                deleteObject(pageNumber, selectedObject.id);
                setSelectedObject(null);
            }
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [numPages, activeTool, textInput, bezierPoints, selectedObject, pageNumber]);

    const getToolIcon = () => {
        if (!activeTool) return null;
        const icons = { pen: Pencil, eraser: Eraser, text: Type, line: Minus, rect: Square, circle: Circle, bezier: PenTool };
        return icons[activeTool] || null;
    };
    const ActiveToolIcon = getToolIcon();

    const colors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#000000', '#ffffff'];
    // eslint-disable-next-line no-unused-vars
    const ToolBtn = ({ tool, icon: ToolIcon, label }) => (<button onClick={() => { setActiveTool(activeTool === tool ? null : tool); setBezierPoints([]); }} className={`flex items-center gap-2 px-3 py-2 rounded-lg w-full ${activeTool === tool ? 'bg-primary text-white' : 'hover:bg-zinc-700'}`}><ToolIcon size={16} /><span className="text-sm">{label}</span></button>);

    return (
        <div ref={containerRef} className="fixed inset-0 z-50 bg-zinc-900 flex flex-col" onMouseMove={handleMouseMove} onContextMenu={(e) => e.preventDefault()}>
            {/* Toolbar - auto-hide like Windows taskbar */}
            <div className={`fixed top-0 left-0 right-0 z-[200] transition-transform duration-200 ${toolbarVisible ? 'translate-y-0' : '-translate-y-full'}`} onMouseEnter={handleToolbarEnter} onMouseLeave={handleToolbarLeave} style={{ cursor: 'default' }}>
                <div className="bg-zinc-900/95 backdrop-blur border-b border-zinc-700 px-4 py-2">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span className="font-medium truncate max-w-[200px] text-sm">{book.title}</span>
                            <div className="flex items-center gap-1 ml-2">
                                <button onClick={() => changePage(-1)} disabled={pageNumber <= 1} className="p-1 hover:bg-zinc-700 rounded disabled:opacity-30"><ChevronLeft size={14} /></button>
                                <input type="text" value={pageInputValue} onChange={(e) => setPageInputValue(e.target.value)} onBlur={() => { const v = parseInt(pageInputValue); if (!isNaN(v) && v >= 1 && v <= numPages) goToPage(v); else setPageInputValue(pageNumber.toString()); }} onKeyDown={(e) => { if (e.key === 'Enter') { const v = parseInt(pageInputValue); if (!isNaN(v) && v >= 1 && v <= numPages) goToPage(v); else setPageInputValue(pageNumber.toString()); e.target.blur(); } }} className="w-8 text-xs text-center bg-zinc-800 border border-zinc-600 rounded px-1 py-0.5" />
                                <span className="text-xs text-zinc-400">/ {numPages || '-'}</span>
                                <button onClick={() => changePage(1)} disabled={pageNumber >= numPages} className="p-1 hover:bg-zinc-700 rounded disabled:opacity-30"><ChevronRight size={14} /></button>
                            </div>
                        </div>

                        <div className="flex items-center gap-1">
                            {/* Tools */}
                            <div className="relative" data-tool-panel>
                                <button onClick={handleToolsClick} className={`flex items-center gap-1 px-2 py-1.5 rounded ${showToolsPanel || activeTool ? 'bg-primary text-white' : 'hover:bg-zinc-700'}`}>
                                    <Pencil size={16} /><span className="text-xs">Tools</span>{ActiveToolIcon && <><span className="text-zinc-400 mx-1">|</span><ActiveToolIcon size={14} /></>}
                                </button>
                                {showToolsPanel && (
                                    <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 bg-zinc-800 border border-zinc-600 rounded-lg p-2 w-60 shadow-xl z-[300] max-h-[70vh] overflow-y-auto">
                                        <ToolBtn tool="pen" icon={Pencil} label="Pen" />
                                        <ToolBtn tool="eraser" icon={Eraser} label="Eraser" />
                                        <ToolBtn tool="text" icon={Type} label="Text" />
                                        <ToolBtn tool="line" icon={Minus} label="Line" />
                                        <ToolBtn tool="rect" icon={Square} label="Rectangle" />
                                        <ToolBtn tool="circle" icon={Circle} label="Circle" />
                                        <ToolBtn tool="bezier" icon={PenTool} label="Curve" />
                                        {activeTool && <hr className="my-2 border-zinc-600" />}
                                        {activeTool && activeTool !== 'eraser' && (
                                            <div className="space-y-2 p-2">
                                                <div className="flex flex-wrap gap-1">{colors.map(c => (<button key={c} onClick={() => activeTool === 'text' ? setFontColor(c) : setPenColor(c)} className={`w-5 h-5 rounded-full border-2 ${(activeTool === 'text' ? fontColor : penColor) === c ? 'border-white' : 'border-transparent'}`} style={{ backgroundColor: c }} />))}<input type="color" value={activeTool === 'text' ? fontColor : penColor} onChange={(e) => activeTool === 'text' ? setFontColor(e.target.value) : setPenColor(e.target.value)} className="w-5 h-5 rounded cursor-pointer" /></div>
                                                {activeTool !== 'text' && (<><div className="flex items-center gap-2"><span className="text-xs text-zinc-400">Size:</span><input type="range" min={1} max={20} value={penSize} onChange={(e) => setPenSize(+e.target.value)} className="flex-1 h-1" /></div></>)}
                                                {['line', 'bezier'].includes(activeTool) && (<div className="flex items-center gap-2 text-xs"><span className="text-zinc-400">Style:</span><select value={lineStyle} onChange={(e) => setLineStyle(e.target.value)} className="bg-zinc-700 rounded px-1"><option value="solid">Solid</option><option value="dotted">Dotted</option><option value="dashed">Dashed</option></select></div>)}
                                                {['rect', 'circle'].includes(activeTool) && (<><div className="flex items-center gap-2 text-xs"><span className="text-zinc-400">Margin:</span><select value={lineStyle} onChange={(e) => setLineStyle(e.target.value)} className="bg-zinc-700 rounded px-1"><option value="solid">Solid</option><option value="dotted">Dotted</option><option value="dashed">Dashed</option></select></div><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={fillShape} onChange={(e) => setFillShape(e.target.checked)} /> Fill</label>{fillShape && (<><div className="flex items-center gap-2"><span className="text-xs text-zinc-400">Fill:</span><input type="color" value={fillColor} onChange={(e) => setFillColor(e.target.value)} className="w-6 h-6 rounded cursor-pointer" /></div><div className="flex items-center gap-2"><span className="text-xs text-zinc-400">Opacity:</span><input type="range" min={0} max={100} value={fillOpacity} onChange={(e) => setFillOpacity(+e.target.value)} className="flex-1 h-1" /><span className="text-xs">{fillOpacity}%</span></div></>)}</>)}
                                                {activeTool === 'text' && (
                                                    <div className="space-y-2">
                                                        <div className="flex items-center gap-2"><span className="text-xs text-zinc-400">Size:</span><input type="number" min={8} max={72} value={fontSize} onChange={(e) => setFontSize(+e.target.value)} className="w-12 bg-zinc-700 rounded px-1 text-xs" /></div>
                                                        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={textBgEnabled} onChange={(e) => setTextBgEnabled(e.target.checked)} /> Background</label>
                                                        {textBgEnabled && (<div className="flex items-center gap-2"><span className="text-xs text-zinc-400">Color:</span><input type="color" value={textBgColor} onChange={(e) => setTextBgColor(e.target.value)} className="w-6 h-6 rounded cursor-pointer" /></div>)}
                                                        <div className="flex items-center gap-2 text-xs"><span className="text-zinc-400">Margin:</span><select value={textMargin} onChange={(e) => setTextMargin(e.target.value)} className="bg-zinc-700 rounded px-1"><option value="none">None</option><option value="solid">Solid</option><option value="dotted">Dotted</option><option value="dashed">Dashed</option></select></div>
                                                        {textMargin !== 'none' && (<div className="flex items-center gap-2"><span className="text-xs text-zinc-400">M. Color:</span><input type="color" value={textMarginColor} onChange={(e) => setTextMarginColor(e.target.value)} className="w-6 h-6 rounded cursor-pointer" /></div>)}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                        {activeTool === 'eraser' && (<div className="p-2"><div className="flex items-center gap-2"><span className="text-xs text-zinc-400">Size:</span><input type="range" min={10} max={50} value={eraserSize} onChange={(e) => setEraserSize(+e.target.value)} className="flex-1 h-1" /></div></div>)}

                                    </div>
                                )}
                            </div>

                            <button onClick={handleUndo} disabled={undoStack.length === 0} className="p-2 hover:bg-zinc-700 rounded disabled:opacity-30"><Undo size={16} /></button>
                            <button onClick={handleRedo} disabled={redoStack.length === 0} className="p-2 hover:bg-zinc-700 rounded disabled:opacity-30"><Redo size={16} /></button>

                            {selectedObject && (
                                <button onClick={() => { deleteObject(pageNumber, selectedObject.id); setSelectedObject(null); }} className="p-2 hover:bg-red-500/20 text-red-400 hover:text-red-300 rounded" title="Delete Selected">
                                    <Trash2 size={16} />
                                </button>
                            )}

                            {/* Objects */}
                            <div className="relative" data-objects-panel>
                                <button onClick={() => {
                                    const newState = !showObjectsPanel;
                                    setShowObjectsPanel(newState);
                                    if (newState) {
                                        setShowToolsPanel(false);
                                        setShowBookmarksPanel(false);
                                    }
                                }} className={`flex items-center gap-1 px-2 py-1.5 rounded ${showObjectsPanel ? 'bg-primary text-white' : 'hover:bg-zinc-700'}`}><Layers size={16} /><span className="text-xs">Objects</span></button>
                                {showObjectsPanel && (
                                    <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 bg-zinc-800 border border-zinc-600 rounded-lg p-3 w-72 shadow-xl z-[300] max-h-80 overflow-y-auto">
                                        <div className="font-medium text-sm mb-2">Objects ({getAllObjects().length})</div>
                                        {getAllObjects().length === 0 ? <p className="text-xs text-zinc-400">No objects</p> : (
                                            <div className="space-y-1">{getAllObjects().map(obj => (
                                                <div key={obj.id} className="flex items-center justify-between p-2 rounded hover:bg-zinc-700 group text-xs">
                                                    <button onClick={() => { goToPage(obj.page); setShowObjectsPanel(false); }} className="flex-1 text-left flex items-center gap-2">
                                                        <span className="bg-yellow-500 text-black rounded-full w-5 h-5 flex items-center justify-center font-bold text-[10px]">{obj.index}</span>
                                                        <div><div className="font-medium capitalize">{obj.type}</div><div className="text-zinc-400">Page {obj.page}</div></div>
                                                    </button>
                                                    <button onClick={() => deleteObject(obj.page, obj.id)} className="p-1 hover:bg-red-500 rounded opacity-0 group-hover:opacity-100"><Trash2 size={12} /></button>
                                                </div>
                                            ))}</div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Bookmarks */}
                            <div className="relative" data-bookmark-panel>
                                <button onClick={() => {
                                    const newState = !showBookmarksPanel;
                                    setShowBookmarksPanel(newState);
                                    if (newState) {
                                        setShowToolsPanel(false);
                                        setShowObjectsPanel(false);
                                    }
                                }} className={`flex items-center gap-1 px-2 py-1.5 rounded ${showBookmarksPanel ? 'bg-yellow-500 text-black' : 'hover:bg-zinc-700'}`}>{bookmarks.length > 0 ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}<span className="text-xs">{bookmarks.length}</span></button>
                                {showBookmarksPanel && (
                                    <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 bg-zinc-800 border border-zinc-600 rounded-lg p-3 w-64 shadow-xl z-[300] max-h-80 overflow-y-auto">
                                        <div className="flex items-center justify-between mb-2"><span className="font-medium text-sm">Bookmarks</span><button onClick={() => {
                                            setAddingBookmark(true);
                                            setShowBookmarksPanel(false);
                                            setShowToolsPanel(false);
                                            setShowObjectsPanel(false);
                                            setActiveTool(null);
                                            setSelectedObject(null);
                                        }} className="text-xs px-2 py-1 bg-yellow-500 text-black rounded">+Add</button></div>
                                        {bookmarks.length === 0 ? <p className="text-xs text-zinc-400">No bookmarks</p> : (
                                            <div className="space-y-1">{bookmarks.map(bm => (
                                                <div key={bm.id} className="flex items-center justify-between p-2 rounded hover:bg-zinc-700 group text-xs">
                                                    {editingBookmarkId === bm.id ? (<input autoFocus className="flex-1 bg-zinc-900 border border-zinc-600 rounded px-1 text-sm mr-2" defaultValue={bm.label} onKeyDown={(e) => { if (e.key === 'Enter') updateBookmarkLabel(bm.id, e.target.value); if (e.key === 'Escape') setEditingBookmarkId(null); }} onBlur={(e) => updateBookmarkLabel(bm.id, e.target.value)} />) : (<button onClick={() => { goToPage(bm.page); setShowBookmarksPanel(false); }} className="text-left flex-1"><div className="font-medium">{bm.label}</div><div className="text-zinc-400">Page {bm.page}</div></button>)}
                                                    <div className="flex gap-1 opacity-0 group-hover:opacity-100"><button onClick={() => setEditingBookmarkId(bm.id)} className="p-1 hover:bg-blue-500 rounded"><Pencil size={12} /></button><button onClick={() => deleteBookmark(bm.id)} className="p-1 hover:bg-red-500 rounded"><Trash2 size={12} /></button></div>
                                                </div>
                                            ))}</div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-1">

                            <button onClick={() => setScale(s => Math.max(0.25, s - 0.1))} className="p-2 hover:bg-zinc-700 rounded"><ZoomOut size={16} /></button>
                            <input type="text" value={zoomInputValue} onChange={(e) => setZoomInputValue(e.target.value)} onBlur={handleZoomSubmit} onKeyDown={(e) => e.key === 'Enter' && handleZoomSubmit()} className="w-12 text-xs text-center bg-zinc-800 border border-zinc-600 rounded px-1 py-1" /><span className="text-xs">%</span>
                            <button onClick={() => setScale(s => Math.min(4, s + 0.1))} className="p-2 hover:bg-zinc-700 rounded"><ZoomIn size={16} /></button>

                            <button onClick={() => setInvertColors(!invertColors)} className={`p-2 rounded ${invertColors ? 'bg-amber-500 text-black' : 'hover:bg-zinc-700'}`} title="Invert Colors"><Contrast size={16} /></button>
                            <button onClick={() => {
                                const newState = !showSidemap;
                                setShowSidemap(newState);
                            }} className={`p-2 rounded ${showSidemap ? 'bg-blue-500 text-white' : 'hover:bg-zinc-700'}`} title="Book-Map"><LayoutGrid size={16} /></button>
                            <div className="w-px h-6 bg-zinc-600 mx-1" />
                            {isPDFWindow && <button onClick={() => { try { window.require('electron').ipcRenderer.send('minimize-window'); } catch { console.log('Minimize not available'); } }} className="p-2 hover:bg-zinc-700 rounded" title="Minimize"><Minus size={16} /></button>}
                            <button onClick={toggleFullscreen} className="p-2 hover:bg-zinc-700 rounded" title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}>{isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
                            <button onClick={saveAndClose} className="p-2 hover:bg-zinc-700 rounded" title="Close"><X size={18} /></button>
                        </div>
                    </div>
                </div>
            </div>
            {/* Sidemap + PDF container */}
            <div className="flex-1 flex overflow-hidden">
                {/* Sidemap panel */}
                {showSidemap && numPages && (
                    <div className="w-40 bg-zinc-900 border-r border-zinc-700 overflow-y-auto flex-shrink-0 pt-2 pb-4">
                        <div className="flex flex-col items-center gap-2 px-2">
                            {Array.from({ length: numPages }, (_, i) => i + 1).map(pageNum => (
                                <LazyThumbnail
                                    key={pageNum}
                                    pageNum={pageNum}
                                    fileData={fileData}
                                    isActive={pageNum === pageNumber}
                                    onClick={() => goToPage(pageNum)}
                                />
                            ))}
                        </div>
                    </div>
                )}
                {/* PDF */}
                <div className="flex-1 overflow-auto flex justify-center items-start pt-4 p-8 bg-zinc-950">
                    {!fileData ? <div className="text-zinc-400 p-8">Loading...</div> : error ? (<div className="text-red-400 text-center p-8"><p className="font-bold">Failed to load</p><p className="text-sm mt-2">{error}</p></div>) : (
                        <div ref={pageContainerRef} className="relative inline-block">
                            <div style={{
                                ...(invertColors ? { filter: 'invert(1) hue-rotate(180deg)' } : {}),
                                // CSS transform for instant zoom feedback, PDF renders at renderScale for quality
                                transform: `scale(${scale / renderScale})`,
                                transformOrigin: 'top left',
                                transition: scale === renderScale ? 'none' : 'transform 0.05s ease-out'
                            }}>
                                <Document file={fileData} onLoadSuccess={handleDocumentLoad} onLoadError={(e) => setError(e.message)} loading={<div className="text-zinc-400 p-8">Rendering...</div>}>
                                    <Page pageNumber={pageNumber} scale={renderScale} renderTextLayer={false} renderAnnotationLayer={false} className="bg-white shadow-2xl" onRenderSuccess={handlePageRender} />
                                </Document>
                            </div>
                            <canvas ref={canvasRef} className="absolute top-0 left-0" style={{ cursor: (showToolsPanel || showBookmarksPanel || showObjectsPanel || showShapeMenu || showTextMenu) ? 'default' : (activeTool === 'eraser' ? 'none' : activeTool === 'pen' ? 'none' : activeTool === 'text' ? 'text' : canvasCursor), pointerEvents: 'auto' }} onMouseDown={handleMouseDown} onMouseMove={handleCanvasMouseMove} onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp} onDoubleClick={handleDoubleClick} />
                            {textInput && (
                                <div className="absolute z-20 text-input-container" style={{ left: textInput.x * scale, top: (textInput.y - (textInput.fontSize || fontSize)) * scale }}>
                                    <textarea
                                        ref={textAreaRef}
                                        value={textInput.text}
                                        autoFocus
                                        onChange={(e) => setTextInput({ ...textInput, text: e.target.value })}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Escape') setTextInput(null);
                                        }}
                                        onBlur={handleTextSubmit}
                                        className="px-2 py-1 border-2 border-blue-500 rounded min-w-[100px] resize"
                                        style={{
                                            fontSize: (textInput.fontSize || fontSize),
                                            color: (textInput.color || fontColor),
                                            backgroundColor: (textInput.bgEnabled !== undefined ? textInput.bgEnabled : textBgEnabled) ? (textInput.bgColor || textBgColor) : 'white',
                                            minHeight: '1.5em',
                                            overflow: 'hidden'
                                        }}
                                    />
                                </div>
                            )}

                            {/* HTML overlay buttons for selected text object - much more reliable than canvas hit detection */}
                            {selectedObject && selectedObject.type === 'text' && !textInput && (() => {
                                const bounds = getObjectBounds(selectedObject);
                                if (!bounds) return null;
                                const btnX = (bounds.x + bounds.width) * scale + 18;
                                const deleteY = bounds.y * scale - 18;
                                const editY = bounds.y * scale + 18;
                                return (
                                    <>
                                        {/* Delete button */}
                                        <button
                                            className="absolute z-30 w-6 h-6 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center text-white font-bold text-sm shadow-lg"
                                            style={{ left: btnX - 12, top: deleteY - 12 }}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                deleteObject(pageNumber, selectedObject.id);
                                                setSelectedObject(null);
                                            }}
                                        >×</button>
                                        {/* Edit button */}
                                        <button
                                            className="absolute z-30 w-6 h-6 rounded-full bg-blue-500 hover:bg-blue-600 flex items-center justify-center text-white shadow-lg"
                                            style={{ left: btnX - 12, top: editY - 12 }}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setTextInput({
                                                    id: selectedObject.id,
                                                    x: selectedObject.x,
                                                    y: selectedObject.y,
                                                    text: selectedObject.text,
                                                    fontSize: selectedObject.fontSize,
                                                    width: selectedObject.width,
                                                    color: selectedObject.color,
                                                    bgEnabled: selectedObject.bgEnabled,
                                                    bgColor: selectedObject.bgColor,
                                                    margin: selectedObject.margin,
                                                    marginColor: selectedObject.marginColor
                                                });
                                                setSelectedObject(null);
                                            }}
                                        ><Pencil size={12} /></button>
                                    </>
                                );
                            })()}
                        </div>
                    )}
                </div>

                {/* Custom cursor for eraser - hide when in toolbar area or when any menu is open */}
                {activeTool === 'eraser' && cursorPos.y > 70 && !showToolsPanel && !showBookmarksPanel && !showObjectsPanel && !showShapeMenu && !showTextMenu && (<div className="fixed pointer-events-none z-[300]" style={{ left: cursorPos.x, top: cursorPos.y, transform: 'translate(-50%, -50%)' }}><div className="rounded-full border-2 border-red-500 bg-red-500/20" style={{ width: eraserSize * 2, height: eraserSize * 2 }} /></div>)}
                {/* Custom cursor for pen - hide when in toolbar area or when any menu is open */}
                {activeTool === 'pen' && cursorPos.y > 70 && !showToolsPanel && !showBookmarksPanel && !showObjectsPanel && !showShapeMenu && !showTextMenu && (<div className="fixed pointer-events-none z-[300]" style={{ left: cursorPos.x, top: cursorPos.y, transform: 'translate(-50%, -50%)' }}><div className="rounded-full" style={{ width: Math.max(4, penSize * scale), height: Math.max(4, penSize * scale), backgroundColor: penColor }} /></div>)}

                {/* Shape context menu */}
                {showShapeMenu && (<div data-shape-menu className="fixed bg-zinc-800 border border-zinc-600 rounded-lg shadow-xl z-[400] p-1" style={{ left: showShapeMenu.x, top: showShapeMenu.y }}>
                    <button onClick={() => { moveObject(showShapeMenu.obj, 20, 0); setShowShapeMenu(null); }} className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded w-full text-left text-sm"><Move size={14} />Move Right</button>
                    <button onClick={() => { moveObject(showShapeMenu.obj, 0, -20); setShowShapeMenu(null); }} className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded w-full text-left text-sm"><Move size={14} />Move Up</button>
                    {['rect', 'circle', 'stroke', 'bezier', 'text'].includes(showShapeMenu.obj.type) && (<><button onClick={() => { resizeObject(showShapeMenu.obj, 1.2); setShowShapeMenu(null); }} className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded w-full text-left text-sm"><Maximize size={14} />Resize +20%</button><button onClick={() => { resizeObject(showShapeMenu.obj, 0.8); setShowShapeMenu(null); }} className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded w-full text-left text-sm"><Minimize2 size={14} />Resize -20%</button></>)}
                    <button onClick={() => { deleteObject(pageNumber, showShapeMenu.obj.id); setShowShapeMenu(null); }} className="flex items-center gap-2 px-3 py-2 hover:bg-red-500 rounded w-full text-left text-sm text-red-400"><Trash2 size={14} />Delete</button>
                </div>)}

                {/* Text context menu */}
                {showTextMenu && (<div data-text-menu className="fixed bg-zinc-800 border border-zinc-600 rounded-lg shadow-xl z-[400] p-1" style={{ left: showTextMenu.x, top: showTextMenu.y }}>
                    <button onClick={() => { setTextInput({ x: showTextMenu.obj.x, y: showTextMenu.obj.y, text: showTextMenu.obj.text, id: showTextMenu.obj.id, width: showTextMenu.obj.width, fontSize: showTextMenu.obj.fontSize, color: showTextMenu.obj.color, bgEnabled: showTextMenu.obj.bgEnabled, bgColor: showTextMenu.obj.bgColor, margin: showTextMenu.obj.margin, marginColor: showTextMenu.obj.marginColor }); setShowTextMenu(null); }} className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded w-full text-left text-sm"><Edit3 size={14} />Edit Text</button>
                    <button onClick={() => { setSelectedObject(showTextMenu.obj); setDragMode('move'); setShowTextMenu(null); }} className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded w-full text-left text-sm"><Move size={14} />Move</button>
                    <button onClick={() => { deleteObject(pageNumber, showTextMenu.obj.id); setShowTextMenu(null); }} className="flex items-center gap-2 px-3 py-2 hover:bg-red-500 rounded w-full text-left text-sm text-red-400"><Trash2 size={14} />Delete</button>
                </div>)}

                {addingBookmark && (<div className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-yellow-500 text-black px-4 py-2 rounded-full text-sm z-50 flex items-center gap-2"><input type="text" value={bookmarkLabel} onChange={(e) => setBookmarkLabel(e.target.value)} placeholder="Name..." className="px-2 py-1 rounded text-sm bg-white/80 w-24" /><span>Click PDF</span><button onClick={() => setAddingBookmark(false)} className="hover:bg-yellow-600 p-1 rounded">✕</button></div>)}
                {activeTool && !showToolsPanel && (<div className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-primary/90 text-white px-4 py-2 rounded-full text-sm z-40">{activeTool === 'pen' && '✏️ Draw'}{activeTool === 'eraser' && '🧹 Eraser'}{activeTool === 'text' && '📝 Click to type'}{activeTool === 'line' && '📏 Drag'}{activeTool === 'rect' && '⬜ Drag'}{activeTool === 'circle' && '⭕ Drag'}{activeTool === 'bezier' && (bezierPoints.length > 0 ? 'Adjust, Enter to finish' : 'Draw rough line')}</div>)}
            </div>
        </div>
    );
};

export default PDFReader;
