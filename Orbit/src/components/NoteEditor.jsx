import React, { useState, useEffect, useRef, useCallback, useMemo, memo } from 'react';
import {
    X, Minus, Maximize2, Minimize2, Save,
    Pencil, Eraser, Type, Minus as LineIcon, Square, Circle, Triangle,
    PenTool, Image, Mic, Undo, Redo, ChevronDown,
    Trash2, Move, Volume2, Play, Pause, StopCircle, AlertTriangle,
    Layers, Bookmark, Maximize, Contrast, Edit3, ExternalLink,
    Upload, MoreHorizontal, BookmarkCheck, ZoomIn, ZoomOut, MousePointer2, BoxSelect,
    ArrowUp, ArrowDown, Bold, Italic, Underline, Palette, Edit2, Settings, Copy, RotateCw, PauseCircle, Download, Grid, Check, Clipboard, ClipboardPaste, List, Hash, FilePlus, Eye, RotateCcw, Camera,
    Wrench, Clock
} from 'lucide-react';
import { useUndoRedo } from '../hooks/useUndoRedo';

const CLIPBOARD_OBJ_MARKER = '::JSM_OBJ::';
import { getNoteContent, saveNoteContent, saveNoteContentAsync, flushSave, saveNoteSnapshots, getNoteDir, updateNote } from '../utils/store';
import fixWebmDuration from 'fix-webm-duration';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { PdfCanvasAdapter } from '../utils/PdfCanvasAdapter';
import { throttleRAF, createRAFBatcher } from '../utils/throttle';
import { getPerformanceEngine } from '../utils/PerformanceEngine';
import fontMeasureCache from '../utils/FontMeasureCache';
import { CharStyleStore } from '../utils/CharStyleStore';
import { GapBuffer } from '../utils/GapBuffer';

// SAFE IPC HELPER
const getIpcRenderer = () => {
    try {
        if (window.electron && window.electron.ipcRenderer) return window.electron.ipcRenderer;
        const { ipcRenderer } = window.require('electron');
        return ipcRenderer;
    } catch {
        console.warn('Electron IPC not available');
        return null;
    }
};

import { createPortal } from 'react-dom';
import NoteLoadingScreen from './NoteLoadingScreen';

// (Abbreviated, but we need to target the block)
// I will target the imports specifically and then the useEffects.
// Since file is large, I should do imports separate or together?
// I can do multiple chunks.


// Error Boundary Component
export class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null, errorInfo: null };
    }

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error, errorInfo) {
        this.setState({ error, errorInfo });
        console.error("NoteEditor Error:", error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="h-screen w-screen bg-zinc-900 text-white p-8 flex flex-col items-center justify-center">
                    <AlertTriangle size={48} className="text-red-500 mb-4" />
                    <h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
                    <div className="bg-zinc-800 p-4 rounded overflow-auto max-w-full text-left font-mono text-sm border border-zinc-700">
                        <p className="text-red-400 mb-2">{this.state.error && this.state.error.toString()}</p>
                        <pre className="text-zinc-500">{this.state.errorInfo && this.state.errorInfo.componentStack}</pre>
                    </div>
                </div>
            );
        }
        return this.props.children;
    }
}



// Hex to RGB conversion
const hexToRgb = (hex) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
    } : { r: 0, g: 0, b: 0 };
};

// RGB to Hex conversion
const rgbToHex = (r, g, b) => {
    return '#' + [r, g, b].map(x => {
        const hex = Math.max(0, Math.min(255, x)).toString(16);
        return hex.length === 1 ? '0' + hex : hex;
    }).join('');
};

// HSL Conversions for gradient colour theme
const rgbToHsl = (r, g, b) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;
    if (max === min) { h = s = 0; }
    else {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
            case g: h = ((b - r) / d + 2) / 6; break;
            case b: h = ((r - g) / d + 4) / 6; break;
            default: h = 0;
        }
    }
    return { h: h * 360, s: s * 100, l: l * 100 };
};

const hslToHex = (h, s, l) => {
    h /= 360; s /= 100; l /= 100;
    let r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
        const hue2rgb = (p, q, t) => {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        r = hue2rgb(p, q, h + 1 / 3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1 / 3);
    }
    return rgbToHex(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255));
};

// Original preset colour stops (exact colours from before theme feature)
const originalPresetColours = {
    nightSky: ['#0f0c29', '#302b63', '#24243e'],
    sunsetGlow: ['#ff3399', '#ff1744', '#ff6600', '#ffaa00', '#cc33ff', '#9933ff'],
    oceanWaves: ['#00cccc', '#00b8d4', '#0099cc', '#3399cc', '#4da6cc'],
    tropical: ['#e61a58', '#ff6600', '#ffcc00', '#009966', '#00bcd4', '#2196f3'],
    pastelDream: ['#e89ca8', '#f5c8a8', '#a8d8c8', '#a8c8e8', '#c8a8e8', '#e8a8d8']
};

// Generate 6 gradient colours from a single theme colour based on preset pattern
// Each preset has a different hue offset pattern for variety
const generateGradientColours = (themeHex, preset, defaultTheme) => {
    // If theme matches default, return original hardcoded colours for exact match
    if (themeHex.toLowerCase() === defaultTheme?.toLowerCase() && originalPresetColours[preset]) {
        return originalPresetColours[preset];
    }

    const rgb = hexToRgb(themeHex);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);

    // Define hue offsets for each preset (creates different color harmony patterns)
    const presetPatterns = {
        simple: [0, 30], // Analogous (2 colors)
        nightSky: [0, 15, 30], // Triadic dark (3 stops)
        sunsetGlow: [0, 30, 60, 90, 180, 210], // Warm spread (6 stops)
        oceanWaves: [0, 10, 20, 30, 40], // Cool analogous (5 stops)
        tropical: [0, 50, 70, 140, 180, 210], // Rainbow spread (6 stops)
        pastelDream: [0, 40, 120, 180, 240, 300], // Full spectrum pastel (6 stops)
    };

    const pattern = presetPatterns[preset] || presetPatterns.simple;

    // Generate colours by shifting hue and adjusting saturation/lightness
    return pattern.map((offset, i) => {
        let newH = (hsl.h + offset) % 360;
        // Vary saturation and lightness slightly for depth
        let newS = Math.min(100, Math.max(20, hsl.s + (i % 2 === 0 ? 5 : -5)));
        let newL = Math.min(85, Math.max(25, hsl.l + (i * 3 - pattern.length * 1.5)));
        return hslToHex(newH, newS, newL);
    });
};

// Get default theme colour for each preset (matches original hardcoded preset first colour)
const getPresetDefaultTheme = (preset) => {
    const defaults = {
        simple: '#667eea',
        nightSky: '#0f0c29', // Original: #0f0c29 -> #302b63 -> #24243e
        sunsetGlow: '#ff3399', // Original: hsl(330, 100%, 60%)
        oceanWaves: '#00cccc', // Original: hsl(180, 100%, 40%)
        tropical: '#e61a58', // Original: hsl(340, 100%, 55%)
        pastelDream: '#e89ca8' // Original: hsl(350, 75%, 75%)
    };
    return defaults[preset] || '#667eea';
};

// Helper: Create linear gradient matching CSS angles
const createCSSGradient = (ctx, x, y, width, height, angleInDegrees) => {
    // CSS gradient angles start from bottom-to-top (0deg) and go clockwise
    const angleRad = (angleInDegrees - 90) * (Math.PI / 180);
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    // Calculate distance from center to corner to ensure gradient covers entirely
    const length = Math.abs(halfWidth * Math.cos(angleRad)) + Math.abs(halfHeight * Math.sin(angleRad));
    const startX = x + halfWidth - Math.cos(angleRad) * length;
    const startY = y + halfHeight - Math.sin(angleRad) * length;
    const endX = x + halfWidth + Math.cos(angleRad) * length;
    const endY = y + halfHeight + Math.sin(angleRad) * length;
    return ctx.createLinearGradient(startX, startY, endX, endY);
};

// mm-to-px conversion at 96 DPI (web standard): 1mm ≈ 3.7795px
const MM_TO_PX = 96 / 25.4;

// Safety limits to prevent infinite page creation from corrupted data
const MAX_PAGES = 100; // Maximum allowed pages
const MAX_LOGICAL_HEIGHT = 200000; // Maximum content height in logical pixels (~100 pages)


// RGB Input Component - Color wheel + editable RGB fields with labels
const RGBInput = ({ value, onChange, label }) => {
    const rgb = hexToRgb(value);

    const handleChange = (channel, newValue) => {
        const num = parseInt(newValue) || 0;
        const clamped = Math.max(0, Math.min(255, num));
        const newRgb = { ...rgb, [channel]: clamped };
        onChange(rgbToHex(newRgb.r, newRgb.g, newRgb.b));
    };

    return (
        <div className="mb-3">
            {label && <div className="text-xs text-zinc-400 mb-2">{label}</div>}
            <div className="flex items-center gap-3">
                {/* Color Wheel Picker */}
                <div className="relative w-10 h-10 rounded-lg overflow-hidden border-2 border-zinc-600 shadow-inner flex-shrink-0">
                    <input
                        type="color"
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        className="absolute -top-2 -left-2 w-14 h-14 p-0 cursor-pointer"
                        title="Click to open color picker"
                    />
                </div>
                {/* RGB Fields with Labels */}
                <div className="flex gap-2 flex-1">
                    {[{ key: 'r', label: 'R' }, { key: 'g', label: 'G' }, { key: 'b', label: 'B' }].map(({ key, label: channelLabel }) => (
                        <div key={key} className="flex-1">
                            <label className="text-[10px] text-zinc-500 font-semibold block text-center mb-0.5">{channelLabel}</label>
                            <input
                                type="number"
                                min={0}
                                max={255}
                                value={rgb[key]}
                                onChange={(e) => handleChange(key, e.target.value)}
                                className="w-full bg-zinc-800 border border-zinc-600 rounded px-1 py-1 text-sm text-zinc-200 text-center outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/50 transition-all"
                            />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

const RecordingTimer = memo(({ startTime, accumulatedTime, isPaused }) => {
    const [elapsed, setElapsed] = useState(0);

    useEffect(() => {
        if (isPaused || !startTime) {
            return;
        }

        let animationId;
        const update = () => {
            setElapsed(Date.now() - startTime);
            animationId = requestAnimationFrame(update);
        };
        update();
        return () => cancelAnimationFrame(animationId);
    }, [isPaused, startTime]);

    // If paused or stopped, elapsed relevant to current session is effectively 0 for display purposes
    // (Actual time is stored in accumulatedTime)
    const currentElapsed = (isPaused || !startTime) ? 0 : elapsed;
    const totalTime = accumulatedTime + currentElapsed;
    const totalSeconds = Math.floor(totalTime / 1000);

    return (
        <span className="font-mono tabular-nums font-medium">
            {totalSeconds}s
        </span>
    );
});

// Helper: Distance from point to line segment
const distToSegment = (p, v, w) => {
    const l2 = (w.x - v.x) ** 2 + (w.y - v.y) ** 2;
    if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
    let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
};

const isPointInTriangle = (p, p0, p1, p2) => {
    const A = 0.5 * (-p1.y * p2.x + p0.y * (-p1.x + p2.x) + p0.x * (p1.y - p2.y) + p1.x * p2.y);
    const sign = A < 0 ? -1 : 1;
    const s = (p0.y * p2.x - p0.x * p2.y + (p2.y - p0.y) * p.x + (p0.x - p2.x) * p.y) * sign;
    const t = (p0.x * p1.y - p0.y * p1.x + (p0.y - p1.y) * p.x + (p1.x - p0.x) * p.y) * sign;
    return s > 0 && t > 0 && (s + t) < 2 * A * sign;
};

const isPointInPolygon = (px, py, polygon) => {
    if (!polygon || !polygon.length || polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i].x, yi = polygon[i].y;
        const xj = polygon[j].x, yj = polygon[j].y;
        if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
            inside = !inside;
        }
    }
    return inside;
};

const NoteEditor = memo(({ noteData, onClose }) => {
    const noteId = noteData?.id;



    const contextMenuRef = useRef(null);
    const redrawCanvasRef = useRef(() => { }); // Ref for scroll sync (Unique)
    const redrawBatcherRef = useRef(null); // RAF batcher for throttled redraws during drag
    const lastSavedContentRef = useRef(null); // Ref to track last saved content to prevent redundant saves
    const isJustLoadedRef = useRef(false); // Ref to flag initial load
    const isContentLoadedRef = useRef(false); // CRITICAL: Only allow saving after successful load

    // === CRITICAL FIX: REHYDRATION ===
    // If we are given initial data via props (from URL params), it might be STALE if usage continued in another window.
    // We must try to fetch the LATEST content from disk immediately on mount to be safe.
    useEffect(() => {
        if (noteData?.id && noteData?.notebookId && noteData?.chapterId) {
            try {
                const freshContent = getNoteContent(noteData.notebookId, noteData.chapterId, noteData.id);
                if (freshContent && freshContent.content && Array.isArray(freshContent.content.objects)) {
                    console.log('[NoteEditor] Rehydrated fresh content from disk:', freshContent.content.objects.length, 'objects');
                    setNoteContent(freshContent); // Ensure noteContent is updated as well
                    setObjects(freshContent.content.objects);
                    objectsRef.current = freshContent.content.objects; // Fix: Sync ref immediately
                    if (freshContent.content.typedText) setTypedText(freshContent.content.typedText);
                    // Also sync background settings if they exist
                    if (freshContent.backgroundColor) setBackgroundColor(freshContent.backgroundColor);
                    if (freshContent.patternType) setPatternType(freshContent.patternType);
                    // ... other syncs can go here, but objects/text are critical
                }
            } catch (e) {
                console.warn('[NoteEditor] Failed to rehydrate fresh content, using props:', e);
            }
        }
        isContentLoadedRef.current = true;
    }, [noteData]); // Run once on mount (or if noteData identity changes, though unlikely in this view)

    // PERFORMANCE ENGINE INTEGRATION
    // Start FPS monitoring on mount, stop on unmount for adaptive quality
    const performanceEngineRef = useRef(null);
    useEffect(() => {
        const engine = getPerformanceEngine();
        performanceEngineRef.current = engine;

        // Start FPS monitoring for adaptive quality
        engine.startMonitoring();
        console.log('[NoteEditor] PerformanceEngine monitoring started');

        // Subscribe to Memory Pressure Events
        const memoryManager = engine.getMemoryManager();
        const unsubscribeMemory = memoryManager.subscribe((level) => {
            console.warn(`[NoteEditor] Memory Pressure: ${level}`);

            if (level === 'warning') {
                // Light cleanup: Clear Redo Stack
                if (record && typeof record.clearRedo === 'function') {
                    record.clearRedo();
                }
            }
            else if (level === 'critical' || level === 'emergency') {
                // Aggressive cleanup: Clear clipboard, redo, and preview stash
                setInternalClipboard(null);
                setPreviewStash(null);
                setShapePreview(null);
                setSnapshots(prev => []); // Clear snapshots from memory (they are on disk)

                // Force background cache eviction
                const bgCache = engine.getBackgroundCache();
                if (bgCache) {
                    bgCache.relieveMemoryPressure(level === 'emergency' ? 0.1 : 0.5);
                }
            }
        });

        // Clean up batcher refs
        return () => {
            engine.stopMonitoring();
            unsubscribeMemory();
            if (redrawBatcherRef.current) {
                redrawBatcherRef.current.cancel();
            }
            console.log('[NoteEditor] PerformanceEngine monitoring stopped');
        };
    }, []);





    // Early return removed to fix Hook rules. 
    // We will handle !noteData check in the render return.



    const [noteContent, setNoteContent] = useState(null);
    const [typedText, setTypedText] = useState('');
    const [objects, setObjects] = useState([]);
    const [charStyles, setCharStyles] = useState([]);
    const [backgroundColor, setBackgroundColor] = useState('#000000');
    const [fontSize, setFontSize] = useState(18);
    const [fontColor, setFontColor] = useState('#ffffff');
    const [lineHeight, setLineHeight] = useState(1.6);
    const [fontFamily, setFontFamily] = useState('Segoe UI');
    const [isBold, setIsBold] = useState(false);
    const [isItalic, setIsItalic] = useState(false);
    const [isUnderline, setIsUnderline] = useState(false);
    const [isHighlight, setIsHighlight] = useState(false);
    const [isFormattingShortcutEnabled, setIsFormattingShortcutEnabled] = useState(false);

    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [editableTitle, setEditableTitle] = useState(noteData.title);
    useEffect(() => { setEditableTitle(noteData.title); }, [noteData.title]);

    const handleTitleSave = () => {
        if (editableTitle.trim() && editableTitle !== noteData.title) {
            updateNote(noteData.notebookId, noteData.chapterId, noteId, { title: editableTitle.trim() });
        }
        setIsEditingTitle(false);
    };

    const [bgStyle, setBgStyle] = useState('solid');
    const [patternType, setPatternType] = useState('none');
    const [patternColor, setPatternColor] = useState('#333333');
    const [patternBgColor, setPatternBgColor] = useState('#ffffff');
    const [patternSecondaryColor, setPatternSecondaryColor] = useState('#e5e5e5');
    const [patternSpacingMM, setPatternSpacingMM] = useState(7);
    const [patternSpacingVMM, setPatternSpacingVMM] = useState(7);
    const [patternAngle, setPatternAngle] = useState(45);
    const [patternStrokeWidth, setPatternStrokeWidth] = useState(1);
    const [patternDotRadius, setPatternDotRadius] = useState(1.5);
    const [patternBgType, setPatternBgType] = useState('solid');
    const [patternGradientPreset, setPatternGradientPreset] = useState('simple');
    const [patternGradientStart, setPatternGradientStart] = useState('#ffffff');
    const [patternGradientEnd, setPatternGradientEnd] = useState('#e0e0e0');
    const [patternGradientAngle, setPatternGradientAngle] = useState(180);
    const [patternGradientTheme, setPatternGradientTheme] = useState('#667eea');
    const [gradientStart, setGradientStart] = useState('#0f0c29');
    const [gradientEnd, setGradientEnd] = useState('#16213e');
    const [gradientAngle, setGradientAngle] = useState(135);
    const [gradientPreset, setGradientPreset] = useState('simple');
    const [gradientTheme, setGradientTheme] = useState('#667eea');
    const [bgOpacity, setBgOpacity] = useState(1.0);
    const [pageBackgrounds, setPageBackgrounds] = useState({});
    const [bookmarks, setBookmarks] = useState([]);
    const [minPages, setMinPages] = useState(1);

    // Flag to trigger immediate save after critical operations (delete page, add page)
    const needsImmediateSaveRef = useRef(false);

    // SYNC REF FOR EVENT HANDLERS (Critical for beforeunload)
    const objectsRef = useRef(objects);
    useEffect(() => { objectsRef.current = objects; }, [objects]);

    const typedTextRef = useRef(typedText);
    useEffect(() => { typedTextRef.current = typedText; }, [typedText]);

    // Sync external text changes (like Undo/Redo or network sync) to the uncontrolled textarea
    // CRITICAL: Preserve the current cursor position to prevent the cursor jumping to end-of-text
    // FIX: During fast typing, setTypedText is debounced 150ms, so by the time this effect fires
    // the user has already typed more characters. We must use cursorIndexRef.current (the ground truth
    // kept in sync on every keystroke by handleTextChange) instead of the stale ta.selectionStart.
    useEffect(() => {
        const ta = textAreaRef.current;
        if (!ta || ta.value === typedText) return;
        ta.value = typedText;
        // Use cursorIndexRef as ground truth — it is updated synchronously on every keystroke
        // so it always reflects the ACTUAL current cursor, not the stale pre-debounce position.
        const newLen = typedText.length;
        const correctPos = Math.min(cursorIndexRef.current, newLen);
        ta.selectionStart = correctPos;
        ta.selectionEnd = correctPos;
    }, [typedText]);

    const charStylesRef = useRef([]);
    useEffect(() => { charStylesRef.current = charStyles; }, [charStyles]);

    // PERF: Mutable CharStyleStore backed by charStyles state.
    // Mutations run in O(K) via binary search; state is synced after for React compat.
    const charStyleStoreRef = useRef(null);
    if (!charStyleStoreRef.current) {
        charStyleStoreRef.current = new CharStyleStore(charStyles);
    }
    // Keep store in sync with charStyles from ALL sources (undo/redo, paste, applyTextStyle, etc.)
    // insertStyledChars/deleteStyledChars also call setCharStyles so they're covered too.
    useEffect(() => {
        if (charStyleStoreRef.current) {
            charStyleStoreRef.current.reset(charStyles);
        }
    }, [charStyles]);

    const minPagesRef = useRef(1);
    useEffect(() => { minPagesRef.current = minPages; }, [minPages]);

    const pageBackgroundsRef = useRef({});
    useEffect(() => { pageBackgroundsRef.current = pageBackgrounds; }, [pageBackgrounds]);

    const bookmarksRef = useRef([]);
    useEffect(() => { bookmarksRef.current = bookmarks; }, [bookmarks]);

    const noteDataRef = useRef(noteData);
    useEffect(() => { noteDataRef.current = noteData; }, [noteData]);

    const noteContentRef = useRef(null);
    useEffect(() => { noteContentRef.current = noteContent; }, [noteContent]);

    // Background/Formatting Refs for handleClose
    const backgroundColorRef = useRef('#000000');
    useEffect(() => { backgroundColorRef.current = backgroundColor; }, [backgroundColor]);
    const fontSizeRef = useRef(18);
    useEffect(() => { fontSizeRef.current = fontSize; }, [fontSize]);
    const fontColorRef = useRef('#ffffff');
    useEffect(() => { fontColorRef.current = fontColor; }, [fontColor]);
    const lineHeightRef = useRef(1.6);
    useEffect(() => { lineHeightRef.current = lineHeight; }, [lineHeight]);
    const fontFamilyRef = useRef('Segoe UI');
    useEffect(() => { fontFamilyRef.current = fontFamily; }, [fontFamily]);
    const isBoldRef = useRef(false);
    useEffect(() => { isBoldRef.current = isBold; }, [isBold]);
    const isItalicRef = useRef(false);
    useEffect(() => { isItalicRef.current = isItalic; }, [isItalic]);
    const isUnderlineRef = useRef(false);
    useEffect(() => { isUnderlineRef.current = isUnderline; }, [isUnderline]);
    const isHighlightRef = useRef(false);
    useEffect(() => { isHighlightRef.current = isHighlight; }, [isHighlight]);
    const bgStyleRef = useRef('solid');
    useEffect(() => { bgStyleRef.current = bgStyle; }, [bgStyle]);
    const patternTypeRef = useRef('none');
    useEffect(() => { patternTypeRef.current = patternType; }, [patternType]);
    const patternColorRef = useRef('#333333');
    useEffect(() => { patternColorRef.current = patternColor; }, [patternColor]);
    const patternBgColorRef = useRef('#000000');
    useEffect(() => { patternBgColorRef.current = patternBgColor; }, [patternBgColor]);
    const patternSecondaryColorRef = useRef('#e5e5e5');
    useEffect(() => { patternSecondaryColorRef.current = patternSecondaryColor; }, [patternSecondaryColor]);
    const patternSpacingMMRef = useRef(5);
    useEffect(() => { patternSpacingMMRef.current = patternSpacingMM; }, [patternSpacingMM]);
    const patternSpacingVMMRef = useRef(7);
    useEffect(() => { patternSpacingVMMRef.current = patternSpacingVMM; }, [patternSpacingVMM]);
    const patternAngleRef = useRef(45);
    useEffect(() => { patternAngleRef.current = patternAngle; }, [patternAngle]);
    const patternStrokeWidthRef = useRef(1);
    useEffect(() => { patternStrokeWidthRef.current = patternStrokeWidth; }, [patternStrokeWidth]);
    const patternDotRadiusRef = useRef(1.5);
    useEffect(() => { patternDotRadiusRef.current = patternDotRadius; }, [patternDotRadius]);
    const gradientStartRef = useRef('#0f0c29');
    useEffect(() => { gradientStartRef.current = gradientStart; }, [gradientStart]);
    const gradientEndRef = useRef('#24243e');
    useEffect(() => { gradientEndRef.current = gradientEnd; }, [gradientEnd]);
    const gradientAngleRef = useRef(135);
    useEffect(() => { gradientAngleRef.current = gradientAngle; }, [gradientAngle]);
    const gradientPresetRef = useRef('simple');
    useEffect(() => { gradientPresetRef.current = gradientPreset; }, [gradientPreset]);
    const bgOpacityRef = useRef(1.0);
    useEffect(() => { bgOpacityRef.current = bgOpacity; }, [bgOpacity]);

    const isClosingRef = useRef(false);

    // Save Note Implementation - Ref-Based Consistency
    const saveNote = useCallback((force = false, isSync = false) => {
        const currentNoteData = noteDataRef.current;
        if (!currentNoteData) return;

        const notebookId = currentNoteData.notebookId;
        const chapterId = currentNoteData.chapterId;
        const noteId = currentNoteData.noteId || currentNoteData.id;

        if (!notebookId || !chapterId || !noteId) return;

        const contentToSave = {
            ...(noteContentRef.current || {}),
            backgroundColor: backgroundColorRef.current,
            fontSize: fontSizeRef.current,
            fontColor: fontColorRef.current,
            lineHeight: lineHeightRef.current,
            fontFamily: fontFamilyRef.current,
            bgStyle: bgStyleRef.current,
            patternType: patternTypeRef.current,
            patternColor: patternColorRef.current,
            patternBgColor: patternBgColorRef.current,
            patternSecondaryColor: patternSecondaryColorRef.current,
            patternSpacingMM: patternSpacingMMRef.current,
            patternSpacingVMM: patternSpacingVMMRef.current,
            patternAngle: patternAngleRef.current,
            patternStrokeWidth: patternStrokeWidthRef.current,
            patternDotRadius: patternDotRadiusRef.current,
            gradientStart: gradientStartRef.current,
            gradientEnd: gradientEndRef.current,
            gradientAngle: gradientAngleRef.current,
            gradientPreset: gradientPresetRef.current,
            bgOpacity: bgOpacityRef.current,
            pageBackgrounds: pageBackgroundsRef.current,
            isBold: isBoldRef.current,
            isItalic: isItalicRef.current,
            isUnderline: isUnderlineRef.current,
            isHighlight: isHighlightRef.current,
            content: {
                typedText: typedTextRef.current,
                objects: objectsRef.current,
                charStyles: charStylesRef.current
            },
            bookmarks: bookmarksRef.current,
            minPages: minPagesRef.current,
            modifiedAt: new Date().toISOString()
        };

        if (isSync) {
            saveNoteContent(notebookId, chapterId, noteId, contentToSave);
        } else {
            saveNoteContentAsync(notebookId, chapterId, noteId, contentToSave);
        }

        if (force) {
            if (flushTimeoutRef.current) {
                clearTimeout(flushTimeoutRef.current);
                flushTimeoutRef.current = null;
            }
        }
    }, []); // Refs-only allows safe removal of dependencies

    // Flush any pending debounced save and perform immediate save
    const flushSave = useCallback(() => {
        if (flushTimeoutRef.current) {
            clearTimeout(flushTimeoutRef.current);
            flushTimeoutRef.current = null;
        }
        saveNote(false, true); // Immediate Sync Save
    }, [saveNote]);

    // State variables were moved to the top of the component to fix initialization order.


    // CRITICAL FIX: FLUSH SAVE ON CLOSE
    // Synchronously save content to disk so Main Process 'Scan' sees correct state.
    // Use useLayoutEffect to ensure handler is updated INSTANTLY after render, avoiding 'Ref-Effect' race conditions.
    // UPDATED: Now uses useEffect with refs to handle both Window Close AND Navigation (Unmount)
    // UPDATED: Now uses useEffect with refs to handle both Window Close AND Navigation (Unmount)
    useEffect(() => {
        console.log('[NoteEditor] MOUNTED'); // TRACE MOUNT
        const handleClose = () => {
            // CRITICAL SAFETY GUARD: Do NOT save or cleanup if content was never loaded
            if (!isContentLoadedRef.current) return;
            if (isClosingRef.current) return;
            isClosingRef.current = true;

            const currentNoteData = noteDataRef.current;
            if (!currentNoteData) return;

            const notebookId = currentNoteData.notebookId;
            const chapterId = currentNoteData.chapterId;
            const noteId = currentNoteData.noteId || currentNoteData.id;

            if (notebookId && chapterId && noteId) {
                try {
                    // Construction of final payload using ONLY Ref-based values for window-close safety
                    const finalSaveData = {
                        ...(noteContentRef.current || {}),
                        backgroundColor: backgroundColorRef.current,
                        fontSize: fontSizeRef.current,
                        fontColor: fontColorRef.current,
                        lineHeight: lineHeightRef.current,
                        fontFamily: fontFamilyRef.current,
                        bgStyle: bgStyleRef.current,
                        patternType: patternTypeRef.current,
                        patternColor: patternColorRef.current,
                        patternBgColor: patternBgColorRef.current,
                        patternSecondaryColor: patternSecondaryColorRef.current,
                        patternSpacingMM: patternSpacingMMRef.current,
                        patternSpacingVMM: patternSpacingVMMRef.current,
                        patternAngle: patternAngleRef.current,
                        patternStrokeWidth: patternStrokeWidthRef.current,
                        patternDotRadius: patternDotRadiusRef.current,
                        gradientStart: gradientStartRef.current,
                        gradientEnd: gradientEndRef.current,
                        gradientAngle: gradientAngleRef.current,
                        gradientPreset: gradientPresetRef.current,
                        bgOpacity: bgOpacityRef.current,
                        pageBackgrounds: pageBackgroundsRef.current,
                        isBold: isBoldRef.current,
                        isItalic: isItalicRef.current,
                        isUnderline: isUnderlineRef.current,
                        isHighlight: isHighlightRef.current,
                        content: {
                            typedText: typedTextRef.current,
                            objects: objectsRef.current,
                            charStyles: charStylesRef.current
                        },
                        bookmarks: bookmarksRef.current,
                        minPages: minPagesRef.current,
                        modifiedAt: new Date().toISOString()
                    };

                    saveNoteContent(notebookId, chapterId, noteId, finalSaveData);
                    console.log('[NoteEditor] Final synchronous save completed successfully');
                } catch (e) {
                    console.error('[NoteEditor] Final Save Failed:', e);
                }
            }
        };

        const onBeforeUnload = () => {
            handleClose();
        };

        window.addEventListener('beforeunload', onBeforeUnload);
        // REINFORCEMENT: Direct assignment in case something else clears listeners
        window.onbeforeunload = onBeforeUnload;





        return () => {
            console.log('[NoteEditor] UNMOUNTING. Removing listener.');
            window.removeEventListener('beforeunload', onBeforeUnload);
            window.onbeforeunload = null;

            // DO NOT call handleClose() here - it causes objects to be lost
            // because objectsRef gets cleared during unmount.
            // Auto-save handles saves during normal use; handleClose only for window close.
        };
    }, []); // Empty dependency! Logic relies on refs.



    // Performance Caches
    // lineHeightCacheRef removed (was unused, layout engine uses local or direct calculation now)


    // Background Style State
    // Background Style State (Moved to top)

    // Background Preview & Apply State
    const [previewBgStyle, setPreviewBgStyle] = useState('solid');
    const [previewBgColor, setPreviewBgColor] = useState('#000000');
    const [previewGradientStart, setPreviewGradientStart] = useState('#0f0c29');
    const [previewGradientEnd, setPreviewGradientEnd] = useState('#16213e');
    const [previewGradientAngle, setPreviewGradientAngle] = useState(135);
    const [previewGradientPreset, setPreviewGradientPreset] = useState('simple');
    const [previewGradientTheme, setPreviewGradientTheme] = useState('#667eea'); // Theme colour for presets

    // Restored Pattern State
    const [previewPatternType, setPreviewPatternType] = useState('dots');
    const [previewPatternColor, setPreviewPatternColor] = useState('#333333');
    const [previewPatternBgColor, setPreviewPatternBgColor] = useState('#ffffff');
    const [previewPatternSecondaryColor, setPreviewPatternSecondaryColor] = useState('#e5e5e5');
    const [previewPatternSpacingMM, setPreviewPatternSpacingMM] = useState(7);
    const [previewPatternSpacingVMM, setPreviewPatternSpacingVMM] = useState(7);
    const [previewPatternAngle, setPreviewPatternAngle] = useState(45);
    const [lineSpacingApplyMode, setLineSpacingApplyMode] = useState('all'); // 'all' | 'current' | 'custom'
    const [customLineSpacingPages, setCustomLineSpacingPages] = useState(new Set());
    const [previewPatternStrokeWidth, setPreviewPatternStrokeWidth] = useState(1);
    const [previewPatternDotRadius, setPreviewPatternDotRadius] = useState(1);
    const [previewPatternBgType, setPreviewPatternBgType] = useState('solid'); // 'solid' | 'gradient'
    const [previewPatternGradientPreset, setPreviewPatternGradientPreset] = useState('simple');
    const [previewPatternGradientStart, setPreviewPatternGradientStart] = useState('#ffffff');
    const [previewPatternGradientEnd, setPreviewPatternGradientEnd] = useState('#e0e0e0');
    const [previewPatternGradientAngle, setPreviewPatternGradientAngle] = useState(180);

    const [previewPatternGradientTheme, setPreviewPatternGradientTheme] = useState('#667eea');
    const [previewBgOpacity, setPreviewBgOpacity] = useState(1.0);

    // Font Menu State
    const [fontMenuPos, setFontMenuPos] = useState(null); // null = closed, object = open {top, left, width}

    // Close Font Menu on outside interaction, but Keep Updated on Scroll
    useEffect(() => {
        if (!fontMenuPos) return;

        const menu = document.querySelector('.portal-dropdown-menu');
        const btn = document.getElementById('font-family-dropdown-btn');
        const settingsPanel = document.getElementById('settings-panel-container');

        const updatePosition = () => {
            if (!menu || !btn) return;

            // Get Rects
            const btnRect = btn.getBoundingClientRect();
            const spRect = settingsPanel ? settingsPanel.getBoundingClientRect() : { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };

            // Constrain height strictly to Settings Panel bounds
            const limitBottom = spRect.bottom;
            const spaceInPanel = limitBottom - btnRect.bottom - 12; // 12px buffer
            const spaceOnScreen = window.innerHeight - btnRect.bottom - 12;

            const constrainedHeight = Math.min(spaceInPanel, spaceOnScreen, 250);
            const finalHeight = Math.max(0, constrainedHeight);

            menu.style.top = `${btnRect.bottom + 8}px`;
            menu.style.left = `${btnRect.left}px`;
            menu.style.width = `${btnRect.width}px`;
            menu.style.maxHeight = `${finalHeight}px`;

            // Smart Visibility
            const isVisible = (
                btnRect.top >= spRect.top &&
                btnRect.bottom <= spRect.bottom &&
                btnRect.top >= 60
            );

            if (!isVisible) {
                menu.style.opacity = '0';
                menu.style.pointerEvents = 'none';
            } else {
                menu.style.opacity = '1';
                menu.style.pointerEvents = 'auto';
            }
        };

        const handleInteraction = (e) => {
            if (menu && menu.contains(e.target)) return;
            if (btn && btn.contains(e.target)) return;

            if (settingsPanel && settingsPanel.contains(e.target)) {
                const isContainerClick = e.target === settingsPanel;
                if (isContainerClick) {
                    const rect = settingsPanel.getBoundingClientRect();
                    const isVerticalScrollbar = e.clientX >= rect.right - 20;
                    const isHorizontalScrollbar = e.clientY >= rect.bottom - 20;
                    if (isVerticalScrollbar || isHorizontalScrollbar) return;
                }
            }

            setFontMenuPos(null);
        };

        // Attach listeners
        if (settingsPanel) {
            settingsPanel.addEventListener('scroll', updatePosition);
        }
        window.addEventListener('mousedown', handleInteraction, true);
        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);

        // Initial update
        updatePosition();

        return () => {
            if (settingsPanel) {
                settingsPanel.removeEventListener('scroll', updatePosition);
            }
            window.removeEventListener('mousedown', handleInteraction, true);
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
        };
    }, [fontMenuPos]);

    const [bgApplyMode, setBgApplyMode] = useState('current'); // 'current' | 'all' | 'custom'
    const [saveStatus, setSaveStatus] = useState('saved'); // 'saved' | 'saving'
    const [customPageSelection, setCustomPageSelection] = useState([]);
    const [currentPageIndex, setCurrentPageIndex] = useState(0);
    const [isExporting, setIsExporting] = useState(false); // PDF Export State
    // pageBackgrounds moved to top

    const [showSettingsPanel, setShowSettingsPanel] = useState(false);
    const [zoomLevel, setZoomLevel] = useState(1.0);
    const [zoomInput, setZoomInput] = useState('100%');

    // UI state
    const [isMaximized, setIsMaximized] = useState(false);
    const [toolbarVisible, setToolbarVisible] = useState(true);
    const [showToolsPanel, setShowToolsPanel] = useState(false);

    // Page Management Menu State
    const [pageMenuOpen, setPageMenuOpen] = useState(false);
    const [addPageSubmenu, setAddPageSubmenu] = useState(null); // 'start' | 'between' | 'end' | null
    const [deletePageOpen, setDeletePageOpen] = useState(false);
    const [selectedPagesToDelete, setSelectedPagesToDelete] = useState([]);
    const [inBetweenPageStart, setInBetweenPageStart] = useState(2); // Editable page number for "In Between"

    const [showObjectsPanel, setShowObjectsPanel] = useState(false);
    const [activeTool, setActiveTool] = useState(null);
    const [cursorIndex, setCursorIndex] = useState(0); // Character index in typedText
    const [cursorBlink, setCursorBlink] = useState(true); // Blinking cursor visibility
    const [highlightStart, setHighlightStart] = useState(null);
    const [highlightEnd, setHighlightEnd] = useState(null);
    const [isFocused, setIsFocused] = useState(false);
    const [mousePosition, setMousePosition] = useState(null);
    const [initialGracePeriod, setInitialGracePeriod] = useState(true);

    // Cursor Blink Control
    const blinkIntervalRef = useRef(null);
    const typingIdleRef = useRef(null); // Timer to detect when typing stops
    // Synchronous flag: true = cursor should be painted solid (no blink).
    // Set immediately (not async like setCursorBlink) so the RAF-based redrawCanvas
    // always sees the cursor as visible during active typing.
    const cursorVisibleRef = useRef(true);

    const resetCursorBlink = useCallback(() => {
        // Immediately show cursor solid (stop blinking) while user is active
        cursorVisibleRef.current = true; // synchronous — visible to the next RAF redraw
        setCursorBlink(true);
        if (blinkIntervalRef.current) {
            clearInterval(blinkIntervalRef.current);
            blinkIntervalRef.current = null;
        }
        // Start blinking ONLY after 400ms of inactivity
        if (typingIdleRef.current) clearTimeout(typingIdleRef.current);
        if (isFocused) {
            typingIdleRef.current = setTimeout(() => {
                cursorVisibleRef.current = false; // allow blink cycle to control visibility
                if (blinkIntervalRef.current) clearInterval(blinkIntervalRef.current);
                blinkIntervalRef.current = setInterval(() => {
                    setCursorBlink(prev => !prev);
                }, 530);
            }, 400);
        }
    }, [isFocused]);

    // Drawing state
    const [penColor, setPenColor] = useState('#ffffff');
    const [penSize, setPenSize] = useState(3);
    const [eraserSize, setEraserSize] = useState(20);
    const [canvasCursor, setCanvasCursor] = useState('text');
    const [fillShape, setFillShape] = useState(false);
    const [fillColor, setFillColor] = useState('#ffffff');
    const [fillOpacity, setFillOpacity] = useState(100);
    const [lineStyle, setLineStyle] = useState('solid');
    const [cornerRadius, setCornerRadius] = useState(0);
    const [triangleAngles, setTriangleAngles] = useState({ a: 60, b: 60 });

    // Object selection/editing
    const [selectedObject, setSelectedObject] = useState(null);
    const [dragMode, setDragMode] = useState(null);
    const [dragStart, setDragStart] = useState(null);

    const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 }); // State-based drag offset for live text wrapping

    // Undo/Redo
    const { record, undo, redo, canUndo, canRedo } = useUndoRedo();
    // Keep a stable ref to `record` so non-memoized functions (like handleTextChange) always
    // call the latest version without stale closure issues in React 18 concurrent mode.
    const recordRef = useRef(record);
    useEffect(() => { recordRef.current = record; }, [record]);

    // Resource Cleanup & Objects Tracking (Must be after objects state declaration)
    // Resource Cleanup
    // (objectsRef moved to top)

    // Resource Cleanup Logic
    // REMOVED: Previous useEffect caused race conditions and premature deletion (Undo/Redo data loss).
    // Cleanup is now handled exclusively by the 'beforeunload' useLayoutEffect handler above.



    const performUndo = useCallback(() => {
        const op = undo();
        if (!op) return;

        // Dispatch based on op.type - Operation-based Undo
        switch (op.type) {
            case 'INSERT_TEXT': {
                // Inverse: DELETE at op.inverse.pos, length op.inverse.length
                const { pos, length } = op.inverse;
                gapBufferRef.current.delete(pos, length); // Keep GapBuffer in sync
                setTypedText(gapBufferRef.current.text);
                setCursorIndex(pos);
                break;
            }
            case 'DELETE_TEXT': {
                // Inverse: INSERT at op.inverse.pos, text op.inverse.text
                const { pos, text } = op.inverse;
                gapBufferRef.current.insert(pos, text); // Keep GapBuffer in sync
                setTypedText(gapBufferRef.current.text);
                setCursorIndex(pos + text.length);
                break;
            }
            case 'ADD_OBJECT': {
                // Inverse: Remove object
                setObjects(prev => prev.filter(o => o.id !== op.inverse.id));
                setSelectedObject(null);
                break;
            }
            case 'REMOVE_OBJECT': {
                // Inverse: Restore object
                setObjects(prev => [...prev, op.inverse.object]);
                break;
            }
            case 'MODIFY_OBJECT': {
                // Inverse: Apply inverse changes
                const { id, changes } = op.inverse;
                setObjects(prev => prev.map(o => o.id === id ? { ...o, ...changes } : o));
                if (selectedObject?.id === id) {
                    setSelectedObject(prev => ({ ...prev, ...changes }));
                }
                break;
            }
            case 'GROUP_OBJECTS': {
                const groupObj = op.data.group;
                const children = op.data.children;
                // Inverse: Ungroup -> Remove Group, Add Children
                setObjects(prev => {
                    const withoutGroup = prev.filter(o => o.id !== groupObj.id);
                    return [...withoutGroup, ...children];
                });
                break;
            }
            case 'SNAPSHOT': {
                const { objects, text } = op.inverse;
                setObjects(objects);
                setTypedText(text);
                break;
            }
            case 'REMOVE_OBJECTS': {
                // Inverse: Restore objects
                setObjects(prev => [...prev, ...op.inverse.objects]);
                break;
            }
        }
    }, [undo, selectedObject]);

    const performRedo = useCallback(() => {
        const op = redo();
        if (!op) return;

        switch (op.type) {
            case 'INSERT_TEXT': {
                const { pos, text } = op.data;
                gapBufferRef.current.insert(pos, text); // Keep GapBuffer in sync
                setTypedText(gapBufferRef.current.text);
                setCursorIndex(pos + text.length);
                break;
            }
            case 'DELETE_TEXT': {
                const { pos, length } = op.data;
                gapBufferRef.current.delete(pos, length); // Keep GapBuffer in sync
                setTypedText(gapBufferRef.current.text);
                setCursorIndex(pos);
                break;
            }
            case 'ADD_OBJECT': {
                setObjects(prev => {
                    if (prev.some(o => o.id === op.data.object.id)) return prev;
                    return [...prev, op.data.object];
                });
                break;
            }
            case 'REMOVE_OBJECT': {
                setObjects(prev => prev.filter(o => o.id !== op.data.id));
                setSelectedObject(null);
                break;
            }
            case 'MODIFY_OBJECT': {
                const { id, changes } = op.data;
                setObjects(prev => prev.map(o => o.id === id ? { ...o, ...changes } : o));
                if (selectedObject?.id === id) {
                    setSelectedObject(prev => ({ ...prev, ...changes }));
                }
                break;
            }
            case 'GROUP_OBJECTS': {
                // Redo Group: Remove children, Add group
                const groupObj = op.data.group;
                const childrenIds = op.data.children.map(c => c.id);
                setObjects(prev => {
                    const remaining = prev.filter(o => !childrenIds.includes(o.id));
                    return [...remaining, groupObj];
                });
                break;
            }
            case 'SNAPSHOT': {
                const { objects, text } = op.data;
                setObjects(objects);
                setTypedText(text);
                break;
            }
            case 'REMOVE_OBJECTS': {
                // Redo: Remove objects
                setObjects(prev => prev.filter(o => !op.data.ids.includes(o.id)));
                setSelectedObject(null);
                break;
            }
        }
    }, [redo, selectedObject]);

    // Area Select tool state
    const [areaSelectPoints, setAreaSelectPoints] = useState([]);
    const [areaSelectMenu, setAreaSelectMenu] = useState(null); // { x, y, center, radius }

    // Text drag-selection state
    const [textSelectStart, setTextSelectStart] = useState(null); // Start char index of selection
    const [textSelectEnd, setTextSelectEnd] = useState(null); // End char index of selection
    const isDraggingTextRef = useRef(false); // Track if currently dragging to select text
    const dragSelectRafRef = useRef(null); // RAF handle for throttled drag-select
    const dragSelectPointerRef = useRef({ clientX: 0, clientY: 0 }); // Latest pointer position for RAF loop
    const edgeScrollRafRef = useRef(null); // RAF handle for edge-scroll loop

    // charStyles moved to top
    // SYNC REF for charStyles (Must be defined after charStyles state)
    useEffect(() => { charStylesRef.current = charStyles; }, [charStyles]);

    const [textFormatMenu, setTextFormatMenu] = useState(null); // { x, y } - position of context menu on selection

    // Tool Preferences (Use & Keep vs Use & Dump)
    const [toolPreferences, setToolPreferences] = useState({
        pen: 'keep',
        eraser: 'keep',
        highlighter: 'keep',
        rect: 'dump',
        circle: 'dump',
        triangle: 'dump',
        line: 'dump',
        bezier: 'dump',
        recSelect: 'dump',
        areaSelect: 'dump'
    });
    const toolPreferencesRef = useRef(toolPreferences);

    const [previewStash, setPreviewStash] = useState(null); // { objects, typedText, ... } for snapshot preview
    const [snapshots, setSnapshots] = useState([]); // Array of { id, name, timestamp, data }
    const [editingSnapshotId, setEditingSnapshotId] = useState(null);
    const [editingName, setEditingName] = useState('');
    const [newSnapshotName, setNewSnapshotName] = useState('');
    const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);

    // Load Snapshots from Note Content
    useEffect(() => {
        if (noteContent && noteContent.snapshots) {
            try {
                // Determine if we need to parse or if it's already an object
                const snaps = typeof noteContent.snapshots === 'string'
                    ? JSON.parse(noteContent.snapshots)
                    : noteContent.snapshots;
                setSnapshots(Array.isArray(snaps) ? snaps : []);
            } catch (e) {
                console.error("Failed to load snapshots from note content", e);
                setSnapshots([]);
            }
        }
    }, [noteContent]);

    // Save Snapshots (Debounced via Store logic or Direct)
    useEffect(() => {
        if (noteId && snapshots) {
            saveNoteSnapshots(noteData.notebookId, noteData.chapterId, noteId, snapshots);
        }
    }, [snapshots, noteId, noteData]);

    // Note Open Mode
    const [noteOpenMode, setNoteOpenMode] = useState('windowed');

    // Settings panel

    // Settings panel
    // Persistence
    const [isLoaded, setIsLoaded] = useState(false);
    const isInitialLoadRef = useRef(true);

    // Load preferences on mount
    useEffect(() => {
        // Load BOTH preferences in sequence to avoid race conditions
        (async () => {
            // 1. Load tool preferences from main process
            try {
                const ipc = getIpcRenderer();
                const savedPrefs = ipc ? await ipc.invoke('get-tool-preferences') : null;
                if (savedPrefs && typeof savedPrefs === 'object') {
                    if (savedPrefs.shape) delete savedPrefs.shape;
                    setToolPreferences(prev => ({ ...prev, ...savedPrefs }));
                }
            } catch (e) { console.error("Failed to load tool prefs", e); }

            // 2. Load window mode from main process
            try {
                const ipc = getIpcRenderer();
                const savedMode = ipc ? await ipc.invoke('get-note-open-mode') : 'windowed';
                setNoteOpenMode(savedMode);
                setIsMaximized(savedMode === 'fullscreen');
            } catch (e) { console.error("Failed to load open mode", e); }

            // CRITICAL: Only mark loaded AFTER BOTH IPCs complete to avoid race condition
            setIsLoaded(true);
            // Mark initial load complete after a short delay to allow state to settle
            setTimeout(() => { isInitialLoadRef.current = false; }, 100);
        })();
    }, []);

    // Save tool preferences when they change (but not on initial load)
    useEffect(() => {
        // Keep ref in sync
        toolPreferencesRef.current = toolPreferences;

        if (isLoaded && !isInitialLoadRef.current) {
            const ipc = getIpcRenderer();
            if (ipc) {
                // Save to main process store
                ipc.invoke('set-tool-preferences', toolPreferences);
                // Broadcast to all other open note windows
                ipc.send('sync-tool-preferences', toolPreferences);
            }
        }
    }, [toolPreferences, isLoaded]);

    // Listen for preference changes from other note windows
    useEffect(() => {
        const handleToolPrefsChange = (prefs) => {
            if (!prefs || typeof prefs !== 'object') return;
            if (prefs.shape) delete prefs.shape;

            // Early exit check BEFORE calling setState (matches noteOpenMode pattern)
            const current = toolPreferencesRef.current;
            const keys = Object.keys(current);
            const isIdentical = keys.every(key => current[key] === prefs[key]);

            if (isIdentical) return; // No change, don't update state

            setToolPreferences(prev => ({ ...prev, ...prefs }));
        };

        const unsubscribe = window.electron.on('tool-preferences-changed', handleToolPrefsChange);
        return () => unsubscribe?.();
    }, []);

    // Save noteOpenMode when it changes (but not on initial load)
    // Also broadcast to all other open note windows
    useEffect(() => {
        if (isLoaded && !isInitialLoadRef.current) {
            const ipc = getIpcRenderer();
            if (ipc) {
                ipc.invoke('set-note-open-mode', noteOpenMode);
                setIsMaximized(noteOpenMode === 'fullscreen');
                // Broadcast to all other open note windows
                ipc.send('sync-note-open-mode', noteOpenMode);
            }
        }
    }, [noteOpenMode, isLoaded]);

    // Listen for preference changes from other note windows
    useEffect(() => {
        const handleModeChange = (mode) => {
            if (mode && mode !== noteOpenMode) {
                setNoteOpenMode(mode);
                setIsMaximized(mode === 'fullscreen');
            }
        };
        const unsubscribe = window.electron.on('note-open-mode-changed', handleModeChange);
        return () => unsubscribe?.();
    }, [noteOpenMode]);

    // Helper to update character styles for a range
    const updateCharStyleRange = useCallback((currentStyles, start, end, key, value) => {
        // Support both single key-value and object merging
        const styleUpdates = (typeof key === 'object' && key !== null) ? key : { [key]: value };

        // Since we don't have a huge amount of text, this is acceptable for now.
        // But better approach: Split intersecting ranges.

        let newStyles = [...currentStyles];

        // 1. Remove/Truncate ranges that overlap [start, end]
        // We will build a clean list of non-overlapping ranges outside [start, end]
        // AND handle the "split" parts (before start, after end).

        const untouched = [];

        newStyles.forEach(style => {
            if (style.end <= start || style.start >= end) {
                untouched.push(style);
            } else {
                // Overlaps!
                // Part before?
                if (style.start < start) {
                    untouched.push({ ...style, end: start });
                }
                // Part after?
                if (style.end > end) {
                    untouched.push({ ...style, start: end });
                }
            }
        });

        // 2. Create the new style range
        // We need to merge with existing style at 'start' IF we want to preserve other props?
        // Yes, "Apply Bold" shouldn't remove "Italic".
        // So we need to know the "base style" at the start (or union of styles).
        // Since rich text usually applies to the whole selection, we take the style of the first char 
        // OR just simple merge? 
        // "Set Bold = true" implies "keep everything else, just change bold".
        // So we need to effectively "split" existing ranges and update the 'key' property.

        // Let's restart the logic for "Property Update":
        const result = [];


        // We will reconstruct the array.
        // For the range [start, end], we might cover multiple existing segments.
        // We need to iterate 0...textLength? No, too slow.
        // Correct vector interaction:
        // iterate existing styles.
        // If style does not intersect [start,end], push to result.
        // If it does intersect:
        //    Split into [style.start, start], [start, style.end_clipped_at_end], [end, style.end]
        //    The middle part ([start, min(end, style.end)]) gets the update.
        //    If there are gaps in [start, end] where no style existed, we create a new style there 
        //    (inheriting global defaults? or just { [key]: value }?)

        // To handle gaps properly, currentStyles might technically cover everything if valid?
        // Let's assume sparse.

        // Map to cover [start, end] with existing props + new prop
        // We can just add the new range on top? No, needs flatten.

        // SIMPLIFIED APPROACH:
        // Just add the formatting instruction to the logic. 
        // But here we need to return the new 'charStyles' array.

        // Let's go with: Split & Update.



        // We need to cover the entire affected area + existing areas.
        // Let's iterate through existing styles and process.

        // 1. Process styles completely BEFORE start
        // 2. Process intersection
        // 3. Process styles completely AFTER end
        // 4. Fill gaps in selection with new style

        // Actually, simpler: define the "active region" [start, end].
        // 1. Copy everything strictly outside.
        // 2. For everything inside, slice and update.
        // 3. If "inside" has gaps, fill them.

        const insideStyles = [];

        currentStyles.forEach(s => {
            // Case 1: Strictly Before
            if (s.end <= start) {
                result.push(s);
            }
            // Case 2: Strictly After
            else if (s.start >= end) {
                result.push(s);
            }
            // Case 3: Overlap
            else {
                // Left overhang
                if (s.start < start) {
                    result.push({ ...s, end: start });
                }

                // The intersecting part
                const overlapStart = Math.max(s.start, start);
                const overlapEnd = Math.min(s.end, end);

                // Create updated style object
                const updated = { ...s, start: overlapStart, end: overlapEnd, ...styleUpdates };
                insideStyles.push(updated);

                // Right overhang
                if (s.end > end) {
                    // We can't push this yet if we want to sort? 
                    // Actually, just push to a separate "after" list and merge later?
                    // Or just push to result since we handle "Strictly After" above?
                    // But we are in a loop. Re-inserting "Right overhang" into the stream might get complex.
                    // It's safer to just push it to result, assuming sorting is handled or not needed strictly (renderer handles overlaps? No, renderer expects flat).
                    // Renderer expects non-overlapping for getCharStyle? 
                    // getCharStyle finds FIRST match? or matches?
                    // Code uses `find`. So FIRST match.
                    // So we must ensure no overlaps in `charStyles`.

                    // So, pushing the "Right overhang" is fine as it's outside our modification zone.

                    // So, pushing the "Right overhang" is fine as it's outside our modification zone.
                    result.push({ ...s, start: end });
                }
            }
        });

        // Now `insideStyles` has the modified existing segments.
        // But what about GAPS in the selection where no style existed?
        // We need to fill them.

        // Sort insideStyles by start
        insideStyles.sort((a, b) => a.start - b.start);

        const filledInside = [];
        let curr = start;

        insideStyles.forEach(s => {
            if (s.start > curr) {
                // Gap found
                filledInside.push({ start: curr, end: s.start, ...styleUpdates });
            }
            filledInside.push(s);
            curr = s.end;
        });

        if (curr < end) {
            // Gap at end
            filledInside.push({ start: curr, end: end, ...styleUpdates });
        }

        // Merge into result
        result.push(...filledInside);
        result.sort((a, b) => a.start - b.start);

        return result;
    }, []);

    const applyTextStyle = useCallback((key, value) => {
        // 1. Update global state for next input
        if (key === 'fontFamily') setFontFamily(value);
        if (key === 'bold') setIsBold(value);
        if (key === 'italic') setIsItalic(value);
        if (key === 'underline') setIsUnderline(value);
        if (key === 'highlight') setIsHighlight(value);

        // 2. Apply to selection
        if (textSelectStart !== null && textSelectEnd !== null && textSelectStart !== textSelectEnd) {
            const min = Math.min(textSelectStart, textSelectEnd);
            const max = Math.max(textSelectStart, textSelectEnd);
            setCharStyles(prev => updateCharStyleRange(prev, min, max, key, value));
        }
    }, [textSelectStart, textSelectEnd, updateCharStyleRange]);

    // Helper: Apply a style object to a specific range (for Context Menu)
    const applyStyleToRange = useCallback((start, end, styleObj) => {
        setCharStyles(prev => updateCharStyleRange(prev, start, end, styleObj));
    }, [updateCharStyleRange]);

    // Helper: Insert styled character entries when typing new characters
    // This "locks in" the current formatting at the time of typing
    const insertStyledChars = useCallback((insertPos, charCount) => {
        if (charCount <= 0) return;

        // PERF: Use CharStyleStore for O(K) mutation instead of O(N) reduce+sort.
        const store = charStyleStoreRef.current;
        const newStyle = {
            fontSize: parseInt(fontSize || 18),
            color: fontColor,
            fontFamily: fontFamily,
            bold: isBold,
            italic: isItalic,
            underline: isUnderline,
            highlightColor: isHighlight ? '#fde047' : undefined
        };
        store.insertChars(insertPos, charCount, newStyle);
        const updated = store.toArray();
        charStylesRef.current = updated;
        setCharStyles(updated);
    }, [fontSize, fontColor, fontFamily, isBold, isItalic, isUnderline, isHighlight]);

    // Helper: Delete styled character entries when removing characters
    const deleteStyledChars = useCallback((deletePos, charCount) => {
        if (charCount <= 0) return;

        // PERF: Use CharStyleStore for O(K) mutation instead of O(N) reduce+sort.
        const store = charStyleStoreRef.current;
        store.deleteChars(deletePos, charCount);
        const updated = store.toArray();
        charStylesRef.current = updated;
        setCharStyles(updated);
    }, []);

    // Helper: Sync cursor between ref and state, handle selection and canvas redraw
    const syncCursor = useCallback((newIdx, isShift = false) => {
        const clampedIdx = Math.max(0, Math.min(typedText.length, newIdx));
        cursorIndexRef.current = clampedIdx;

        if (textAreaRef.current) {
            textAreaRef.current.selectionStart = clampedIdx;
            textAreaRef.current.selectionEnd = clampedIdx;
        }

        // Reset blink timer to keep cursor visible during activity
        resetCursorBlink();

        // Immediate state sync for responsive navigation (no debounce for arrow keys)
        if (isShift) {
            if (textSelectStart === null) setTextSelectStart(cursorIndexRef.current);
            setTextSelectEnd(clampedIdx);
        } else if (textSelectStart !== null) {
            setTextSelectStart(null);
            setTextSelectEnd(null);
        }
        setCursorIndex(clampedIdx);

        // Use requestAnimationFrame for smooth canvas redraw (batches with next frame)
        if (redrawCanvasRef.current) {
            requestAnimationFrame(() => {
                redrawCanvasRef.current?.();
                // Auto-scroll to keep cursor visible during keyboard navigation.
                // Use indirect ref call to avoid hook ordering dependency on scrollToCursor.
                if (typeof scrollToCursorRef?.current === 'function') {
                    scrollToCursorRef.current();
                }
            });
        }
    }, [typedText.length, textSelectStart, resetCursorBlink]);


    // Textbox editing
    const [editingTextbox] = useState(null);

    // Audio recording
    const [isRecording, setIsRecording] = useState(false);
    const [recordingStartTime, setRecordingStartTime] = useState(null); // Timestamp of current segment start
    const [recordingAccumulatedTime, setRecordingAccumulatedTime] = useState(0); // Duration of previous segments
    const [isPodcastPaused, setIsPodcastPaused] = useState(false);

    // Audio Refs
    const recordingAccumulatedRef = useRef(0);
    const isPodcastPausedRef = useRef(false);
    const isRecordingCancelledRef = useRef(false); // New: Track cancellation
    const mediaRecorderRef = useRef(null);
    const streamRef = useRef(null); // Explicit stream tracking
    const audioChunksRef = useRef([]);
    const recordingIntervalRef = useRef(null);
    const [playingAudioId, setPlayingAudioId] = useState(null); // ID of audio currently playing
    const [, setAudioDialogId] = useState(null); // ID of audio whose options dialog is open
    const [renameInput, setRenameInput] = useState(''); // Input for renaming audio
    const [_audioProgress, setAudioProgress] = useState(0); // Current playback progress (0-1)
    const audioProgressRef = useRef(0); // Ref for high-performance access during canvas draw
    const [audioDuration, setAudioDuration] = useState(0); // Current playback duration in seconds
    const audioProgressIntervalRef = useRef(null); // Interval for updating progress
    const [isDraggingSlider, setIsDraggingSlider] = useState(false); // Whether user is dragging the slider

    const recordingStartTimeRef = useRef(null); // High-precision start time using Date.now()
    const recordingStopTimeRef = useRef(null); // Capture exact stop time synchronously to avoid timing race
    const preloadedAudioContextRef = useRef(null); // Preloaded AudioContext for fast first playback
    const [renamingAudioId, setRenamingAudioId] = useState(null); // ID of audio being renamed via context menu
    const loadingAudioIdRef = useRef(null); // Ref to track pending audio loads (fixes race conditions)
    const [refreshKey, setRefreshKey] = useState(0); // Force re-render/resize trigger
    // minPages moved to top
    const isProcessingPageOp = useRef(false); // Lock for page operations to prevent double-firing

    // Canvas refs
    const canvasRef = useRef(null);
    const containerRef = useRef(null);
    const textAreaRef = useRef(null);
    const isDrawingRef = useRef(false);
    const menuJustClosedRef = useRef(false);

    const dragOffsetRef = useRef({ x: 0, y: 0 });
    const currentStrokeRef = useRef([]);
    const lastPointRef = useRef(null);
    const textLayoutRef = useRef([]); // Stores { y, segments: [{x, width}], textStartIdx } for each line
    const drawValuesRef = useRef([]); // Stores [{index, x, y, width, char}] for each character - used for click-to-index
    const wrapCacheRef = useRef([]); // Cache for layout stability of off-screen wrapped text
    const drawValuesByYRef = useRef(null); // Pre-built Map<y, charEntry[]> for O(1) line lookup during drag-select
    const contentHeightRef = useRef(0);


    const isDraggingObjectRef = useRef(false); // Track if object is being dragged to reduce jitter
    const dragRAFRef = useRef(null); // requestAnimationFrame ID for throttled drag updates
    const pendingDragRef = useRef(null); // Pending drag position for RAF batching
    const dragStartRef = useRef(null); // Synchronous drag reference point (bypasses React state async)
    const lastDragUpdateRef = useRef(0); // Last timestamp of drag update for throttling (60fps cap)
    const cursorIndexRef = useRef(0); // Fast cursor tracking - doesn't trigger re-renders
    // Tracks what cursor value was last committed FROM the typing path (handleSelectionChange debounce).
    // Used by useEffect([cursorIndex]) to distinguish: a normal debounce (ignore, ref already correct)
    // vs. an external change like Undo/Redo/navigation (sync ref from state).
    const lastCommittedCursorIndexRef = useRef(0);
    const targetXPositionRef = useRef(null); // Track visual X position for vertical cursor navigation

    // Performance: Cache for pattern paths to avoid rebuilding them every frame
    const patternCacheRef = useRef({
        hash: '',
        paths: null // Can be single Path2D or object { primary, secondary }
    });

    // Bezier curve state
    const [bezierPoints, setBezierPoints] = useState([]);
    const [roughBezier, setRoughBezier] = useState([]);
    const [draggingPoint, setDraggingPoint] = useState(null);

    // ==================== OPTIMIZED LINE-BASED HELPERS ====================
    // Memoized line boundaries - avoids repeated typedText.split('\n') calls
    const lineBoundaries = useMemo(() => {
        const boundaries = [0]; // Start indices of each line
        for (let i = 0; i < typedText.length; i++) {
            if (typedText[i] === '\n') {
                boundaries.push(i + 1);
            }
        }
        return boundaries;
    }, [typedText]);







    // Get line content by line number (without trailing newline)



    // Triangle tool state


    // Shape preview
    const [shapeStart, setShapeStart] = useState(null);
    const [shapePreview, setShapePreview] = useState(null);

    // Text box creation
    const [textBoxInput, setTextBoxInput] = useState(null);

    // Internal Clipboard
    const [internalClipboard, setInternalClipboard] = useState(null);
    const [showFullSelectionMenu, setShowFullSelectionMenu] = useState(false);
    const [showObjectList, setShowObjectList] = useState(false);
    // bookmarks moved to top
    const [addingBookmark, setAddingBookmark] = useState(false);
    const [bookmarkLabel, setBookmarkLabel] = useState('');
    const [editingBookmarkId, setEditingBookmarkId] = useState(null);
    const [showBookmarksPanel, setShowBookmarksPanel] = useState(false);
    const [rightClickMenu, setRightClickMenu] = useState(null); // { x, y, canvasX, canvasY }
    const [lineSpacingMenuPos, setLineSpacingMenuPos] = useState(null); // { top, left, width }

    // Use Ref to track previous object ID to prevent redundant dismissals
    const prevSelectedIdRef = useRef(null);
    useEffect(() => {
        const currentId = selectedObject?.id;
        // Only dismiss if ID *actually* changed (and isn't just a re-render/drag update)
        if (currentId !== prevSelectedIdRef.current) {
            setShowFullSelectionMenu(false);
            prevSelectedIdRef.current = currentId;
        }
    }, [selectedObject?.id]);

    // Image cache ref
    const imageRefs = useRef({});




    // Flush timeout for auto-save
    const flushTimeoutRef = useRef(null);

    // Cursor blink interval
    useEffect(() => {
        resetCursorBlink();
        return () => {
            if (blinkIntervalRef.current) clearInterval(blinkIntervalRef.current);
            if (typingIdleRef.current) clearTimeout(typingIdleRef.current);
        };
    }, [isFocused, resetCursorBlink]);


    // CSS for Custom Scrollbar via style injection
    useEffect(() => {
        const styleId = 'custom-scrollbar-style';
        if (!document.getElementById(styleId)) {
            const style = document.createElement('style');
            style.id = styleId;
            style.innerHTML = `
                /* Targeted Class for Container */
                .note-editor-container::-webkit-scrollbar:vertical {
                    width: 16px;
                }
                .note-editor-container::-webkit-scrollbar-track:vertical {
                    background-color: transparent;
                }
                .note-editor-container::-webkit-scrollbar-thumb:vertical {
                    background-color: transparent;
                    border: 5px solid transparent;
                    background-clip: content-box;
                    border-radius: 99px;
                    transition: background-color 0.1s;
                }
                
                /* Visible State (toggled via JS) */
                .note-editor-container.show-v-scroll::-webkit-scrollbar-thumb:vertical {
                    background-color: #52525b; /* Zinc 600 */
                }
                .note-editor-container.show-v-scroll::-webkit-scrollbar-thumb:vertical:hover {
                    background-color: #71717a; /* Zinc 500 */
                }

                /* Keep Horizontal Scrollbar Default/Visible if needed, but styling consistent */
                .note-editor-container::-webkit-scrollbar:horizontal {
                    height: 14px;
                }
                .note-editor-container::-webkit-scrollbar-thumb:horizontal {
                    background-color: #3f3f46;
                    border: 4px solid transparent;
                    background-clip: content-box;
                    border-radius: 99px;
                }
                .note-editor-container::-webkit-scrollbar-corner {
                    background: transparent;
                }
            `;
            document.head.appendChild(style);
        }
    }, []);

    // Reset cursor blink on typing
    useEffect(() => {
        setCursorBlink(true);
    }, [typedText, cursorIndex]);

    // OPTIMIZATION: Sync cursorIndexRef with state and trigger lightweight cursor redraw.
    // IMPORTANT: Only overwrite cursorIndexRef for EXTERNAL changes (undo, navigation, Ctrl+A).
    // During normal typing, handleTextChange/handleSelectionChange already set cursorIndexRef instantly.
    // If we blindly overwrite it from the 80ms-debounced cursorIndex state, we push a stale value
    // into cursorIndexRef, causing the canvas cursor to jump backwards mid-burst.
    useEffect(() => {
        if (cursorIndex !== lastCommittedCursorIndexRef.current) {
            // State changed from somewhere other than our debounce path — sync the ref.
            cursorIndexRef.current = cursorIndex;
            lastCommittedCursorIndexRef.current = cursorIndex;
        }
        // Always trigger a redraw so navigation/undo cursor changes are reflected.
        if (redrawCanvasRef.current) {
            redrawCanvasRef.current();
        }
    }, [cursorIndex]);

    // Ctrl+Scroll / Trackpad Pinch-to-Zoom Handler
    useEffect(() => {
        const handleWheel = (e) => {
            // Check for ctrl key (scroll wheel zoom) or ctrlKey with deltaY (trackpad pinch)
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();

                const delta = -e.deltaY;
                const zoomFactor = delta > 0 ? 1.1 : 0.9;

                setZoomLevel(prev => {
                    const newZoom = prev * zoomFactor;
                    // Clamp between 25% and 300%
                    const clampedZoom = Math.max(0.25, Math.min(3.0, newZoom));
                    // Update zoom input display immediately
                    setZoomInput(`${Math.round(clampedZoom * 100)}%`);
                    return clampedZoom;
                });
            }
        };

        // Attach to window for reliable capture (always available at mount)
        window.addEventListener('wheel', handleWheel, { passive: false });
        return () => window.removeEventListener('wheel', handleWheel);
    }, []);

    // Cleanup mic and audio on component unmount
    useEffect(() => {
        return () => {
            // Stop any active recording stream
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(track => track.stop());
                streamRef.current = null;
            }
            // Stop recording interval
            // eslint-disable-next-line react-hooks/exhaustive-deps
            const intervalId = recordingIntervalRef.current;
            if (intervalId) {
                clearInterval(intervalId);
            }
            // Stop any playing audio
            if (currentAudioRef.current) {
                currentAudioRef.current.pause();
                currentAudioRef.current = null;
            }
            // Stop audio progress (RAF-based)
            if (audioProgressIntervalRef.current) {
                cancelAnimationFrame(audioProgressIntervalRef.current);
            }
            // Close preloaded AudioContext
            if (preloadedAudioContextRef.current) {
                preloadedAudioContextRef.current.close().catch(() => { });
                preloadedAudioContextRef.current = null;
            }
        };
    }, []);

    // Preload AudioContext for fast first playback (do this early)
    useEffect(() => {
        if (!preloadedAudioContextRef.current) {
            preloadedAudioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
        }
    }, []);

    // PERFORMANCE: Periodic cleanup of image cache for long running sessions
    // Removes cached images that are no longer in the objects array
    useEffect(() => {
        const cleanupInterval = setInterval(() => {
            if (imageRefs.current) {
                // Get all active image IDs from objects (including nested in groups)
                const collectImageIds = (objList, ids = new Set()) => {
                    objList.forEach(obj => {
                        if (obj.type === 'image') ids.add(obj.id);
                        if (obj.type === 'group' && obj.children) {
                            collectImageIds(obj.children, ids);
                        }
                    });
                    return ids;
                };
                const activeIds = collectImageIds(objects);

                // Remove cached images that are no longer active
                Object.keys(imageRefs.current).forEach(id => {
                    if (!activeIds.has(id) && !activeIds.has(parseInt(id))) {
                        delete imageRefs.current[id];
                    }
                });
            }
        }, 60000); // Every 60 seconds

        return () => clearInterval(cleanupInterval);
    }, [objects]);

    // Track window size for dynamic page width
    const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1920);

    useEffect(() => {
        const handleResize = () => setWindowWidth(window.innerWidth);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Cleanup function for audio progress (RAF-based)
    const cleanupAudioProgress = useCallback(() => {
        if (audioProgressIntervalRef.current) {
            cancelAnimationFrame(audioProgressIntervalRef.current);
            audioProgressIntervalRef.current = null;
        }
        setAudioProgress(0);
        audioProgressRef.current = 0; // Sync ref
        setAudioDuration(0);
    }, []);

    // Stop audio playback if the playing audio object is removed from objects (e.g., via undo)
    useEffect(() => {
        // Stop audio if the playing object is removed
        if (playingAudioId) {
            // Recursive check for object existence to handle nested groups
            const checkExists = (list) => {
                for (const obj of list) {
                    // Use string comparison for safety, similar to drawing logic
                    if (String(obj.id) === String(playingAudioId)) return true;
                    if (obj.type === 'group' && obj.children) {
                        if (checkExists(obj.children)) return true;
                    }
                }
                return false;
            };

            if (!checkExists(objects)) {
                // Audio object was removed - stop playback
                cleanupAudioProgress();
                if (currentAudioRef.current) {
                    currentAudioRef.current.pause();
                    currentAudioRef.current = null;
                }
                setPlayingAudioId(null);
                loadingAudioIdRef.current = null;
            }
        }
    }, [objects, playingAudioId, cleanupAudioProgress]);

    // Page Constants - FIXED dimensions for PDF export compatibility
    // Canvas width is ALWAYS fixed. Horizontal scroll appears if viewport is smaller.
    // Page Constants
    const PAGE_GAP = 24; // 24px Gap between pages (Increased for better separation)

    // A4 Aspect Ratio: 1:√2 (≈1.414)
    // mm-to-px conversion at 96 DPI (web standard): 1mm ≈ 3.7795px

    const A4_ASPECT_RATIO = 1.414;


    // Memoized pattern generator - computes CSS background styles


    // Helper to get page dimensions
    // User Requirement: "page is designed for full screen mode only".
    // Windowed mode -> Horizontal scroll enabled (Page width = Full Screen Width).
    // Full Screen mode -> Fit to window.
    // Scrollbar Refs
    const vThumbRef = useRef(null);
    const hThumbRef = useRef(null);
    const isDraggingScroll = useRef(false);
    const scrollDragStart = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

    // A4 Page Constants - constants defined above at line 359

    const getPageDimensions = useCallback(() => {
        // FIXED LOGICAL WIDTH (Standard A4-ish width for consistent layout across devices)
        // 1123px is approx A4 landscape width at 96dpi * 1.4, or just a good standard workspace width
        // Using a fixed value ensures zoom operations don't drift due to screen resolution differences
        const baseWidth = 1364;

        // Apply zoom and ensure non-zero safe minimums
        const width = Math.max(100, baseWidth * zoomLevel);
        const height = Math.max(100, Math.floor(baseWidth * A4_ASPECT_RATIO) * zoomLevel);

        // Calculate mm-to-px based on actual canvas width vs A4 physical width (210mm)
        const scaledMmToPx = baseWidth / 210;

        return {
            width,
            height,
            logicalWidth: baseWidth,
            logicalHeight: Math.floor(baseWidth * A4_ASPECT_RATIO),
            mmToPx: scaledMmToPx * zoomLevel
        };
    }, [zoomLevel]);



    // Load note content on mount
    useEffect(() => {
        if (!noteData) return;
        console.log('Loading note content for ID:', noteData.noteId);

        // Initialize Canvas Size for Pagination - REMOVED from load effect.
        // Canvas dimension sizing is fully handled by `redrawCanvas` dynamically.
        // Using `getPageDimensions` here forced `zoomLevel` into the dependency array,
        // which triggered a full reload of stale data from disk on every zoom step.

        try {
            const content = getNoteContent(noteData.notebookId, noteData.chapterId, noteData.noteId);
            if (content) {
                isJustLoadedRef.current = true; // Signal that we are loading data
                setNoteContent(content);
                setTypedText(content.content?.typedText || '');
                setCharStyles(content.content?.charStyles || []);

                // DIRECT LOAD: Trust the saved content. 
                // Previous filter for y < MAX_LOGICAL_HEIGHT caused issues with large/migrated notes.
                const objectsToLoad = content.content?.objects || [];
                setObjects(objectsToLoad);
                objectsRef.current = objectsToLoad; // Fix: Sync ref immediately

                // CRITICAL: Mark content as fully loaded so handleClose knows it's safe to save
                isContentLoadedRef.current = true;
                console.log('[NoteEditor] Content LOADED and VERIFIED. Auto-save is now enabled.');

                setBackgroundColor(content.backgroundColor || '#000000');
                setFontSize(content.fontSize || 18);
                setFontColor(content.fontColor || '#ffffff');
                setLineHeight(content.lineHeight || 1.6);
                setFontFamily(content.fontFamily || 'Segoe UI');
                // Background settings
                setBgStyle(content.bgStyle || 'solid');
                setPatternType(content.patternType || 'none');
                setPatternColor(content.patternColor || '#333333');
                setPatternBgColor(content.patternBgColor || '#000000');
                setPatternSecondaryColor(content.patternSecondaryColor || '#222222');
                setPatternSpacingMM(content.patternSpacingMM || 5);
                setPatternSpacingVMM(content.patternSpacingVMM || content.patternSpacingMM || 7);
                setPatternAngle(content.patternAngle !== undefined ? content.patternAngle : 45);
                setPatternStrokeWidth(content.patternStrokeWidth || 1);
                setPatternDotRadius(content.patternDotRadius || 1.5);
                setGradientStart(content.gradientStart || '#0f0c29');
                setGradientEnd(content.gradientEnd || '#24243e');
                setGradientAngle(content.gradientAngle || 135);
                setGradientPreset(content.gradientPreset || 'simple');
                setBgOpacity(content.bgOpacity !== undefined ? content.bgOpacity : 1.0); // Load opactiy
                setPageBackgrounds(content.pageBackgrounds || {});
                setIsBold(content.isBold || false);
                setIsItalic(content.isItalic || false);
                setIsUnderline(content.isUnderline || false);
                setBookmarks(content.bookmarks || []);
                setMinPages(Math.min(MAX_PAGES, content.minPages || 1)); // Load saved page count (capped)

                // MIGRATION: Convert legacy multiplier line-height to pixels if needed
                let loadedLineHeight = content.lineHeight || 32;
                if (loadedLineHeight < 5) {
                    // It's a multiplier (e.g., 1.6), convert to approximate pixels
                    loadedLineHeight = Math.floor((content.fontSize || 18) * loadedLineHeight);
                }
                setLineHeight(loadedLineHeight);

            } else {
                // Initialize default content for new notes
                const defaultContent = {
                    id: noteData.noteId,
                    title: noteData.title || 'Untitled',
                    backgroundColor: '#000000', // Default Black as requested
                    fontSize: 18,
                    fontColor: '#ffffff',
                    lineHeight: 32, // Default 32px absolute spacing
                    fontFamily: 'Segoe UI',
                    bgStyle: 'solid',
                    patternType: 'none',
                    patternColor: '#333333',
                    patternBgColor: '#000000',
                    patternSecondaryColor: '#222222',
                    patternSpacingMM: 5,
                    patternSpacingVMM: 7,
                    patternAngle: 45,
                    patternStrokeWidth: 1,
                    patternDotRadius: 1.5,
                    gradientStart: '#0f0c29',
                    gradientEnd: '#24243e',
                    gradientAngle: 135,
                    gradientPreset: 'simple',
                    bgOpacity: 1.0,
                    minPages: 1, // Explicitly set minPages
                    content: {
                        typedText: '',
                        objects: [],
                        charStyles: []
                    }
                };
                isJustLoadedRef.current = true; // Signal that we are loading data (defaults)
                setNoteContent(defaultContent);
                setBgOpacity(1.0);
            }
        } catch (error) {
            console.error('Failed to load note content:', error);
        }
    }, [noteData]); // REMOVED getPageDimensions to prevent zoom-induced disk reloads

    // Sync objectsRef with state for async access
    useEffect(() => {
        objectsRef.current = objects;
    }, [objects]);

    // Manage Loading State - Active Check
    useEffect(() => {
        if (isLoaded && noteContent) {
            // Dismiss the instant HTML loading overlay
            if (typeof window.hideNoteLoader === 'function') {
                window.hideNoteLoader();
            }
        }
    }, [isLoaded, noteContent]);




    // 6-second initial grace period before toolbar auto-hide begins
    useEffect(() => {
        const timer = setTimeout(() => setInitialGracePeriod(false), 6000);
        return () => clearTimeout(timer);
    }, []);

    // Auto-save on content change (debounced)
    useEffect(() => {
        if (!noteContent) return;

        const handleGlobalClick = (e) => {
            // Dismiss text format menu if clicking outside
            if (contextMenuRef.current && !contextMenuRef.current.contains(e.target)) {
                // If text is selected and menu is showing, clear selection/menu
                if (textFormatMenu || (textSelectStart !== null && textSelectEnd !== null && textSelectStart !== textSelectEnd)) {
                    // Check if we are interacting with canvas selection (special case might be needed, but simpler is better first)
                    // If we clicked on a UI element outside the menu (like toolbar), dismiss menu.
                    setTextFormatMenu(null);
                    // Optional: Clear selection visuals too if desired
                    // setTextSelectStart(null); 
                    // setTextSelectEnd(null);
                }
            }
        };

        document.addEventListener('mousedown', handleGlobalClick);
        return () => document.removeEventListener('mousedown', handleGlobalClick);
    }, [noteContent, textFormatMenu, textSelectStart, textSelectEnd]);

    // Standardized Ref-Based Auto-save (Debounced)
    useEffect(() => {
        if (!isContentLoadedRef.current) return;

        // Construct summary to detect meaningful changes without full serialization
        const currentSummary = JSON.stringify({
            textLength: typedText.length,
            objCount: objects.length,
            // Lightweight positional fingerprint — detects moves/resizes for ALL object types
            objPos: objects.map(o => {
                const parts = [o.id];
                if (o.x !== undefined) parts.push(Math.round(o.x), Math.round(o.y ?? 0), Math.round(o.width ?? 0), Math.round(o.height ?? 0));
                if (o.start) parts.push(Math.round(o.start.x), Math.round(o.start.y));
                if (o.end) parts.push(Math.round(o.end.x), Math.round(o.end.y));
                if (o.rotation) parts.push(Math.round(o.rotation));
                return parts.join(',');
            }).join('|'),
            bg: backgroundColor,
            font: fontSize,
            pages: minPages,
            bookmarks: bookmarks.length,
            charStylesLen: charStyles.length,
            // Lightweight fingerprint for style changes (detects bold, italic, font, color changes)
            charStylesFp: charStyles.length > 0 ? charStyles.map(s => `${s.start}-${s.end}-${s.bold ? 1 : 0}${s.italic ? 1 : 0}${s.fontSize || ''}${s.color || ''}${s.fontFamily || ''}`).join('|') : ''
        });

        if (isJustLoadedRef.current) {
            lastSavedContentRef.current = currentSummary;
            isJustLoadedRef.current = false;
            return;
        }

        if (lastSavedContentRef.current === currentSummary) return;
        lastSavedContentRef.current = currentSummary;

        setSaveStatus('saving');
        if (flushTimeoutRef.current) clearTimeout(flushTimeoutRef.current);
        flushTimeoutRef.current = setTimeout(() => {
            saveNote(false); // Debounced Async Save
            flushTimeoutRef.current = null;
            setSaveStatus('saved');
        }, 2000);

        // NOTE: Do NOT clear the timer in cleanup.
        // The cleanup runs when deps change (i.e. user is still typing), which
        // would cancel the setTimeout and prevent setSaveStatus('saved') from
        // ever running, leaving the UI stuck on 'Saving...' indefinitely.
        // The timer self-clears via flushTimeoutRef.current = null above.
    }, [typedText, objects, backgroundColor, fontSize, minPages, bookmarks, charStyles, saveNote]);



    // Handle clicks outside panels - BUT don't deselect activeTool
    useEffect(() => {
        const handleClickOutside = (e) => {
            // Only close menus, don't affect activeTool
            if (showToolsPanel && !e.target.closest('[data-tool-panel]')) {
                setShowToolsPanel(false);
                menuJustClosedRef.current = true;
                // Use setTimeout instead of RAF to ensure the flag persists long enough
                setTimeout(() => { menuJustClosedRef.current = false; }, 50);
            }
            if (showObjectsPanel && !e.target.closest('[data-objects-panel]')) {
                setShowObjectsPanel(false);
                menuJustClosedRef.current = true;
                setTimeout(() => { menuJustClosedRef.current = false; }, 50);
            }
            if (showSettingsPanel && !e.target.closest('[data-settings-panel]')) {
                setShowSettingsPanel(false);
                menuJustClosedRef.current = true;
                setTimeout(() => { menuJustClosedRef.current = false; }, 50);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [showToolsPanel, showObjectsPanel, showSettingsPanel]);



    // Redo implementation handled by performRedo above

    const finishBezier = useCallback(() => {
        if (bezierPoints.length < 2) {
            setBezierPoints([]);
            setRoughBezier([]);
            return;
        }
        const newObj = {
            id: generateId(),
            type: 'bezier',
            points: bezierPoints.map(p => ({ x: p.x, y: p.y })),
            size: penSize,
            color: penColor, // Fix: Use penColor (was missing)
            lineStyle: lineStyle
        };
        // Record Operation
        record({
            type: 'ADD_OBJECT',
            data: { object: newObj },
            inverse: { id: newObj.id }
        });
        setObjects(prev => [...prev, newObj]);
        setBezierPoints([]);
        setRoughBezier([]);

        // Handle Dump Preference
        if (toolPreferences['bezier'] === 'dump') {
            setActiveTool(null);
        }
    }, [bezierPoints, penColor, penSize, lineStyle, record, toolPreferences]);

    // ==================== KEYBOARD SHORTCUTS ====================
    useEffect(() => {
        const handleKeyDown = (e) => {
            const isTyping = e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT';

            // Undo: Ctrl+Z
            if (e.ctrlKey && e.key === 'z') {
                e.preventDefault();
                performUndo(); // Use new operation-based undo
                return;
            }
            // Redo: Ctrl+Y or Ctrl+Shift+Z
            if ((e.ctrlKey && e.key === 'y') || (e.ctrlKey && e.shiftKey && e.key === 'z')) {
                e.preventDefault();
                performRedo(); // Use new operation-based redo
                return;
            }

            // Skip other shortcuts if typing in textarea or input
            if (isTyping) return;

            // Delete selected object
            if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObject && !isFocused) {
                e.preventDefault();
                record({
                    type: 'REMOVE_OBJECT',
                    data: { id: selectedObject.id },
                    inverse: { object: selectedObject }
                });
                setObjects(prev => prev.filter(o => o.id !== selectedObject.id));
                setSelectedObject(null);
                return;
            }
            // Escape: deselect tool/object
            if (e.key === 'Escape') {
                setActiveTool(null);
                setSelectedObject(null);
                setBezierPoints([]);
                setRoughBezier([]);
                return;
            }
            // Enter: finish bezier curve
            if (e.key === 'Enter' && activeTool === 'bezier' && bezierPoints.length >= 2) {
                e.preventDefault();
                finishBezier();
                return;
            }
            // Tool shortcuts (when no modifier keys)
            if (!e.ctrlKey && !e.altKey && !e.metaKey) {
                if (e.key === 'p' || e.key === 'P') { setActiveTool('pen'); return; }
                // DISABLED by user request: if (e.key === 'h' || e.key === 'H') { setActiveTool('highlighter'); return; }
                // DISABLED by user request: if (e.key === 'e' || e.key === 'E') { setActiveTool('eraser'); return; }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [selectedObject, isFocused, finishBezier, activeTool, bezierPoints, performUndo, performRedo, record]);

    // ==================== ERASER HELPER ====================
    const eraseAtPoint = useCallback((x, y) => {
        const radius = eraserSize / 2;
        setObjects(prev => {
            const kept = [];
            const erased = [];
            prev.forEach(obj => {
                let shouldErase = false;
                if (obj.type === 'stroke' && obj.points) {
                    shouldErase = obj.points.some(p => Math.hypot(p.x - x, p.y - y) < radius);
                }

                if (shouldErase) erased.push(obj);
                else kept.push(obj);
            });

            if (erased.length > 0) {
                erasedObjectsRef.current.push(...erased);
            }
            return kept;
        });
    }, [eraserSize]);

    // ==================== SHARED HELPERS (Hoisted for usage) ====================

    // Canvas coordinates
    // Canvas coordinates
    const getCanvasCoords = useCallback((e) => {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return null;
        // Adjust for Zoom Level
        let x = (e.clientX - rect.left) / zoomLevel;
        let y = (e.clientY - rect.top) / zoomLevel;

        // SNAP TO PAGE (Prevent drawing in gaps)
        const { width: VISUAL_W } = getPageDimensions(); // Dependency!
        const LOGICAL_W = VISUAL_W / zoomLevel;
        const A4_ASPECT_RATIO = 595.28 / 841.89;
        const PAGE_HEIGHT = LOGICAL_W / A4_ASPECT_RATIO;

        // Clamp X to page bounds (prevent drawing past the right edge of the page)
        x = Math.max(0, Math.min(LOGICAL_W, x));

        const stride = PAGE_HEIGHT + PAGE_GAP;
        const pageIndex = Math.floor(y / stride);
        const relativeY = y % stride;

        // If in gap (below valid page height), clamp to bottom of current page
        if (relativeY > PAGE_HEIGHT) {
            y = pageIndex * stride + PAGE_HEIGHT;
        }

        return { x, y };
    }, [zoomLevel, getPageDimensions]);

    // Generate unique ID
    const generateId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 9);

    // Helper to apply drag offset recursively (Deep Clone & Shift)
    const getEffectiveObject = useCallback((obj, offset) => {
        if (!offset || (offset.x === 0 && offset.y === 0)) return obj;

        const newObj = { ...obj };

        // Shift coordinates
        if (newObj.start) newObj.start = { x: newObj.start.x + offset.x, y: newObj.start.y + offset.y };
        if (newObj.end) newObj.end = { x: newObj.end.x + offset.x, y: newObj.end.y + offset.y };

        // Shift positional props (for groups, images, text)
        if (newObj.x !== undefined) newObj.x += offset.x;
        if (newObj.y !== undefined) newObj.y += offset.y;

        // Shift points (for polygon shapes, strokes)
        if (newObj.points) {
            newObj.points = newObj.points.map(p => ({ x: p.x + offset.x, y: p.y + offset.y }));
        }

        // Recursively shift children
        if (newObj.children) {
            newObj.children = newObj.children.map(child => getEffectiveObject(child, offset));
        }

        return newObj;
    }, []);

    // Get Object Bounds - Universal
    const getObjectBounds = useCallback((obj) => {
        if (obj.type === 'stroke' || obj.type === 'bezier') {
            let pts = obj.points || [];

            // Special handling for beziers without baked points
            if (pts.length === 0 && obj.type === 'bezier' && obj.start && obj.end) {
                const cp1 = obj.cp1 || obj.start;
                const cp2 = obj.cp2 || obj.end;
                // Sample 20 points along the cubic bezier
                for (let i = 0; i <= 20; i++) {
                    const t = i / 20;
                    const oneMinusT = 1 - t;
                    pts.push({
                        x: Math.pow(oneMinusT, 3) * obj.start.x +
                            3 * Math.pow(oneMinusT, 2) * t * cp1.x +
                            3 * oneMinusT * Math.pow(t, 2) * cp2.x +
                            Math.pow(t, 3) * obj.end.x,
                        y: Math.pow(oneMinusT, 3) * obj.start.y +
                            3 * Math.pow(oneMinusT, 2) * t * cp1.y +
                            3 * oneMinusT * Math.pow(t, 2) * cp2.y +
                            Math.pow(t, 3) * obj.end.y
                    });
                }
            }

            if (pts.length === 0) return { x: obj.x || 0, y: obj.y || 0, width: obj.width || 0, height: obj.height || 0 };

            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            pts.forEach(p => {
                if (p.x < minX) minX = p.x;
                if (p.y < minY) minY = p.y;
                if (p.x > maxX) maxX = p.x;
                if (p.y > maxY) maxY = p.y;
            });
            const pad = (obj.size || 2) / 2;
            return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
        } else if (obj.type === 'line') {
            const minX = Math.min(obj.start.x, obj.end.x);
            const maxX = Math.max(obj.start.x, obj.end.x);
            const minY = Math.min(obj.start.y, obj.end.y);
            const maxY = Math.max(obj.start.y, obj.end.y);
            const pad = (obj.size || 2) / 2;
            return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
        } else if (obj.type === 'triangle') {
            const A = obj.start;
            const B = obj.end;
            const dx = B.x - A.x;
            const dy = B.y - A.y;
            const cLen = Math.sqrt(dx * dx + dy * dy);
            const baseAngle = Math.atan2(dy, dx);
            const radA = (obj.angles?.a || 60) * Math.PI / 180;
            const radB = (obj.angles?.b || 60) * Math.PI / 180;
            const radC = Math.PI - radA - radB;
            let C = { x: A.x, y: A.y };
            if (radC > 0.01) {
                const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                const angleC = baseAngle - radA;
                C = {
                    x: A.x + bLen * Math.cos(angleC),
                    y: A.y + bLen * Math.sin(angleC)
                };
            }
            const xs = [A.x, B.x, C.x];
            const ys = [A.y, B.y, C.y];
            const minX = Math.min(...xs);
            const maxX = Math.max(...xs);
            const minY = Math.min(...ys);
            const maxY = Math.max(...ys);
            const pad = (obj.size || 2) / 2;
            return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
        } else if (obj.type === 'circle') {
            const x = Math.min(obj.start.x, obj.end.x);
            const y = Math.min(obj.start.y, obj.end.y);
            const width = Math.abs(obj.end.x - obj.start.x);
            const height = Math.abs(obj.end.y - obj.start.y);
            return { x, y, width, height };
        } else if (['rect', 'image', 'audio', 'shape', 'textbox'].includes(obj.type)) {
            let rawX, rawY, rawW, rawH;

            // Standard rects use start/end, others use x/y/width/height
            if (obj.type === 'rect' && obj.start && obj.end) {
                rawX = Math.min(obj.start.x, obj.end.x);
                rawY = Math.min(obj.start.y, obj.end.y);
                rawW = Math.abs(obj.end.x - obj.start.x);
                rawH = Math.abs(obj.end.y - obj.start.y);
            } else {
                if (obj.type === 'audio') {
                    rawX = obj.x || 0;
                    rawY = obj.y || 0;
                    rawW = obj.width !== undefined ? obj.width : 220;
                    rawH = obj.height !== undefined ? obj.height : 50;
                } else {
                    rawX = obj.x || 0;
                    rawY = obj.y || 0;
                    rawW = obj.width || 0;
                    rawH = obj.height || 0;
                }
            }

            const rot = obj.rotation || 0;
            if (rot === 0) return { x: rawX, y: rawY, width: rawW, height: rawH };

            // Calculate rotated AABB
            const cx = rawX + rawW / 2;
            const cy = rawY + rawH / 2;
            const rad = rot * Math.PI / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            const hw = rawW / 2;
            const hh = rawH / 2;

            const corners = [
                { x: -hw, y: -hh }, { x: hw, y: -hh },
                { x: hw, y: hh }, { x: -hw, y: hh }
            ].map(p => ({
                x: cx + (p.x * cos - p.y * sin),
                y: cy + (p.x * sin + p.y * cos)
            }));

            const xs = corners.map(c => c.x);
            const ys = corners.map(c => c.y);
            const minX = Math.min(...xs), maxX = Math.max(...xs);
            const minY = Math.min(...ys), maxY = Math.max(...ys);

            return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
        } else if (obj.type === 'group') {
            if (obj.children && obj.children.length > 0) {
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                obj.children.forEach(child => {
                    const b = getObjectBounds(child);
                    if (b.x < minX) minX = b.x;
                    if (b.y < minY) minY = b.y;
                    if (b.x + b.width > maxX) maxX = b.x + b.width;
                    if (b.y + b.height > maxY) maxY = b.y + b.height;
                });

                if (minX === Infinity) return { x: obj.x || 0, y: obj.y || 0, width: obj.width || 0, height: obj.height || 0 };
                return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
            }
        }
        return { x: obj.x || 0, y: obj.y || 0, width: obj.width || 0, height: obj.height || 0 };
    }, []);

    // Dismiss area select menu when switching tools or opening panels
    useEffect(() => {
        if (activeTool || showToolsPanel || showSettingsPanel || showObjectsPanel) {
            setAreaSelectMenu(false);
        }
    }, [activeTool, showToolsPanel, showSettingsPanel, showObjectsPanel]);

    // Fix for Ghost Glitch: Clear area selection points when switching tools
    useEffect(() => {
        setAreaSelectPoints([]);
    }, [activeTool]);

    // Calculate overlap ratio (0 to 1) between object and selection polygon
    const calculateSelectionOverlap = useCallback((obj, selectionPolygon) => {
        if (!selectionPolygon || selectionPolygon.length < 3) return 0;

        // Helper: Point in Polygon (odd-even rule)
        const isPointInPolygon = (px, py, polygon) => {
            let inside = false;
            for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
                const xi = polygon[i].x, yi = polygon[i].y;
                const xj = polygon[j].x, yj = polygon[j].y;
                if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
                    inside = !inside;
                }
            }
            return inside;
        };



        // Linear objects (Strokes, Beziers, Lines)
        if (obj.type === 'stroke' || obj.type === 'bezier' || obj.type === 'line') {
            let points = [];
            if (obj.points && obj.points.length > 0) {
                points = obj.points;
            } else if (obj.type === 'bezier' && obj.start && obj.end) {
                // Determine bezier points on the fly for overlap calculation
                const cp1 = obj.cp1 || obj.start;
                const cp2 = obj.cp2 || obj.end;
                for (let i = 0; i <= 20; i++) {
                    const t = i / 20;
                    const oneMinusT = 1 - t;
                    points.push({
                        x: Math.pow(oneMinusT, 3) * obj.start.x +
                            3 * Math.pow(oneMinusT, 2) * t * cp1.x +
                            3 * oneMinusT * Math.pow(t, 2) * cp2.x +
                            Math.pow(t, 3) * obj.end.x,
                        y: Math.pow(oneMinusT, 3) * obj.start.y +
                            3 * Math.pow(oneMinusT, 2) * t * cp1.y +
                            3 * oneMinusT * Math.pow(t, 2) * cp2.y +
                            Math.pow(t, 3) * obj.end.y
                    });
                }
            } else if (obj.start && obj.end) {
                // Line segment sampling
                const dist = Math.hypot(obj.end.x - obj.start.x, obj.end.y - obj.start.y);
                const steps = Math.max(5, Math.ceil(dist / 10));
                for (let i = 0; i <= steps; i++) {
                    const t = i / steps;
                    points.push({
                        x: obj.start.x + (obj.end.x - obj.start.x) * t,
                        y: obj.start.y + (obj.end.y - obj.start.y) * t
                    });
                }
            }

            if (points.length === 0) return 0;

            // Count points inside the selection polygon
            let insideCount = 0;
            for (const p of points) {
                if (isPointInPolygon(p.x, p.y, selectionPolygon)) {
                    insideCount++;
                }
            }

            if (insideCount === 0) return 0;
            return insideCount / points.length;
        } else if (obj.type === 'group' && obj.children) {
            if (obj.children.length === 0) return 0;

            // Handle Group Rotation: Transform selection polygon into Group Space
            // The children are defined in the group's local unrotated space.
            // But visually the group is rotated.
            // So we inverse-rotate the selection polygon around the group center.
            let effectivePolygon = selectionPolygon;

            if (obj.rotation && obj.rotation !== 0) {
                const bounds = getObjectBounds(obj); // This returns ROTATED AABB now
                // We need the center of rotation. AABB center matches rotation center.
                const cx = bounds.x + bounds.width / 2;
                const cy = bounds.y + bounds.height / 2;
                const rad = -obj.rotation * Math.PI / 180; // Inverse rotation
                const cos = Math.cos(rad);
                const sin = Math.sin(rad);

                effectivePolygon = selectionPolygon.map(p => ({
                    x: cx + ((p.x - cx) * cos - (p.y - cy) * sin),
                    y: cy + ((p.x - cx) * sin + (p.y - cy) * cos)
                }));
            }

            const total = obj.children.reduce((sum, child) => sum + calculateSelectionOverlap(child, effectivePolygon), 0);
            return total / obj.children.length;
        } else {
            // Area objects
            const bounds = getObjectBounds(obj);
            if (!bounds || bounds.width === 0 || bounds.height === 0) return 0;

            const stepsX = 10; // Higher resolution for better accuracy
            const stepsY = 10;
            let totalPoints = 0;
            let insidePoints = 0;

            // Pre-calculate Rotation Transform data
            let objCx, objCy, cos, sin;
            const hasRotation = obj.rotation && obj.rotation !== 0;
            if (hasRotation) {
                objCx = bounds.x + bounds.width / 2; // Approximated center of AABB = Center of Rotated Rect
                objCy = bounds.y + bounds.height / 2;
                const rad = -obj.rotation * Math.PI / 180;
                cos = Math.cos(rad);
                sin = Math.sin(rad);
            }

            // Pre-calculate Triangle vertices if needed
            let triA, triB, triC;
            if (obj.type === 'triangle') {
                triA = obj.start;
                triB = obj.end;
                const dx = triB.x - triA.x;
                const dy = triB.y - triA.y;
                const cLen = Math.sqrt(dx * dx + dy * dy);
                const baseAngle = Math.atan2(dy, dx);
                const radA = (obj.angles?.a || 60) * Math.PI / 180;
                const radB = (obj.angles?.b || 60) * Math.PI / 180;
                const radC = Math.PI - radA - radB;
                if (radC > 0.01) {
                    const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                    const angleC = baseAngle - radA;
                    triC = {
                        x: triA.x + bLen * Math.cos(angleC),
                        y: triA.y + bLen * Math.sin(angleC)
                    };
                }
            }

            // Helper: Point in Triangle
            const isPointInTriangle = (p, p0, p1, p2) => {
                const A = 0.5 * (-p1.y * p2.x + p0.y * (-p1.x + p2.x) + p0.x * (p1.y - p2.y) + p1.x * p2.y);
                const sign = A < 0 ? -1 : 1;
                const s = (p0.y * p2.x - p0.x * p2.y + (p2.y - p0.y) * p.x + (p0.x - p2.x) * p.y) * sign;
                const t = (p0.x * p1.y - p0.y * p1.x + (p0.y - p1.y) * p.x + (p1.x - p0.x) * p.y) * sign;
                return s > 0 && t > 0 && (s + t) < 2 * A * sign;
            };

            for (let i = 0; i <= stepsX; i++) {
                for (let j = 0; j <= stepsY; j++) {
                    const px = bounds.x + (bounds.width * i / stepsX);
                    const py = bounds.y + (bounds.height * j / stepsY);

                    // Refine "is point in object"
                    let isPixelInObject = true;
                    if (obj.type === 'triangle' && triC) {
                        isPixelInObject = isPointInTriangle({ x: px, y: py }, triA, triB, triC);
                    } else if (obj.type === 'shape' && obj.points && obj.points.length >= 3) {
                        isPixelInObject = isPointInPolygon(px, py, obj.points);
                    } else if (obj.type === 'circle') {
                        const rx = bounds.width / 2;
                        const ry = bounds.height / 2;
                        const cx = bounds.x + rx;
                        const cy = bounds.y + ry;
                        const dx = px - cx;
                        const dy = py - cy;
                        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1.0) isPixelInObject = false;
                    } else if (obj.type === 'audio') {
                        // Audio is a Capsule/Pill shape
                        // Transform to local space to handle rotation if present
                        let lx, ly;
                        const w = obj.width || bounds.width;
                        const h = obj.height || bounds.height;
                        // Center is derived from obj box
                        const cx = (obj.x !== undefined) ? obj.x + w / 2 : bounds.x + bounds.width / 2;
                        const cy = (obj.y !== undefined) ? obj.y + h / 2 : bounds.y + bounds.height / 2;

                        if (hasRotation) {
                            lx = (px - objCx) * cos - (py - objCy) * sin;
                            ly = (px - objCx) * sin + (py - objCy) * cos;
                        } else {
                            lx = px - cx;
                            ly = py - cy;
                        }

                        const radius = Math.min(w, h) / 2;
                        if (w >= h) { // Horizontal Capsule
                            const innerW = w / 2 - radius;
                            if (Math.abs(lx) <= innerW) {
                                isPixelInObject = Math.abs(ly) <= radius;
                            } else {
                                const dx = Math.abs(lx) - innerW;
                                isPixelInObject = (dx * dx + ly * ly) <= (radius * radius);
                            }
                        } else { // Vertical Capsule
                            const innerH = h / 2 - radius;
                            if (Math.abs(ly) <= innerH) {
                                isPixelInObject = Math.abs(lx) <= radius;
                            } else {
                                const dy = Math.abs(ly) - innerH;
                                isPixelInObject = (lx * lx + dy * dy) <= (radius * radius);
                            }
                        }
                    } else if (hasRotation && (['rect', 'image', 'text', 'textbox'].includes(obj.type))) {
                        // Generic OBB check
                        // Transform Point P to Local Space (relative to center)
                        const dx = px - objCx;
                        const dy = py - objCy;
                        const localX = dx * cos - dy * sin;
                        const localY = dx * sin + dy * cos;

                        // Check against UNROTATED dimensions
                        let localW, localH;
                        if (obj.type === 'rect') {
                            localW = Math.abs(obj.end.x - obj.start.x);
                            localH = Math.abs(obj.end.y - obj.start.y);
                        } else {
                            localW = obj.width || 0;
                            localH = obj.height || 0;
                        }

                        if (Math.abs(localX) > localW / 2 || Math.abs(localY) > localH / 2) {
                            isPixelInObject = false;
                        }
                    }

                    if (isPixelInObject) {
                        totalPoints++;
                        if (isPointInPolygon(px, py, selectionPolygon)) {
                            insidePoints++;
                        }
                    }
                }
            }
            return totalPoints > 0 ? insidePoints / totalPoints : 0;
        }
    }, [getObjectBounds]);




    // ==================== RICH TEXT FORMATTING HELPERS ====================
    // Get the style for a specific character index - OPTIMIZED with binary search O(log n)
    const getCharStyle = useCallback((index) => {
        const currentStyles = charStylesRef.current;
        if (!currentStyles || currentStyles.length === 0) return null;

        // Binary search for the style range containing this index
        let left = 0;
        let right = currentStyles.length - 1;

        while (left <= right) {
            const mid = Math.floor((left + right) / 2);
            const style = currentStyles[mid];

            if (index >= style.start && index < style.end) {
                return style;
            } else if (index < style.start) {
                right = mid - 1;
            } else {
                left = mid + 1;
            }
        }
        return null; // No custom style, use global defaults
    }, []);






    // ============ MAKE A SHAPE FEATURE ============
    // Check if selected objects can form a closed shape (all lines/beziers with connected endpoints)
    const canMakeShape = useCallback((selectedObjs) => {
        if (!selectedObjs || selectedObjs.length < 2) return { valid: false, orderedPoints: [] };

        // 1. Validate all objects are line or bezier
        const validTypes = ['line', 'bezier', 'stroke'];
        if (!selectedObjs.every(obj => validTypes.includes(obj.type))) {
            return { valid: false, orderedPoints: [] };
        }

        // 2. Extract endpoints from each object
        const TOLERANCE = 10; // 10px tolerance for endpoint matching
        const segments = selectedObjs.map(obj => {
            if (obj.type === 'line') {
                return { start: obj.start, end: obj.end, points: [obj.start, obj.end] };
            } else if (obj.type === 'bezier' || obj.type === 'stroke') {
                const pts = obj.points || [];
                if (pts.length < 2) return null;
                return { start: pts[0], end: pts[pts.length - 1], points: pts };
            }
            return null;
        }).filter(Boolean);

        if (segments.length < 2) return { valid: false, orderedPoints: [] };

        // 3. Check if endpoints form a closed loop using greedy chaining
        const dist = (p1, p2) => Math.hypot(p1.x - p2.x, p1.y - p2.y);
        const used = new Set();
        const orderedSegments = [];

        // Start with first segment
        orderedSegments.push({ ...segments[0], reversed: false });
        used.add(0);
        let currentEnd = segments[0].end;

        // Greedy chain: find next segment whose start/end is closest to currentEnd
        while (used.size < segments.length) {
            let bestIdx = -1;
            let bestDist = Infinity;
            let bestReversed = false;

            for (let i = 0; i < segments.length; i++) {
                if (used.has(i)) continue;

                const dStart = dist(currentEnd, segments[i].start);
                const dEnd = dist(currentEnd, segments[i].end);

                if (dStart < bestDist && dStart <= TOLERANCE) {
                    bestDist = dStart;
                    bestIdx = i;
                    bestReversed = false;
                }
                if (dEnd < bestDist && dEnd <= TOLERANCE) {
                    bestDist = dEnd;
                    bestIdx = i;
                    bestReversed = true;
                }
            }

            if (bestIdx === -1) {
                // No connecting segment found - not a closed loop
                return { valid: false, orderedPoints: [] };
            }

            used.add(bestIdx);
            orderedSegments.push({ ...segments[bestIdx], reversed: bestReversed });
            currentEnd = bestReversed ? segments[bestIdx].start : segments[bestIdx].end;
        }

        // 4. Check if loop closes back to start
        const firstStart = orderedSegments[0].reversed ? segments[0].end : segments[0].start;
        if (dist(currentEnd, firstStart) > TOLERANCE) {
            return { valid: false, orderedPoints: [] };
        }

        // 5. Build ordered points array for the shape
        const orderedPoints = [];
        for (const seg of orderedSegments) {
            const pts = seg.reversed ? [...seg.points].reverse() : seg.points;
            // Skip first point if it's the same as the last added (to avoid duplicates)
            for (let i = 0; i < pts.length; i++) {
                if (orderedPoints.length === 0 ||
                    dist(orderedPoints[orderedPoints.length - 1], pts[i]) > 1) {
                    orderedPoints.push(pts[i]);
                }
            }
        }

        return { valid: true, orderedPoints };
    }, []);

    // Create shape from selected objects
    const makeShapeFromSelection = useCallback(() => {
        if (!areaSelectMenu || areaSelectPoints.length < 3) return;

        // Use new selection helper
        const contained = objects.filter(obj => calculateSelectionOverlap(obj, areaSelectPoints) > 0.5);
        const result = canMakeShape(contained);

        if (!result.valid) return;

        record({
            type: 'GROUP_OBJECTS',
            data: { group: shapeObj, children: contained },
            inverse: { group: shapeObj, children: contained }
        });

        // Calculate bounds
        const xs = result.orderedPoints.map(p => p.x);
        const ys = result.orderedPoints.map(p => p.y);
        const bounds = {
            x: Math.min(...xs),
            y: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs),
            height: Math.max(...ys) - Math.min(...ys)
        };

        // Get color from first contained object
        const firstObj = contained[0];
        const color = firstObj?.color || firstObj?.penColor || '#ffffff';
        const size = firstObj?.size || 2;

        const shapeObj = {
            id: generateId(),
            type: 'shape',
            points: result.orderedPoints,
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
            color: color,
            size: size,
            fillShape: false,
            fillColor: '#ffffff',
            lineStyle: 'solid'
        };

        // Remove contained objects and add shape
        const remaining = objects.filter(o => !contained.some(c => c.id === o.id));
        setObjects([...remaining, shapeObj]);
        setSelectedObject(shapeObj);

        // Cleanup
        setAreaSelectPoints([]);
        setAreaSelectMenu(null);
        setActiveTool(null);
    }, [areaSelectMenu, areaSelectPoints, objects, canMakeShape, record, calculateSelectionOverlap]);

    // Copy Area Selection to Internal Clipboard
    const copyAreaSelection = useCallback(() => {
        if (!areaSelectMenu || areaSelectPoints.length < 3) return;

        const contained = objects.filter(obj => calculateSelectionOverlap(obj, areaSelectPoints) > 0.5);

        if (contained.length >= 1) {
            const groupBounds = {
                x: Math.min(...contained.map(o => getObjectBounds(o).x)),
                y: Math.min(...contained.map(o => getObjectBounds(o).y)),
                width: 0,
                height: 0
            };
            groupBounds.width = Math.max(...contained.map(o => getObjectBounds(o).x + getObjectBounds(o).width)) - groupBounds.x;
            groupBounds.height = Math.max(...contained.map(o => getObjectBounds(o).y + getObjectBounds(o).height)) - groupBounds.y;

            const genId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 5);

            // Create a virtual group object for clipboard
            const clipboardObj = {
                id: genId(),
                type: 'group',
                isVirtualClip: true, // Flag to indicate this is a temporary selection group
                x: groupBounds.x,
                y: groupBounds.y,
                width: groupBounds.width,
                height: groupBounds.height,
                children: contained.map(obj => JSON.parse(JSON.stringify(obj))) // Deep clone to prevent mutation of originals
            };

            setInternalClipboard(clipboardObj);
            try { navigator.clipboard.writeText(CLIPBOARD_OBJ_MARKER); } catch (e) { console.error("Clipboard write failed", e); }
        }

        setAreaSelectPoints([]);
        setAreaSelectMenu(null);
        setActiveTool(null);
    }, [areaSelectMenu, areaSelectPoints, objects, calculateSelectionOverlap, getObjectBounds]);

    // Helper to copy currently selected object
    const copySelectedObject = useCallback(() => {
        if (!selectedObject) return;
        const clipboardObj = JSON.parse(JSON.stringify(selectedObject));
        setInternalClipboard(clipboardObj);
        try { navigator.clipboard.writeText(CLIPBOARD_OBJ_MARKER); } catch (e) { console.error("Clipboard write failed", e); }
    }, [selectedObject]);

    // Handle right-click context menu
    const handleContextMenu = useCallback((e) => {
        e.preventDefault();
        const coords = getCanvasCoords(e);
        if (!coords) return;

        setRightClickMenu({
            x: e.clientX,
            y: e.clientY,
            canvasX: coords.x,
            canvasY: coords.y
        });
    }, [getCanvasCoords]);

    // Paste at a specific position (for right-click paste)
    const pasteAtPosition = useCallback(async (canvasX, canvasY) => {
        try {
            const text = await navigator.clipboard.readText();
            const isObjMarker = text === CLIPBOARD_OBJ_MARKER;

            // 1. Paste Internal Object (Only if marker acts as key)
            if (isObjMarker && internalClipboard) {
                const genId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
                const deepCloneAndRegen = (obj) => {
                    const cloned = JSON.parse(JSON.stringify(obj));
                    const regenIds = (o) => { o.id = genId(); if (o.children) o.children.forEach(regenIds); };
                    regenIds(cloned);
                    return cloned;
                };

                const pastedObj = deepCloneAndRegen(internalClipboard);
                const bounds = getObjectBounds(internalClipboard);
                const offsetX = canvasX - bounds.x;
                const offsetY = canvasY - bounds.y;

                const shiftRecursive = (obj, dx, dy) => {
                    if (obj.x !== undefined) obj.x += dx;
                    if (obj.y !== undefined) obj.y += dy;
                    if (obj.start) { obj.start.x += dx; obj.start.y += dy; }
                    if (obj.end) { obj.end.x += dx; obj.end.y += dy; }
                    if (obj.points) { obj.points = obj.points.map(p => ({ x: p.x + dx, y: p.y + dy })); }
                    if (obj.children) { obj.children.forEach(child => shiftRecursive(child, dx, dy)); }
                };

                shiftRecursive(pastedObj, offsetX, offsetY);

                record({
                    type: 'ADD_OBJECT',
                    data: { object: pastedObj },
                    inverse: { id: pastedObj.id }
                });
                setObjects(prev => [...prev, pastedObj]);
                setSelectedObject(pastedObj);
                setRightClickMenu(null);
                return;
            }

            // 2. Paste Text (System Clipboard)
            if (text) {
                // Determine if text is inserted or replaced?
                // For simplicity, just Insert at cursor
                const insertPos = cursorIndexRef.current || 0;
                record({
                    type: 'INSERT_TEXT',
                    data: { pos: insertPos, text: text },
                    inverse: { pos: insertPos, length: text.length }
                    // Note: If replacement happening, inverse needs erased text. 
                    // But here we usually just insert.
                });
                setTypedText(prev => prev.slice(0, insertPos) + text + prev.slice(insertPos));
                // Lock in current formatting for pasted text
                insertStyledChars(insertPos, text.length);
                syncCursor(insertPos + text.length);
                setInternalClipboard(null); // Dump precious internal clipboard
                setRightClickMenu(null);
            }
        } catch (err) {
            console.error("Paste failed:", err);
            setRightClickMenu(null);
        }
    }, [internalClipboard, getObjectBounds, record, syncCursor, insertStyledChars]);

    // Handle Paste (Ctrl+V) for Internal Shapes
    useEffect(() => {
        const handleKeyDown = async (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
                if (!editingTextbox) {
                    // Prevent default to confirm we are handling it
                    e.preventDefault();

                    try {
                        const text = await navigator.clipboard.readText();
                        const isObjMarker = text === CLIPBOARD_OBJ_MARKER;

                        if (isObjMarker && internalClipboard) {
                            // Paste Internal Object
                            const genId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
                            const deepCloneAndRegen = (obj) => {
                                const cloned = JSON.parse(JSON.stringify(obj));
                                const regenIds = (o) => { o.id = genId(); if (o.children) o.children.forEach(regenIds); };
                                regenIds(cloned);
                                return cloned;
                            };

                            const pastedObj = deepCloneAndRegen(internalClipboard);

                            // Constant offset for Ctrl+V
                            pastedObj.x -= 20;
                            pastedObj.y -= 20;

                            const shiftRecursive = (obj, dx, dy) => {
                                if (obj.x !== undefined) obj.x += dx;
                                if (obj.y !== undefined) obj.y += dy;
                                if (obj.start) { obj.start.x += dx; obj.start.y += dy; }
                                if (obj.end) { obj.end.x += dx; obj.end.y += dy; }
                                if (obj.points) { obj.points = obj.points.map(p => { return { x: p.x + dx, y: p.y + dy }; }); }
                                if (obj.children) { obj.children.forEach(child => shiftRecursive(child, dx, dy)); }
                            };

                            shiftRecursive(pastedObj, 20, 20);

                            record({
                                type: 'ADD_OBJECT',
                                data: { object: pastedObj },
                                inverse: { id: pastedObj.id }
                            });
                            setObjects(prev => [...prev, pastedObj]);
                            setSelectedObject(pastedObj);
                        } else if (text) {
                            // Paste Text (Manual)
                            const insertPos = cursorIndexRef.current || 0;
                            record({
                                type: 'INSERT_TEXT',
                                data: { pos: insertPos, text: text },
                                inverse: { pos: insertPos, length: text.length }
                            });
                            setTypedText(prev => prev.slice(0, insertPos) + text + prev.slice(insertPos));
                            // Lock in current formatting for pasted text
                            insertStyledChars(insertPos, text.length);
                            // Explicitly update cursor to fix positioning bug
                            const newCursorPos = insertPos + text.length;
                            syncCursor(newCursorPos);
                            setCursorIndex(newCursorPos);
                            cursorIndexRef.current = newCursorPos;
                            setInternalClipboard(null); // Clear internal clipboard

                            // Restore focus to ensure cursor remains visible
                            // FIX: "Shotgun" approach - force focus multiple times to beat race conditions
                            const forceFocus = () => {
                                setIsFocused(true);
                                if (textAreaRef.current) {
                                    textAreaRef.current.focus();
                                    textAreaRef.current.setSelectionRange(newCursorPos, newCursorPos);
                                }
                                redrawCanvas();
                            };

                            requestAnimationFrame(forceFocus);
                            setTimeout(forceFocus, 10);
                            setTimeout(forceFocus, 50);
                        }
                    } catch (e) {
                        console.error("Ctrl+V failed", e);
                    }
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [editingTextbox, internalClipboard, record, syncCursor, insertStyledChars]);

    // Combine objects within areaSelect circle into a single group
    const combineSelectedObjects = useCallback(() => {
        if (!areaSelectMenu || areaSelectPoints.length < 3) return;

        // Find objects with >50% overlap using robust algorithm
        const contained = [];
        const remaining = [];

        objects.forEach(obj => {
            if (calculateSelectionOverlap(obj, areaSelectPoints) > 0.5) {
                contained.push(obj);
            } else {
                remaining.push(obj);
            }
        });

        if (contained.length >= 2) {
            const groupBounds = {
                x: Math.min(...contained.map(o => getObjectBounds(o).x)),
                y: Math.min(...contained.map(o => getObjectBounds(o).y)),
                width: 0,
                height: 0
            };
            groupBounds.width = Math.max(...contained.map(o => getObjectBounds(o).x + getObjectBounds(o).width)) - groupBounds.x;
            groupBounds.height = Math.max(...contained.map(o => getObjectBounds(o).y + getObjectBounds(o).height)) - groupBounds.y;

            const groupObj = {
                id: generateId(),
                type: 'group',
                x: groupBounds.x,
                y: groupBounds.y,
                width: groupBounds.width,
                height: groupBounds.height,
                wrapByWord: false, // When true, text wraps around by word boundaries instead of character
                // NESTED COMBINATION: Keep structure, do NOT flatten
                children: contained.map(obj => ({ ...obj }))
            };

            record({
                type: 'GROUP_OBJECTS',
                data: { group: groupObj, children: contained },
                inverse: { group: groupObj, children: contained }
            });
            setObjects([...remaining, groupObj]);
            setSelectedObject(groupObj);



        }

        // Cleanup
        setAreaSelectPoints([]);
        setAreaSelectMenu(null);
        setActiveTool(null);
    }, [areaSelectMenu, areaSelectPoints, objects, record, calculateSelectionOverlap, getObjectBounds]);


    // Un-combine checks
    // Un-combine checks - Recursive Explode
    const uncombineSelectedObject = useCallback(() => {
        if (!selectedObject || selectedObject.type !== 'group') return;

        // Remove group, add ALL leaf children recursively
        const getAllLeaves = (node) => {
            if (node.type === 'group' && node.children) {
                return node.children.flatMap(getAllLeaves);
            }
            return [node];
        };

        const children = getAllLeaves(selectedObject);
        // Ensure we preserve the objects' latest state (though checking children should be enough)
        const newObjects = objects.filter(o => o.id !== selectedObject.id).concat(children);

        record({
            type: 'UNGROUP_OBJECTS',
            data: { group: selectedObject, children: children },
            inverse: { type: 'GROUP_OBJECTS', group: selectedObject, children: children }
        });

        setObjects(newObjects);
        setSelectedObject(null);
    }, [selectedObject, objects, record]);

    // Layer Controls
    const moveLayer = useCallback((direction) => {
        if (!selectedObject) return;

        setObjects(prev => {
            const idx = prev.findIndex(o => o.id === selectedObject.id);
            if (idx === -1) return prev;

            const newArr = [...prev];
            const obj = { ...newArr[idx] };

            // Remove from current position
            newArr.splice(idx, 1);

            if (direction === 'backward') {
                // Send to DEEP Background (behind text)
                obj.isBackground = true;
                obj.sentBackward = true;
                // Move to index 0
                newArr.unshift(obj);
            } else {
                // Bring to DEEP Foreground (in front of text)
                obj.isBackground = false;
                obj.sentBackward = false;
                // Move to end
                newArr.push(obj);
            }

            // Update selected object state to match new properties
            setSelectedObject(obj);

            return newArr;
        });
    }, [selectedObject]);

    // Flip and Rotate Logic
    const transformSelectedObject = useCallback((action) => {
        if (!selectedObject) return;

        setObjects(prev => prev.map(o => {
            if (o.id === selectedObject.id) {
                // Recursive transformation helper
                const transform = (obj) => {
                    const bounds = getObjectBounds(obj);
                    const cx = bounds.x + bounds.width / 2;
                    const cy = bounds.y + bounds.height / 2;
                    const newObj = { ...obj };

                    const transformPoint = (p) => {
                        let x = p.x, y = p.y;
                        if (action === 'flipH') x = cx + (cx - x);
                        if (action === 'flipV') y = cy + (cy - y);
                        if (action === 'rotate') {
                            // Rotate 90 deg clockwise around center
                            const dx = p.x - cx;
                            const dy = p.y - cy;
                            x = cx - dy;
                            y = cy + dx;
                        }
                        return { x, y };
                    };

                    if (newObj.type === 'rect' || newObj.type === 'circle' || newObj.type === 'line') {
                        newObj.start = transformPoint(newObj.start);
                        newObj.end = transformPoint(newObj.end);
                    } else if (newObj.type === 'triangle') {
                        // Deconstruct to A, B, C
                        const A = newObj.start;
                        const B = newObj.end;
                        const dx = B.x - A.x;
                        const dy = B.y - A.y;
                        const cLen = Math.sqrt(dx * dx + dy * dy);
                        const baseAngle = Math.atan2(dy, dx);
                        const radA = (newObj.angles?.a || 60) * Math.PI / 180;
                        const radB = (newObj.angles?.b || 60) * Math.PI / 180;
                        const radC = Math.PI - radA - radB;
                        let C = { x: A.x, y: A.y };
                        if (radC > 0.01) {
                            const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                            const angleC = baseAngle - radA;
                            C = {
                                x: A.x + bLen * Math.cos(angleC),
                                y: A.y + bLen * Math.sin(angleC)
                            };
                        }

                        // Transform all 3 points around CENTER
                        let nA = transformPoint(A);
                        let nB = transformPoint(B);
                        const nC = transformPoint(C);

                        // Check Winding Order
                        const crossDetails = (nB.x - nA.x) * (nC.y - nA.y) - (nB.y - nA.y) * (nC.x - nA.x);

                        // If winding is positive (inverted relative to renderer canonical), swap A and B
                        if (crossDetails > 0) {
                            const temp = nA;
                            nA = nB;
                            nB = temp;
                        }

                        // Re-assign start/end
                        newObj.start = nA;
                        newObj.end = nB;

                        // Recalculate angles from new geometry to persist the transform
                        const sidec = Math.hypot(nB.x - nA.x, nB.y - nA.y);
                        const sidea = Math.hypot(nC.x - nB.x, nC.y - nB.y);
                        const sideb = Math.hypot(nC.x - nA.x, nC.y - nA.y);

                        // Law of Cosines
                        const calcAngle = (s1, s2, sOpp) => {
                            return Math.acos(Math.max(-1, Math.min(1, (s1 * s1 + s2 * s2 - sOpp * sOpp) / (2 * s1 * s2)))) * 180 / Math.PI;
                        };

                        newObj.angles = {
                            a: Math.round(calcAngle(sideb, sidec, sidea)),
                            b: Math.round(calcAngle(sidea, sidec, sideb)),
                            c: Math.round(calcAngle(sidea, sideb, sidec))
                        };

                    } else if (newObj.type === 'stroke' || newObj.type === 'bezier') {
                        newObj.points = newObj.points.map(transformPoint);
                    } else if (newObj.type === 'shape') {
                        // Shape: transform points AND update bounds
                        if (newObj.points) {
                            newObj.points = newObj.points.map(transformPoint);
                            // Recalculate bounds from transformed points
                            const xs = newObj.points.map(p => p.x);
                            const ys = newObj.points.map(p => p.y);
                            newObj.x = Math.min(...xs);
                            newObj.y = Math.min(...ys);
                            newObj.width = Math.max(...xs) - newObj.x;
                            newObj.height = Math.max(...ys) - newObj.y;
                        }
                    } else if (newObj.type === 'group' && newObj.children) {
                        // For group, we transform its apparent position, but we must actually transform CHILDREN.
                        // Wait, if we flip a group, we flip its children relative to GROUP box center.
                        // So we need to calculate group center recursively first?
                        // `getObjectBounds` works for groups.
                        // We must recurse.
                        newObj.children = newObj.children.map(child => {
                            // We need to transform child relative to PARENT's center (cx, cy) 
                            // reusing the same center for the whole group flip
                            // So we can't just call transform(child) because that would flip child around its OWN center.
                            // We need a specific Transform Point function passed down.
                            return transformRel(child, cx, cy);
                        });
                        // Also update group x/y/w/h if needed? `getObjectBounds` derives it.
                        // But wait, obj.x/y might be used for Group offset?
                        // Current group implementation seems only defined by children?
                        // Lines 1095+: Group has x,y,width,height state.
                        // We should validly update it.
                        if (action === 'rotate') {
                            const w = newObj.width;
                            const h = newObj.height;
                            newObj.width = h;
                            newObj.height = w;
                            newObj.x = cx - newObj.width / 2;
                            newObj.y = cy - newObj.height / 2;
                        }
                    } else {
                        // Image, Textbox, Audio
                        // Rotate implies changing w/h and x/y
                        const p = transformPoint({ x: newObj.x, y: newObj.y });
                        if (action === 'rotate') {
                            // Top-left rotates to top-right?
                            // Let's just do: center pivot.
                            const w = newObj.width;
                            const h = newObj.height;
                            newObj.width = h;
                            newObj.height = w;
                            newObj.x = p.x; // This might be wrong pivot logic for top-left rect.
                            // Standard rotation:
                            // new_center = center.
                            // new_top_left = center - new_size/2
                            newObj.x = cx - newObj.width / 2;
                            newObj.y = cy - newObj.height / 2;
                        } else {
                            // Flip H: x becomes right side? No.
                            // new_x = cx + (cx - (old_x + w)) = 2cx - old_x - w
                            if (action === 'flipH') newObj.x = cx + (cx - (newObj.x + newObj.width));
                            if (action === 'flipV') newObj.y = cy + (cy - (newObj.y + newObj.height));
                        }
                    }
                    return newObj;
                };

                // Helper for transforming child relative to a Pivot
                const transformRel = (obj, cx, cy) => {
                    const transformPoint = (p) => {
                        let x = p.x, y = p.y;
                        if (action === 'flipH') x = cx + (cx - x);
                        if (action === 'flipV') y = cy + (cy - y);
                        if (action === 'rotate') {
                            const dx = p.x - cx;
                            const dy = p.y - cy;
                            x = cx - dy;
                            y = cy + dx;
                        }
                        return { x, y };
                    };

                    const newObj = { ...obj };
                    if (newObj.type === 'rect' || newObj.type === 'circle' || newObj.type === 'line' || newObj.type === 'triangle') {
                        newObj.start = transformPoint(newObj.start);
                        newObj.end = transformPoint(newObj.end);
                    } else if (newObj.type === 'stroke' || newObj.type === 'bezier') {
                        newObj.points = newObj.points.map(transformPoint);
                    } else if (newObj.type === 'shape') {
                        // Shape inside group: transform points AND recalculate bounds
                        if (newObj.points) {
                            newObj.points = newObj.points.map(transformPoint);
                            const xs = newObj.points.map(p => p.x);
                            const ys = newObj.points.map(p => p.y);
                            newObj.x = Math.min(...xs);
                            newObj.y = Math.min(...ys);
                            newObj.width = Math.max(...xs) - newObj.x;
                            newObj.height = Math.max(...ys) - newObj.y;
                        }
                    } else if (newObj.type === 'group' && newObj.children) {
                        newObj.children = newObj.children.map(child => transformRel(child, cx, cy));
                        // Update group bounds logic is complex; let's rely on children.
                    } else {
                        // Centroid based transform for fixed rects
                        // Current center
                        const ox = newObj.x + newObj.width / 2;
                        const oy = newObj.y + newObj.height / 2;
                        const nc = transformPoint({ x: ox, y: oy });

                        if (action === 'rotate') {
                            const w = newObj.width;
                            const h = newObj.height;
                            newObj.width = h;
                            newObj.height = w;
                            newObj.x = nc.x - newObj.width / 2;
                            newObj.y = nc.y - newObj.height / 2;
                        } else {
                            newObj.x = nc.x - newObj.width / 2;
                            newObj.y = nc.y - newObj.height / 2;
                        }
                    }
                    return newObj;
                };

                return transform(o);
            }
            return o;
        }));
    }, [selectedObject, getObjectBounds]);

    // ==================== INTERACTIVE CURSOR ====================
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const handleInteractiveMove = (e) => {
            // Only if not using a tool or dragging
            if (activeTool || dragMode || isDraggingTextRef.current) return;

            const coords = getCanvasCoords(e);
            if (!coords) return;

            // Check hover over objects (Top-down for correct z-index feel)
            let isHovering = false;
            let isOverAudioControl = false;
            for (let i = objects.length - 1; i >= 0; i--) {
                const obj = objects[i];
                if (obj.isBackground) continue;

                // Use getObjectBounds for robust AABB check (handles Group/Rotation/Shapes)
                const bounds = getObjectBounds(obj);
                if (bounds &&
                    coords.x >= bounds.x && coords.x <= bounds.x + bounds.width &&
                    coords.y >= bounds.y && coords.y <= bounds.y + bounds.height) {

                    // Precise Hit Check logic
                    let isPreciseHit = true;

                    // De-rotate if needed regarding the OBJECT'S CENTER
                    let hitX = coords.x;
                    let hitY = coords.y;

                    // Note: getObjectBounds returns the AABB. We need the UNROTATED objects dimensions to find the center.
                    const localBounds = getObjectBounds({ ...obj, rotation: 0 });

                    if (obj.rotation) {
                        const cx = localBounds.x + localBounds.width / 2;
                        const cy = localBounds.y + localBounds.height / 2;
                        const rad = -obj.rotation * Math.PI / 180;
                        const cos = Math.cos(rad);
                        const sin = Math.sin(rad);
                        const dx = coords.x - cx;
                        const dy = coords.y - cy;
                        hitX = cx + (dx * cos - dy * sin);
                        hitY = cy + (dx * sin + dy * cos);
                    }

                    // Check un-rotated bounds
                    if (hitX < localBounds.x || hitX > localBounds.x + localBounds.width || hitY < localBounds.y || hitY > localBounds.y + localBounds.height) {
                        isPreciseHit = false;
                    }

                    if (obj.type === 'circle') {
                        const rx = localBounds.width / 2;
                        const ry = localBounds.height / 2;
                        const cx = localBounds.x + rx;
                        const cy = localBounds.y + ry;
                        isPreciseHit = ((hitX - cx) ** 2) / (rx ** 2) + ((hitY - cy) ** 2) / (ry ** 2) <= 1.05;
                    }
                    else if (obj.type === 'triangle') {
                        const A = obj.start;
                        const B = obj.end;
                        const dx = B.x - A.x;
                        const dy = B.y - A.y;
                        const cLen = Math.sqrt(dx * dx + dy * dy);
                        const baseAngle = Math.atan2(dy, dx);
                        const radA = (obj.angles?.a || 60) * Math.PI / 180;
                        const radB = (obj.angles?.b || 60) * Math.PI / 180;
                        const radC = Math.PI - radA - radB;
                        let C = { x: A.x + cLen / 2, y: A.y - cLen };
                        if (radC > 0.01) {
                            const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                            const angleC = baseAngle - radA;
                            C = {
                                x: A.x + bLen * Math.cos(angleC),
                                y: A.y + bLen * Math.sin(angleC)
                            };
                        }
                        isPreciseHit = isPointInTriangle({ x: hitX, y: hitY }, A, B, C);
                    }
                    else if (obj.type === 'shape' && obj.points) {
                        isPreciseHit = isPointInPolygon(hitX, hitY, obj.points);
                    }
                    else if (['stroke', 'bezier', 'line'].includes(obj.type)) {
                        const threshold = Math.max(10, (obj.size || 3) / 2 + 5);
                        isPreciseHit = false;
                        if (obj.points && obj.points.length > 1) {
                            for (let k = 0; k < obj.points.length - 1; k++) {
                                if (distToSegment({ x: hitX, y: hitY }, obj.points[k], obj.points[k + 1]) <= threshold) {
                                    isPreciseHit = true;
                                    break;
                                }
                            }
                        } else if (obj.start && obj.end) {
                            if (distToSegment({ x: hitX, y: hitY }, obj.start, obj.end) <= threshold) isPreciseHit = true;
                        }
                    }

                    if (isPreciseHit) {
                        // Check Audio Controls Hover (Play Button / Slider)
                        if (obj.type === 'audio') {
                            const iconSize = 32;
                            const padding = 8;
                            const iconLocalX = obj.x + padding + iconSize / 2;
                            const iconLocalY = obj.y + 50 / 2;
                            const dist = Math.hypot(hitX - iconLocalX, hitY - iconLocalY);

                            if (dist <= iconSize / 2 + 6) {
                                isOverAudioControl = true;
                            } else if (String(playingAudioId) === String(obj.id)) {
                                // Slider check
                                const nameStartLocalX = obj.x + padding + iconSize + 12;
                                const sliderEndLocalX = obj.x + Number(obj.width || 220) - padding - 10;
                                const sliderLocalY = iconLocalY + 8;
                                if (hitX >= nameStartLocalX && hitX <= sliderEndLocalX && Math.abs(hitY - sliderLocalY) <= 10) {
                                    isOverAudioControl = true;
                                }
                            }
                        }
                        isHovering = true;
                        break;
                    }
                }
            }

            // --------------------------------------------------------
            // 2. CHECK HANDLES (Priority over object body)
            // --------------------------------------------------------
            if (selectedObject) {
                // LIVE LOOKUP: Use latest state from objects array to prevent stale handle positions after resize
                const liveObj = objects.find(o => o.id === selectedObject.id) || selectedObject;

                const bounds = getObjectBounds(liveObj);
                // We need the unrotated bounds and center to calculate handle positions correctly
                const localBounds = getObjectBounds({ ...liveObj, rotation: 0 });

                // Calculate Center
                const cx = localBounds.x + localBounds.width / 2;
                const cy = localBounds.y + localBounds.height / 2;

                const rot = liveObj.rotation || 0;
                const rad = rot * Math.PI / 180;
                const cos = Math.cos(rad);
                const sin = Math.sin(rad);

                // Helper to rotate point around center
                const rotatePoint = (x, y) => ({
                    x: cx + (x - cx) * cos - (y - cy) * sin,
                    y: cy + (x - cx) * sin + (y - cy) * cos
                });

                // HANDLE 1: ROTATION HANDLE (Top Center + Offset)
                // Position: Top middle of unrotated box, then moved up 25px
                const topMidX = localBounds.x + localBounds.width / 2;
                const topMidY = localBounds.y;
                // The handle is drawn 25px ABOVE the top edge
                const rawHandleX = topMidX;
                const rawHandleY = topMidY - 25;

                const rHandle = rotatePoint(rawHandleX, rawHandleY);

                // Hit Test Rotation Handle (Radius ~8px)
                if (Math.hypot(coords.x - rHandle.x, coords.y - rHandle.y) < 8) {
                    // Custom Rotation Cursor (MS Word Style Curved Arrow)
                    const rotateCursor = `url("data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMiIgaGVpZ2h0PSIzMiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9ImJsYWNrIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PHBhdGggZD0iTTIxIDEyYTkgOSAwIDEgMS05LTljMi41MiAwIDQuOTMgMSA2Ljc0IDIuNzRMMjEgOCIvPjxwYXRoIGQ9Ik0yMSAzdjVoLTUiLz48L3N2Zz4=") 16 16, pointer`;
                    setCanvasCursor(rotateCursor);
                    return; // Priority exit
                }

                // HANDLE 2: RESIZE HANDLES (Corners)
                const margin = 12; // Hit radius
                const corners = [
                    { x: localBounds.x, y: localBounds.y, cursor: 'nw-resize' }, // TL
                    { x: localBounds.x + localBounds.width, y: localBounds.y, cursor: 'ne-resize' }, // TR
                    { x: localBounds.x + localBounds.width, y: localBounds.y + localBounds.height, cursor: 'se-resize' }, // BR
                    { x: localBounds.x, y: localBounds.y + localBounds.height, cursor: 'sw-resize' } // BL
                ];

                for (const corner of corners) {
                    const p = rotatePoint(corner.x, corner.y);
                    if (Math.hypot(coords.x - p.x, coords.y - p.y) < margin) {
                        setCanvasCursor(corner.cursor);
                        return;
                    }
                }
            }

            // Update cursor state if changed
            setCanvasCursor(isOverAudioControl ? 'pointer' : (isHovering ? 'grab' : 'text'));
        };

        canvas.addEventListener('mousemove', handleInteractiveMove);
        return () => canvas.removeEventListener('mousemove', handleInteractiveMove);
    }, [activeTool, dragMode, objects, getCanvasCoords, getObjectBounds, selectedObject]);

    // saveNote and flushSave moved to top

    // Immediate Save Effect - runs after render when objects have definitely updated
    // Placed here to ensure saveNote and objects are available
    useEffect(() => {
        if (needsImmediateSaveRef.current) {
            console.log('[NoteEditor] Triggering immediate save after content update');
            saveNote(false); // Force save
            needsImmediateSaveRef.current = false;
        }
    }, [objects, minPages, pageBackgrounds, saveNote]);

    // Sync current background settings to preview state (called when opening settings panel)
    const syncPreviewFromCurrent = useCallback(() => {
        const currentSettings = pageBackgrounds[currentPageIndex] || {
            bgStyle, backgroundColor, gradientStart, gradientEnd, gradientAngle, gradientPreset, gradientTheme,
            patternType, patternColor, patternBgColor, patternSecondaryColor,
            patternSpacingMM, patternSpacingVMM, patternAngle, patternStrokeWidth, patternDotRadius,
            patternBgType, patternGradientPreset, patternGradientStart, patternGradientEnd,
            patternGradientAngle, patternGradientTheme,
            bgOpacity
        };

        setPreviewBgStyle(currentSettings.bgStyle);
        setPreviewBgColor(currentSettings.backgroundColor);
        setPreviewGradientStart(currentSettings.gradientStart);
        setPreviewGradientEnd(currentSettings.gradientEnd);
        setPreviewGradientAngle(currentSettings.gradientAngle);
        setPreviewGradientPreset(currentSettings.gradientPreset);
        setPreviewGradientTheme(currentSettings.gradientTheme);
        const effectivePatternType = (!currentSettings.patternType || currentSettings.patternType === 'none')
            ? 'dots'
            : currentSettings.patternType;

        setPreviewPatternType(effectivePatternType);

        // If transitioning from 'none', pattern color might be the default line color (#333333).
        // For dots on black bg, we might want a lighter default if it's the very first open?
        // But respecting the saved color is safer. We just ensure type syncs.
        setPreviewPatternColor(currentSettings.patternColor);
        setPreviewPatternBgColor(currentSettings.patternBgColor);
        setPreviewPatternSecondaryColor(currentSettings.patternSecondaryColor);
        setPreviewPatternSpacingMM(currentSettings.patternSpacingMM);
        setPreviewPatternSpacingVMM(currentSettings.patternSpacingVMM || currentSettings.patternSpacingMM || 7);
        setPreviewPatternAngle(currentSettings.patternAngle);
        setPreviewPatternStrokeWidth(currentSettings.patternStrokeWidth);
        setPreviewPatternDotRadius(currentSettings.patternDotRadius);
        setPreviewPatternBgType(currentSettings.patternBgType || 'solid');
        setPreviewPatternGradientPreset(currentSettings.patternGradientPreset || 'simple');
        setPreviewPatternGradientStart(currentSettings.patternGradientStart || '#ffffff');
        setPreviewPatternGradientEnd(currentSettings.patternGradientEnd || '#e0e0e0');
        setPreviewPatternGradientAngle(currentSettings.patternGradientAngle || 180);
        setPreviewPatternGradientTheme(currentSettings.patternGradientTheme || '#667eea');
        setPreviewBgOpacity(currentSettings.bgOpacity);
    }, [pageBackgrounds, currentPageIndex, bgStyle, backgroundColor, gradientStart, gradientEnd, gradientAngle, gradientPreset, gradientTheme,
        patternType, patternColor, patternBgColor, patternSecondaryColor,
        patternSpacingMM, patternSpacingVMM, patternAngle, patternStrokeWidth, patternDotRadius,
        patternBgType, patternGradientPreset, patternGradientStart, patternGradientEnd,
        patternGradientAngle, patternGradientTheme, bgOpacity]);


    // Apply preview settings to main state based on mode
    const applyBackgroundSettings = useCallback(() => {
        const newSettings = {
            bgStyle: previewBgStyle,
            backgroundColor: previewBgColor,
            gradientStart: previewGradientStart,
            gradientEnd: previewGradientEnd,
            gradientAngle: previewGradientAngle,
            gradientPreset: previewGradientPreset,
            gradientTheme: previewGradientTheme,
            patternType: previewPatternType,
            patternColor: previewPatternColor,
            patternBgColor: previewPatternBgColor,
            patternSecondaryColor: previewPatternSecondaryColor,
            patternSpacingMM: previewPatternSpacingMM,
            patternSpacingVMM: previewPatternSpacingVMM,
            patternAngle: previewPatternAngle,
            patternStrokeWidth: previewPatternStrokeWidth,
            patternDotRadius: previewPatternDotRadius,
            patternBgType: previewPatternBgType,
            patternGradientPreset: previewPatternGradientPreset,
            patternGradientStart: previewPatternGradientStart,
            patternGradientEnd: previewPatternGradientEnd,
            patternGradientAngle: previewPatternGradientAngle,
            patternGradientTheme: previewPatternGradientTheme,
            bgOpacity: previewBgOpacity
        };


        if (bgApplyMode === 'all') {
            // Update Global State
            setBgStyle(previewBgStyle);
            setBackgroundColor(previewBgColor);
            setGradientStart(previewGradientStart);
            setGradientEnd(previewGradientEnd);
            setGradientAngle(previewGradientAngle);
            setGradientPreset(previewGradientPreset);
            setGradientTheme(previewGradientTheme);
            setPatternType(previewPatternType);
            setPatternColor(previewPatternColor);
            setPatternBgColor(previewPatternBgColor);
            setPatternSecondaryColor(previewPatternSecondaryColor);
            setPatternSpacingMM(previewPatternSpacingMM);
            setPatternSpacingVMM(previewPatternSpacingVMM);
            setPatternAngle(previewPatternAngle);
            setPatternStrokeWidth(previewPatternStrokeWidth);
            setPatternDotRadius(previewPatternDotRadius);
            setPatternBgType(previewPatternBgType);
            setPatternGradientPreset(previewPatternGradientPreset);
            setPatternGradientStart(previewPatternGradientStart);
            setPatternGradientEnd(previewPatternGradientEnd);
            setPatternGradientAngle(previewPatternGradientAngle);
            setPatternGradientTheme(previewPatternGradientTheme);
            setBgOpacity(previewBgOpacity);

            // Clear all per-page overrides to enforce global uniformity
            setPageBackgrounds({});
        } else if (bgApplyMode === 'current') {
            setPageBackgrounds(prev => ({
                ...prev,
                [currentPageIndex]: newSettings
            }));
        } else if (bgApplyMode === 'custom') {
            setPageBackgrounds(prev => {
                const next = { ...prev };
                customPageSelection.forEach(idx => {
                    next[idx] = newSettings;
                });
                return next;
            });
        }
    }, [bgApplyMode, currentPageIndex, customPageSelection, previewBgStyle, previewBgColor, previewGradientStart, previewGradientEnd,
        previewGradientAngle, previewGradientPreset, previewGradientTheme, previewPatternType, previewPatternColor,
        previewPatternBgColor, previewPatternSecondaryColor, previewPatternSpacingMM,
        previewPatternSpacingVMM, previewPatternAngle, previewPatternStrokeWidth,
        previewPatternDotRadius, previewPatternBgType, previewPatternGradientPreset,
        previewPatternGradientStart, previewPatternGradientEnd, previewPatternGradientAngle,
        previewPatternGradientTheme, previewBgOpacity]);

    const handleEditorScroll = useCallback((e) => {
        // Trigger redraw for viewport culling updates on scroll
        if (redrawCanvasRef.current) {
            window.requestAnimationFrame(() => redrawCanvasRef.current());
        }

        const { scrollTop, clientHeight } = e.target;
        const { width: VISUAL_W } = getPageDimensions();
        const LOGICAL_W = VISUAL_W / zoomLevel;
        const A4_ASPECT_RATIO = 595.28 / 841.89;
        const PAGE_HEIGHT = LOGICAL_W / A4_ASPECT_RATIO;

        // Use consistent page height calculation
        const fullPageHeight = PAGE_HEIGHT + PAGE_GAP;

        // Simple calculation: middle of viewport determines "Current Page"
        // Convert scroll coordinates (visual/zoomed) to logical by dividing by zoomLevel
        const centerY = (scrollTop + clientHeight / 2) / zoomLevel;

        const pageIndex = Math.floor(centerY / fullPageHeight);

        // Clamp to valid range using the current known total pages
        // We use Math.max(minPages, derived) source of truth indirectly via calculating max here
        const contentDerivedMax = Math.ceil((contentHeightRef.current || PAGE_HEIGHT) / fullPageHeight);
        const effectiveTotal = Math.max(minPages, contentDerivedMax);

        const maxPageIndex = Math.max(0, effectiveTotal - 1);
        setCurrentPageIndex(Math.max(0, Math.min(pageIndex, maxPageIndex)));
    }, [getPageDimensions, zoomLevel, minPages]);

    // Calculate total page count (capped at MAX_PAGES)
    // SOURCE OF TRUTH: minPages
    const getTotalPages = useCallback(() => {
        return Math.max(1, minPages);
    }, [minPages]);

    // Add a page at a specific position
    const addPageAt = useCallback((position) => {
        if (isProcessingPageOp.current) return;
        isProcessingPageOp.current = true;

        const { width: VISUAL_W } = getPageDimensions();
        const LOGICAL_W = VISUAL_W / zoomLevel;
        const A4_ASPECT_RATIO = 595.28 / 841.89;
        const PAGE_HEIGHT = LOGICAL_W / A4_ASPECT_RATIO;
        const totalPages = getTotalPages();

        if (totalPages >= MAX_PAGES) {
            isProcessingPageOp.current = false;
            return; // Can't add more pages
        }

        let insertAtPage;
        if (position === 'start') insertAtPage = 0;
        else if (position === 'end') insertAtPage = totalPages;
        else insertAtPage = position; // Numeric position for "in between"

        const insertY = insertAtPage * (PAGE_HEIGHT + PAGE_GAP);
        const shiftAmount = PAGE_HEIGHT + PAGE_GAP;

        // Shift all objects at or below insertY down by one page
        setObjects(prev => prev.map(obj => {
            const bounds = getObjectBounds(obj);
            if (bounds && bounds.y >= insertY - 1) { // -1 tolerance
                return getEffectiveObject(obj, { x: 0, y: shiftAmount });
            }
            return obj;
        }));

        // Shift TEXT content by inserting newlines
        // Only if we have text and aren't appending to the very end
        if (typedText && insertAtPage < totalPages) {
            const activeAH = (lineHeight < 5) ? lineHeight * (fontSize || 18) : lineHeight;
            // Calculate how many newlines fit in a page (+ gap)
            const linesToInsert = Math.floor(shiftAmount / activeAH);
            const spacer = '\n'.repeat(linesToInsert);

            let splitIndex = typedText.length;
            if (insertAtPage === 0) {
                splitIndex = 0;
            } else {
                // Find the first line that starts at or after insertY
                // We use textLayoutRef which contains the computed layout
                const layout = textLayoutRef.current || [];
                const line = layout.find(l => l.y >= insertY);
                if (line) {
                    splitIndex = line.startIndex;
                }
            }

            // Insert the spacer
            const newText = typedText.slice(0, splitIndex) + spacer + typedText.slice(splitIndex);
            setTypedText(newText);
        }

        // Shift pageBackgrounds indices
        setPageBackgrounds(prev => {
            const newBg = {};
            Object.keys(prev).forEach(key => {
                const pageIdx = parseInt(key);
                if (pageIdx >= insertAtPage) {
                    newBg[pageIdx + 1] = prev[key];
                } else {
                    newBg[pageIdx] = prev[key];
                }
            });
            return newBg;
        });

        // Update content height to include new page (CAPPED)
        // Subtract PAGE_GAP to ensure we land exactly on the page boundary, not the start of the next one
        contentHeightRef.current = Math.min(MAX_LOGICAL_HEIGHT, Math.max(contentHeightRef.current, (totalPages + 1) * (PAGE_HEIGHT + PAGE_GAP) - PAGE_GAP));

        // Signal immediate save BEFORE state updates to ensure the effect catches it
        needsImmediateSaveRef.current = true;

        // Increment minimum page count
        setMinPages(prev => Math.min(MAX_PAGES, prev + 1));

        // Trigger generic refresh
        setRefreshKey(prev => prev + 1);

        // Close menus
        setPageMenuOpen(false);
        setAddPageSubmenu(null);

        // Trigger redraw
        setTimeout(() => {
            if (redrawCanvasRef.current) redrawCanvasRef.current();
            isProcessingPageOp.current = false;
        }, 50);
    }, [getPageDimensions, zoomLevel, getTotalPages, getObjectBounds, saveNote, getEffectiveObject, fontSize, lineHeight, typedText]);

    // Auto-Add Page on Text Overflow
    // PERF: Debounced — prevents full overflow check on every keystroke.
    // The check runs 400ms after the user stops typing.
    const autoAddPageTimerRef = useRef(null);
    const prevCheckedTypedTextForOverflow = useRef('');
    useEffect(() => {
        // Clear any pending check from the previous keystroke
        if (autoAddPageTimerRef.current) clearTimeout(autoAddPageTimerRef.current);

        autoAddPageTimerRef.current = setTimeout(() => {
            if (!typedTextRef.current || !textLayoutRef.current || textLayoutRef.current.length === 0) return;

            // BUGFIX: Prevent ZOOM changes from inadvertently triggering Auto-Add Page.
            // When Zoom changes, getPageDimensions/addPageAt change references, triggering this effect.
            // If text was near the bottom, it would falsely add a page and shift out-of-bounds shapes.
            if (typedText === prevCheckedTypedTextForOverflow.current) return;
            prevCheckedTypedTextForOverflow.current = typedText;

            const { width: VISUAL_W } = getPageDimensions();
            const LOGICAL_W = VISUAL_W / zoomLevel;
            const A4_ASPECT_RATIO = 595.28 / 841.89;
            const PAGE_HEIGHT = LOGICAL_W / A4_ASPECT_RATIO;
            const PAGE_GAP = 24; // Ensure this matches component constant

            const lastLine = textLayoutRef.current[textLayoutRef.current.length - 1];
            if (!lastLine) return;

            const lastLineBottom = lastLine.y + lastLine.height;

            // Calculate total available height based on current pages
            const totalPages = getTotalPages();
            const currentTotalHeight = totalPages * (PAGE_HEIGHT + PAGE_GAP) - PAGE_GAP;

            const BUFFER = 60; // 60px buffer to ensure we add page BEFORE it visually cuts off
            if (lastLineBottom > currentTotalHeight - BUFFER) {
                // Avoid infinite loop if max pages reached or already adding
                if (totalPages < MAX_PAGES && !isProcessingPageOp.current) {
                    addPageAt('end');
                    // Scroll to new page after a short delay to allow render
                    setTimeout(() => scrollToCursor(), 100);
                }
            }
        }, 400);

        return () => { if (autoAddPageTimerRef.current) clearTimeout(autoAddPageTimerRef.current); };
    }, [typedText, zoomLevel, getTotalPages, addPageAt, getPageDimensions]);

    // Delete selected pages
    const deletePages = useCallback((pageNumbers) => {
        if (!pageNumbers || pageNumbers.length === 0) return;
        if (isProcessingPageOp.current) return;
        isProcessingPageOp.current = true;

        const { width: VISUAL_W } = getPageDimensions();
        const LOGICAL_W = VISUAL_W / zoomLevel;
        const A4_ASPECT_RATIO = 595.28 / 841.89;
        const PAGE_HEIGHT = LOGICAL_W / A4_ASPECT_RATIO;

        // Sort page numbers in descending order to delete from bottom up
        const sortedPages = [...pageNumbers].sort((a, b) => b - a);
        const pagesToDeleteSet = new Set(sortedPages.map(p => p - 1)); // 0-indexed set

        // 1. DELETE TEXT ON DELETED PAGES (Robust Line-Based Approach)
        // Identify which logical lines fall on the deleted page index
        // We use textLines state derived from typedText for consistency with lineRects
        const allLines = typedText.split(/\r\n|\r|\n/);
        const rangesToDelete = [];
        let currentIndex = 0;

        const activeFontSize = 18;

        allLines.forEach((line, i) => {
            // ROBUST INDEX CALCULATION:
            // Identify the actual delimiter used in typedText for this line
            const lineContentLength = line.length;

            // Check what follows this line content in the raw text
            // It could be \r\n, \n, \r, or EOF
            let delimiterLength = 0;
            if (currentIndex + lineContentLength < typedText.length) {
                const char1 = typedText[currentIndex + lineContentLength];
                if (char1 === '\r') {
                    // Check next char for \n
                    if (currentIndex + lineContentLength + 1 < typedText.length && typedText[currentIndex + lineContentLength + 1] === '\n') {
                        delimiterLength = 2; // \r\n
                    } else {
                        delimiterLength = 1; // \r
                    }
                } else if (char1 === '\n') {
                    delimiterLength = 1; // \n
                }
            }

            const fullLineLength = lineContentLength + delimiterLength;

            // Use lineRects to identify page, fallback to calculation if missing
            const linePage = lineRects[i] ? lineRects[i].page : Math.floor((i * 1.5 * activeFontSize) / (PAGE_HEIGHT + PAGE_GAP)); // Fallback estimation

            if (pagesToDeleteSet.has(linePage)) {
                // Delete this line including its trailing newline
                rangesToDelete.push({ start: currentIndex, end: currentIndex + fullLineLength });
            }
            currentIndex += fullLineLength;
        });

        // Continue with existing range merging and style cleanup...

        // Apply deletions to typedText (working backwards)
        // Sort ranges descending
        rangesToDelete.sort((a, b) => b.start - a.start);

        // Merge overlapping/adjacent ranges
        const mergedRanges = [];
        if (rangesToDelete.length > 0) {
            let current = rangesToDelete[0];
            for (let i = 1; i < rangesToDelete.length; i++) {
                const next = rangesToDelete[i]; // Lower start index (since sorted desc)
                if (next.end >= current.start) { // Overlap or adjacent
                    current.start = Math.min(current.start, next.start);
                    // end is max(current.end, next.end) - but current.end is clearly higher/equal usually
                } else {
                    mergedRanges.push(current);
                    current = next;
                }
            }
            mergedRanges.push(current);
        }

        if (mergedRanges.length > 0) {
            let newText = typedText;
            let newStyles = charStyles ? [...charStyles] : [];

            mergedRanges.forEach(range => {
                const s = Math.max(0, range.start);
                const e = Math.min(newText.length, range.end);

                if (e > s) {
                    const deleteLength = e - s;

                    // 1. Remove text
                    newText = newText.slice(0, s) + newText.slice(e);

                    // 2. Update Styles
                    if (newStyles.length > 0) {
                        // Filter out styles completely inside the deleted range
                        newStyles = newStyles.filter(style => {
                            // If style is completely within deletion, remove it
                            if (style.start >= s && style.end <= e) return false;

                            // If style overlaps:
                            // a. Style starts before, ends inside -> Truncate end
                            if (style.start < s && style.end > s && style.end <= e) {
                                // Mutating safe copy
                                style.end = s;
                                return true;
                            }
                            // b. Style starts inside, ends after -> Truncate start & Shift
                            if (style.start >= s && style.start < e && style.end > e) {
                                style.start = s;
                                style.end = style.end - deleteLength;
                                return true;
                            }
                            // c. Style encloses deletion -> Shrink
                            if (style.start < s && style.end > e) {
                                style.end = style.end - deleteLength;
                                return true;
                            }
                            return true;
                        });

                        // Shift all styles that start AFTER the deletion
                        newStyles.forEach(style => {
                            if (style.start >= e) {
                                style.start -= deleteLength;
                                style.end -= deleteLength;
                            }
                        });
                    }
                }
            });

            // Also remove any stray characters that might be left (like extra newlines)?
            // For now, raw logic is safer.
            setTypedText(newText);
            setCharStyles(newStyles);

            // RESET CURSOR: Clamp cursor to new text length to prevent it from "holding open" the deleted pages
            if (cursorIndex > newText.length) {
                setCursorIndex(newText.length);
                cursorIndexRef.current = newText.length;
            }
        }

        // 2. DELETE/SHIFT OBJECTS (Existing Logic)
        sortedPages.forEach(pageNum => {
            const pageIndex = pageNum - 1; // Convert to 0-indexed
            const pageStartY = pageIndex * (PAGE_HEIGHT + PAGE_GAP);
            const pageEndY = pageStartY + PAGE_HEIGHT;
            const shiftAmount = PAGE_HEIGHT + PAGE_GAP;

            // Remove objects within this page, shift objects below up
            setObjects(prev => prev
                .filter(obj => {
                    const bounds = getObjectBounds(obj);
                    // PARANOID CHECK: Ensure bounds and height exist to prevent crash
                    if (!bounds || typeof bounds.height !== 'number') return true;
                    // Remove if object is mostly within this page
                    const objCenterY = bounds.y + bounds.height / 2;
                    return !(objCenterY >= pageStartY && objCenterY < pageEndY);
                })
                .map(obj => {
                    const bounds = getObjectBounds(obj);
                    // PARANOID CHECK
                    if (bounds && typeof bounds.y === 'number' && bounds.y >= pageEndY) {
                        return getEffectiveObject(obj, { x: 0, y: -shiftAmount });
                    }
                    return obj;
                })
            );

            // Shift pageBackgrounds indices
            setPageBackgrounds(prev => {
                const newBg = {};
                Object.keys(prev).forEach(key => {
                    const idx = parseInt(key);
                    if (idx < pageIndex) {
                        newBg[idx] = prev[key];
                    } else if (idx > pageIndex) {
                        newBg[idx - 1] = prev[key];
                    }
                    // Skip the deleted page index
                });
                return newBg;
            });
        });

        // Decrement minimum page count by number deleted (keep at least 1)
        setMinPages(prev => Math.max(1, prev - pageNumbers.length));

        // CRITICAL: Recalculate Content Height immediately to prevent "Ghost Page"
        // Since we filtered objects, we can't easily access the new list here due to closure.
        // But we know we shifted everything.
        // Safer approach: Reset contentHeightRef to a safe minimum, and let the next redraw/check verify it.
        // OR better: use the known total pages - deleted count.
        // We know logical height = (totalPages - deleted) * (PAGE_HEIGHT + PAGE_GAP)
        // This is an ESTIMATE but it fixes the "Extra Page" bug immediately.
        const currentTotal = Math.ceil((contentHeightRef.current || PAGE_HEIGHT) / (PAGE_HEIGHT + PAGE_GAP));
        const newTotal = Math.max(1, currentTotal - pageNumbers.length);
        contentHeightRef.current = newTotal * (PAGE_HEIGHT + PAGE_GAP) - PAGE_GAP; // Exact height of N pages

        // Signal immediate save BEFORE state updates to ensure the effect catches it
        needsImmediateSaveRef.current = true;

        // Decrement minimum page count by number deleted (keep at least 1)
        setMinPages(prev => Math.max(1, prev - pageNumbers.length));

        // Trigger generic refresh
        setRefreshKey(prev => prev + 1);

        // Close modal and reset selection
        setDeletePageOpen(false);
        setSelectedPagesToDelete([]);
        setPageMenuOpen(false);

        // Trigger redraw
        setTimeout(() => {
            if (redrawCanvasRef.current) redrawCanvasRef.current();
            isProcessingPageOp.current = false;
        }, 50);
    }, [getPageDimensions, zoomLevel, getObjectBounds, saveNote, getEffectiveObject, typedText]);


    // Helper: Get Axis-Aligned Bounding Box (AABB) of a rotated object
    const getRotatedAABB = useCallback((obj) => {
        if (!obj.rotation) {
            return {
                minX: obj.x,
                maxX: obj.x + obj.width,
                minY: obj.y,
                maxY: obj.y + obj.height
            };
        }

        const cx = obj.x + obj.width / 2;
        const cy = obj.y + obj.height / 2;
        const rad = obj.rotation * Math.PI / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        const corners = [
            { x: obj.x, y: obj.y },
            { x: obj.x + obj.width, y: obj.y },
            { x: obj.x + obj.width, y: obj.y + obj.height },
            { x: obj.x, y: obj.y + obj.height }
        ];

        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

        corners.forEach(p => {
            const dx = p.x - cx;
            const dy = p.y - cy;
            const rx = cx + (dx * cos - dy * sin);
            const ry = cy + (dx * sin + dy * cos);
            minX = Math.min(minX, rx);
            maxX = Math.max(maxX, rx);
            minY = Math.min(minY, ry);
            maxY = Math.max(maxY, ry);
        });

        return { minX, maxX, minY, maxY };
    }, []);

    // Helper: precise collision detection between text line (rect) and objects
    const getHorizontalCollisions = useCallback((obj, y, height) => {
        // BACKGROUND OBJECTS DO NOT AFFECT TEXT WRAPPING
        if (obj.isBackground) return [];

        // AUDIO: Simple, bulletproof AABB collision (ONLY when preciseTextWrap is OFF)
        // When preciseTextWrap is enabled, fall through to polygon-based logic below
        if (obj.type === 'audio' && !obj.isBackground && obj.preciseTextWrap === false) {
            const PADDING = 6;

            // Get raw dimensions - FORCE NUMBER CASTING to prevent string concat errors
            const rawX = Number(obj.x) || 0;
            const rawY = Number(obj.y) || 0;
            const rawW = Number(obj.width) || 220;
            const rawH = Number(obj.height) || 50;
            const rot = Number(obj.rotation) || 0;

            // Calculate visual AABB (accounting for rotation)
            let minX = rawX, maxX = rawX + rawW;
            let minY = rawY, maxY = rawY + rawH;

            if (rot !== 0) {
                // Calculate rotated corners
                const cx = rawX + rawW / 2;
                const cy = rawY + rawH / 2;
                const rad = rot * Math.PI / 180;
                const cos = Math.cos(rad);
                const sin = Math.sin(rad);
                const hw = rawW / 2;
                const hh = rawH / 2;

                const corners = [
                    { x: -hw, y: -hh },
                    { x: hw, y: -hh },
                    { x: hw, y: hh },
                    { x: -hw, y: hh }
                ].map(p => ({
                    x: cx + (p.x * cos - p.y * sin),
                    y: cy + (p.x * sin + p.y * cos)
                }));

                const xs = corners.map(c => c.x);
                const ys = corners.map(c => c.y);
                minX = Math.min(...xs);
                maxX = Math.max(...xs);
                minY = Math.min(...ys);
                maxY = Math.max(...ys);
            }

            // Check Y overlap first
            const lineTop = y - height;
            const lineBottom = y;
            const objTop = minY - 8;
            const objBottom = maxY;

            if (objTop >= lineBottom || objBottom <= lineTop) {
                return []; // No vertical overlap
            }

            // Return collision blocking the full X range
            return [{
                start: minX - PADDING,
                end: maxX + PADDING,
                wrapByWord: obj.wrapByWord || false
            }];
        }

        const rawCollisions = [];
        const bounds = getObjectBounds(obj);
        if (!bounds) return []; // Defensive check
        // Account for border thickness: stroke extends outward by half lineWidth
        const halfStrokeExt = (obj.size || 0) / 2;
        const PADDING_H = 2 + halfStrokeExt; // Horizontal margin + border overshoot
        const PADDING_TOP = 2 + halfStrokeExt; // Top padding + border overshoot
        const PADDING_BOTTOM = -8; // NO bottom padding to prevent next-line wrapping

        // Calculate Rotated Polygon Points (for Rect/Image/Textbox/Audio)
        let effectivePoints = null;
        // Always calculate effectivePoints for Audio to ensure precise wrapping
        if (obj.type === 'audio' || (obj.rotation && obj.rotation !== 0 && (obj.type === 'rect' || obj.type === 'image' || obj.type === 'textbox' || obj.type === 'triangle'))) {
            const cx = bounds.x + bounds.width / 2;
            const cy = bounds.y + bounds.height / 2;
            const rad = (obj.rotation || 0) * Math.PI / 180; // CRITICAL: fallback to 0 to prevent NaN
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);

            if (obj.type === 'triangle') {
                // Calculate UNROTATED triangle vertices first
                const A = obj.start;
                const B = obj.end;
                const dx = B.x - A.x;
                const dy = B.y - A.y;
                const cLen = Math.sqrt(dx * dx + dy * dy);
                const baseAngle = Math.atan2(dy, dx);
                const radA = (obj.angles?.a || 60) * Math.PI / 180;
                const radB = (obj.angles?.b || 60) * Math.PI / 180;
                const radC = Math.PI - radA - radB;
                let C = { x: A.x, y: A.y };
                if (radC > 0.01) {
                    const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                    const angleC = baseAngle - radA;
                    C = {
                        x: A.x + bLen * Math.cos(angleC),
                        y: A.y + bLen * Math.sin(angleC)
                    };
                }
                // Rotate A, B, C around center
                effectivePoints = [A, B, C].map(p => {
                    const pdx = p.x - cx;
                    const pdy = p.y - cy;
                    return {
                        x: cx + (pdx * cos - pdy * sin),
                        y: cy + (pdx * sin + pdy * cos)
                    };
                });

            } else {
                // Fix: Get UNROTATED dimensions for correct polygon points
                // Previous code incorrectly used bounds.width/height which are the AABB of the rotated shape
                let rawW, rawH;
                if (obj.type === 'rect' && obj.start && obj.end) {
                    rawW = Math.abs(obj.end.x - obj.start.x);
                    rawH = Math.abs(obj.end.y - obj.start.y);
                } else {
                    // Audio has default visual width 220 if not set (match drawObject)
                    if (obj.type === 'audio') {
                        rawW = obj.width !== undefined ? obj.width : 220;
                        rawH = obj.height !== undefined ? obj.height : 50;
                    } else {
                        rawW = obj.width || 0;
                        rawH = obj.height || 0;
                    }
                }
                const hw = rawW / 2;
                const hh = rawH / 2;

                effectivePoints = [
                    { x: -hw, y: -hh }, // TL
                    { x: hw, y: -hh },  // TR
                    { x: hw, y: hh },   // BR
                    { x: -hw, y: hh }   // BL
                ].map(p => ({
                    x: cx + (p.x * cos - p.y * sin),
                    y: cy + (p.x * sin + p.y * cos)
                }));
            }
        }

        // Text line occupies Y range from (baseline - lineHeight) to baseline
        const lineTop = y - height;
        const lineBottom = y;

        // Object's detection zone - ASYMMETRIC vertical expansion
        let objTop = bounds.y - PADDING_TOP;
        let objBottom = bounds.y + bounds.height + PADDING_BOTTOM;

        if (effectivePoints) {
            // Use rotated bounding box for global clearance check
            const ys = effectivePoints.map(p => p.y);
            objTop = Math.min(...ys) - PADDING_TOP;
            objBottom = Math.max(...ys) + PADDING_BOTTOM;
        }

        // CLEARANCE CHECK: logical "Not Overlapping"
        // Use >= and <= to allow exact boundary touching (prevent ghost wrapping)
        if (objTop >= lineBottom || objBottom <= lineTop) return [];

        // Use horizontal padding for addCollision
        const PADDING = PADDING_H;

        // Helper to add collision with padding and wrapByWord flag
        const addCollision = (start, end) => {
            rawCollisions.push({ start: start - PADDING, end: end + PADDING, wrapByWord: obj.wrapByWord || false });
        };

        // MODE 1: RECTANGULAR SHIELD (Box Wrap)
        if (obj.preciseTextWrap === false && !obj.includeTextInside) {
            // When object is rotated, use axis-aligned bounding box (AABB) of rotated corners
            if (effectivePoints && effectivePoints.length > 0) {
                const xs = effectivePoints.map(p => p.x);
                const rotatedMinX = Math.min(...xs);
                const rotatedMaxX = Math.max(...xs);
                addCollision(rotatedMinX, rotatedMaxX);
            } else {
                addCollision(bounds.x, bounds.x + bounds.width);
            }
        } else if (obj.type === 'circle') {
            // For geometric calculations, use raw line bounds (without padding)
            const yTop = y - height;
            const yBottom = y;

            const rx = bounds.width / 2;
            const ry = bounds.height / 2;
            const cx = bounds.x + rx;
            const cy = bounds.y + ry;
            const strokeWidth = obj.size || 2;

            // Determine relevant Ys to sample to ensure we catch the widest obstacle (Solid) AND narrowest hole (Hollow)
            // We sample the top of the text line, the bottom, and the equator (if inside)
            const overlapTop = Math.max(yTop, cy - ry);
            const overlapBottom = Math.min(yBottom, cy + ry);

            if (overlapTop < overlapBottom) {
                if (obj.includeTextInside) {
                    // MODE 2: SAFE INNER BOX (Hollow) + DYNAMIC OUTER CURVE
                    // Find the NARROWEST inner width (safe zone) -> maxDy
                    const maxDy = Math.max(Math.abs(overlapTop - cy), Math.abs(overlapBottom - cy));

                    // Find the WIDEST outer width (obstacle boundary) -> minDy
                    let minDy = 0;
                    if (cy < overlapTop) minDy = overlapTop - cy;
                    else if (cy > overlapBottom) minDy = cy - overlapBottom;

                    if (maxDy < ry) {
                        const minDx = rx * Math.sqrt(1 - (maxDy / ry) ** 2); // Inner safe edge (of the bounding box)
                        const maxDx = rx * Math.sqrt(1 - (minDy / ry) ** 2); // Outer obstacle edge

                        // Block between outer curve and inner box, accounting for stroke width
                        // Left block: [cx - maxDx, cx - minDx + strokeWidth]
                        addCollision(cx - maxDx, cx - minDx + strokeWidth);
                        // Right block: [cx + minDx - strokeWidth, cx + maxDx]
                        addCollision(cx + minDx - strokeWidth, cx + maxDx);
                    } else {
                        // Band touches/crosses the pole -> No safe inner width
                        const maxDx = rx * Math.sqrt(1 - (minDy / ry) ** 2);
                        addCollision(cx - maxDx, cx + maxDx);
                    }
                } else {
                    // MODE 3: SOLID PRECISE (Block Span)
                    let minDy = 0;
                    if (cy < overlapTop) minDy = overlapTop - cy;
                    else if (cy > overlapBottom) minDy = cy - overlapBottom;

                    const maxDx = rx * Math.sqrt(1 - (minDy / ry) ** 2);
                    addCollision(cx - maxDx, cx + maxDx);
                }
            }
        } else if ((obj.type === 'rect' || obj.type === 'image' || obj.type === 'textbox' || obj.type === 'audio') && !effectivePoints) {
            const strokeWidth = (obj.size || 2) + 1; // Slight extra padding for border

            // Calculate corner adjustments if applicable
            let cornerInset = 0;
            if (obj.type === 'rect' && obj.cornerRadius > 0) {
                // Determine the Y-range of the text line that actually overlaps the object
                const overlapY_top = Math.max(lineTop, bounds.y);
                const overlapY_bottom = Math.min(lineBottom, bounds.y + bounds.height);

                if (overlapY_top < overlapY_bottom) {
                    const radius = Math.min(obj.cornerRadius, Math.min(bounds.width, bounds.height) / 2);

                    // We want to find the "Maximum Width" (Minimum Inset) the object occupies in this Y-interval.
                    // The object is widest in the middle (inset 0) and narrowest at the tips (inset radius).
                    // So we want the Y in the overlap interval that is CLOSEST to the vertical center of the rect.

                    const rectCenterY = bounds.y + bounds.height / 2;
                    // Clamp rectCenterY to the overlap interval to find the best sampling point
                    const bestSampleY = Math.max(overlapY_top, Math.min(overlapY_bottom, rectCenterY));

                    const relY = bestSampleY - bounds.y;

                    // Calculate inset at this best Y
                    // Top Corners
                    if (relY < radius) {
                        const dy = radius - relY;
                        // Safety clamp for dy to avoid NaN if floating point weirdness
                        if (dy < radius) {
                            const dx = Math.sqrt(radius * radius - dy * dy);
                            cornerInset = radius - dx;
                        } else {
                            cornerInset = radius; // Should technically be 0 width? but radius inset implies circle start.
                        }
                    }
                    // Bottom Corners
                    else if (relY > bounds.height - radius) {
                        const dy = relY - (bounds.height - radius);
                        if (dy < radius) {
                            const dx = Math.sqrt(radius * radius - dy * dy);
                            cornerInset = radius - dx;
                        } else {
                            cornerInset = radius;
                        }
                    }
                }
            }

            if (obj.includeTextInside) {
                // MODE 2: HOLLOW RECT
                // Check for VERTICAL overlap with Top or Bottom borders
                // The text line is defined by [lineTop, lineBottom]
                // Top Border Y range: [bounds.y, bounds.y + strokeWidth]
                // Bottom Border Y range: [bounds.y + bounds.height - strokeWidth, bounds.y + bounds.height]

                const topBorderLimit = bounds.y + strokeWidth;
                const bottomBorderStart = bounds.y + bounds.height - strokeWidth;

                // STRICT CHECK: Does the text line touch/cross the top or bottom thick borders?
                // Note: lineTop/lineBottom are the vertical bounds of the text itself.
                const overlapsTop = (lineTop < topBorderLimit) && (lineBottom > bounds.y);
                const overlapsBottom = (lineBottom > bounds.y + bounds.height) && (lineTop < bounds.y + bounds.height) || (lineBottom > bottomBorderStart && lineTop < bounds.y + bounds.height);

                if (overlapsTop || overlapsBottom) {
                    // Overlapping the horizontal borders: Block the FULL width to prevent drawing ON the border
                    // Respect corners? Borders usually follow corners.
                    addCollision(bounds.x + cornerInset, bounds.x + bounds.width - cornerInset);
                } else {
                    // Strictly INSIDE the vertical bounds (between top and bottom borders)
                    // Block Left Wall: Bounds X to Bounds X + Stroke
                    addCollision(bounds.x + cornerInset, bounds.x + strokeWidth + ((cornerInset > 0) ? 0 : 0)); // Complex to mix stroke and corner, simpler to just inset
                    // Block Right Wall: Bounds Right - Stroke to Bounds Right
                    addCollision(bounds.x + bounds.width - strokeWidth, bounds.x + bounds.width - cornerInset);
                }
            } else {
                // MODE 3: SOLID RECT w/ Corner Radius Support
                addCollision(bounds.x + cornerInset, bounds.x + bounds.width - cornerInset);
            }
        } else if (obj.type === 'shape' || effectivePoints) {
            // SHAPES: Use bounding box for includeTextInside or non-precise mode
            // Use polygon segments for precise wrapping (default)

            // For rotated rect-like objects, we rely on the generic precise/imprecise logic below.
            // Previously, there was a block here that forced AABB for rotated rects, ignoring preciseTextWrap.

            if (obj.preciseTextWrap === false && !obj.includeTextInside && obj.type !== 'audio') {
                // Use rotated AABB when effectivePoints exist (for shapes)
                if (effectivePoints && effectivePoints.length > 0) {
                    const xs = effectivePoints.map(p => p.x);
                    addCollision(Math.min(...xs), Math.max(...xs));
                } else {
                    addCollision(bounds.x, bounds.x + bounds.width);
                }
            } else {
                // Precise Mode (Polygon based)
                const pts = effectivePoints || obj.points;
                const yTop = y - height;
                const yBottom = y;
                const halfStroke = (obj.size || 2) / 2 + 2; // Removed +6 hardcoded padding
                const allRanges = [];

                // A. Interior Fill (Solid Shape) - Run ONLY if NOT including text inside
                if (!obj.includeTextInside && pts && pts.length >= 3) {


                    // Method 1: Robust Interval Scanline (Event Points)
                    // Collect all significant Y-levels to ensure we catch every slice of the polygon
                    const yLevels = new Set([yTop, yBottom]);
                    pts.forEach(p => {
                        if (p.y > yTop && p.y < yBottom) yLevels.add(p.y);
                    });
                    const sortedYs = Array.from(yLevels).sort((a, b) => a - b);

                    // Scan at the midpoint of each Y-interval
                    for (let j = 0; j < sortedYs.length - 1; j++) {
                        const sampleY = (sortedYs[j] + sortedYs[j + 1]) / 2;
                        const xIntersections = [];

                        for (let i = 0; i < pts.length; i++) {
                            const p1 = pts[i];
                            const p2 = pts[(i + 1) % pts.length];

                            // Check if edge crosses sampleY
                            if ((p1.y <= sampleY && p2.y > sampleY) || (p2.y <= sampleY && p1.y > sampleY)) {
                                const t = (sampleY - p1.y) / (p2.y - p1.y);
                                const xCross = p1.x + t * (p2.x - p1.x);
                                xIntersections.push(xCross);
                            }
                        }

                        xIntersections.sort((a, b) => a - b);
                        // Fill (Odd-Even rule)
                        for (let i = 0; i < xIntersections.length - 1; i += 2) {
                            if (i + 1 < xIntersections.length) {
                                allRanges.push({ min: xIntersections[i], max: xIntersections[i + 1] });
                            }
                        }
                    }

                }

                // Method 2: Detect edge segments crossing the Y band - calculate precise X range
                for (let i = 0; i < pts.length; i++) {
                    const p1 = pts[i];
                    const p2 = pts[(i + 1) % pts.length];
                    const segMinY = Math.min(p1.y, p2.y);
                    const segMaxY = Math.max(p1.y, p2.y);

                    // Skip if segment doesn't intersect the text line band
                    if (segMaxY < yTop || segMinY > yBottom) continue;

                    // For near-horizontal segments, only block if they're within the Y band
                    if (Math.abs(p2.y - p1.y) < 1) {
                        // Horizontal edge - only add if segment is inside Y band
                        if (segMinY >= yTop && segMaxY <= yBottom) {
                            allRanges.push({ min: Math.min(p1.x, p2.x), max: Math.max(p1.x, p2.x) });
                        }
                        continue;
                    }

                    // For sloped segments: Calculate X values at yTop and yBottom intersections
                    const slope = (p2.x - p1.x) / (p2.y - p1.y);


                    // Clamp to segment bounds
                    const clampedYTop = Math.max(yTop, segMinY);
                    const clampedYBottom = Math.min(yBottom, segMaxY);

                    if (clampedYTop <= clampedYBottom) {
                        const xAtClampedTop = p1.x + slope * (clampedYTop - p1.y);
                        const xAtClampedBottom = p1.x + slope * (clampedYBottom - p1.y);
                        allRanges.push({
                            min: Math.min(xAtClampedTop, xAtClampedBottom),
                            max: Math.max(xAtClampedTop, xAtClampedBottom)
                        });
                    }
                }

                // Merge all ranges and add collisions with stroke padding
                if (allRanges.length > 0) {
                    if (obj.includeTextInside) {
                        // HOLLOW MODE: Do NOT merge edges - add each as separate collision
                        // This allows text to flow between the edges (inside the shape)
                        allRanges.forEach(range => addCollision(range.min - halfStroke, range.max + halfStroke));
                    } else {
                        // SOLID MODE: Merge adjacent ranges to fill interior
                        allRanges.sort((a, b) => a.min - b.min);
                        let merged = [{ ...allRanges[0] }];
                        for (let i = 1; i < allRanges.length; i++) {
                            const last = merged[merged.length - 1];
                            const curr = allRanges[i];
                            if (curr.min <= last.max + 4) {
                                last.max = Math.max(last.max, curr.max);
                            } else {
                                merged.push({ ...curr });
                            }
                        }
                        merged.forEach(range => addCollision(range.min - halfStroke, range.max + halfStroke));
                    }
                }

                // FALLBACK: If polygon detection produced NO collisions,
                // ALWAYS block the bounding box to prevent text from flowing through shapes.
                // This is UNCONDITIONAL to guarantee wrapping around all shapes.
                if (rawCollisions.length === 0) {
                    addCollision(bounds.x, bounds.x + bounds.width);
                }
            }
        } else if (obj.type === 'line' || obj.type === 'strike' || obj.type === 'bezier' || obj.type === 'stroke') {
            // MODE 1: BOUNDING BOX WRAP (when preciseTextWrap is disabled)
            if (obj.preciseTextWrap === false && !obj.includeTextInside) {
                // Use axis-aligned bounding box (AABB) for simple wrap
                addCollision(bounds.x, bounds.x + bounds.width);
                return rawCollisions;
            }

            // For geometric calculations, use raw line bounds (without padding)
            const yTop = y - height;
            const yBottom = y;

            // Vector shapes: Project overlap onto X axis
            let segments = [];
            if (obj.type === 'line') {
                // Apply rotation if present
                let p1 = obj.start;
                let p2 = obj.end;
                if (obj.rotation && obj.rotation !== 0) {
                    const cx = (obj.start.x + obj.end.x) / 2;
                    const cy = (obj.start.y + obj.end.y) / 2;
                    const rad = obj.rotation * Math.PI / 180;
                    const cos = Math.cos(rad);
                    const sin = Math.sin(rad);

                    const rotatePoint = (p) => {
                        const dx = p.x - cx;
                        const dy = p.y - cy;
                        return {
                            x: cx + (dx * cos - dy * sin),
                            y: cy + (dx * sin + dy * cos)
                        };
                    };
                    p1 = rotatePoint(obj.start);
                    p2 = rotatePoint(obj.end);
                }
                segments.push({ p1, p2 });
            } else if (obj.points) {
                for (let i = 1; i < obj.points.length; i++) {
                    segments.push({ p1: obj.points[i - 1], p2: obj.points[i] });
                }
            }

            // ANALYTIC COLLISION DETECTION (Perfect Precision)
            // Instead of sampling Y points, we calculate the exact X-range each segment occupies within the text line's Y-band.
            // This guarantees we catch ALL ink, horizontal or vertical, without gaps.
            const allIntersections = [];
            segments.forEach(seg => {
                const y1 = seg.p1.y;
                const y2 = seg.p2.y;
                const minY = Math.min(y1, y2);
                const maxY = Math.max(y1, y2);

                // Check if segment touches the Y-band of the text line
                if (maxY < yTop || minY > yBottom) return;

                const halfStroke = (obj.size || 2) / 2 + 2; // +2 padding for comfort

                // Case 1: Horizontal Segment (approx)
                if (Math.abs(y1 - y2) < 0.1) {
                    allIntersections.push({
                        min: Math.min(seg.p1.x, seg.p2.x) - halfStroke,
                        max: Math.max(seg.p1.x, seg.p2.x) + halfStroke
                    });
                    return;
                }

                // Case 2: Sloped Segment
                // Calculate t values where segment crosses yTop and yBottom
                // y = y1 + (y2 - y1) * t  =>  t = (y - y1) / (y2 - y1)
                const t1 = (yTop - y1) / (y2 - y1);
                const t2 = (yBottom - y1) / (y2 - y1);

                // Clamp t to segment range [0, 1]
                // We want the range of t that is INSIDE [0, 1] AND corresponds to Y inside [yTop, yBottom]
                // Since t maps linearly to y, the valid t interval corresponds to the overlapping y interval.
                // We just need to clap t1 and t2 to [0, 1] and take the range between them? 
                // Careful with direction.

                const validT_start = Math.max(0, Math.min(1, Math.min(t1, t2)));
                const validT_end = Math.max(0, Math.min(1, Math.max(t1, t2)));

                // If segment is entering/leaving the band, these T values give the X coords
                if (validT_start > validT_end) return; // Should not happen with min/max logic above

                const x_start = seg.p1.x + (seg.p2.x - seg.p1.x) * validT_start;
                const x_end = seg.p1.x + (seg.p2.x - seg.p1.x) * validT_end;

                allIntersections.push({
                    min: Math.min(x_start, x_end) - halfStroke,
                    max: Math.max(x_start, x_end) + halfStroke
                });
            });

            if (allIntersections.length > 0) {
                // Sort by X
                allIntersections.sort((a, b) => a.min - b.min);

                if (obj.includeTextInside) {
                    // MODE 2: HOLLOW / DYNAMIC (Block Ink Only)
                    // By blocking only the ink, we allow text to flow into the "corners" (Dynamic Outer)
                    // AND flow in the void (Safe Inner)
                    // We merge touching intersections to reduce fragmentation
                    const merged = [];
                    if (allIntersections.length > 0) {
                        let current = allIntersections[0];
                        for (let i = 1; i < allIntersections.length; i++) {
                            if (allIntersections[i].min < current.max + 5) { // Merge close ink spots
                                current.max = Math.max(current.max, allIntersections[i].max);
                            } else {
                                merged.push(current);
                                current = allIntersections[i];
                            }
                        }
                        merged.push(current);
                    }

                    merged.forEach(range => {
                        addCollision(range.min, range.max);
                    });
                } else {
                    // MODE 3: SOLID PRECISE (Block Span)
                    // Project all intersections to define the "Solidness" at this Y
                    // For a loop, this blocks [Leftmost Ink, Rightmost Ink]
                    // This creates a solid shape that text wraps around dynamically
                    let minX = Infinity, maxX = -Infinity;
                    allIntersections.forEach(range => {
                        if (range.min < minX) minX = range.min;
                        if (range.max > maxX) maxX = range.max;
                    });
                    if (minX !== Infinity) addCollision(minX, maxX);
                }
            }

            // FALLBACK: If intersection detection produced NO collisions,
            // ALWAYS block the bounding box to prevent text from flowing through curves.
            // This is UNCONDITIONAL for stroke/bezier types to guarantee wrapping.
            if (rawCollisions.length === 0) {
                addCollision(bounds.x, bounds.x + bounds.width);
            }
        } else if (obj.type === 'triangle') {
            // Triangle Collision Detection
            // Triangle Collision Detection
            const bounds = getObjectBounds(obj);
            const x = bounds.x;
            const width = bounds.width;

            if (obj.preciseTextWrap === false && !obj.includeTextInside) {
                addCollision(x, x + width);
            } else {
                // Calculate Vertices
                const A = obj.start;
                const B = obj.end;
                const dx = B.x - A.x;
                const dy = B.y - A.y;
                const cLen = Math.sqrt(dx * dx + dy * dy);
                const baseAngle = Math.atan2(dy, dx);
                const radA = (obj.angles?.a || 60) * Math.PI / 180;
                const radB = (obj.angles?.b || 60) * Math.PI / 180;
                const radC = Math.PI - radA - radB;
                let C = { x: A.x, y: A.y };
                if (radC > 0.01) {
                    const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                    const angleC = baseAngle - radA;
                    C = {
                        x: A.x + bLen * Math.cos(angleC),
                        y: A.y + bLen * Math.sin(angleC)
                    };
                }

                let points = [A, B, C];

                // ROTATION HANDLING
                if (obj.rotation) {
                    const cx = bounds.x + bounds.width / 2;
                    const cy = bounds.y + bounds.height / 2;
                    const rad = obj.rotation * Math.PI / 180;
                    const cos = Math.cos(rad);
                    const sin = Math.sin(rad);

                    points = points.map(p => {
                        const dx = p.x - cx;
                        const dy = p.y - cy;
                        return {
                            x: cx + (dx * cos - dy * sin),
                            y: cy + (dx * sin + dy * cos)
                        };
                    });
                }
                const yTop = y - height;
                const yBottom = y;
                const halfStroke = (obj.size || 2) / 2 + 4;
                const allRanges = [];

                // Method 2: Detect edge segments crossing the Y band (Same as Shape)
                for (let i = 0; i < points.length; i++) {
                    const p1 = points[i];
                    const p2 = points[(i + 1) % points.length];
                    const segMinY = Math.min(p1.y, p2.y);
                    const segMaxY = Math.max(p1.y, p2.y);

                    if (segMaxY < yTop || segMinY > yBottom) continue;

                    if (Math.abs(p2.y - p1.y) < 1) {
                        if (segMinY >= yTop && segMaxY <= yBottom) {
                            allRanges.push({ min: Math.min(p1.x, p2.x), max: Math.max(p1.x, p2.x) });
                        }
                        continue;
                    }

                    const slope = (p2.x - p1.x) / (p2.y - p1.y);
                    const clampedYTop = Math.max(yTop, segMinY);
                    const clampedYBottom = Math.min(yBottom, segMaxY);

                    if (clampedYTop <= clampedYBottom) {
                        const xAtClampedTop = p1.x + slope * (clampedYTop - p1.y);
                        const xAtClampedBottom = p1.x + slope * (clampedYBottom - p1.y);
                        allRanges.push({
                            min: Math.min(xAtClampedTop, xAtClampedBottom),
                            max: Math.max(xAtClampedTop, xAtClampedBottom)
                        });
                    }
                }

                if (allRanges.length > 0) {
                    if (!obj.includeTextInside) {
                        let minX = Infinity, maxX = -Infinity;
                        allRanges.forEach(r => {
                            if (r.min < minX) minX = r.min;
                            if (r.max > maxX) maxX = r.max;
                        });
                        if (minX !== Infinity) {
                            addCollision(minX - halfStroke, maxX + halfStroke);
                        }
                    } else {
                        allRanges.sort((a, b) => a.min - b.min);
                        let merged = [{ ...allRanges[0] }];
                        for (let i = 1; i < allRanges.length; i++) {
                            const last = merged[merged.length - 1];
                            const curr = allRanges[i];
                            if (curr.min <= last.max + 4) {
                                last.max = Math.max(last.max, curr.max);
                            } else {
                                merged.push({ ...curr });
                            }
                        }
                        merged.forEach(range => addCollision(range.min - halfStroke, range.max + halfStroke));
                    }
                }
            }
        } else if (obj.type === 'group' && obj.children) {
            // GROUP COLLISION: Check the group's own includeTextInside setting
            if (obj.includeTextInside) {
                // GROUP is HOLLOW: Defer to individual children collision detection
                obj.children.forEach(child => {
                    const childCollisions = getHorizontalCollisions(child, y, height);
                    rawCollisions.push(...childCollisions);
                });
            } else {
                // GROUP is SOLID (default): Block the entire bounding box
                // This prevents text from flowing inside combined objects
                addCollision(bounds.x, bounds.x + bounds.width);
            }
        }

        // UNIVERSAL FALLBACK: If NO handler matched or all handlers produced empty collisions,
        // ALWAYS block the bounding box. This is a final safety net.
        // Skip for textbox type to allow text editing inside textboxes.
        if (rawCollisions.length === 0 && bounds && obj.type !== 'textbox') {
            rawCollisions.push({
                start: bounds.x - PADDING_H,
                end: bounds.x + bounds.width + PADDING_H,
                wrapByWord: obj.wrapByWord || false
            });
        }

        // Merge overlapping collisions to produce clean output
        if (rawCollisions.length === 0) return [];
        rawCollisions.sort((a, b) => a.start - b.start);

        const merged = [{ ...rawCollisions[0] }];
        for (let i = 1; i < rawCollisions.length; i++) {
            const last = merged[merged.length - 1];
            const current = rawCollisions[i];

            if (current.start <= last.end) {
                last.end = Math.max(last.end, current.end);
                // Preserve wrapByWord if any merged collision has it
                last.wrapByWord = last.wrapByWord || current.wrapByWord;
            } else {
                merged.push({ ...current });
            }
        }
        return merged;
    }, [getObjectBounds]);




    // Memoized Line Rects - OPTIMIZED: Only recalculate when objects move, NOT when typing.
    // Memoized Line Rects - OPTIMIZED: Only recalculate when objects move, NOT when typing.
    const lineRects = useMemo(() => {
        // Logical dimensions (unzoomed) required for text layout consistency
        const { logicalWidth } = getPageDimensions();
        const PAGE_WIDTH = logicalWidth; // Use unzoomed width for logical layout
        const { height } = getPageDimensions(); // Total zoomed height? No, we need logical height.
        const PAGE_HEIGHT = height / zoomLevel;

        const activeFontSize = 18; // Use fixed base size for layout to prevent reflow on font size change

        // Helper to get line height for a specific page
        const getPageLineHeight = (pageIndex) => {
            const pageSettings = pageBackgrounds && pageBackgrounds[pageIndex];
            const lh = (pageSettings && pageSettings.lineHeight) ? pageSettings.lineHeight : lineHeight;
            return (lh < 5) ? lh * activeFontSize : lh;
        };

        // Pre-calculate text lines for matching
        // PERF FIX: Read text via ref so this useMemo is not included in typedText deps.
        const textLines = typedTextRef.current.split(/\r\n|\r|\n/);

        const lines = [];
        const marginX = 40; // Left/right margins
        const marginTop = 50; // Top margin on each page
        const marginBottom = 50; // Bottom margin on each page

        // Generate lines based on content height (calculated number of pages needed)
        // FIX: Clamp numPages to MAX_PAGES and add text-content-based limit to prevent runaway page creation
        // Calculate max Y from objects to ensure we cover all drawings
        let objectsMaxY = 0;
        objects.forEach(o => {
            const bounds = getObjectBounds(o);
            if (bounds) {
                const y = bounds.y + bounds.height;
                if (y > objectsMaxY && y < MAX_LOGICAL_HEIGHT) objectsMaxY = y;
            }
        });
        const objectPages = Math.ceil(objectsMaxY / PAGE_HEIGHT);

        const estimatedLinesPerPage = Math.max(1, Math.floor((PAGE_HEIGHT - marginTop - marginBottom) / getPageLineHeight(0)));
        const textBasedPages = Math.ceil(textLines.length / estimatedLinesPerPage) || 1;

        // FIX: Drive layout STRICTLY by minPages
        const numPages = Math.max(1, minPages);
        const maxY = numPages * (PAGE_HEIGHT + PAGE_GAP); // Hard limit

        // Pagination state
        let currentPage = 0;

        // Dynamic Line Height Logic with Style Pointer
        // PERF FIX: Read charStyles via ref so this useMemo is not included in charStyles deps.
        const sortedStyles = charStylesRef.current ? [...charStylesRef.current].sort((a, b) => a.start - b.start) : [];
        let stylePtr = 0;
        let globalCharIndex = 0; // Track cumulative index for line matching

        // Helper to get max height for a line range
        const getMaxLineHeight = (startIndex, length, defaultHeight) => {
            const endIndex = startIndex + length;
            let maxFontSize = activeFontSize;

            // Fast-forward pointer to potential start
            while (stylePtr < sortedStyles.length && sortedStyles[stylePtr].end < startIndex) {
                stylePtr++;
            }

            // Check overlapping styles
            // We use a temp pointer so we don't lose position for next line (overlap support)
            let tempPtr = stylePtr;
            while (tempPtr < sortedStyles.length && sortedStyles[tempPtr].start < endIndex) {
                const style = sortedStyles[tempPtr];
                if (style.end > startIndex) {
                    // Overlap!
                    if (style.fontSize && style.fontSize > maxFontSize) {
                        maxFontSize = style.fontSize;
                    }
                }
                tempPtr++;
            }

            // Convert fontSize to lineHeight (approx 1.2x or user setting)
            const multiplier = (lineHeight < 5) ? lineHeight : 1.2;
            return Math.max(defaultHeight, maxFontSize * multiplier);
        };

        // OPTIMIZATION: Spatial Sort for Fast Culling
        // Use getObjectBounds to properly handle ROTATED objects' vertical footprint
        const sortedObjects = objects.map(obj => {
            const bounds = getObjectBounds(obj);
            if (!bounds) return null;

            let { y, height } = bounds;

            // Account for drag offset if active
            if (selectedObject && obj.id === selectedObject.id && (dragOffset.x !== 0 || dragOffset.y !== 0)) {
                y += dragOffset.y;
            }

            // Pad slightly to be safe against stroke width
            return { obj, minY: y - 20, maxY: y + height + 20 };
        }).filter(Boolean).sort((a, b) => a.minY - b.minY);

        let currentLineHeight = Math.max(10, getMaxLineHeight(0, lines.length > 0 ? lines[0].length : 0, getPageLineHeight(0)));
        let currentY = marginTop + currentLineHeight;
        let loopSafety = 0;
        const MAX_LAYOUT_LOOPS = 5000;

        // Loop until we run out of vertical space defined by numPages
        while (currentY < maxY && loopSafety < MAX_LAYOUT_LOOPS) {
            loopSafety++;
            // Calculate page boundaries
            const pageTop = currentPage * (PAGE_HEIGHT + PAGE_GAP);
            const pageBottom = pageTop + PAGE_HEIGHT;

            // OPTIMIZATION: Pre-calculate end of styling to skip checks for plain text
            const maxStyleEnd = sortedStyles.length > 0 ? sortedStyles[sortedStyles.length - 1].end : 0;

            let scanIndex = 0; // Sliding window start pointer

            const contentBottom = pageBottom - marginBottom;


            // Ah, 'lines' input is array of STRINGS. 'lines' output is array of OBJECTS.
            // Argument name is 'lines'. Result variable is 'lines'.  Name collision!
            // Input arg is 'lines' (strings).
            // Let's rename the output array to 'lineDataList' to avoid confusion, or use 'lines' as input and 'calculatedLines' as output.
            // But this tool call replaces chunks. I cannot easily rename the variable everywhere.
            // I will assume the code uses 'lines' for input strings?
            // Line 3490: "const lines = [];" -> This SHADOWS the input argument 'lines'.
            // The input argument is named 'lines' in the function signature (Line 3548 says [objects, lines...])?
            // No, the function signature (Step 4682) is:
            // const lineRects = useMemo(() => calculateLineRects(objects, textLines, ...
            // The snippet in Step 4801 shows: "const lines = [];" inside the function.
            // So the INPUT argument must be named something else. 'lines' (input) vs 'lines' (output).
            // Checking Step 4673/4801:
            // "const calculateLineRects = (objects, lines, activeFontSize..." (Wait, naming collision in source?)

            // Safety: I will find the current line length from the 'lines' input array (which I assume is accessible). 
            // BUT 'lines' local var shadows it.
            // The input lines are usually 'typedText.split(...)'.
            // I need to check the function signature in `lineRects = useMemo`.
            // Lines 3465: `const lineRects = useMemo(() => {` ... calling `calculateLineRects`? 
            // No, the snippet shows `calculateLineRects` logic INLINED in `useMemo`?
            // Step 4801: `return lines; }, [objects...`
            // So this IS `useMemo`.
            // And `const lines = []` is inside.
            // Where do the text lines come from?
            // Ah, I need to find where text lines are split.
            // Lines ~3470: `const textLines = typedText.split('\n');` ?

            // To be safe, I need to see the start of the `useMemo` block.
            // Assuming `typedText` is available in scope.
            // `typedText` IS in dependency array (Step 4682/5661 - wait that's redrawCanvas).
            // I need to check `lineRects` dependency array. 
            // It has `fontSize`. I should add `charStyles` and `typedText`.

            // RE-READING Step 4801:
            // It doesn't show the `useMemo` start.
            // I'll assume `typedText` is available.

            // Back to logic:
            // We are iterating a `while loop` until `currentY < maxY`.
            // This loop does NOT iterate text lines. It iterates vertical space!
            // It generates lines based on space.
            // BUT `redrawCanvas` iterates `lines` (text).
            // If `lineRects` generates 50 slots, and we have 50 lines of text...
            // We need to match slot [i] to text line [i].

            currentLineHeight = getPageLineHeight(currentPage); // Base height

            // Calculate actual height based on corresponding text line, if available
            const currentLineIndex = lines.length; // 'lines' is the output array we are building
            // We can access the text line from `typedText.split('\n')[currentLineIndex]`.
            // This is expensive to split every time.
            // Better to split once at top.

            // Let's rely on globalCharIndex strategy correctly.
            // We need `textLines` array.

            // I will inject `const textLines = typedText.split(/\r\n|\r|\n/);` at top of useMemo.

            if (typeof textLines !== 'undefined' && currentLineIndex < textLines.length) {
                const txt = textLines[currentLineIndex];

                // CACHE OPTIMIZATION: Generate key based on content and potential styles
                // We assume styles didn't change if charStyles length/content is same? No, expansive.
                // Simple optimization: If line has NO styles (stylePtr past it or empty), cache based on text+default.

                // Construct a signature. Since verifying all styles is O(N), we rely on:
                // If the line text hasn't changed, and global styles haven't changed...
                // But globalCharIndex shifts on typing above!
                // So the *absolute* indices change.
                // This defeats caching if we key by index.
                // WE MUST KEY BY CONTENT + STYLE_DATA (not checking all styles).

                // CRITICAL FIX: If we just type new text, existing lines below shift indices but keep content/rel-styles.
                // But styles are stored using Absolute Indices in `charStyles`.
                // So when we type at top, ALL styles below shift.
                // So we CANNOT cache based on index-based styles easily unless we normalize.

                // FALLBACK: `getMaxLineHeight` is purely arithmetric lookup. It's fast (O(StylesPerLine)).
                // 10,000 lines * 0 styles = 10,000 array checks. Fast.
                // 10,000 lines * 5 styles = 50,000 checks. Fast.
                // The SLOW part is likely the `split` or object creation or `objects.forEach`.
                // We optimized collision detection (`sortedObjects`).
                // What else is slow?
                // The `lines.push({...})` creates 10,000 objects.

                // Let's implement the cache anyway for "complex" styled lines.
                // Key = txt + globalCharIndex? No.

                // Actually, let's just RUN measuring.
                // FAST PATH OPTIMIZATION: Skip style check for plain text
                if (globalCharIndex > maxStyleEnd) {
                    currentLineHeight = (lineHeight < 5) ? lineHeight * activeFontSize : lineHeight;
                    currentLineHeight = Math.max(10, currentLineHeight);
                } else {
                    currentLineHeight = getMaxLineHeight(globalCharIndex, txt.length, getPageLineHeight(currentPage));
                }
                globalCharIndex += txt.length + 1; // +1 for newline
            }
            // If we run out of text lines, we continue generating empty lines (with default height) for "infinite canvas" feel?
            // Or just stop? The code loops until `maxY`.

            // Original code:
            // currentLineHeight = getPageLineHeight(currentPage);

            // Replacing:

            // Check if we need to jump to next page
            if (currentY > contentBottom) {
                currentPage++;
                currentLineHeight = getPageLineHeight(currentPage);
                currentY = currentPage * (PAGE_HEIGHT + PAGE_GAP) + marginTop + currentLineHeight;
                continue;
            }

            let lineSegments = [{ x: marginX, width: PAGE_WIDTH - marginX * 2 }];
            const lineY = currentY;

            // Track collisions that require word-level wrapping
            const wordWrapCollisions = [];

            // OPTIMIZED SCAN LOOP
            // 1. Advance scanIndex past objects that are completely above the current line
            while (scanIndex < sortedObjects.length && sortedObjects[scanIndex].maxY < lineY) {
                scanIndex++;
            }

            // 2. Iterate only potentially intersecting objects
            for (let i = scanIndex; i < sortedObjects.length; i++) {
                const { obj, minY } = sortedObjects[i];

                // If object starts below the current line, we can stop checking (since sorted)
                if (minY > lineY + currentLineHeight) break;

                let effectiveObj = obj;
                if (selectedObject && obj.id === selectedObject.id && (dragOffset.x !== 0 || dragOffset.y !== 0)) {
                    effectiveObj = getEffectiveObject(obj, dragOffset);
                }
                const collisions = getHorizontalCollisions(effectiveObj, lineY, currentLineHeight);
                collisions.forEach(col => {
                    const blockLeft = col.start;
                    const blockRight = col.end;

                    // Track collisions that require word-level wrapping
                    if (col.wrapByWord) {
                        wordWrapCollisions.push({ start: blockLeft, end: blockRight });
                    }

                    lineSegments = lineSegments.flatMap(seg => {
                        if (blockRight <= seg.x || blockLeft >= seg.x + seg.width) return [seg];
                        const newSegs = [];
                        if (blockLeft > seg.x) newSegs.push({ x: seg.x, width: blockLeft - seg.x });
                        if (blockRight < seg.x + seg.width) newSegs.push({ x: blockRight, width: (seg.x + seg.width) - blockRight });
                        return newSegs;
                    });
                });
            }

            lines.push({ y: lineY, segments: lineSegments, page: currentPage, height: currentLineHeight, wordWrapCollisions });
            currentY += currentLineHeight;
        }

        // Assign custom property to array for stable height tracking
        // FIX: Only count height of actual text lines, ignoring filler/whitespace lines created by layout loop
        const lastTextLineIndex = Math.min(lines.length, textLines.length) - 1;
        if (lastTextLineIndex >= 0) {
            const lastLine = lines[lastTextLineIndex];
            lines.inputHeight = lastLine.y + lastLine.height;
        } else {
            lines.inputHeight = 0;
        }

        return lines;
        // PERF FIX: Removed typedText and charStyles from deps. lineRects geometry only depends on objects/zoom/layout.
        // Text content is read via typedTextRef.current and charStylesRef.current inside the function.
        // This prevents an expensive full layout recompute on every keystroke.
    }, [objects, lineHeight, getPageDimensions, dragOffset, selectedObject, getEffectiveObject, getHorizontalCollisions, zoomLevel, pageBackgrounds, minPages]);




    // STABILIZE CONTENT HEIGHT - SOURCE OF TRUTH: minPages
    useEffect(() => {
        // Enforce Min Pages - SOURCE OF TRUTH
        const { width: VISUAL_W } = getPageDimensions();
        const LOGICAL_W = VISUAL_W / zoomLevel;
        const A4_ASPECT_RATIO = 595.28 / 841.89;
        const PAGE_HEIGHT = LOGICAL_W / A4_ASPECT_RATIO;

        const targetHeight = minPages * (PAGE_HEIGHT + PAGE_GAP) - PAGE_GAP;

        // Update Ref - STRICT FOLLOW minPages
        if (Math.abs(contentHeightRef.current - targetHeight) > 1) {
            contentHeightRef.current = targetHeight;
        }

    }, [minPages, zoomLevel, getPageDimensions, lineRects]);

    // Redraw canvas
    const redrawCanvas = useCallback((exportCtx = null, exportSettings = null) => {
        // --- Viewport Culling Helpers ---
        // If exporting, viewport is the export canvas (or infinite)
        const container = containerRef.current;
        const renderPhase = exportSettings?.renderPhase || 'all'; // 'all' | 'background' | 'content'

        // Get effectiveZoom early for coordinate conversion
        const canvas = exportCtx ? exportCtx.canvas : canvasRef.current;
        if (!canvas || (!container && !exportCtx)) return; // Add safety check

        // GPU ACCELERATION: Use desynchronized rendering for off-thread compositing
        const ctx = exportCtx || canvas.getContext('2d', { alpha: false, desynchronized: true });
        if (!ctx) return; // Ensure ctx is available after potential getContext failure

        const effectiveZoomForCulling = exportSettings ? 1 : zoomLevel; // Use zoomLevel from state

        // Calculate viewport metrics safely
        const scrollTopLogical = (exportCtx || !container) ? 0 : container.scrollTop / effectiveZoomForCulling;
        const viewportHeightLogical = (exportCtx || !container) ? (canvas.height / (exportSettings?.scale || 1)) : container.clientHeight / effectiveZoomForCulling;
        const isVisible = (y, h) => {
            if (exportCtx) return true; // Render everything on the target page (clipping handled by caller)
            // Buffer of 500px LOGICAL to ensure smooth scrolling
            const buffer = 500;
            return (y + h > scrollTopLogical - buffer) && (y < scrollTopLogical + viewportHeightLogical + buffer);
        };
        // -------------------------------

        // OPTIMIZATION: Prepare style cursor for O(N) lookup instead of O(N^2)
        // PERF FIX: Read charStyles via ref so redrawCanvas is not recreated on charStyles change.
        const sortedStyles = charStylesRef.current || [];
        let measureStylePtr = 0;
        let renderStylePtr = 0;

        // Clear refs to prevent infinite accumulation
        textLayoutRef.current = [];
        drawValuesRef.current = [];


        const activeFontSize = 18; // Use fixed base size for layout consistency
        // Fix: Detect if lineHeight is a multiplier (e.g. 1.5) or px (e.g. 32)
        const activeLineHeight = (lineHeight < 5) ? lineHeight * activeFontSize : lineHeight;

        const { width: VISUAL_W } = getPageDimensions();
        const effectiveZoom = exportSettings?.zoomLevel ?? zoomLevel;
        const dpr = exportSettings ? (exportSettings.scale || 1) : (window.devicePixelRatio || 1);

        // Calculate Logical Width from Visual Width (Assuming getPageDimensions returns visual size based on current state zoom)
        // FIX: Always divide by the ZOOM LEVEL that generated VISUAL_W (state.zoomLevel), not the target render zoom (effectiveZoom).
        const logicalWidth = VISUAL_W / zoomLevel;
        const PAGE_WIDTH = logicalWidth;
        const A4_ASPECT_RATIO = 595.28 / 841.89;
        // FIX: Allow external override for PDF generation to ensure perfect sync with exporter's logic
        const PAGE_HEIGHT = exportSettings?.overridePageHeight || (PAGE_WIDTH / A4_ASPECT_RATIO);

        // PHYSICAL SIZE (High DPI)
        // We set the canvas rendering size (width/height attributes) to (CSS size * DPR)
        // The display size (style.width/height) remains logical
        const logicalCanvasWidth = canvas.clientWidth || (exportCtx ? canvas.width : 0);
        const logicalCanvasHeight = canvas.clientHeight || (exportCtx ? canvas.height : 0);

        if (!exportCtx && (canvas.width !== logicalCanvasWidth * dpr || canvas.height !== logicalCanvasHeight * dpr)) {
            // SMART RESIZE: Preserve content to prevent "reload" flash
            // 1. Create temp buffer if needed
            if (!canvas.resizeBuffer) {
                canvas.resizeBuffer = document.createElement('canvas');
            }

            // 2. Save current content
            // Only if canvas has valid dimensions
            if (canvas.width > 0 && canvas.height > 0) {
                canvas.resizeBuffer.width = canvas.width;
                canvas.resizeBuffer.height = canvas.height;
                const tempCtx = canvas.resizeBuffer.getContext('2d');
                tempCtx.drawImage(canvas, 0, 0);
            }

            // 3. Resize (Clears main canvas)
            canvas.width = logicalCanvasWidth * dpr;
            canvas.height = logicalCanvasHeight * dpr;

            // 4. Restore content immediately
            if (canvas.resizeBuffer.width > 0 && canvas.resizeBuffer.height > 0) {
                // Draw back scaling to new size? 
                // No, usually just draw 1:1, let the next redraw frame handle clear/redraw.
                // But drawing old content prevents WHITE flash. 
                // Even if slightly stretched/pixelated for 1 frame, it's better than white/black.
                // Actually, usually we just want to fill the background.
                // But drawing the OLD content is safest to prevent visual glitch.
                ctx.drawImage(canvas.resizeBuffer, 0, 0);
            }

            // Mark for full clear on next pass to ensure clean state
            // (Though we just cleared it by resizing... actually we just filled it with old content)
            // So we DO want to clear it properly in the next frame? 
            // The redraw loop continues below... so it WILL redraw everything.
            // But we need to make sure we don't clear it AGAIN below with clearRect 
            // (which we commented out).
            // So this is fine. The content below will draw over this restored content.
        }

        if (!exportCtx) {
            // Reset Transform to Identity
            ctx.setTransform(1, 0, 0, 1, 0, 0);

            // FILL ULTIMATE BACKGROUND (Gray Gaps)
            // This ensures the spaces between pages are consistent and professional
            ctx.fillStyle = '#18181b'; // Dark zinc/gray background
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }


        // Apply Global DPI Scale + Zoom Scale
        // Order: Standardize to logical coords (scale(dpr, dpr)) -> Apply Zoom (scale(zoom, zoom))
        ctx.scale(dpr * effectiveZoom, dpr * effectiveZoom);

        // Calculate number of pages needed (CAPPED for safety)
        const logicalGap = PAGE_GAP; // Treat GAP as LOGICAL constant (unified with lineRects)
        const fullPageHeight = PAGE_HEIGHT + logicalGap;
        // EPSILON: Subtract 0.5px from content height before ceiling to ignore microscopic float errors
        const contentH = (contentHeightRef.current || PAGE_HEIGHT) - 0.5;
        const numPages = Math.min(MAX_PAGES, Math.max(minPages, Math.max(1, Math.ceil((contentH + logicalGap) / fullPageHeight))));

        // PERFORMANCE OPTIMIZATION: Calculate visible page range
        // Only render pages that are in or near the viewport
        let visibleStartPage = 0;
        let visibleEndPage = numPages;

        if (exportSettings?.pageIndex !== undefined) {
            visibleStartPage = exportSettings.pageIndex;
            visibleEndPage = exportSettings.pageIndex + 1;
        } else if (!exportCtx) {
            // Standard viewport culling (use LOGICAL coordinates)
            const bufferPages = 1;
            // Gap is LOGICAL constant

            visibleStartPage = Math.max(0, Math.floor((scrollTopLogical - 500) / fullPageHeight) - bufferPages);
            visibleEndPage = Math.min(numPages, Math.ceil((scrollTopLogical + viewportHeightLogical + 500) / fullPageHeight) + bufferPages);
        }


        // Draw page backgrounds based on bgStyle with OPACITY
        // (Outer save removed, using per-page isolation)

        // Default settings object (reused for performance)
        const defaultSettings = {
            bgStyle, backgroundColor, gradientStart, gradientEnd, gradientAngle, gradientPreset, gradientTheme,
            patternType, patternColor, patternBgColor, patternSecondaryColor,
            patternSpacingMM, patternSpacingVMM, patternAngle, patternStrokeWidth, patternDotRadius,
            patternBgType, patternGradientPreset, patternGradientStart, patternGradientEnd,
            patternGradientAngle, patternGradientTheme,
            bgOpacity
        };

        // Helper to resolve settings (avoid TDZ)
        const getPageSettings = (i) => pageBackgrounds[i] || defaultSettings;

        // OPTIMIZATION: Only render visible pages (with buffer)
        // PHASE CHECK: Only draw backgrounds if phase includes 'background'
        if (renderPhase === 'all' || renderPhase === 'background') {
            for (let i = visibleStartPage; i < visibleEndPage; i++) {
                const logicalGap = PAGE_GAP;
                const pageY = i * (PAGE_HEIGHT + logicalGap);
                const settings = getPageSettings(i);

                const drawBackgroundToContext = (targetCtx, yOffset, currentSettings, isBufferMode) => {
                    const {
                        bgStyle, backgroundColor, gradientStart, gradientEnd, gradientAngle, gradientPreset,
                        gradientTheme, patternType, patternColor, patternBgColor, patternSecondaryColor,
                        patternSpacingMM, patternSpacingVMM, patternAngle, patternStrokeWidth, patternDotRadius,
                        patternBgType, patternGradientPreset, patternGradientStart, patternGradientEnd,
                        patternGradientAngle, patternGradientTheme
                    } = currentSettings;

                    const effectiveBgOpacity = currentSettings.bgOpacity ?? bgOpacity;

                    targetCtx.save();

                    if (bgStyle === 'solid') {
                        targetCtx.globalAlpha = effectiveBgOpacity;
                        targetCtx.fillStyle = backgroundColor;
                        targetCtx.fillRect(0, yOffset, PAGE_WIDTH, PAGE_HEIGHT);
                        targetCtx.globalAlpha = 1.0;
                    } else if (bgStyle === 'gradient') {
                        targetCtx.globalAlpha = effectiveBgOpacity;
                        try {
                            const gradient = createCSSGradient(targetCtx, 0, yOffset, PAGE_WIDTH, PAGE_HEIGHT, gradientAngle);

                            if (gradientPreset === 'simple') {
                                gradient.addColorStop(0, gradientStart);
                                gradient.addColorStop(1, gradientEnd);
                            } else {
                                const themeColour = currentSettings.gradientTheme || gradientTheme || getPresetDefaultTheme(gradientPreset);
                                const defaultThemeForPreset = getPresetDefaultTheme(gradientPreset);
                                const colours = generateGradientColours(themeColour, gradientPreset, defaultThemeForPreset);
                                const stops = gradientPreset === 'nightSky' ? [0, 0.5, 1] : gradientPreset === 'oceanWaves' ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1];
                                colours.forEach((color, i) => gradient.addColorStop(stops[i] || i / (colours.length - 1), color));
                            }
                            targetCtx.fillStyle = gradient;
                            targetCtx.fillRect(0, yOffset, PAGE_WIDTH, PAGE_HEIGHT);
                        } catch (e) {
                            console.error("GRADIENT ERROR (bg):", e, "preset:", gradientPreset, "colours:", colours, "stops:", stops);
                            targetCtx.fillStyle = gradientStart || '#cccccc';
                            targetCtx.fillRect(0, yOffset, PAGE_WIDTH, PAGE_HEIGHT);
                        }
                        targetCtx.globalAlpha = 1.0;
                    } else if (bgStyle === 'pattern') {
                        targetCtx.globalAlpha = effectiveBgOpacity;
                        if (patternBgType === 'gradient') {
                            try {
                                const gradient = createCSSGradient(targetCtx, 0, yOffset, PAGE_WIDTH, PAGE_HEIGHT, patternGradientAngle);

                                if (patternGradientPreset === 'simple') {
                                    gradient.addColorStop(0, patternGradientStart);
                                    gradient.addColorStop(1, patternGradientEnd);
                                } else {
                                    const themeColour = patternGradientTheme || getPresetDefaultTheme(patternGradientPreset);
                                    const defaultThemeForPreset = getPresetDefaultTheme(patternGradientPreset);
                                    const colours = generateGradientColours(themeColour, patternGradientPreset, defaultThemeForPreset);
                                    const stops = patternGradientPreset === 'nightSky' ? [0, 0.5, 1] : patternGradientPreset === 'oceanWaves' ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1];
                                    colours.forEach((color, i) => gradient.addColorStop(stops[i] || i / (colours.length - 1), color));
                                }
                                targetCtx.fillStyle = gradient;
                            } catch (e) { 
                                console.error("GRADIENT ERROR (pattern):", e);
                                targetCtx.fillStyle = patternGradientStart || '#ffffff'; 
                            }
                        } else {
                            targetCtx.fillStyle = patternBgColor;
                        }
                        targetCtx.fillRect(0, yOffset, PAGE_WIDTH, PAGE_HEIGHT);
                        targetCtx.globalAlpha = 1.0;

                        const A4_WIDTH_MM = 210;
                        const scaledMmToPx = PAGE_WIDTH / A4_WIDTH_MM;
                        const spacingH_MM = Math.max(0.5, patternSpacingMM);
                        const spacingV_MM = Math.max(0.5, (patternSpacingVMM || patternSpacingMM));
                        const stepX = spacingH_MM * scaledMmToPx;
                        const stepY = spacingV_MM * scaledMmToPx;

                        targetCtx.save();
                        targetCtx.beginPath();
                        targetCtx.rect(0, yOffset, PAGE_WIDTH, PAGE_HEIGHT);

                        const addShapeToClip = (obj) => {
                            if (obj.type === 'rect') {
                                const x = Math.min(obj.start.x, obj.end.x);
                                const y = Math.min(obj.start.y, obj.end.y);
                                const w = Math.abs(obj.end.x - obj.start.x);
                                const h = Math.abs(obj.end.y - obj.start.y);
                                targetCtx.rect(x, y, w, h);
                            } else if (obj.type === 'circle') {
                                const cx = (obj.start.x + obj.end.x) / 2;
                                const cy = (obj.start.y + obj.end.y) / 2;
                                const rx = Math.abs(obj.end.x - obj.start.x) / 2;
                                const ry = Math.abs(obj.end.y - obj.start.y) / 2;
                                targetCtx.moveTo(cx + rx, cy);
                                targetCtx.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI);
                            }
                        };

                        const processObjects = (objList, isHiddenContext = false) => {
                            objList.forEach(obj => {
                                const bounds = getObjectBounds(obj);
                                if (!bounds) return;
                                if (bounds.y > yOffset + PAGE_HEIGHT || bounds.y + bounds.height < yOffset) return;

                                const wantsHidden = obj.allowPatternInside === false;
                                if (wantsHidden !== isHiddenContext) {
                                    if (obj.type === 'group') targetCtx.rect(bounds.x, bounds.y, bounds.width, bounds.height);
                                    else if (['rect', 'circle'].includes(obj.type) && !obj.fillShape) addShapeToClip(obj);
                                }
                                if (obj.type === 'group' && obj.children) processObjects(obj.children, wantsHidden);
                            });
                        };
                        processObjects(objects);

                        try { targetCtx.clip("evenodd"); } catch (e) { }

                        const scaleRatio = scaledMmToPx / (96 / 25.4);
                        const scaledLineWidth = Math.max(0.5, patternStrokeWidth * scaleRatio);
                        targetCtx.lineWidth = scaledLineWidth;
                        targetCtx.lineCap = 'butt';

                        const activeFontSize = fontSize || 18;
                        const localLH = currentSettings.lineHeight || lineHeight;
                        const displayLineHeight = (localLH < 5) ? localLH * activeFontSize : localLH;
                        const cacheKey = `${patternType}-${PAGE_WIDTH}-${PAGE_HEIGHT}-${patternSpacingMM}-${patternSpacingVMM}-${patternDotRadius}-${patternStrokeWidth}-${patternAngle}-${displayLineHeight}-${scaleRatio}-${isBufferMode ? 'buf' : 'vec'}`;

                        class ExportPath {
                            constructor() { this.ops = []; }
                            moveTo(x, y) { this.ops.push({ type: 'M', x, y }); }
                            lineTo(x, y) { this.ops.push({ type: 'L', x, y }); }
                            bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) { this.ops.push({ type: 'C', cp1x, cp1y, cp2x, cp2y, x, y }); }
                            quadraticCurveTo(cpx, cpy, x, y) { this.ops.push({ type: 'Q', cpx, cpy, x, y }); }
                            arc(x, y, radius, startAngle, endAngle) { this.ops.push({ type: 'A', x, y, radius, startAngle, endAngle }); }
                            closePath() { this.ops.push({ type: 'Z' }); }
                        }

                        const useVectorExport = exportCtx && !isBufferMode;

                        if ((patternCacheRef.current.hash !== cacheKey) || useVectorExport) {
                            const pCtx = useVectorExport ? new ExportPath() : new Path2D();
                            const sCtx = useVectorExport ? new ExportPath() : new Path2D();
                            const paths = { primary: pCtx, secondary: sCtx };

                            if (patternType === 'dots') {
                                const radius = patternDotRadius * scaleRatio;
                                for (let x = stepX / 2; x < PAGE_WIDTH; x += stepX)
                                    for (let y = stepX / 2; y < PAGE_HEIGHT; y += stepX) { pCtx.moveTo(x + radius, y); pCtx.arc(x, y, radius, 0, Math.PI * 2); }
                            } else if (patternType === 'grid') {
                                for (let x = stepX; x < PAGE_WIDTH; x += stepX) { pCtx.moveTo(x, 0); pCtx.lineTo(x, PAGE_HEIGHT); }
                                for (let y = stepY; y < PAGE_HEIGHT; y += stepY) { pCtx.moveTo(0, y); pCtx.lineTo(PAGE_WIDTH, y); }
                            } else if (patternType === 'lines') {
                                const syncStep = displayLineHeight;
                                for (let y = 50 + syncStep; y < PAGE_HEIGHT; y += syncStep) { pCtx.moveTo(0, y); pCtx.lineTo(PAGE_WIDTH, y); }
                            } else if (patternType === 'graphPaper') {
                                for (let x = stepX; x < PAGE_WIDTH; x += stepX) {
                                    if (Math.round(x / stepX) % 5 === 0) continue;
                                    sCtx.moveTo(x, 0); sCtx.lineTo(x, PAGE_HEIGHT);
                                }
                                for (let y = stepY; y < PAGE_HEIGHT; y += stepY) {
                                    if (Math.round(y / stepY) % 5 === 0) continue;
                                    sCtx.moveTo(0, y); sCtx.lineTo(PAGE_WIDTH, y);
                                }
                                for (let x = 0; x <= PAGE_WIDTH; x += stepX * 5) { pCtx.moveTo(x, 0); pCtx.lineTo(x, PAGE_HEIGHT); }
                                for (let y = 0; y <= PAGE_HEIGHT; y += stepY * 5) { pCtx.moveTo(0, y); pCtx.lineTo(PAGE_WIDTH, y); }
                            } else if (patternType === 'verticalLines') {
                                for (let x = 50; x < PAGE_WIDTH; x += stepX) { pCtx.moveTo(x, 0); pCtx.lineTo(x, PAGE_HEIGHT); }
                            } else if (patternType === 'diagonal') {
                                const maxDim = Math.sqrt(PAGE_WIDTH * PAGE_WIDTH + PAGE_HEIGHT * PAGE_HEIGHT);
                                const limit = maxDim / 2 + stepX;
                                for (let d = -limit; d <= limit; d += stepX) { pCtx.moveTo(d, -limit); pCtx.lineTo(d, limit); }
                            }
                            patternCacheRef.current = { hash: cacheKey, paths };
                        }

                        const { primary, secondary } = patternCacheRef.current.paths;
                        targetCtx.save();
                        targetCtx.translate(0, yOffset);
                        if (patternType === 'dots') {
                            targetCtx.fillStyle = patternColor;
                            targetCtx.fill(primary);
                        } else if (patternType === 'graphPaper') {
                            targetCtx.lineWidth = scaledLineWidth;
                            targetCtx.strokeStyle = patternSecondaryColor || '#d4d4d8';
                            targetCtx.stroke(secondary);
                            targetCtx.lineWidth = scaledLineWidth * 1.5;
                            targetCtx.strokeStyle = patternColor;
                            targetCtx.stroke(primary);
                        } else {
                            targetCtx.strokeStyle = patternColor;
                            targetCtx.stroke(primary);
                        }
                        targetCtx.restore();
                        targetCtx.restore();
                    }
                    targetCtx.restore();
                };

                // Execution Logic
                if (exportCtx && (bgStyle === 'gradient' || bgStyle === 'pattern')) {
                    const bufCanvas = document.createElement('canvas');
                    const scale = 2;
                    bufCanvas.width = PAGE_WIDTH * scale;
                    bufCanvas.height = PAGE_HEIGHT * scale;
                    const bCtx = bufCanvas.getContext('2d');
                    bCtx.scale(scale, scale);
                    drawBackgroundToContext(bCtx, 0, settings, true);
                    ctx.drawImage(bufCanvas, 0, pageY, PAGE_WIDTH, PAGE_HEIGHT);
                } else {
                    drawBackgroundToContext(ctx, pageY, settings, false);

                    // --- VISUAL FIX: Page Separation & "Elevation" ---
                    if (!exportCtx) {
                        ctx.save();

                        // 1. Subtle Outer Border (Shadow-like)
                        ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
                        ctx.lineWidth = 2 / zoomLevel;
                        ctx.strokeRect(-1, pageY - 1, PAGE_WIDTH + 2, PAGE_HEIGHT + 2);

                        // 2. Light Inner Edge (Depth)
                        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
                        ctx.lineWidth = 1 / zoomLevel;
                        ctx.strokeRect(0, pageY, PAGE_WIDTH, PAGE_HEIGHT);

                        ctx.restore();
                    }
                }
            }
        }

        // PHASE CHECK: Only draw content if phase includes 'content'
        if (renderPhase === 'all' || renderPhase === 'content') {

            // Draw typed text with wrapping around objects
            const fontWeight = isBold ? 'bold' : 'normal';
            const fontStyle = isItalic ? 'italic' : 'normal';
            ctx.font = `${fontStyle} ${fontWeight} ${activeFontSize}px '${fontFamily}', Arial, sans-serif`;
            ctx.fillStyle = fontColor;
            ctx.textBaseline = 'alphabetic';

            // PERF FIX: Read typedText via ref — keeps redrawCanvas stable across keystrokes.
            const lines = typedTextRef.current.split('\n');
            let lineIndex = 0;

            // Reset text layout ref
            textLayoutRef.current = [];
            let globalCharIndex = 0;
            let lastDrawY = 0; // Track lowest Y

            const drawValues = []; // { char, x, y, width, index }

            // PERF: Track last set font/fillStyle to avoid redundant ctx property assignments
            let _lastFontKey = '';
            let _lastFillStyle = '';

            lines.forEach((line, logicalLineIndex) => {
                // Dynamic LineRect Handling:
                // If lineIndex exceeds pre-calculated lineRects, we should conceptually "create" more.
                // But calculateLineRects now generates extra buffer.
                // If we STILL run out, it means text is super long -> Canvas will resize on next frame.

                if (lineIndex >= lineRects.length) {
                    globalCharIndex += line.length + 1;
                    // Track overflow height estimation
                    lastDrawY = Math.max(lastDrawY, canvas.height + activeFontSize);
                    return;
                }


                const lineRect = lineRects[lineIndex];

                // OPTIMIZATION: Viewport Culling
                // Skip rendering if line is not on a visible page
                // (But MUST advance globalCharIndex to maintain state integrity)
                if (!exportCtx && lineRect && (lineRect.page < visibleStartPage || lineRect.page >= visibleEndPage)) {
                    globalCharIndex += line.length + 1;
                    lineIndex++;
                    return;
                }

                // PERF: Within-page viewport culling.
                // If this line is clearly above the top of the viewport (> 1 screen away),
                // skip all per-character layout work (getCharStyle, measureChar, drawValues.push).
                // globalCharIndex must still advance to maintain mapping integrity.
                // textLayoutRef is NOT populated for these lines — they are off-screen so
                // cursor and click detection are not needed there.
                if (!exportCtx && lineRect) {
                    const lineBottom = lineRect.y + (lineRect.height || activeFontSize);
                    const viewportTop = scrollTopLogical;
                    const viewportBottom = scrollTopLogical + viewportHeightLogical;
                    const safeBuffer = viewportHeightLogical; // 1 extra viewport of buffer for near-fold accuracy

                    if (lineBottom < viewportTop - safeBuffer || lineRect.y > viewportBottom + safeBuffer) {
                        // Off-screen line — advance index and skip heavy work
                        globalCharIndex += line.length + 1;
                        // Use wrap cache to maintain layout stability for off-screen wrapped text
                        const cachedConsumed = (wrapCacheRef.current && wrapCacheRef.current[logicalLineIndex]) || 1;
                        lineIndex += cachedConsumed;
                        return;
                    }
                }

                // Track height
                lastDrawY = Math.max(lastDrawY, lineRect.y + activeFontSize);
                let visualLinesConsumed = 1;

                // Capture layout for click detection
                // Visual Line Tracking (for wrapped text click detection)
                // We buffer text for the current VISUAL line and push to layout when it's complete (wrap or end)
                let visualLineText = '';
                let visualLineStartIndex = globalCharIndex;
                let visualLineY = lineRect.y;
                let visualLineStartX = lineRect.segments.length > 0 ? lineRect.segments[0].x : 0;
                // Removed old push - now handled incrementally

                const lineStartIndex = globalCharIndex;
                globalCharIndex += line.length + 1;

                if (lineRect.segments.length === 0) {
                    lineIndex++;
                    return;
                }

                let segmentIndex = 0;
                let currentX = lineRect.segments[0].x;

                // WORD-BASED WRAPPING LOGIC
                // 1. Split line into words (preserve spaces to maintain spacing)
                // Regex splits by spaces but keeps delimiters thanks to capturing group
                const words = line.split(/(\s+)/);

                let wordStartIndex = 0; // Relative to line start



                for (let w = 0; w < words.length; w++) {
                    const word = words[w];
                    if (word.length === 0) continue;

                    // Track chars rendered for this word (for cleanup on retry)
                    let wordCharsRendered = 0;
                    let retryWord = false;

                    // WORD-BASED WRAPPING: Only check if CURRENT line has objects with wrapByWord enabled
                    // Use dynamic lookup since lineIndex may change as text wraps
                    const currentLineRect = lineIndex < lineRects.length ? lineRects[lineIndex] : null;
                    const hasWordWrapCollisions = currentLineRect && currentLineRect.wordWrapCollisions && currentLineRect.wordWrapCollisions.length > 0;
                    if (hasWordWrapCollisions && word.trim().length > 0 && lineIndex < lineRects.length) {
                        const segment = lineRects[lineIndex].segments[segmentIndex];
                        if (segment) {
                            // Measure the entire word width
                            let wordWidth = 0;
                            for (let i = 0; i < word.length; i++) {
                                const charIdx = lineStartIndex + wordStartIndex + i;
                                // OPTIMIZED LOOKUP
                                // Wait, 'measureStylePtr' is a primitive, passing it in object won't update the local var 'measureStylePtr'.
                                // I need to manage the pointer manually in the loop.

                                // Unroll getStyleFast logic inline for closure access to 'measureStylePtr' variable:
                                while (measureStylePtr < sortedStyles.length && sortedStyles[measureStylePtr].end <= charIdx) {
                                    measureStylePtr++;
                                }
                                const currentStyle = (measureStylePtr < sortedStyles.length && sortedStyles[measureStylePtr].start <= charIdx)
                                    ? sortedStyles[measureStylePtr]
                                    : null;

                                const charFontSize = currentStyle?.fontSize || activeFontSize; // Fallback to 18
                                const charFamily = currentStyle?.fontFamily || 'Segoe UI';
                                const mFontWeight = (currentStyle?.bold) ? 'bold' : 'normal';
                                const mFontStyleStr = (currentStyle?.italic) ? 'italic' : 'normal';
                                // PERF: Only set ctx.font when it actually changes
                                const mFontKey = `${mFontStyleStr} ${mFontWeight} ${charFontSize}px '${charFamily}', sans-serif`;
                                if (mFontKey !== _lastFontKey) {
                                    ctx.font = mFontKey;
                                    _lastFontKey = mFontKey;
                                }
                                wordWidth += fontMeasureCache.measureChar(ctx, word[i], mFontKey);
                            }

                            // If word doesn't fit in remaining segment space, wrap to next segment/line
                            if (currentX + wordWidth > segment.x + segment.width + 1) {
                                // Push current visual line
                                textLayoutRef.current.push({
                                    y: visualLineY,
                                    height: lineRects[lineIndex] ? lineRects[lineIndex].height : activeLineHeight,
                                    text: visualLineText,
                                    startIndex: visualLineStartIndex,
                                    segments: [{ x: visualLineStartX, width: 0 }]
                                });
                                visualLineStartIndex += visualLineText.length;
                                visualLineText = '';

                                // Move to next segment or line
                                segmentIndex++;
                                if (segmentIndex >= lineRects[lineIndex].segments.length) {
                                    lineIndex++;
                                    visualLinesConsumed++;
                                    segmentIndex = 0;
                                }

                                // Skip empty segment lines
                                while (lineIndex < lineRects.length && lineRects[lineIndex].segments.length === 0) {
                                    lineIndex++;
                                    visualLinesConsumed++;
                                    segmentIndex = 0;
                                }

                                // Update position for new segment/line
                                if (lineIndex < lineRects.length && lineRects[lineIndex].segments.length > 0) {
                                    currentX = lineRects[lineIndex].segments[segmentIndex].x;
                                    const lr = lineRects[lineIndex];
                                    visualLineY = lr.y;
                                    lastDrawY = Math.max(lastDrawY, lr.y + activeFontSize);
                                    if (segmentIndex < lr.segments.length) {
                                        visualLineStartX = lr.segments[segmentIndex].x;
                                    }
                                }
                            }
                        }
                    }

                    for (let i = 0; i < word.length; i++) {
                        const char = word[i];
                        const charIdx = lineStartIndex + wordStartIndex + i;

                        const charStyle = getCharStyle(charIdx);
                        // FIX: Parse integer to avoid invalid "18pxpx" font strings
                        const charFontSize = parseInt(charStyle?.fontSize || activeFontSize, 10);
                        const charFamily = charStyle?.fontFamily || 'Segoe UI';
                        const charFontWeight = (charStyle?.bold) ? 'bold' : 'normal';
                        const charFontStyleStr = (charStyle?.italic) ? 'italic' : 'normal';
                        // PERF: Build font string and only set ctx.font when it changes
                        const charFontKey = `${charFontStyleStr} ${charFontWeight} ${charFontSize}px '${charFamily}', sans-serif`;
                        if (charFontKey !== _lastFontKey) {
                            ctx.font = charFontKey;
                            _lastFontKey = charFontKey;
                        }

                        // Apply character color, only when it changes
                        const charColor = charStyle?.color || '#ffffff';
                        if (charColor !== _lastFillStyle) {
                            ctx.fillStyle = charColor;
                            _lastFillStyle = charColor;
                        }

                        // PERF: Use cached measureText to avoid redundant font shaping
                        const charWidth = fontMeasureCache.measureChar(ctx, char, charFontKey);

                        // Capture indices to detect wrap
                        const prevLineIndex = lineIndex;
                        const prevSegmentIndex = segmentIndex;

                        // Check fit in current segment
                        if (lineIndex >= lineRects.length) break;
                        let segment = lineRects[lineIndex].segments[segmentIndex];

                        // WRAPPING CHECK: If char doesn't fit, move to next segment
                        // Tolerance of +1 effectively handles floating point noise
                        if (currentX + charWidth > segment.x + segment.width + 1) {
                            // WORD-BASED WRAPPING: Only retry if wrapByWord collision is present on CURRENT line
                            // Recompute since lineIndex may have changed during segment jumps
                            const currentLineCollisions = lineIndex < lineRects.length ? lineRects[lineIndex].wordWrapCollisions : null;
                            const shouldWordWrap = currentLineCollisions && currentLineCollisions.length > 0;
                            if (shouldWordWrap && word.trim().length > 0 && wordCharsRendered > 0) {
                                retryWord = true;

                                // Push current visual line (without partial word)
                                if (wordCharsRendered > 0) {
                                    // Remove partial word from visualLineText
                                    visualLineText = visualLineText.slice(0, -wordCharsRendered);
                                    // Remove from drawValues
                                    drawValues.splice(drawValues.length - wordCharsRendered, wordCharsRendered);
                                }
                                textLayoutRef.current.push({
                                    y: visualLineY,
                                    height: lineRects[lineIndex] ? lineRects[lineIndex].height : activeLineHeight,
                                    text: visualLineText,
                                    startIndex: visualLineStartIndex,
                                    segments: [{ x: visualLineStartX, width: 0 }]
                                });
                                visualLineStartIndex += visualLineText.length;
                                visualLineText = '';

                                // Move to next segment
                                segmentIndex++;
                                if (segmentIndex >= lineRects[lineIndex].segments.length) {
                                    lineIndex++;
                                    visualLinesConsumed++;
                                    segmentIndex = 0;
                                }
                                while (lineIndex < lineRects.length && lineRects[lineIndex].segments.length === 0) {
                                    lineIndex++;
                                    visualLinesConsumed++;
                                    segmentIndex = 0;
                                }
                                if (lineIndex < lineRects.length && lineRects[lineIndex].segments.length > 0) {
                                    currentX = lineRects[lineIndex].segments[segmentIndex].x;
                                    const lr = lineRects[lineIndex];
                                    visualLineY = lr.y;
                                    lastDrawY = Math.max(lastDrawY, lr.y + activeFontSize);
                                    visualLineStartX = lr.segments[segmentIndex].x;
                                }
                                break;
                            }

                            // Fallback: Character wrap (just move to next segment)
                            segmentIndex++;

                            // Helper to find next valid segment/line
                            const advanceToNextValidSegment = () => {
                                if (segmentIndex >= lineRects[lineIndex].segments.length) {
                                    lineIndex++;
                                    visualLinesConsumed++;
                                    segmentIndex = 0;
                                }
                                // Skip empty lines
                                while (lineIndex < lineRects.length && lineRects[lineIndex].segments.length === 0) {
                                    lineIndex++;
                                    visualLinesConsumed++;
                                    segmentIndex = 0;
                                }
                            };
                            advanceToNextValidSegment();

                            if (lineIndex < lineRects.length && lineRects[lineIndex].segments.length > 0) {
                                const newSeg = lineRects[lineIndex].segments[segmentIndex];
                                currentX = newSeg.x; // RESET X to new segment start
                                segment = newSeg;

                                // Update visual line Y tracking if we changed lines
                                // (Handled by the push logic below, but we need correct currentX for the next char)
                                // Note: visualLineY update happens in the push block based on lineIndex change
                            } else {
                                // Out of space entirely
                                break;
                            }
                        }

                        // If we wrapped/changed segment, push the COMPLETED visual line to layout
                        if (lineIndex !== prevLineIndex || segmentIndex !== prevSegmentIndex) {
                            textLayoutRef.current.push({
                                y: visualLineY,
                                height: activeLineHeight,
                                text: visualLineText,
                                startIndex: visualLineStartIndex,
                                segments: [{ x: visualLineStartX, width: 0 }]
                            });
                            visualLineStartIndex += visualLineText.length;
                            visualLineText = '';

                            // Update bounds for the NEW line/segment
                            if (lineIndex < lineRects.length) {
                                const lr = lineRects[lineIndex];
                                visualLineY = lr.y;
                                lastDrawY = Math.max(lastDrawY, lr.y + activeFontSize); // Track height of new line
                                if (segmentIndex < lr.segments.length) {
                                    visualLineStartX = lr.segments[segmentIndex].x;
                                }
                            }
                        }

                        if (lineIndex >= lineRects.length) break;

                        // Draw Char
                        visualLineText += char;

                        // Culling Check (Skip invisible characters)
                        const charY = lineRects[lineIndex].y;
                        if (isVisible(charY, activeLineHeight)) {
                            drawValues.push({
                                char,
                                x: currentX,
                                y: charY,
                                width: charWidth,
                                index: charIdx
                            });
                        }

                        // Update cursor - Use segment Y for height tracking? No, lineRects[lineIndex].y is stable.
                        // lastDrawY updated above on wrap.

                        currentX += charWidth;
                        wordCharsRendered++;
                    }

                    // If we need to retry this word, decrement w to process it again
                    if (retryWord) {
                        w--;
                        continue;
                    }

                    wordStartIndex += word.length;
                }

                // Push remaining text for this logical line
                textLayoutRef.current.push({
                    y: visualLineY,
                    height: activeLineHeight,
                    text: visualLineText,
                    startIndex: visualLineStartIndex,
                    segments: [{ x: visualLineStartX, width: 0 }]
                });

                if (!wrapCacheRef.current) wrapCacheRef.current = [];
                wrapCacheRef.current[logicalLineIndex] = visualLinesConsumed;

                lineIndex++;
            });

            // REMOVED side-effect update of contentHeightRef here.
            // It is now handled safely in the useEffect hook using lineRects.inputHeight.
            // This prevents scroll-based fluctuation/auto-adding of pages due to culling.

            // Store character positions for click-to-index mapping
            drawValuesRef.current = drawValues;

            // Build Y→chars Map: groups chars by their Y coordinate and sorts each group by X.
            // This lets getCharIndexFromCoords do an O(1) lookup instead of an O(N) filter+sort on every mousemove frame.
            {
                const byY = new Map();
                for (const dv of drawValues) {
                    const bucket = byY.get(dv.y);
                    if (bucket) bucket.push(dv);
                    else byY.set(dv.y, [dv]);
                }
                byY.forEach(arr => arr.sort((a, b) => a.x - b.x));
                drawValuesByYRef.current = byY;
            }

            // If content height changes such that we need more pages, we might need to re-calc lineRects.
            // But we can't trigger state update here (infinite loop).
            // Since lineRects calculates up to logical max, we generally rely on the buffer or resizeCanvas effect.

            // 2. DRAW HIGHLIGHTS
            // Gather all highlight ranges
            const highlightsToDraw = [];
            objects.filter(o => o.type === 'highlight').forEach(o => {
                highlightsToDraw.push({ start: o.start, end: o.end, color: o.color });
            });
            if (activeTool === 'highlighter' && highlightStart !== null) {
                const s = Math.min(highlightStart, highlightEnd ?? highlightStart);
                const e = Math.max(highlightStart, highlightEnd ?? highlightStart);
                highlightsToDraw.push({ start: s, end: e, color: penColor + '50' });
            }

            if (highlightsToDraw.length > 0 && drawValues.length > 0) {
                highlightsToDraw.forEach(h => {
                    ctx.fillStyle = h.color;

                    // Optimize: find contiguous runs in drawValues
                    // Since drawValues are ordered by index? mostly.
                    // Actually they are ordered by line, then char. Yes.

                    let currentRun = null;

                    drawValues.forEach(dv => {
                        if (dv.index >= h.start && dv.index < h.end) {
                            // Per-character height so highlight scales with font size
                            const dvHeight = parseInt(getCharStyle(dv.index)?.fontSize || activeFontSize, 10);
                            if (!currentRun) {
                                currentRun = { y: dv.y, x: dv.x, width: dv.width, lastX: dv.x + dv.width, height: dvHeight };
                            } else {
                                if (dv.y === currentRun.y && Math.abs(dv.x - currentRun.lastX) < 2) {
                                    currentRun.width = (dv.x + dv.width) - currentRun.x;
                                    currentRun.lastX = dv.x + dv.width;
                                    // Use max height on the run so highlight covers tallest char
                                    currentRun.height = Math.max(currentRun.height, dvHeight);
                                } else {
                                    // Draw previous run
                                    ctx.fillRect(currentRun.x, currentRun.y - currentRun.height * 0.85, currentRun.width, currentRun.height);
                                    // Start new run
                                    currentRun = { y: dv.y, x: dv.x, width: dv.width, lastX: dv.x + dv.width, height: dvHeight };
                                }
                            }
                        } else {
                            if (currentRun) {
                                ctx.fillRect(currentRun.x, currentRun.y - currentRun.height * 0.85, currentRun.width, currentRun.height);
                                currentRun = null;
                            }
                        }
                    });
                    // Draw final run
                    if (currentRun) {
                        ctx.fillRect(currentRun.x, currentRun.y - currentRun.height * 0.85, currentRun.width, currentRun.height);
                    }
                });
            }

            // 2.5 DRAW BACKGROUND OBJECTS (Behind Text)
            const drawObject = (obj) => {
                // Culling Check (Skip invisible objects)
                const bounds = getObjectBounds(obj);
                if (!bounds || !isVisible(bounds.y, bounds.height)) return;

                ctx.save();
                // ROTATION HANDLING
                // VISUAL DRAG OPTIMIZATION
                if (isDraggingObjectRef.current && selectedObject && obj.id === selectedObject.id) {
                    ctx.translate(dragOffsetRef.current.x, dragOffsetRef.current.y);
                }

                // ROTATION HANDLING
                if (obj.rotation) {
                    const bounds = getObjectBounds(obj);
                    if (bounds) {
                        const cx = bounds.x + bounds.width / 2;
                        const cy = bounds.y + bounds.height / 2;
                        ctx.translate(cx, cy);
                        ctx.rotate(obj.rotation * Math.PI / 180);
                        ctx.translate(-cx, -cy);
                    }
                }

                ctx.setLineDash(obj.lineStyle === 'dotted' ? [5, 5] : obj.lineStyle === 'dashed' ? [10, 10] : []);

                if (obj.type === 'stroke' && obj.points?.length >= 2) {
                    ctx.beginPath();
                    ctx.strokeStyle = obj.color;
                    ctx.lineWidth = obj.size;
                    ctx.lineCap = 'round';
                    ctx.moveTo(obj.points[0].x, obj.points[0].y);
                    for (let i = 1; i < obj.points.length; i++) {
                        ctx.lineTo(obj.points[i].x, obj.points[i].y);
                    }
                    ctx.stroke();
                } else if (obj.type === 'line') {
                    ctx.beginPath();
                    ctx.strokeStyle = obj.color;
                    ctx.lineWidth = obj.size;
                    ctx.moveTo(obj.start.x, obj.start.y);
                    ctx.lineTo(obj.end.x, obj.end.y);
                    ctx.stroke();
                } else if (obj.type === 'rect') {
                    ctx.beginPath();
                    const x = Math.min(obj.start.x, obj.end.x);
                    const y = Math.min(obj.start.y, obj.end.y);
                    const w = Math.abs(obj.end.x - obj.start.x);
                    const h = Math.abs(obj.end.y - obj.start.y);

                    // Rounded corners support
                    const radius = obj.cornerRadius || 0;
                    const maxRadius = Math.min(w, h) / 2;
                    const clampedRadius = Math.min(radius, maxRadius);

                    if (clampedRadius > 0 && ctx.roundRect) {
                        ctx.roundRect(x, y, w, h, clampedRadius);
                    } else if (clampedRadius > 0) {
                        // Fallback for browsers without roundRect
                        ctx.moveTo(x + clampedRadius, y);
                        ctx.lineTo(x + w - clampedRadius, y);
                        ctx.arcTo(x + w, y, x + w, y + clampedRadius, clampedRadius);
                        ctx.lineTo(x + w, y + h - clampedRadius);
                        ctx.arcTo(x + w, y + h, x + w - clampedRadius, y + h, clampedRadius);
                        ctx.lineTo(x + clampedRadius, y + h);
                        ctx.arcTo(x, y + h, x, y + h - clampedRadius, clampedRadius);
                        ctx.lineTo(x, y + clampedRadius);
                        ctx.arcTo(x, y, x + clampedRadius, y, clampedRadius);
                        ctx.closePath();
                    } else {
                        ctx.rect(x, y, w, h);
                    }

                    if (obj.fillShape !== undefined ? obj.fillShape : obj.fill) {
                        ctx.save();
                        ctx.globalAlpha = (obj.fillOpacity !== undefined ? obj.fillOpacity : 100) / 100;
                        ctx.fillStyle = obj.fillColor || '#ffffff';
                        ctx.fill();
                        ctx.restore();
                    }
                    ctx.strokeStyle = obj.color;
                    ctx.lineWidth = obj.size;
                    ctx.lineJoin = 'miter'; // Sharp corners for rectangles
                    ctx.stroke();
                } else if (obj.type === 'circle') {
                    const rx = Math.abs(obj.end.x - obj.start.x) / 2;
                    const ry = Math.abs(obj.end.y - obj.start.y) / 2;
                    const cx = obj.start.x + (obj.end.x - obj.start.x) / 2;
                    const cy = obj.start.y + (obj.end.y - obj.start.y) / 2;
                    ctx.beginPath();
                    ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, 2 * Math.PI);
                    if (obj.fillShape !== undefined ? obj.fillShape : obj.fill) {
                        ctx.save();
                        ctx.globalAlpha = (obj.fillOpacity !== undefined ? obj.fillOpacity : 100) / 100;
                        ctx.fillStyle = obj.fillColor || '#ffffff';
                        ctx.fill();
                        ctx.restore();
                    }
                    ctx.strokeStyle = obj.color;
                    ctx.lineWidth = obj.size;
                    ctx.stroke();
                } else if (obj.type === 'triangle') {
                    const A = obj.start;
                    const B = obj.end;
                    const dx = B.x - A.x;
                    const dy = B.y - A.y;
                    const cLen = Math.sqrt(dx * dx + dy * dy);
                    const baseAngle = Math.atan2(dy, dx);

                    const radA = (obj.angles?.a || 60) * Math.PI / 180;
                    const radB = (obj.angles?.b || 60) * Math.PI / 180;
                    const radC = Math.PI - radA - radB;

                    if (radC > 0.01) {
                        const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                        const angleC = baseAngle - radA;

                        const C = {
                            x: A.x + bLen * Math.cos(angleC),
                            y: A.y + bLen * Math.sin(angleC)
                        };

                        ctx.beginPath();

                        if (obj.cornerRadius && obj.cornerRadius > 0) {
                            // Rounded triangle using arcTo
                            const pts = [A, B, C];
                            const len = 3;
                            const radius = Number(obj.cornerRadius);

                            if (isNaN(radius) || radius <= 0) {
                                ctx.moveTo(A.x, A.y);
                                ctx.lineTo(B.x, B.y);
                                ctx.lineTo(C.x, C.y);
                                ctx.closePath();
                            } else {

                                // Helper to get clamped radius for a corner
                                const getClampedRadius = (prev, curr, next) => {
                                    const len1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
                                    const len2 = Math.hypot(next.x - curr.x, next.y - curr.y);
                                    return Math.min(radius, len1 / 2, len2 / 2);
                                };

                                // Get first corner's clamped radius and starting point
                                const firstRadius = getClampedRadius(pts[2], pts[0], pts[1]);
                                const edgeLen = Math.hypot(pts[0].x - pts[2].x, pts[0].y - pts[2].y);
                                if (edgeLen > 0.01) {
                                    const t = 1 - firstRadius / edgeLen;
                                    const startX = pts[2].x + t * (pts[0].x - pts[2].x);
                                    const startY = pts[2].y + t * (pts[0].y - pts[2].y);
                                    ctx.moveTo(startX, startY);
                                } else {
                                    ctx.moveTo(pts[0].x, pts[0].y);
                                }

                                // Draw each corner
                                for (let i = 0; i < len; i++) {
                                    const prev = pts[(i - 1 + len) % len];
                                    const curr = pts[i];
                                    const next = pts[(i + 1) % len];
                                    const r = getClampedRadius(prev, curr, next);
                                    ctx.arcTo(curr.x, curr.y, next.x, next.y, r);
                                }
                                ctx.closePath();
                            }
                        } else {
                            // Sharp triangle
                            ctx.moveTo(A.x, A.y);
                            ctx.lineTo(B.x, B.y);
                            ctx.lineTo(C.x, C.y);
                            ctx.closePath();
                        }

                        if (obj.fillShape !== undefined ? obj.fillShape : obj.fill) {
                            ctx.save();
                            ctx.globalAlpha = (obj.fillOpacity !== undefined ? obj.fillOpacity : 100) / 100;
                            ctx.fillStyle = obj.fillColor || '#ffffff';
                            ctx.fill();
                            ctx.restore();
                        }
                        ctx.strokeStyle = obj.color;
                        ctx.lineWidth = obj.size;

                        if (obj.lineStyle === 'dashed') {
                            ctx.setLineDash([8, 4]);
                        } else if (obj.lineStyle === 'dotted') {
                            ctx.setLineDash([2, 4]);
                        } else {
                            ctx.setLineDash([]);
                        }

                        ctx.lineCap = 'round';
                        ctx.lineJoin = 'round';
                        ctx.stroke();
                        ctx.setLineDash([]);
                    }
                } else if (obj.type === 'bezier' && obj.points?.length >= 2) {
                    ctx.beginPath();
                    ctx.strokeStyle = obj.color;
                    ctx.lineWidth = obj.size;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    const pts = obj.points;
                    ctx.moveTo(pts[0].x, pts[0].y);
                    for (let i = 0; i < pts.length - 1; i++) {
                        const p0 = pts[i];
                        const p1 = pts[i + 1];
                        const midX = (p0.x + p1.x) / 2;
                        const midY = (p0.y + p1.y) / 2;
                        if (i === 0) {
                            ctx.lineTo(midX, midY);
                        } else {
                            ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
                        }
                    }
                    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
                    ctx.stroke();
                } else if (obj.type === 'shape' && obj.points?.length >= 3) {
                    // SHAPE: Closed polygon from ordered points
                    ctx.beginPath();


                    if (obj.cornerRadius && obj.cornerRadius > 0) {
                        const pts = obj.points;
                        const len = pts.length;
                        const radius = Number(obj.cornerRadius);
                        // console.log('Drawing shape/triangle with radius:', radius); // DEBUG

                        if (isNaN(radius) || radius <= 0) {
                            // Fallback to sharp
                            ctx.moveTo(obj.points[0].x, obj.points[0].y);
                            for (let i = 1; i < obj.points.length; i++) {
                                ctx.lineTo(obj.points[i].x, obj.points[i].y);
                            }
                            ctx.closePath();
                        } else {
                            // Helper to get clamped radius for a corner
                            const getClampedRadius = (prev, curr, next) => {
                                const len1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
                                const len2 = Math.hypot(next.x - curr.x, next.y - curr.y);
                                // Clamp to half the shortest adjacent edge
                                return Math.min(radius, len1 / 2, len2 / 2);
                            };

                            // Get first corner's clamped radius
                            const firstPrev = pts[len - 1];
                            const firstCurr = pts[0];
                            const firstNext = pts[1];
                            const firstRadius = getClampedRadius(firstPrev, firstCurr, firstNext);

                            // Calculate starting point: move along the edge from prev to curr, stopping at tangent point
                            // Tangent point is firstRadius distance from firstCurr towards firstPrev
                            const edgeLen = Math.hypot(firstCurr.x - firstPrev.x, firstCurr.y - firstPrev.y);
                            if (edgeLen > 0.01) {
                                const t = 1 - firstRadius / edgeLen;
                                const startX = firstPrev.x + t * (firstCurr.x - firstPrev.x);
                                const startY = firstPrev.y + t * (firstCurr.y - firstPrev.y);
                                ctx.moveTo(startX, startY);
                            } else {
                                ctx.moveTo(firstCurr.x, firstCurr.y);
                            }

                            // Draw each corner
                            for (let i = 0; i < len; i++) {
                                const prev = pts[(i - 1 + len) % len];
                                const curr = pts[i];
                                const next = pts[(i + 1) % len];
                                const r = getClampedRadius(prev, curr, next);

                                // arcTo draws: line to tangent point on incoming edge, arc, stops at tangent point on outgoing edge
                                ctx.arcTo(curr.x, curr.y, next.x, next.y, r);
                            }
                            ctx.closePath();
                        }
                    } else {

                        // Standard Sharp Polygon
                        ctx.moveTo(obj.points[0].x, obj.points[0].y);
                        for (let i = 1; i < obj.points.length; i++) {
                            ctx.lineTo(obj.points[i].x, obj.points[i].y);
                        }
                        ctx.closePath();
                    }

                    // Fill if enabled

                    // Fill if enabled
                    if (obj.fillShape) {
                        ctx.fillStyle = obj.fillColor || '#ffffff';
                        ctx.fill();
                    }

                    // Stroke
                    ctx.strokeStyle = obj.color || '#ffffff';
                    ctx.lineWidth = obj.size || 2;
                    if (obj.lineStyle === 'dashed') {
                        ctx.setLineDash([8, 4]);
                    } else if (obj.lineStyle === 'dotted') {
                        ctx.setLineDash([2, 4]);
                    } else {
                        ctx.setLineDash([]);
                    }
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    ctx.stroke();
                    ctx.setLineDash([]);
                } else if (obj.type === 'textbox') {
                    const padding = 8;
                    const fontWeight = obj.bold ? 'bold' : 'normal';
                    const fontStyle = obj.italic ? 'italic' : 'normal';
                    ctx.font = `${fontStyle} ${fontWeight} ${obj.fontSize || 14}px 'Segoe UI', Arial, sans-serif`;

                    if (obj.bgColor) {
                        ctx.fillStyle = obj.bgColor;
                        ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
                    }

                    ctx.strokeStyle = obj.borderColor || '#ffffff';
                    ctx.lineWidth = 1;
                    ctx.strokeRect(obj.x, obj.y, obj.width, obj.height);

                    ctx.fillStyle = obj.color || '#ffffff';
                    ctx.textBaseline = 'top';
                    const lines = obj.text.split('\n');
                    lines.forEach((line, i) => {
                        ctx.fillText(line, obj.x + padding, obj.y + padding + i * (obj.fontSize || 14) * 1.2);
                    });
                } else if (obj.type === 'image' && obj.src) {
                    let img = imageRefs.current[obj.id];
                    if (!img) {
                        img = new window.Image();
                        img.onload = () => {
                            requestAnimationFrame(() => redrawCanvas());
                        };
                        img.src = obj.src;
                        imageRefs.current[obj.id] = img;
                    }
                    if (img.complete && img.naturalWidth > 0) {
                        try {
                            ctx.drawImage(img, obj.x, obj.y, obj.width, obj.height);
                        } catch {
                            // Fallback for broken images
                            ctx.fillStyle = '#27272a';
                            ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
                            ctx.fillStyle = '#ef4444';
                            ctx.fillText("Image Error", obj.x + 10, obj.y + 20);
                        }
                    } else {
                        ctx.fillStyle = '#27272a';
                        ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
                        ctx.fillStyle = '#a1a1aa';
                        ctx.fillText("Loading...", obj.x + 10, obj.y + 20);
                    }
                } else if (obj.type === 'audio') {
                    // Save canvas state to prevent font/style leaks to text rendering
                    ctx.save();

                    // Draw Audio Player - Standard Horizontal Layout (Rotation handled by outer drawObject)
                    const isPlaying = playingAudioId !== null && String(playingAudioId) === String(obj.id);

                    const padding = 8;
                    const effectiveWidth = Number(obj.width) || 220;
                    const effectiveHeight = Number(obj.height) || 50;
                    const drawX = obj.x;
                    const drawY = obj.y;

                    const iconSize = 32;
                    const borderRadius = effectiveHeight / 2;

                    // Background pill
                    ctx.fillStyle = '#000000';
                    ctx.strokeStyle = isPlaying ? '#ff8c00' : '#ffffff';
                    ctx.lineWidth = 2;

                    if (ctx.roundRect) {
                        ctx.beginPath();
                        ctx.roundRect(drawX, drawY, effectiveWidth, effectiveHeight, borderRadius);
                        ctx.fill();
                        ctx.stroke();
                    } else {
                        ctx.fillRect(drawX, drawY, effectiveWidth, effectiveHeight);
                        ctx.strokeRect(drawX, drawY, effectiveWidth, effectiveHeight);
                    }

                    // Play/Pause button
                    const iconX = drawX + padding + iconSize / 2;
                    const contentY = drawY + effectiveHeight / 2;

                    ctx.fillStyle = '#000000';
                    ctx.strokeStyle = '#ffffff';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(iconX, contentY, iconSize / 2, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();

                    ctx.fillStyle = '#ffffff';
                    if (isPlaying) {
                        ctx.fillRect(iconX - 4, contentY - 5, 3, 10);
                        ctx.fillRect(iconX + 1, contentY - 5, 3, 10);
                    } else {
                        ctx.beginPath();
                        ctx.moveTo(iconX - 3, contentY - 6);
                        ctx.lineTo(iconX + 5, contentY);
                        ctx.lineTo(iconX - 3, contentY + 6);
                        ctx.closePath();
                        ctx.fill();
                    }

                    // Audio name
                    ctx.fillStyle = '#ffffff';
                    ctx.font = '13px "Segoe UI", sans-serif';
                    ctx.textBaseline = 'middle';
                    // If displayName is explicitly an empty string (user cleared it), show 'Unnamed Audio'.
                    // Otherwise use displayName, fallback to fileName, fallback to 'Audio'.
                    const displayName = obj.displayName === '' ? 'Unnamed Audio' : (obj.displayName || obj.fileName || 'Audio');
                    const durationAreaWidth = 50;
                    const nameStartX = drawX + padding + iconSize + 12;
                    const maxNameWidth = effectiveWidth - (padding + iconSize + 12) - durationAreaWidth - padding;

                    let truncatedName = displayName;
                    if (maxNameWidth > 20 && ctx.measureText(displayName).width > maxNameWidth) {
                        while (ctx.measureText(truncatedName + '...').width > maxNameWidth && truncatedName.length > 3) {
                            truncatedName = truncatedName.slice(0, -1);
                        }
                        truncatedName += '...';
                    }
                    if (maxNameWidth > 20) {
                        ctx.fillText(truncatedName, nameStartX, isPlaying ? contentY - 6 : contentY);
                    }

                    // Duration
                    ctx.fillStyle = '#888888';
                    ctx.font = '11px "Segoe UI", sans-serif';
                    const displayDuration = isPlaying && audioDuration > 0 ? audioDuration : obj.duration;
                    const durText = displayDuration && displayDuration > 0 ? `${Math.floor(displayDuration)}s` : '--';
                    const durWidth = ctx.measureText(durText).width;
                    const durX = drawX + effectiveWidth - padding - 8 - durWidth;
                    if (durX > nameStartX + 10) {
                        ctx.fillText(durText, durX, isPlaying ? contentY - 6 : contentY);
                    }

                    // Slider when playing
                    if (isPlaying) {
                        const sliderY = contentY + 8;
                        const sliderStartX = nameStartX;
                        const sliderEndX = drawX + effectiveWidth - padding - 10;
                        const sliderWidth = sliderEndX - sliderStartX;

                        if (sliderWidth > 30) {
                            ctx.fillStyle = '#666666';
                            ctx.beginPath();
                            if (ctx.roundRect) {
                                ctx.roundRect(sliderStartX, sliderY - 2, sliderWidth, 4, 2);
                            } else {
                                ctx.rect(sliderStartX, sliderY - 2, sliderWidth, 4);
                            }
                            ctx.fill();

                            const progress = (String(playingAudioId) === String(obj.id)) ? audioProgressRef.current : 0;
                            const progressWidth = sliderWidth * Math.max(0, Math.min(1, progress));

                            if (progressWidth > 0) {
                                ctx.fillStyle = '#ff8c00';
                                ctx.beginPath();
                                if (ctx.roundRect) {
                                    ctx.roundRect(sliderStartX, sliderY - 2, Math.max(4, progressWidth), 4, 2);
                                } else {
                                    ctx.rect(sliderStartX, sliderY - 2, Math.max(4, progressWidth), 4);
                                }
                                ctx.fill();
                            }

                            const thumbX = sliderStartX + progressWidth;
                            ctx.fillStyle = '#ffffff';
                            ctx.beginPath();
                            ctx.arc(Math.max(sliderStartX, Math.min(thumbX, sliderEndX)), sliderY, 5, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }

                    ctx.restore();
                }

                else if (obj.type === 'group') {
                    if (obj.children) obj.children.forEach(child => drawObject(child));
                }

                ctx.restore();
                ctx.setLineDash([]);
            };

            // 2.5.1 DRAW BACKGROUND OBJECTS
            objects.filter(o => o.isBackground).forEach(drawObject);

            // 2.5.2 DRAW FOREGROUND OBJECTS
            objects.filter(o => !o.isBackground).forEach(drawObject);


            // (Text layout and drawValues built above in first pass)



            // 4. ACTUALLY RENDER TEXT CHARACTERS
            // 3.6 DRAW PERMANENT HIGHLIGHTS (Formatted Text)
            if (drawValues.length > 0) {
                // Optimize: Identify contiguous highlighting runs
                let highlightRun = null;
                let highlightStylePtr = 0;

                drawValues.forEach(dv => {
                    // OPTIMIZED LOOKUP
                    while (highlightStylePtr < sortedStyles.length && sortedStyles[highlightStylePtr].end <= dv.index) {
                        highlightStylePtr++;
                    }
                    const charStyle = (highlightStylePtr < sortedStyles.length && sortedStyles[highlightStylePtr].start <= dv.index)
                        ? sortedStyles[highlightStylePtr]
                        : null;

                    // Determine highlight color: prefer explicit color string, fallback to legacy boolean (Yellow)
                    let activeHighlightColor = null;
                    if (charStyle?.highlightColor) {
                        activeHighlightColor = charStyle.highlightColor;
                    } else if (charStyle?.highlight === true) {
                        activeHighlightColor = '#fde047'; // Default Yellow for legacy
                    }

                    if (activeHighlightColor) {
                        if (!highlightRun) {
                            highlightRun = { x: dv.x, y: dv.y, width: dv.width, lastX: dv.x + dv.width, color: activeHighlightColor, height: activeFontSize };
                        } else {
                            // Check continuity and same color
                            if (Math.abs(dv.y - highlightRun.y) < 2 &&
                                Math.abs(dv.x - highlightRun.lastX) < 2 &&
                                highlightRun.color === activeHighlightColor) {

                                highlightRun.width += dv.width;
                                highlightRun.lastX += dv.width;
                            } else {
                                // Draw and start new
                                ctx.fillStyle = highlightRun.color;
                                ctx.fillRect(highlightRun.x, highlightRun.y - highlightRun.height * 0.85, highlightRun.width, highlightRun.height);
                                highlightRun = { x: dv.x, y: dv.y, width: dv.width, lastX: dv.x + dv.width, color: activeHighlightColor, height: activeFontSize };
                            }
                        }
                    } else {
                        if (highlightRun) {
                            ctx.fillStyle = highlightRun.color;
                            ctx.fillRect(highlightRun.x, highlightRun.y - highlightRun.height * 0.85, highlightRun.width, highlightRun.height);
                            highlightRun = null;
                        }
                    }
                });
                if (highlightRun) {
                    ctx.fillStyle = highlightRun.color;
                    ctx.fillRect(highlightRun.x, highlightRun.y - highlightRun.height * 0.85, highlightRun.width, highlightRun.height);
                }
            }

            // 3.5 DRAW TEXT SELECTION HIGHLIGHT (Z-Order: On top of Permanent Highlights)
            if (textSelectStart !== null && textSelectEnd !== null && textSelectStart !== textSelectEnd) {
                const selStart = Math.min(textSelectStart, textSelectEnd);
                const selEnd = Math.max(textSelectStart, textSelectEnd);
                ctx.fillStyle = 'rgba(59, 130, 246, 0.3)'; // Blue semi-transparent

                // Draw highlight boxes - OPTIMIZED: Merge adjacent rects
                let currentRect = null;

                const flushRect = () => {
                    if (currentRect) {
                        // Use stored height for this rect
                        ctx.fillRect(currentRect.x, currentRect.y - currentRect.height * 0.85, currentRect.width, currentRect.height);
                        currentRect = null;
                    }
                };

                drawValues.forEach(dv => {
                    if (dv.index >= selStart && dv.index < selEnd) {
                        const charHeight = (getCharStyle(dv.index)?.fontSize || activeFontSize);
                        // Check if we can merge with current rect
                        // Merge if: same Y, AND same height, and adjacent X
                        if (currentRect &&
                            dv.y === currentRect.y &&
                            currentRect.height === charHeight &&
                            Math.abs(dv.x - (currentRect.x + currentRect.width)) < 2) {

                            currentRect.width += dv.width;
                        } else {
                            flushRect();
                            currentRect = { x: dv.x, y: dv.y, width: dv.width, height: charHeight };
                        }
                    }
                });
                flushRect(); // Flush remaining
            }

            // 4. ACTUALLY RENDER TEXT CHARACTERS
            ctx.textBaseline = 'alphabetic';

            // Collect underline runs to draw contiguous lines (eliminates gaps)
            const underlineRuns = [];
            let currentUnderlineRun = null;

            // Render State Cache for run-based font rendering optimization
            let _lastRenderFont = '';
            let _lastRenderFill = '';

            drawValues.forEach(dv => {
                // OPTIMIZED LOOKUP
                while (renderStylePtr < sortedStyles.length && sortedStyles[renderStylePtr].end <= dv.index) {
                    renderStylePtr++;
                }
                const charStyle = (renderStylePtr < sortedStyles.length && sortedStyles[renderStylePtr].start <= dv.index)
                    ? sortedStyles[renderStylePtr]
                    : null;

                const charBold = charStyle?.bold || false;
                const charItalic = charStyle?.italic || false;
                const charUnderline = charStyle?.underline || false;
                const charFontSize = charStyle?.fontSize || activeFontSize; // 18
                const charColor = charStyle?.color || '#ffffff'; // Correct default, NO fallback to global
                const charFamily = charStyle?.fontFamily || 'Segoe UI';

                const fontWeight = charBold ? 'bold' : 'normal';
                const fontStyle = charItalic ? 'italic' : 'normal';
                const fontKey = `${fontStyle} ${fontWeight} ${charFontSize}px '${charFamily}', sans-serif`;

                // STATE BATCHING: Only touch canvas state if it changed
                if (_lastRenderFont !== fontKey) {
                    ctx.font = fontKey;
                    _lastRenderFont = fontKey;
                }
                if (_lastRenderFill !== charColor) {
                    ctx.fillStyle = charColor;
                    _lastRenderFill = charColor;
                }

                ctx.fillText(dv.char, dv.x, dv.y);

                // Batch underlines: collect contiguous runs with same color and Y position
                if (charUnderline) {
                    const underlineOffset = Math.max(2, charFontSize * 0.1);
                    const underlineY = dv.y + underlineOffset;

                    // Check if we can extend current run
                    if (currentUnderlineRun &&
                        currentUnderlineRun.color === charColor &&
                        Math.abs(currentUnderlineRun.y - underlineY) < 1 &&
                        Math.abs(dv.x - currentUnderlineRun.endX) < 2) {
                        // Extend the run
                        currentUnderlineRun.endX = dv.x + dv.width;
                    } else {
                        // Flush previous run and start new
                        if (currentUnderlineRun) {
                            underlineRuns.push(currentUnderlineRun);
                        }
                        currentUnderlineRun = {
                            startX: dv.x,
                            endX: dv.x + dv.width,
                            y: underlineY,
                            color: charColor
                        };
                    }
                } else {
                    // Not underlined - flush any current run
                    if (currentUnderlineRun) {
                        underlineRuns.push(currentUnderlineRun);
                        currentUnderlineRun = null;
                    }
                }
            });
            // Flush final run
            if (currentUnderlineRun) {
                underlineRuns.push(currentUnderlineRun);
            }

            // Draw all underline runs as contiguous lines
            underlineRuns.forEach(run => {
                ctx.strokeStyle = run.color;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(run.startX, run.y);
                ctx.lineTo(run.endX, run.y);
                ctx.stroke();
            });



            // 6. DRAW SELECTION BOX AND HANDLES FOR SELECTED OBJECT
            if (activeTool === null && selectedObject) {
                // Look up current object from array for live position during drag
                const obj = objects.find(o => o.id === selectedObject.id) || selectedObject;
                // Note: original code iterated all objects and checked selection loop
                // Here we are outside the loop. We should just draw selection for selectedObject.
                // But we need to make sure selectedObject is valid and has bounds calculated correctly.

                // Use unrotated bounds for correct pivot and box drawing
                const localBounds = getObjectBounds({ ...obj, rotation: 0 });
                if (localBounds) {
                    // Selection Highlight with Rotation Support
                    ctx.save();

                    // Calculate center for rotation pivot (using local bounds)
                    const cx = localBounds.x + localBounds.width / 2;
                    const cy = localBounds.y + localBounds.height / 2;
                    const rotation = (obj.rotation || 0) * Math.PI / 180;

                    // VISUAL DRAG OPTIMIZATION
                    if (isDraggingObjectRef.current) {
                        ctx.translate(dragOffsetRef.current.x, dragOffsetRef.current.y);
                    }

                    // Apply rotation transform
                    ctx.translate(cx, cy);
                    ctx.rotate(rotation);
                    ctx.translate(-cx, -cy);

                    // Draw Selection Box (using UNROTATED local bounds)
                    ctx.strokeStyle = '#3b82f6';
                    ctx.lineWidth = 1;
                    ctx.setLineDash([4, 4]);
                    ctx.strokeRect(localBounds.x, localBounds.y, localBounds.width, localBounds.height);
                    ctx.setLineDash([]);

                    // ROTATION HANDLE (Visually above the object)
                    const handleDist = 25;
                    const handleY = localBounds.y - handleDist;

                    ctx.beginPath();
                    ctx.moveTo(cx, localBounds.y);
                    ctx.lineTo(cx, handleY);
                    ctx.strokeStyle = '#3b82f6';
                    ctx.setLineDash([]);
                    ctx.stroke();

                    // Handle Circle
                    ctx.fillStyle = '#fff';
                    ctx.strokeStyle = '#3b82f6';
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.arc(cx, handleY, 5, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();



                    // Resize handles
                    // Resize handles - exclude audio
                    if (['rect', 'circle', 'image', 'textbox', 'stroke', 'bezier', 'line', 'group', 'shape', 'triangle'].includes(obj.type)) {
                        ctx.fillStyle = '#fff';
                        ctx.strokeStyle = '#3b82f6';
                        ctx.lineWidth = 1;
                        const handleSize = 6;

                        // Standard AABB Corners for ALL resizeable types
                        const handles = [
                            { x: localBounds.x, y: localBounds.y }, // nw
                            { x: localBounds.x + localBounds.width, y: localBounds.y }, // ne
                            { x: localBounds.x, y: localBounds.y + localBounds.height }, // sw
                            { x: localBounds.x + localBounds.width, y: localBounds.y + localBounds.height }, // se
                        ];
                        handles.forEach(h => {
                            ctx.fillRect(h.x - handleSize / 2, h.y - handleSize / 2, handleSize, handleSize);
                            ctx.strokeRect(h.x - handleSize / 2, h.y - handleSize / 2, handleSize, handleSize);
                        });
                    }

                    ctx.restore();

                    // Delete button removed (moved to DOM selection menu)

                    // Rename button (for audio objects only) - removed
                }
            }

            // 3.75 LIVE SELECTION HIGHLIGHT
            // Check "Free Select" or "Rect Select" tools
            if ((activeTool === 'areaSelect' || activeTool === 'recSelect') && areaSelectPoints.length > 2) {
                // Calculate potential selection
                ctx.save();
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';

                // Helper to trace object path (exact outline) - Reuses logic from drawObject but without stroke/fill
                const traceObjectPath = (ctx, obj) => {
                    ctx.beginPath();
                    if (obj.type === 'stroke' && obj.points?.length >= 2) {
                        ctx.moveTo(obj.points[0].x, obj.points[0].y);
                        for (let i = 1; i < obj.points.length; i++) {
                            ctx.lineTo(obj.points[i].x, obj.points[i].y);
                        }
                    } else if (obj.type === 'line') {
                        ctx.moveTo(obj.start.x, obj.start.y);
                        ctx.lineTo(obj.end.x, obj.end.y);
                    } else if (obj.type === 'rect') {
                        const x = Math.min(obj.start.x, obj.end.x);
                        const y = Math.min(obj.start.y, obj.end.y);
                        const w = Math.abs(obj.end.x - obj.start.x);
                        const h = Math.abs(obj.end.y - obj.start.y);
                        ctx.rect(x, y, w, h);
                    } else if (obj.type === 'circle') {
                        const rx = Math.abs(obj.end.x - obj.start.x) / 2;
                        const ry = Math.abs(obj.end.y - obj.start.y) / 2;
                        const cx = obj.start.x + (obj.end.x - obj.start.x) / 2;
                        const cy = obj.start.y + (obj.end.y - obj.start.y) / 2;
                        ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, 2 * Math.PI);
                    } else if (obj.type === 'triangle') {
                        const A = obj.start;
                        const B = obj.end;
                        const dx = B.x - A.x;
                        const dy = B.y - A.y;
                        const cLen = Math.sqrt(dx * dx + dy * dy);
                        const radA = (obj.angles?.a || 60) * Math.PI / 180;
                        const radB = (obj.angles?.b || 60) * Math.PI / 180;
                        const radC = Math.PI - radA - radB;

                        if (radC > 0.01) {
                            const baseAngle = Math.atan2(dy, dx);
                            const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                            const angleC = baseAngle - radA;
                            const C = {
                                x: A.x + bLen * Math.cos(angleC),
                                y: A.y + bLen * Math.sin(angleC)
                            };
                            ctx.moveTo(A.x, A.y);
                            ctx.lineTo(B.x, B.y);
                            ctx.lineTo(C.x, C.y);
                            ctx.closePath();
                        }
                    } else if (obj.type === 'bezier' && obj.points?.length >= 2) {
                        const pts = obj.points;
                        ctx.moveTo(pts[0].x, pts[0].y);
                        for (let i = 0; i < pts.length - 1; i++) {
                            const p0 = pts[i];
                            const p1 = pts[i + 1];
                            const midX = (p0.x + p1.x) / 2;
                            const midY = (p0.y + p1.y) / 2;
                            if (i === 0) ctx.lineTo(midX, midY);
                            else ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
                        }
                        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
                    } else if (obj.type === 'shape' && obj.points?.length >= 3) {
                        ctx.moveTo(obj.points[0].x, obj.points[0].y);
                        for (let i = 1; i < obj.points.length; i++) {
                            ctx.lineTo(obj.points[i].x, obj.points[i].y);
                        }
                        ctx.closePath();
                    } else if (obj.type === 'image') {
                        ctx.rect(obj.x, obj.y, obj.width, obj.height);
                    } else if (obj.type === 'audio') {
                        // Approximate rounded rect for audio
                        const effectiveWidth = Number(obj.width) || 220;
                        const effectiveHeight = Number(obj.height) || 50;
                        const r = effectiveHeight / 2;
                        if (ctx.roundRect) ctx.roundRect(obj.x, obj.y, effectiveWidth, effectiveHeight, r);
                        else ctx.rect(obj.x, obj.y, effectiveWidth, effectiveHeight);
                    }
                };

                const drawHighlight = (obj) => {
                    if (obj.type === 'group' && obj.children) {
                        obj.children.forEach(child => {
                            // Adjust for group rotation if needed? simpler to just draw children as they are if their coordinates are absolute or transformed. 
                            // Note: In this app, groups usually contain absolute coordinates or are transformed. 
                            // To be safe and fast, if group has rotation, we'd need to apply it.
                            // But drawObject handles rotation by checking obj.rotation.
                            // Let's handle rotation here too.
                            ctx.save();
                            if (child.rotation) {
                                const b = getObjectBounds(child);
                                if (b) {
                                    const cx = b.x + b.width / 2;
                                    const cy = b.y + b.height / 2;
                                    ctx.translate(cx, cy);
                                    ctx.rotate(child.rotation * Math.PI / 180);
                                    ctx.translate(-cx, -cy);
                                }
                            }
                            drawHighlight(child);
                            ctx.restore();
                        });
                        return;
                    }

                    traceObjectPath(ctx, obj);

                    // 1. Thick Dark Glowy Stroke
                    ctx.shadowColor = '#d946ef'; // Fuchsia-500 (Heavy Glow)
                    ctx.shadowBlur = 40;
                    ctx.strokeStyle = '#2e1065'; // Violet-950 (Darkest Purple)
                    ctx.lineWidth = 8;
                    ctx.stroke();

                    // 2. Thin "Electric" Inner Stroke (Lightening effect without white)
                    ctx.shadowColor = 'transparent';
                    ctx.shadowBlur = 0;
                    ctx.strokeStyle = '#e879f9'; // Fuchsia-400 (Electric Pink)
                    ctx.lineWidth = 2;
                    ctx.stroke();

                    // Remove shadow for next object to avoid artifacting or state leak if we didn't save/restore tightly (we are saving/restoring per redrawCanvas block, but loop is inside)
                    // Actually shadow persists until changed. 
                    // Performance: Shadow is expensive. If laggy, reduce blur. user asked for 'fastest app'. 
                    // Let's keep it but monitor. 'Live' means every mouse move.
                };

                objects.forEach(obj => {
                    // Optimization: reuse existing overlap check
                    const ratio = calculateSelectionOverlap(obj, areaSelectPoints);
                    if (ratio >= 0.5) {
                        ctx.save();
                        // Rotation for top-level object
                        if (obj.rotation) {
                            const b = getObjectBounds(obj);
                            if (b) {
                                const cx = b.x + b.width / 2;
                                const cy = b.y + b.height / 2;
                                ctx.translate(cx, cy);
                                ctx.rotate(obj.rotation * Math.PI / 180);
                                ctx.translate(-cx, -cy);
                            }
                        }

                        drawHighlight(obj);
                        ctx.restore();
                    }
                });

                // Draw valid selection box (Marquee)
                if (activeTool === 'recSelect') {
                    const x = Math.min(areaSelectPoints[0].x, areaSelectPoints[2].x);
                    const y = Math.min(areaSelectPoints[0].y, areaSelectPoints[2].y);
                    const w = Math.abs(areaSelectPoints[2].x - areaSelectPoints[0].x);
                    const h = Math.abs(areaSelectPoints[2].y - areaSelectPoints[0].y);

                    ctx.save();
                    ctx.strokeStyle = '#3b82f6'; // Blue-500
                    ctx.lineWidth = 1;
                    ctx.setLineDash([4, 4]); // Dotted
                    ctx.strokeRect(x, y, w, h);

                    // Add semi-transparent fill for better visibility
                    ctx.fillStyle = 'rgba(59, 130, 246, 0.1)';
                    ctx.fillRect(x, y, w, h);
                    ctx.restore();
                }

                ctx.restore();
            }

            // Draw shape preview
            if (shapeStart && shapePreview && activeTool) {
                ctx.setLineDash(lineStyle === 'dotted' ? [5, 5] : lineStyle === 'dashed' ? [10, 10] : []);
                ctx.strokeStyle = penColor;
                ctx.lineWidth = penSize;

                if (shapePreview.type === 'line') {
                    ctx.beginPath();
                    ctx.moveTo(shapePreview.start.x, shapePreview.start.y);
                    ctx.lineTo(shapePreview.end.x, shapePreview.end.y);
                    ctx.stroke();
                } else if (shapePreview.type === 'rect') {
                    ctx.beginPath();
                    const x = Math.min(shapePreview.start.x, shapePreview.end.x);
                    const y = Math.min(shapePreview.start.y, shapePreview.end.y);
                    const w = Math.abs(shapePreview.end.x - shapePreview.start.x);
                    const h = Math.abs(shapePreview.end.y - shapePreview.start.y);
                    ctx.rect(x, y, w, h);
                    ctx.rect(x, y, w, h);
                    if (fillShape) {
                        ctx.save();
                        ctx.globalAlpha = (fillOpacity !== undefined ? fillOpacity : 100) / 100;
                        ctx.fillStyle = fillColor;
                        ctx.fill();
                        ctx.restore();
                    }
                    ctx.stroke();
                } else if (shapePreview.type === 'circle') {
                    const rx = Math.abs(shapePreview.end.x - shapePreview.start.x) / 2;
                    const ry = Math.abs(shapePreview.end.y - shapePreview.start.y) / 2;
                    const cx = shapePreview.start.x + (shapePreview.end.x - shapePreview.start.x) / 2;
                    const cy = shapePreview.start.y + (shapePreview.end.y - shapePreview.start.y) / 2;
                    ctx.beginPath();
                    ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, 2 * Math.PI);
                    if (fillShape) {
                        ctx.save();
                        ctx.globalAlpha = (fillOpacity !== undefined ? fillOpacity : 100) / 100;
                        ctx.fillStyle = fillColor;
                        ctx.fill();
                        ctx.restore();
                    }
                    ctx.stroke();
                } else if (shapePreview.type === 'triangle') {
                    const A = shapePreview.start;
                    const B = shapePreview.end;
                    const dx = B.x - A.x;
                    const dy = B.y - A.y;
                    const cLen = Math.sqrt(dx * dx + dy * dy);
                    const baseAngle = Math.atan2(dy, dx);

                    const radA = (triangleAngles.a) * Math.PI / 180;
                    const radB = (triangleAngles.b) * Math.PI / 180;
                    const radC = Math.PI - radA - radB;

                    if (radC > 0.01) {
                        const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                        const angleC = baseAngle - radA;
                        const C = {
                            x: A.x + bLen * Math.cos(angleC),
                            y: A.y + bLen * Math.sin(angleC)
                        };

                        ctx.beginPath();
                        ctx.moveTo(A.x, A.y);
                        ctx.lineTo(B.x, B.y);
                        ctx.lineTo(C.x, C.y);
                        ctx.closePath();

                        if (fillShape) {
                            ctx.save();
                            ctx.globalAlpha = (fillOpacity !== undefined ? fillOpacity : 100) / 100;
                            ctx.fillStyle = fillColor;
                            ctx.fill();
                            ctx.restore();
                        }
                        ctx.stroke();
                    }
                }
                ctx.setLineDash([]);
            }

            // Draw rough bezier preview
            if (roughBezier.length > 1) {
                ctx.setLineDash([3, 3]);
                ctx.strokeStyle = penColor + '80';
                ctx.lineWidth = penSize;
                ctx.beginPath();
                ctx.moveTo(roughBezier[0].x, roughBezier[0].y);
                for (let i = 1; i < roughBezier.length; i++) {
                    ctx.lineTo(roughBezier[i].x, roughBezier[i].y);
                }
                ctx.stroke();
                ctx.setLineDash([]);
            }

            // Draw bezier control points
            if (bezierPoints.length > 0) {
                // Draw connecting line between points (dashed)
                ctx.setLineDash([4, 4]);
                ctx.strokeStyle = penColor;
                ctx.lineWidth = penSize;
                ctx.beginPath();
                ctx.moveTo(bezierPoints[0].x, bezierPoints[0].y);
                bezierPoints.forEach(p => ctx.lineTo(p.x, p.y));
                ctx.stroke();
                ctx.setLineDash([]);

                // Draw smooth curve preview
                if (bezierPoints.length >= 2) {
                    ctx.beginPath();
                    ctx.strokeStyle = penColor;
                    ctx.lineWidth = penSize;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    const pts = bezierPoints;
                    ctx.moveTo(pts[0].x, pts[0].y);
                    for (let i = 0; i < pts.length - 1; i++) {
                        const p0 = pts[i];
                        const p1 = pts[i + 1];
                        const midX = (p0.x + p1.x) / 2;
                        const midY = (p0.y + p1.y) / 2;
                        if (i === 0) {
                            ctx.lineTo(midX, midY);
                        } else {
                            ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
                        }
                    }
                    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
                    ctx.stroke();
                }

                // Dynamic Control Point Color Logic
                const getControlColor = () => {
                    // 1. Get Background Color at First Point
                    let bgRgb = { r: 255, g: 255, b: 255 }; // Default white
                    const p0 = bezierPoints[0];

                    try {
                        // Helper: Hex to RGB
                        const hex2rgb = (hex) => {
                            const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
                            return result ? {
                                r: parseInt(result[1], 16),
                                g: parseInt(result[2], 16),
                                b: parseInt(result[3], 16)
                            } : { r: 255, g: 255, b: 255 };
                        };

                        // Helper: Interpolate Colors
                        const lerpColor = (c1, c2, t) => {
                            return {
                                r: Math.round(c1.r + (c2.r - c1.r) * t),
                                g: Math.round(c1.g + (c2.g - c1.g) * t),
                                b: Math.round(c1.b + (c2.b - c1.b) * t)
                            };
                        };

                        // 1a. Determine Effective Page Background Style
                        const pageIdx = Math.floor(p0.y / (PAGE_HEIGHT + PAGE_GAP));
                        const pageSettings = pageBackgrounds?.[pageIdx] || {};
                        const effBgStyle = pageSettings.bgStyle || bgStyle || 'solid';

                        if (effBgStyle === 'pattern') {
                            // Get page-specific background color
                            const effPatternBgColor = pageSettings.patternBgColor || patternBgColor || '#ffffff';
                            bgRgb = hex2rgb(effPatternBgColor);
                        } else if (effBgStyle === 'gradient') {
                            // Get page-specific gradient settings
                            const effGradientStart = pageSettings.gradientStart || gradientStart || '#ffffff';
                            const effGradientEnd = pageSettings.gradientEnd || gradientEnd || '#e0e0e0';
                            const effGradientAngle = pageSettings.gradientAngle ?? gradientAngle ?? 180;

                            const start = hex2rgb(effGradientStart);
                            const end = hex2rgb(effGradientEnd);

                            // Project point position onto gradient vector
                            const pageY = pageIdx * (PAGE_HEIGHT + PAGE_GAP);
                            const localY = p0.y - pageY;
                            const rad = (effGradientAngle - 90) * (Math.PI / 180);

                            // Normalize position within page
                            const normX = p0.x / PAGE_WIDTH;
                            const normY = localY / PAGE_HEIGHT;

                            // Project onto gradient direction
                            const dirX = Math.cos(rad);
                            const dirY = Math.sin(rad);
                            // T ranges 0-1 along gradient
                            let t = (normX - 0.5) * dirX + (normY - 0.5) * dirY + 0.5;
                            t = Math.max(0, Math.min(1, t));

                            bgRgb = lerpColor(start, end, t);
                        } else {
                            // Solid background - get page-specific
                            const effBgColor = pageSettings.backgroundColor || backgroundColor || '#ffffff';
                            bgRgb = hex2rgb(effBgColor);
                        }

                        const fgRgb = hex2rgb(penColor);

                        // 2. Run User's Algorithm

                        // RGB to Lab (via XYZ)
                        const rgb2lab = (rgb) => {
                            let r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
                            r = (r > 0.04045) ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
                            g = (g > 0.04045) ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
                            b = (b > 0.04045) ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;
                            let x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
                            let y = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 1.00000;
                            let z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
                            x = (x > 0.008856) ? Math.pow(x, 1 / 3) : (7.787 * x) + 16 / 116;
                            y = (y > 0.008856) ? Math.pow(y, 1 / 3) : (7.787 * y) + 16 / 116;
                            z = (z > 0.008856) ? Math.pow(z, 1 / 3) : (7.787 * z) + 16 / 116;
                            return { l: (116 * y) - 16, a: 500 * (x - y), b: 200 * (y - z) };
                        };

                        const lab2lch = (lab) => {
                            const c = Math.sqrt(lab.a * lab.a + lab.b * lab.b);
                            let h = Math.atan2(lab.b, lab.a);
                            h = h > 0 ? (h / Math.PI) * 180 : 360 - (Math.abs(h) / Math.PI) * 180;
                            return { l: lab.l, c: c, h: h };
                        };

                        const lab1 = rgb2lab(bgRgb);
                        const lab2 = rgb2lab(fgRgb);
                        const lch1 = lab2lch(lab1);
                        const lch2 = lab2lch(lab2);

                        // Compute midpoint hue
                        // Handle wrap around for average: (h1+h2)/2 is simpler but we should consider shortest path.
                        // User said: "Compute the midpoint hue by averaging both hues." -> Just simple average.
                        const avgHue = (lch1.h + lch2.h) / 2;

                        // Add 180 and wrap
                        let targetHue = avgHue + 180;
                        if (targetHue >= 360) targetHue -= 360;

                        // Fixed L and C
                        const targetL = 60;
                        const targetC = 70;

                        // LCH to Lab
                        // h in radians
                        const hRad = targetHue * (Math.PI / 180);
                        const finalLab = {
                            l: targetL,
                            a: targetC * Math.cos(hRad),
                            b: targetC * Math.sin(hRad)
                        };

                        // Lab to RGB
                        const lab2rgb = (lab) => {
                            let y = (lab.l + 16) / 116;
                            let x = lab.a / 500 + y;
                            let z = y - lab.b / 200;
                            x = 0.95047 * ((x * x * x > 0.008856) ? x * x * x : (x - 16 / 116) / 7.787);
                            y = 1.00000 * ((y * y * y > 0.008856) ? y * y * y : (y - 16 / 116) / 7.787);
                            z = 1.08883 * ((z * z * z > 0.008856) ? z * z * z : (z - 16 / 116) / 7.787);
                            let r = x * 3.2406 + y * -1.5372 + z * -0.4986;
                            let g = x * -0.9689 + y * 1.8758 + z * 0.0415;
                            let b = x * 0.0557 + y * -0.2040 + z * 1.0570;
                            r = (r > 0.0031308) ? (1.055 * Math.pow(r, 1 / 2.4) - 0.055) : 12.92 * r;
                            g = (g > 0.0031308) ? (1.055 * Math.pow(g, 1 / 2.4) - 0.055) : 12.92 * g;
                            b = (b > 0.0031308) ? (1.055 * Math.pow(b, 1 / 2.4) - 0.055) : 12.92 * b;
                            return {
                                r: Math.max(0, Math.min(255, Math.round(r * 255))),
                                g: Math.max(0, Math.min(255, Math.round(g * 255))),
                                b: Math.max(0, Math.min(255, Math.round(b * 255)))
                            };
                        };

                        const finalRgb = lab2rgb(finalLab);
                        return `rgb(${finalRgb.r}, ${finalRgb.g}, ${finalRgb.b})`;

                    } catch (e) {
                        console.error("Color calc error", e);
                        return '#00ff00'; // Fallback
                    }
                };

                const dynamicControlColor = bezierPoints.length > 0 ? getControlColor() : '#00ff00';

                // Draw draggable control point circles
                bezierPoints.forEach((p, idx) => {
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, 6, 0, 2 * Math.PI);
                    ctx.fillStyle = idx === draggingPoint ? '#ffffff' : dynamicControlColor; // Highlight dragged point with white, others dynamic
                    ctx.fill();
                    ctx.strokeStyle = idx === draggingPoint ? dynamicControlColor : '#ffffff'; // Border contrast
                    ctx.lineWidth = 2;
                    ctx.stroke();
                });
            }

            // Draw areaSelect preview (live outline) - recSelect handled separately above
            if (activeTool === 'areaSelect' && areaSelectPoints.length > 1) {
                ctx.setLineDash([5, 5]);
                ctx.strokeStyle = '#60a5fa'; // Blue
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(areaSelectPoints[0].x, areaSelectPoints[0].y);
                for (let i = 1; i < areaSelectPoints.length; i++) {
                    ctx.lineTo(areaSelectPoints[i].x, areaSelectPoints[i].y);
                }
                ctx.closePath();
                ctx.stroke();
                ctx.setLineDash([]);
            }

            // Draw areaSelect outline during menu (keep the freeform shape visible)
            if (areaSelectMenu && areaSelectPoints.length > 1) {
                ctx.setLineDash([5, 5]);
                ctx.strokeStyle = '#60a5fa';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(areaSelectPoints[0].x, areaSelectPoints[0].y);
                for (let i = 1; i < areaSelectPoints.length; i++) {
                    ctx.lineTo(areaSelectPoints[i].x, areaSelectPoints[i].y);
                }
                ctx.closePath();
                ctx.stroke();
                ctx.setLineDash([]);
            }

            // Draw Bookmark Markers (Yellow Ribbons)
            bookmarks.forEach(bm => {
                ctx.save();
                ctx.fillStyle = '#ef4444'; // Red-500
                ctx.beginPath();
                const markerX = bm.x || (PAGE_WIDTH - 20);
                const markerY = bm.y;
                // Radius 8 for larger dot
                ctx.arc(markerX, markerY, 8, 0, Math.PI * 2);
                ctx.fill();

                // Draw white border for contrast
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 2;
                ctx.stroke();

                // Label
                ctx.font = '600 11px sans-serif';
                ctx.fillStyle = '#fff';
                ctx.shadowColor = 'rgba(0,0,0,0.5)';
                ctx.shadowBlur = 4;
                const label = bm.label.length > 20 ? bm.label.substring(0, 17) + '...' : bm.label;
                ctx.fillText(label, markerX + 12, markerY + 4);
                ctx.restore();
            });

            // Note: Object Badges are now handled by the HTML overlay layer in NoteContainer for better visibility and to ensure they appear above all other elements.


            // 5. DRAW CURSOR
            if (isFocused) {
                // PEN / HIGHLIGHTER CURSOR (Circle)
                if (activeTool === 'pen' || activeTool === 'highlighter') {
                    // Always show pen cursor when tool is active, regardless of blink, for better tracking
                    let cursorX = 0;
                    let cursorY = 0;
                    let cursorFound = false;

                    // Reuse existing logic to find cursor position (simplified)
                    // ... (Using same logic as text cursor for position, or mouse position if we had it?)
                    // actually, for Pen tool, we usually want the cursor to follow the MOUSE, not the text caret.
                    // BUT, 'drawCanvas' is called on requestAnimationFrame or specific events.
                    // It doesn't inherently know mouse position unless we track it in a ref.

                    // WAIT: The "Cursor" in this context usually refers to the TEXT CARET.
                    // The user wants the MOUSE CURSOR to be a circle.
                    // Text caret should probably be hidden or standard when pen is active but not typing.
                    // But if 'activeTool' is pen, we are not in text edit mode usually?
                    // Actually NoteEditor mixes them. 

                    // If we want a CUSTOM MOUSE CURSOR, we need to draw it at `lastMousePositionRef.current`?
                    // Let's check if we have mouse position.
                    // We don't seem to have a global `lastMousePosRef` readily available in this scope?
                    // Let's check `handleMouseMove`.
                    // `handleWindowMouseMove` (line 9757) tracks it? 
                    // No, it just handles strict dragging/resizing.

                    // ALTERNATIVE: Use CSS 'cursor: none' and a small div follower?
                    // OR: rely on the `handleMouseMove` forcing redraws? That's expensive.

                    // RECOMMENDATION: A separate transparent overlay or CSS cursor is best for "Mouse Cursor".
                    // BUT generic CSS cursors are limited.
                    // A "div" follower is standard for custom cursors (like brush size).

                    // Let's look for where the cursor is handled.
                    // The request says "Make the Pen tool's cursor visible as a circle".
                    // This typically means a UI element following the mouse.

                    // I'll add a new STATE or REF for mouse position and a clear overlay DIV for the cursor.
                    // Drawing it on the CANVAS (which requires full re-render on every move) is bad for performance.
                    // UNLESS `drawCanvas` is already in a loop? No, it's on events.

                    // So, I will NOT modify `drawCanvas` for the mouse cursor.
                    // I will ADD a cursor element in the JSX return.
                }

                // TEXT CARET (Standard Bar)
                // Only draw text caret if NOT drawing (or if in text mode)
                // If activeTool is null (Text Mode), draw caret.
                // cursorVisibleRef.current is a synchronous flag set immediately during typing
                // so the cursor is ALWAYS solid while the user is actively pressing keys,
                // even if the async cursorBlink state hasn't re-rendered to 'true' yet.
                if (!activeTool && (cursorVisibleRef.current || cursorBlink)) {
                    let cursorX = 0;
                    let cursorY = 0;
                    const thickness = 1 / effectiveZoom;
                    // FONT-SIZE AWARE cursor height: use the actual character's font size, not the global default.
                    // If the cursor is at the very end of the line/document, it has no style—inherit from the char before it.
                    const charStyleAtCursor = getCharStyle(cursorIndexRef.current) || (cursorIndexRef.current > 0 ? getCharStyle(cursorIndexRef.current - 1) : null);
                    const currentHeight = parseInt(charStyleAtCursor?.fontSize || activeFontSize, 10);
                    const cursorHeight = currentHeight; // 1:1 match with rendered character height


                    if (textLayoutRef.current && textLayoutRef.current.length > 0) {
                        // FONT-SIZE-AWARE cursor X: read from drawValuesRef (recorded per-char during rendering).
                        // drawValues has exact x + width for every char, accounting for mixed fonts.
                        // This is the only correct way when chars on the same line have different font sizes.
                        const dvs = drawValuesRef.current;
                        const ci = cursorIndexRef.current;

                        // Find line containing cursor
                        const line = textLayoutRef.current.find(l => ci >= l.startIndex && ci <= l.startIndex + l.text.length);
                        if (line) {
                            cursorY = line.y;

                            if (ci === line.startIndex) {
                                // Cursor is at start of line — X is the line's start X
                                cursorX = line.segments[0]?.x || 50;
                            } else {
                                // Find the drawValues entry for the character JUST BEFORE the cursor
                                const prevDv = dvs.find(d => d.index === ci - 1);
                                if (prevDv) {
                                    cursorX = prevDv.x + prevDv.width;
                                } else {
                                    // Fallback: measure per-character with correct styles
                                    const liveText = typedTextRef.current;
                                    let measuredX = line.segments[0]?.x || 50;
                                    for (let i = line.startIndex; i < Math.min(ci, liveText.length); i++) {
                                        const cs = getCharStyle(i);
                                        const sz = parseInt(cs?.fontSize || activeFontSize, 10);
                                        const fam = cs?.fontFamily || fontFamily;
                                        const wt = cs?.bold ? 'bold' : (isBold ? 'bold' : 'normal');
                                        const st = cs?.italic ? 'italic' : (isItalic ? 'italic' : 'normal');
                                        ctx.font = `${st} ${wt} ${sz}px '${fam}', sans-serif`;
                                        measuredX += ctx.measureText(liveText[i]).width;
                                    }
                                    cursorX = measuredX;
                                }
                            }
                        } else {
                            // Cursor is past the last char in layout (end of doc)
                            const lastLine = textLayoutRef.current[textLayoutRef.current.length - 1];
                            if (lastLine) {
                                cursorY = lastLine.y;
                                // Try drawValues for the very last char
                                const lastDv = dvs.find(d => d.index === ci - 1);
                                if (lastDv) {
                                    cursorX = lastDv.x + lastDv.width;
                                } else {
                                    cursorX = lastLine.segments[0]?.x || 50;
                                }
                            }
                        }
                    } else {
                        // Empty doc
                        cursorX = 50;
                        cursorY = 50 + activeLineHeight; // Approximate
                    }

                    // DRAW
                    if (cursorX !== undefined && cursorY !== undefined) {
                        ctx.save();
                        ctx.shadowBlur = 0; // Disable shadows
                        ctx.globalAlpha = 1.0;
                        ctx.fillStyle = '#ffffff'; // Bright white

                        // FORCE 1 PHYSICAL PIXEL: Align to exact physical pixel grid to avoid 2px anti-aliasing
                        const dpr = window.devicePixelRatio || 1;
                        const scale = dpr * effectiveZoom;
                        const physicalX = Math.round(cursorX * scale);
                        const sharpX = physicalX / scale;
                        const exactThickness = 1 / scale; // Exactly 1 physical pixel

                        // Use currentHeight for Y positioning
                        const sharpY = Math.round(cursorY - currentHeight * 0.85);

                        if (isItalic) {
                            // Slant the cursor if the text is italicized
                            ctx.translate(sharpX, sharpY + cursorHeight);
                            ctx.transform(1, 0, -0.25, 1, 0, 0); // Shear X by -0.25 (approx 14 degrees)
                            ctx.translate(-sharpX, -(sharpY + cursorHeight));
                        }

                        ctx.fillRect(sharpX, sharpY, exactThickness, cursorHeight);
                        ctx.restore();
                    }
                }
            }

            // RENDER IN-PROGRESS STROKE (while user is drawing)
            // This ensures the stroke is visible even when other redraws occur (cursor blink, scroll)
            const inProgressStroke = currentStrokeRef.current;
            if (inProgressStroke && inProgressStroke.length > 1 && isDrawingRef.current && (activeTool === 'pen' || activeTool === 'highlighter')) {
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(inProgressStroke[0].x, inProgressStroke[0].y);
                for (let i = 1; i < inProgressStroke.length; i++) {
                    ctx.lineTo(inProgressStroke[i].x, inProgressStroke[i].y);
                }
                ctx.strokeStyle = activeTool === 'highlighter' ? penColor + '50' : penColor;
                ctx.lineWidth = activeTool === 'highlighter' ? 20 : penSize;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.stroke();
                ctx.restore();
            }
        }
        // PERF FIX: Removed typedText and charStyles from deps. Both are now read via refs inside the function body.
        // This prevents redrawCanvas from being recreated on every keystroke, which in turn prevents
        // the useEffect([redrawCanvas]) from firing a full canvas repaint on every key press.
    }, [objects, bookmarks, activeTool, selectedObject, backgroundColor, fontColor, fontSize, fontFamily, lineHeight, isBold, isItalic, bgStyle, patternType, patternColor, patternBgColor, patternSecondaryColor, patternSpacingMM, patternSpacingVMM, patternAngle, patternStrokeWidth, patternDotRadius, patternBgType, patternGradientPreset, patternGradientStart, patternGradientEnd, patternGradientAngle, patternGradientTheme, gradientStart, gradientEnd, gradientAngle, gradientPreset, gradientTheme, bgOpacity, pageBackgrounds, shapePreview, roughBezier, bezierPoints, penColor, penSize, lineStyle, fillShape, fillColor, shapeStart, draggingPoint, isFocused, cursorBlink, lineRects, getPageDimensions, areaSelectPoints, areaSelectMenu, playingAudioId, audioDuration, calculateSelectionOverlap, fillOpacity, getCharStyle, getObjectBounds, highlightEnd, highlightStart, textSelectEnd, textSelectStart, zoomLevel, triangleAngles, minPages]);

    // React handles logical sizing via `style={{ width, height }}`.
    // `redrawCanvas` detects client dimensions and natively handles high-DPI physical resizing.

    // Re-draw when dependencies change
    useEffect(() => {
        redrawCanvasRef.current = redrawCanvas; // Keep ref synced
        // Use requestAnimationFrame to batch React state updates into a single render frame
        requestAnimationFrame(() => redrawCanvas());
    }, [redrawCanvas]);


    // Helper to find char index from coords - Uses stored character positions for accuracy
    // Enhanced to handle empty lines
    const getCharIndexFromCoords = (x, y) => {
        const drawValues = drawValuesRef.current;
        const layout = textLayoutRef.current;
        const activeFontSize = fontSize || 18;
        const activeLineHeight = (lineHeight < 5) ? lineHeight * activeFontSize : lineHeight;

        // Step 1: Binary-search layout (sorted by Y) for the closest visual line
        let targetLine = null;

        if (layout.length === 0) return typedText.length;

        // If click is far above first line, return 0
        if (y < layout[0].y - activeLineHeight) return 0;

        // If click is below last visual line, use lineBoundaries to find appropriate line
        if (y > layout[layout.length - 1].y + activeLineHeight) {
            const lastLayoutY = layout[layout.length - 1].y;
            const extraLines = Math.floor((y - lastLayoutY) / activeLineHeight);
            const targetLogicalLine = Math.min(lineBoundaries.length - 1, layout.length - 1 + extraLines);
            return lineBoundaries[targetLogicalLine];
        }

        // Binary search for the layout line whose Y is closest to the click
        {
            let lo = 0, hi = layout.length - 1, bestDist = Infinity;
            while (lo <= hi) {
                const mid = (lo + hi) >>> 1;
                const dist = Math.abs(layout[mid].y - y);
                if (dist < bestDist) { bestDist = dist; targetLine = layout[mid]; }
                if (layout[mid].y < y) lo = mid + 1;
                else if (layout[mid].y > y) hi = mid - 1;
                else break; // exact match
            }
        }

        if (!targetLine) return typedText.length;

        // Empty line — return line start
        if (targetLine.text.length === 0) return targetLine.startIndex;

        // Step 2: Look up chars for this Y from the pre-built Map (O(1) instead of O(N) filter)
        const charsByY = drawValuesByYRef.current;
        let lineChars = charsByY ? charsByY.get(targetLine.y) : null;

        if (!lineChars || lineChars.length === 0) {
            // Fallback: O(N) filter (map not ready yet)
            lineChars = drawValues.filter(dv => dv.y === targetLine.y);
            if (lineChars.length === 0) return targetLine.startIndex;
            lineChars.sort((a, b) => a.x - b.x);
        }

        // If click is before first character on line
        if (x < lineChars[0].x) return lineChars[0].index;

        // Find the character that contains the click (linear within this one line — typically short)
        for (let i = 0; i < lineChars.length; i++) {
            const dv = lineChars[i];
            const charRight = dv.x + dv.width;
            const charMid = dv.x + dv.width / 2;
            if (x <= charRight) {
                return x < charMid ? dv.index : dv.index + 1;
            }
        }

        // Click is after all characters on this line
        const lastChar = lineChars[lineChars.length - 1];
        return lastChar.index + 1;
    };


    // Audio Playback Helper
    const currentAudioRef = useRef(null);



    const toggleAudioPlayback = useCallback(async (obj) => {
        if (playingAudioId === obj.id) {
            // Stop playing
            cleanupAudioProgress();
            currentAudioRef.current?.pause();
            currentAudioRef.current = null;
            setPlayingAudioId(null);
            loadingAudioIdRef.current = null; // Cancel any pending loads
        } else {
            // Stop any previous audio and cleanup
            cleanupAudioProgress();
            if (currentAudioRef.current) {
                currentAudioRef.current.pause();
                currentAudioRef.current = null;
            }
            loadingAudioIdRef.current = null;

            // Use file protocol for local files
            let src = obj.src;
            if (!src.startsWith('file://')) {
                src = `file:///${src.replace(/\\/g, '/')}`;
            } else {
                src = src.replace(/\\/g, '/');
            }

            setPlayingAudioId(obj.id);
            loadingAudioIdRef.current = obj.id; // Mark this audio as loading
            setAudioProgress(0);

            try {
                // Fetch the audio file as ArrayBuffer
                const response = await fetch(src);
                const arrayBuffer = await response.arrayBuffer();

                // Use AudioContext to decode and get precise duration
                // Use preloaded context for faster first playback
                let audioContext = preloadedAudioContextRef.current;
                if (!audioContext || audioContext.state === 'closed') {
                    audioContext = new (window.AudioContext || window.webkitAudioContext)();
                }
                const audioBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0));
                const actualDuration = audioBuffer.duration;
                // Don't close preloaded context - keep it for future use

                // Update object duration if different (handles nested audio in groups)
                if (obj.duration !== actualDuration) {
                    const updateAudioRecursive = (object) => {
                        if (object.id === obj.id) {
                            return { ...object, duration: actualDuration };
                        }
                        if (object.type === 'group' && object.children) {
                            return { ...object, children: object.children.map(updateAudioRecursive) };
                        }
                        return object;
                    };
                    setObjects(prev => prev.map(updateAudioRecursive));
                }
                setAudioDuration(actualDuration);

                // RACE CONDITION CHECK: If user cancelled/switched while loading, abort
                if (loadingAudioIdRef.current !== obj.id) return;

                // Now create Audio element for playback
                const audio = new Audio(src);
                audio.volume = 0.7; // Hardcoded volume: 70%
                currentAudioRef.current = audio;

                audio.onended = () => {
                    cleanupAudioProgress();
                    setPlayingAudioId(null);
                    currentAudioRef.current = null;
                    redrawCanvas();
                };

                audio.onerror = (e) => {
                    console.error("Audio playback error", e);
                    cleanupAudioProgress();
                    setPlayingAudioId(null);
                };

                // Start playback
                await audio.play();

                // Start progress with RAF-based updates (smoother, less CPU)
                // Use a ref to track last update time and avoid unnecessary state changes
                const progressRAF = () => {
                    if (!currentAudioRef.current) return;


                    const progress = currentAudioRef.current.currentTime / actualDuration;
                    const clampedProgress = isNaN(progress) ? 0 : Math.min(1, progress); // Range 0-1

                    // DIRECT UPDATE: Update ref and redraw canvas
                    // Bypassing React state entirely for smooth 60fps animation
                    if (Math.abs(clampedProgress - audioProgressRef.current) > 0.001) { // Only redraw if changed
                        audioProgressRef.current = clampedProgress;
                        if (redrawCanvasRef.current) redrawCanvasRef.current();
                    }

                    // Continue loop if still playing
                    if (currentAudioRef.current && !currentAudioRef.current.paused) {
                        audioProgressIntervalRef.current = requestAnimationFrame(progressRAF);
                    }
                };
                audioProgressIntervalRef.current = requestAnimationFrame(progressRAF);

            } catch (e) {
                console.error("Audio playback failed:", e);
                cleanupAudioProgress();
                setPlayingAudioId(null);
            }
        }
    }, [playingAudioId, cleanupAudioProgress, redrawCanvas, setObjects]);

    // Seek audio to specific position
    const seekAudio = useCallback((progress, skipStateUpdate = false) => {
        if (currentAudioRef.current && !isNaN(currentAudioRef.current.duration)) {
            currentAudioRef.current.currentTime = progress * currentAudioRef.current.duration;

            // For dragging, we skip state updates to prevent re-render lag
            if (!skipStateUpdate) {
                setAudioProgress(progress);
            }

            audioProgressRef.current = progress; // Sync ref for immediate draw
            if (redrawCanvasRef.current) redrawCanvasRef.current(); // Force redraw immediately
        }
    }, []);



    // Handle Mouse Events
    const handleMouseDown = (e) => {
        // RESET DRAG OFFSET IMMEDIATELY to prevent stale state from displacing newly selected objects
        setDragOffset({ x: 0, y: 0 });
        dragOffsetRef.current = { x: 0, y: 0 };

        if (menuJustClosedRef.current) return;

        // Dismiss Area Select Menu if open (mimics backdrop click)
        if (areaSelectMenu) {
            setAreaSelectMenu(null);
            // Don't reset activeTool here, let user continue selection!
            // setActiveTool(null); 
            // Verify if we should return or allow new selection start immediately? 
            // Letting it continue allows fluid "click elsewhere to start new selection"
        }

        // BOOKMARK PLACEMENT MODE
        if (addingBookmark) {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            const clickX = (e.clientX - rect.left) / zoomLevel;
            const clickY = (e.clientY - rect.top) / zoomLevel;
            const { height } = getPageDimensions();
            const PAGE_HEIGHT_LOCAL = height / zoomLevel;
            const pageIndex = Math.floor(clickY / (PAGE_HEIGHT_LOCAL + PAGE_GAP));

            // Dynamic Default Naming Logic
            let finalLabel = bookmarkLabel;
            if (!finalLabel) {
                const pattern = /^BookMark (\d+)$/i;
                let maxNum = 0;
                bookmarks.forEach(b => {
                    const match = b.label.match(pattern);
                    if (match) {
                        const num = parseInt(match[1], 10);
                        if (num > maxNum) maxNum = num;
                    }
                });
                finalLabel = `BookMark ${maxNum + 1}`;
            }

            setBookmarks(prev => [...prev, {
                id: Date.now(),
                page: pageIndex,
                x: clickX,
                y: clickY,
                label: finalLabel
            }]);
            setAddingBookmark(false);
            setBookmarkLabel('');
            redrawCanvas();
            return;
        }

        // Manual coordinate calculation to ensure ZOOM COMPATIBILITY
        // getCanvasCoords might be missing or incorrect regarding zoom
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left) / zoomLevel;
        const y = (e.clientY - rect.top) / zoomLevel;

        // SELECTION Mode (Default) or Highlighter on Text
        const highlightOnText = activeTool === 'highlighter' && getCharIndexFromCoords(x, y) !== -1;

        if (!activeTool || highlightOnText) {

            // Special handling for Highlighter over text
            if (activeTool === 'highlighter' && highlightOnText) {
                const idx = getCharIndexFromCoords(x, y);
                isDraggingTextRef.current = true;
                setTextSelectStart(idx);
                setTextSelectEnd(idx);
                setCursorIndex(idx);
                // setHighlightStart(idx); // REMOVED: Fixes cursor turning to crosshair during text selection
                // Don't return - we might want to allow drag to continue? 
                // Wait, if we return here, we skip 'activeTool' logic below which draws strokes.
                // YES, we must return to prevent drawing stroke.
                return;
            }

            // Check if clicking delete button of selected object
            if (selectedObject) {
                // Always look up the latest state of the object to ensure bounds are correct
                // (selectedObject state might be slightly stale compared to objects array during fast updates)
                const currentObj = objects.find(o => o.id === selectedObject.id) || selectedObject;
                const bounds = getObjectBounds(currentObj);

                // Check Rename button for audio objects
                if (currentObj.type === 'audio') {
                    // Rename button position (formerly relative to delete button)
                    const renameX = bounds.x + bounds.width - 15;
                    const renameY = bounds.y - 15;
                    const renameDist = Math.sqrt(Math.pow(x - renameX, 2) + Math.pow(y - renameY, 2));
                    if (renameDist <= 15) {
                        setRenameInput(currentObj.displayName || currentObj.fileName || '');
                        setRenamingAudioId(currentObj.id);
                        return;
                    }
                }



                // Check Resize & Rotate Handles - exclude audio (no resize for audio balloons)
                if (['rect', 'circle', 'image', 'textbox', 'stroke', 'bezier', 'line', 'group', 'shape', 'triangle', 'audio'].includes(currentObj.type)) {
                    // Use UNROTATED local bounds for handles and pivot calculation
                    // This ensures handles are at the object's actual corners, not the AABB corners
                    const unrotatedBounds = getObjectBounds({ ...currentObj, rotation: 0 });

                    const cx = unrotatedBounds.x + unrotatedBounds.width / 2;
                    const cy = unrotatedBounds.y + unrotatedBounds.height / 2;

                    // ROTATION HANDLE Detection
                    const handleDist = 25;
                    const handleY = unrotatedBounds.y - handleDist;
                    const handleSize = 10; // Hit area for handle

                    // Transform mouse to local unrotated space for handle check
                    let hitX = x;
                    let hitY = y;
                    if (currentObj.rotation) {
                        const rad = -currentObj.rotation * Math.PI / 180;
                        const cos = Math.cos(rad);
                        const sin = Math.sin(rad);
                        const dx = x - cx;
                        const dy = y - cy;
                        hitX = cx + (dx * cos - dy * sin);
                        hitY = cy + (dx * sin + dy * cos);
                    }

                    // Check Rotation Handle Circle
                    if (Math.hypot(hitX - cx, hitY - handleY) <= handleSize) {
                        setDragMode('rotate');
                        setDragStart({ x, y, initialObj: JSON.parse(JSON.stringify(currentObj)) });
                        return;
                    }

                    // Resize handles - exclude audio
                    if (currentObj.type !== 'audio') {
                        const resizeHandleSize = 10;
                        const handles = [
                            { id: 'nw', x: unrotatedBounds.x, y: unrotatedBounds.y },
                            { id: 'ne', x: unrotatedBounds.x + unrotatedBounds.width, y: unrotatedBounds.y },
                            { id: 'sw', x: unrotatedBounds.x, y: unrotatedBounds.y + unrotatedBounds.height },
                            { id: 'se', x: unrotatedBounds.x + unrotatedBounds.width, y: unrotatedBounds.y + unrotatedBounds.height },
                        ];

                        for (const handle of handles) {
                            // Check against transformed "local" mouse coordinates
                            if (Math.abs(hitX - handle.x) <= resizeHandleSize && Math.abs(hitY - handle.y) <= resizeHandleSize) {
                                // pushUndo removed - handled by handleMouseUp record
                                setDragMode(`resize-${handle.id}`);
                                setDragStart({ x, y, initialObj: JSON.parse(JSON.stringify(currentObj)) });
                                return;
                            }
                        }
                    }

                    // DRAG selected object from ANYWHERE in its bounding box
                    // As per user request: "if object is selected, user should be able to click and drag from any part of the selection rectangle"
                    // We do this check AFTER handles so we don't block resizing
                    // Use un-rotated local hit testing to ensure selection is only maintained when clicking ON the object's original rect
                    if (hitX >= unrotatedBounds.x && hitX <= unrotatedBounds.x + unrotatedBounds.width &&
                        hitY >= unrotatedBounds.y && hitY <= unrotatedBounds.y + unrotatedBounds.height) {
                        // Start dragging the ALREADY selected object
                        setDragMode('move');
                        setDragStart({ x, y });
                        dragStartRef.current = { x, y };
                        isDraggingObjectRef.current = true;
                        return;
                    }
                }
            }


            // Hit test for objects
            // Helper: Distance from point to line segment
            const distToSegment = (p, v, w) => {
                const l2 = (w.x - v.x) ** 2 + (w.y - v.y) ** 2;
                if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
                let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
                t = Math.max(0, Math.min(1, t));
                return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
            };

            const isPointInTriangle = (p, p0, p1, p2) => {
                const A = 0.5 * (-p1.y * p2.x + p0.y * (-p1.x + p2.x) + p0.x * (p1.y - p2.y) + p1.x * p2.y);
                const sign = A < 0 ? -1 : 1;
                const s = (p0.y * p2.x - p0.x * p2.y + (p2.y - p0.y) * p.x + (p0.x - p2.x) * p.y) * sign;
                const t = (p0.x * p1.y - p0.y * p1.x + (p0.y - p1.y) * p.x + (p1.x - p0.x) * p.y) * sign;
                return s > 0 && t > 0 && (s + t) < 2 * A * sign;
            };

            const isPointInPolygon = (px, py, polygon) => {
                let inside = false;
                for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
                    const xi = polygon[i].x, yi = polygon[i].y;
                    const xj = polygon[j].x, yj = polygon[j].y;
                    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
                        inside = !inside;
                    }
                }
                return inside;
            };

            let found = null;
            for (let i = objects.length - 1; i >= 0; i--) {
                const obj = objects[i];

                // Use UNROTATED bounds for hit detection (same fix as handles)
                // This ensures we're testing against the actual object shape, not the inflated AABB
                const localBounds = getObjectBounds({ ...obj, rotation: 0 });
                const bounds = localBounds; // Use local bounds for all subsequent checks

                // ROTATION REFLECTION: Transform mouse to local unrotated space
                let hitX = x;
                let hitY = y;
                if (obj.rotation) {
                    // Center is the actual center of the unrotated object
                    const cx = localBounds.x + localBounds.width / 2;
                    const cy = localBounds.y + localBounds.height / 2;
                    const rad = -obj.rotation * Math.PI / 180;
                    const cos = Math.cos(rad);
                    const sin = Math.sin(rad);
                    const dx = x - cx;
                    const dy = y - cy;
                    hitX = cx + (dx * cos - dy * sin);
                    hitY = cy + (dx * sin + dy * cos);
                }

                // 1. Fast Bounding Box Check (against UNROTATED bounds)
                if (hitX >= bounds.x && hitX <= bounds.x + bounds.width && hitY >= bounds.y && hitY <= bounds.y + bounds.height) {

                    // 2. Precise Contour Check
                    let isPreciseHit = true;

                    if (obj.type === 'circle') {
                        // Ellipse check
                        const rx = bounds.width / 2;
                        const ry = bounds.height / 2;
                        const cx = bounds.x + rx;
                        const cy = bounds.y + ry;
                        // Use 5% tolerance for ease of selection
                        isPreciseHit = ((hitX - cx) ** 2) / (rx ** 2) + ((hitY - cy) ** 2) / (ry ** 2) <= 1.05;
                    }
                    else if (obj.type === 'triangle') {
                        const A = obj.start;
                        const B = obj.end;
                        const dx = B.x - A.x;
                        const dy = B.y - A.y;
                        const cLen = Math.sqrt(dx * dx + dy * dy);
                        const baseAngle = Math.atan2(dy, dx);
                        const radA = (obj.angles?.a || 60) * Math.PI / 180;
                        const radB = (obj.angles?.b || 60) * Math.PI / 180;
                        const radC = Math.PI - radA - radB;
                        let C = { x: A.x + cLen / 2, y: A.y - cLen }; // Fallback
                        if (radC > 0.01) {
                            const bLen = cLen * Math.sin(radB) / Math.sin(radC);
                            const angleC = baseAngle - radA;
                            C = {
                                x: A.x + bLen * Math.cos(angleC),
                                y: A.y + bLen * Math.sin(angleC)
                            };
                        }
                        isPreciseHit = isPointInTriangle({ x: hitX, y: hitY }, A, B, C);
                    }
                    else if (obj.type === 'shape' && obj.points) {
                        isPreciseHit = isPointInPolygon(hitX, hitY, obj.points);
                    }
                    else if (['stroke', 'bezier', 'line'].includes(obj.type)) {
                        const threshold = Math.max(10, (obj.size || penSize) / 2 + 5); // 10px min touch area
                        isPreciseHit = false;

                        if (obj.points && obj.points.length > 1) {
                            for (let k = 0; k < obj.points.length - 1; k++) {
                                if (distToSegment({ x: hitX, y: hitY }, obj.points[k], obj.points[k + 1]) <= threshold) {
                                    isPreciseHit = true;
                                    break;
                                }
                            }
                        } else if (obj.start && obj.end) {
                            if (distToSegment({ x: hitX, y: hitY }, obj.start, obj.end) <= threshold) isPreciseHit = true;
                        }
                    }

                    if (!isPreciseHit) continue;

                    // ... Existing Audio & Selection Handling ...
                    // Specific check for Audio Play Button and Slider
                    // Check direct audio objects AND audio inside groups
                    // Recursive Hit Test helper for Audio
                    // Returns { audio: AudioObject, localPoint: {x, y} }
                    const findTargetAudio = (targetObj, pointX, pointY) => {
                        const bounds = getObjectBounds(targetObj);
                        const cx = bounds.x + bounds.width / 2;
                        const cy = bounds.y + bounds.height / 2;

                        // Un-rotate point around this object's center
                        let localX = pointX;
                        let localY = pointY;
                        if (targetObj.rotation) {
                            const rad = -targetObj.rotation * Math.PI / 180;
                            const cos = Math.cos(rad);
                            const sin = Math.sin(rad);
                            const dx = pointX - cx;
                            const dy = pointY - cy;
                            localX = cx + (dx * cos - dy * sin);
                            localY = cy + (dx * sin + dy * cos);
                        }

                        // Recursion for Groups
                        if (targetObj.type === 'group' && targetObj.children) {
                            for (let k = targetObj.children.length - 1; k >= 0; k--) {
                                const res = findTargetAudio(targetObj.children[k], localX, localY);
                                if (res) return res;
                            }
                        }
                        // Direct Check for Audio
                        else if (targetObj.type === 'audio') {
                            const w = Number(targetObj.width) || 220;
                            const h = Number(targetObj.height) || 50;
                            // Check AABB in local un-rotated space
                            if (localX >= targetObj.x && localX <= targetObj.x + w &&
                                localY >= targetObj.y && localY <= targetObj.y + h) {
                                return { audio: targetObj, localPoint: { x: localX, y: localY } };
                            }
                        }
                        return null;
                    };

                    // Execute Recursive Search
                    const audioHit = findTargetAudio(obj, x, y);

                    if (audioHit) {
                        const { audio: audioObj, localPoint } = audioHit;
                        const { x: localX, y: localY } = localPoint;

                        const padding = 8;
                        const iconSize = 32;

                        // (Manual rotation logic removed - handled by findTargetAudio)


                        // Now use localX, localY as if the object was unrotated (0 degrees)
                        // In unrotated space, drawings are at (audioObj.x, audioObj.y)

                        const drawX = audioObj.x;
                        const drawY = audioObj.y;
                        const currentWidth = Number(audioObj.width) || 220;
                        const currentHeight = Number(audioObj.height) || 50;

                        const iconLocalX = drawX + padding + iconSize / 2;
                        const iconLocalY = drawY + currentHeight / 2;

                        const dist = Math.hypot(localX - iconLocalX, localY - iconLocalY);

                        // Check play button first
                        if (dist <= iconSize / 2 + 6) { // Touch margin
                            toggleAudioPlayback(audioObj);
                            return; // Consume click
                        }

                        // Check slider area (only when playing)
                        if (String(playingAudioId) === String(audioObj.id)) {
                            const sliderLocalY = iconLocalY + 8;
                            const nameStartLocalX = drawX + padding + iconSize + 12;
                            const sliderEndLocalX = drawX + currentWidth - padding - 10;
                            const sliderWidth = sliderEndLocalX - nameStartLocalX;

                            if (sliderWidth > 30 && localY >= sliderLocalY - 10 && localY <= sliderLocalY + 10 &&
                                localX >= nameStartLocalX && localX <= sliderEndLocalX) {
                                setIsDraggingSlider(true);
                                const progress = (localX - nameStartLocalX) / sliderWidth;
                                seekAudio(Math.max(0, Math.min(1, progress)));
                                return;
                            }
                        }
                    }

                    found = obj;
                    break;
                }
            }

            if (found) {
                setSelectedObject(found);
                // Setup drag
                setDragMode('move');
                setDragStart({ x, y });
                dragStartRef.current = { x, y }; // Initialize ref for synchronous tracking
                isDraggingObjectRef.current = true; // Mark drag start
            } else {
                setSelectedObject(null);

                // CLICK-TO-EDIT Logic - ALWAYS activate text mode if no object selected

                let targetIdx = -1;
                let newTextVal = typedText;

                const activeFontSize = fontSize || 18;
                const activeLineHeight = (lineHeight < 5) ? lineHeight * activeFontSize : lineHeight;

                // Determine last line Y
                let lastY = 50 + activeLineHeight;
                if (textLayoutRef.current && textLayoutRef.current.length > 0) {
                    lastY = textLayoutRef.current[textLayoutRef.current.length - 1].y;
                }

                // If click is below the last line, add newlines to reach that position
                if (y > lastY + activeLineHeight * 0.5) {
                    const diff = y - lastY;
                    const linesToAdd = Math.floor(diff / activeLineHeight);

                    if (linesToAdd > 0) {
                        const newlines = '\n'.repeat(linesToAdd);
                        newTextVal = typedText + newlines;
                        targetIdx = newTextVal.length;

                        setTypedText(newTextVal);
                        setNoteContent(prev => prev ? { ...prev, content: newTextVal } : null);
                    }
                }

                // Standard character lookup - handles all cases including multi-segment lines
                if (targetIdx === -1) {
                    const idx = getCharIndexFromCoords(x, y);
                    targetIdx = idx !== -1 ? idx : newTextVal.length;
                }

                setCursorIndex(targetIdx);
                // Start text drag-selection
                setTextFormatMenu(null); // Hide menu when starting new selection
                setTextSelectStart(targetIdx);
                setTextSelectEnd(targetIdx);
                isDraggingTextRef.current = true;

                // Sync textarea
                if (textAreaRef.current) {
                    textAreaRef.current.value = newTextVal;
                    // Force focus first, then set selection INSIDE the timeout.
                    // Setting selectionStart before focus() causes browsers to reset it to 0 after focus.
                    setTimeout(() => {
                        if (textAreaRef.current) {
                            textAreaRef.current.focus();
                            textAreaRef.current.selectionStart = targetIdx;
                            textAreaRef.current.selectionEnd = targetIdx;
                            // Also sync the live ref so canvas cursor draws at the right position immediately
                            cursorIndexRef.current = targetIdx;
                        }
                    }, 0);
                }
                setIsFocused(true);
                setCursorBlink(true);
            }
            return;
        }

        // TOOL Modes
        isDrawingRef.current = true;
        // FIX: Clamp shapeStart x to page bounds [0, LOGICAL_W] to match finalization clamping
        const { width: _ssW } = getPageDimensions();
        const _ssLogicalW = _ssW / zoomLevel; // Always 1364 (baseWidth)
        setShapeStart({ x: Math.max(0, Math.min(_ssLogicalW, x)), y });

        if (activeTool === 'pen') {
            currentStrokeRef.current = [{ x, y }];
            lastPointRef.current = { x, y };
        } else if (activeTool === 'highlighter') {
            const idx = getCharIndexFromCoords(x, y);
            if (idx !== -1) {
                // Start text highlight
                setHighlightStart(idx);
                setHighlightEnd(idx);
            } else {
                // Freehand highlight
                currentStrokeRef.current = [{ x, y }];
                lastPointRef.current = { x, y };
            }
        } else if (activeTool === 'eraser') {
            erasedObjectsRef.current = []; // Reset erased tracking
            eraseAtPoint(x, y);
        } else if (activeTool === 'bezier') {
            // Check if clicking on existing control point to drag it
            if (bezierPoints.length > 0) {
                let clickedOnPoint = false;
                for (let i = 0; i < bezierPoints.length; i++) {
                    const p = bezierPoints[i];
                    if (Math.hypot(x - p.x, y - p.y) < 10) {
                        setDraggingPoint(i);
                        clickedOnPoint = true;
                        return;
                    }
                }
                // Click away from all control points - finalize the curve
                if (!clickedOnPoint && bezierPoints.length >= 2) {
                    finishBezier();
                    return;
                }
            }
            // Start or continue bezier - track rough path
            if (bezierPoints.length === 0) {
                // First click - start tracking
                setRoughBezier([{ x, y }]);
            }

        } else if (activeTool === 'image') {
            handleImageUpload(x, y);
        } else if (activeTool === 'areaSelect' || activeTool === 'recSelect') {
            // Start Area Selection or Rect Selection
            setAreaSelectPoints([{ x, y }]);
            setDragMode('selecting');
        }
    };

    // Recursive helper to find audio by ID and get local coordinates
    // Crucial for dragging sliders inside rotated groups
    // Returns { obj, localX, localY } or null
    const findAudioWithTransform = (list, targetId, px, py) => {
        for (const obj of list) {
            const bounds = getObjectBounds(obj);
            const cx = bounds.x + bounds.width / 2;
            const cy = bounds.y + bounds.height / 2;

            let localX = px;
            let localY = py;

            if (obj.rotation) {
                const rad = -obj.rotation * Math.PI / 180;
                const cos = Math.cos(rad);
                const sin = Math.sin(rad);
                const dx = px - cx;
                const dy = py - cy;
                localX = cx + (dx * cos - dy * sin);
                localY = cy + (dx * sin + dy * cos);
            }

            if (String(obj.id) === String(targetId)) return { obj, localX, localY };

            if (obj.type === 'group' && obj.children) {
                const res = findAudioWithTransform(obj.children, targetId, localX, localY);
                if (res) return res;
            }
        }
        return null;
    };

    const handleMouseMove = (e) => {
        // PERFORMANCE: Handle Vertical Scrollbar Visibility via Direct DOM Manipulation
        // "appear only when the user hovers the pointer over the right of the window"
        if (containerRef.current) {
            const containerRect = containerRef.current.getBoundingClientRect();
            // Check if mouse is within right 25px of the container
            const isRightEdge = (e.clientX >= containerRect.right - 25);

            if (isRightEdge) {
                containerRef.current.classList.add('show-v-scroll');
            } else {
                containerRef.current.classList.remove('show-v-scroll');
            }
        }

        // Manual coordinate calculation to ensure ZOOM COMPATIBILITY
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left) / zoomLevel;
        const y = (e.clientY - rect.top) / zoomLevel;

        // Text drag-selection - extend selection while dragging (RAF-throttled for smoothness)
        if (isDraggingTextRef.current && textSelectStart !== null) {
            // Store latest pointer coords for the RAF loop to use
            dragSelectPointerRef.current = { clientX: e.clientX, clientY: e.clientY };

            // EDGE AUTO-SCROLL: auto-scroll when pointer is near top or bottom of container
            const container = containerRef.current;
            if (container) {
                const containerRect = container.getBoundingClientRect();
                const scrollZone = 60; // px from edge that triggers scrolling
                const distFromTop = e.clientY - containerRect.top;
                const distFromBottom = containerRect.bottom - e.clientY;

                // Cancel any previous edge-scroll loop
                if (edgeScrollRafRef.current) {
                    cancelAnimationFrame(edgeScrollRafRef.current);
                    edgeScrollRafRef.current = null;
                }

                if (distFromTop < scrollZone || distFromBottom < scrollZone) {
                    const doEdgeScroll = () => {
                        if (!isDraggingTextRef.current || !containerRef.current) return;
                        const c = containerRef.current;
                        const cr = c.getBoundingClientRect();
                        const ptr = dragSelectPointerRef.current;
                        const fromTop = ptr.clientY - cr.top;
                        const fromBottom = cr.bottom - ptr.clientY;
                        let speed = 0;
                        if (fromTop < scrollZone) {
                            speed = -Math.round((1 - fromTop / scrollZone) * 14);
                        } else if (fromBottom < scrollZone) {
                            speed = Math.round((1 - fromBottom / scrollZone) * 14);
                        }
                        if (speed !== 0) {
                            c.scrollTop += speed;
                            // Update selection at new scroll position
                            const canvas = canvasRef.current;
                            if (canvas) {
                                const rect = canvas.getBoundingClientRect();
                                const px = (ptr.clientX - rect.left) / zoomLevel;
                                const py = (ptr.clientY - rect.top) / zoomLevel;
                                const idx = getCharIndexFromCoords(px, py);
                                if (idx !== -1) {
                                    setTextSelectEnd(idx);
                                    if (textAreaRef.current) {
                                        const s = Math.min(textSelectStart, idx);
                                        const en = Math.max(textSelectStart, idx);
                                        textAreaRef.current.selectionStart = s;
                                        textAreaRef.current.selectionEnd = en;
                                    }
                                }
                            }
                        }
                        edgeScrollRafRef.current = requestAnimationFrame(doEdgeScroll);
                    };
                    edgeScrollRafRef.current = requestAnimationFrame(doEdgeScroll);
                }
            }

            // RAF-throttle normal selection updates so we process at most once per display frame
            if (!dragSelectRafRef.current) {
                dragSelectRafRef.current = requestAnimationFrame(() => {
                    dragSelectRafRef.current = null;
                    if (!isDraggingTextRef.current) return;
                    const canvas = canvasRef.current;
                    if (!canvas) return;
                    const { clientX, clientY } = dragSelectPointerRef.current;
                    const rect = canvas.getBoundingClientRect();
                    const px = (clientX - rect.left) / zoomLevel;
                    const py = (clientY - rect.top) / zoomLevel;
                    const idx = getCharIndexFromCoords(px, py);
                    if (idx !== -1 && idx !== textSelectEnd) {
                        setTextSelectEnd(idx);
                        // NOTE: Intentionally NOT calling setCursorIndex here.
                        // The cursor (caret) was placed at mousedown and should stay fixed.
                        if (textAreaRef.current) {
                            const s = Math.min(textSelectStart, idx);
                            const en = Math.max(textSelectStart, idx);
                            textAreaRef.current.selectionStart = s;
                            textAreaRef.current.selectionEnd = en;
                        }
                    }
                });
            }
        }

        // Audio Slider Drag - Handle first for performance
        if (isDraggingSlider && playingAudioId) {
            // Use recursive helper to find the playing audio AND get correct local coordinates
            const result = findAudioWithTransform(objects, playingAudioId, x, y);

            if (result) {
                const { obj: audioObj, localX } = result;

                const padding = 8;
                const iconSize = 32;

                const drawX = audioObj.x;
                // const drawY = audioObj.y;
                const currentWidth = Number(audioObj.width) || 220;

                const nameStartX = drawX + padding + iconSize + 12;
                const sliderEndX = drawX + currentWidth - padding - 10;
                const sliderWidth = sliderEndX - nameStartX;

                const progress = (localX - nameStartX) / sliderWidth;

                seekAudio(Math.max(0, Math.min(1, progress)), true); // True = skip state update (Lag fix)
            }
            return;
        }

        // Highlighter Selection Drag
        if (activeTool === 'highlighter' && highlightStart !== null) {
            const idx = getCharIndexFromCoords(x, y);
            if (idx !== -1) {
                setHighlightEnd(idx);
            }
            // Manual cursor update for Highlighter
            if (canvasRef.current) canvasRef.current.style.cursor = 'crosshair';
            return;
        }

        // Manual cursor update for Highlighter (Hover/Draw)
        if (activeTool === 'highlighter' && canvasRef.current) {
            // If dragging text, keep cursor as 'text' even if mouse goes out of bounds
            if (isDraggingTextRef.current) {
                canvasRef.current.style.cursor = 'text';
            } else {
                const idx = getCharIndexFromCoords(x, y);
                canvasRef.current.style.cursor = idx !== -1 ? 'text' : 'crosshair';
            }
        }

        if (activeTool && isDrawingRef.current) {
            // Guard: If highlighter is selecting text, DO NOT draw
            if (activeTool === 'highlighter' && isDraggingTextRef.current) return;

            if (activeTool === 'pen' || activeTool === 'highlighter') {
                currentStrokeRef.current.push({ x, y });
                const canvas = canvasRef.current;
                const ctx = canvas.getContext('2d');
                ctx.beginPath();
                ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
                ctx.lineTo(x, y);
                ctx.strokeStyle = activeTool === 'highlighter' ? penColor + '50' : penColor;
                ctx.lineWidth = activeTool === 'highlighter' ? 20 : penSize;
                ctx.lineCap = 'round';
                ctx.stroke();
                lastPointRef.current = { x, y };
            } else if (activeTool === 'eraser') {
                eraseAtPoint(x, y);
            } else if (activeTool === 'line' || activeTool === 'rect' || activeTool === 'circle' || activeTool === 'triangle') {
                // Clamp end x to page bounds so preview matches finalized shape
                const { width: _pvW } = getPageDimensions();
                const _pvLogicalW = _pvW / zoomLevel;
                const clampedX = Math.max(0, Math.min(_pvLogicalW, x));
                setShapePreview({
                    type: activeTool,
                    start: shapeStart,
                    end: { x: clampedX, y }
                });
            } else if (activeTool === 'bezier') {
                // Track rough bezier path during drag
                if (roughBezier.length > 0 && draggingPoint === null) {
                    setRoughBezier(prev => [...prev, { x, y }]);
                } else if (draggingPoint !== null) {
                    // Dragging a control point
                    setBezierPoints(prev => {
                        const n = [...prev];
                        n[draggingPoint] = { x, y };
                        return n;
                    });
                }
            } else if (activeTool === 'areaSelect') {
                // Accumulate points for freeform circle outline
                setAreaSelectPoints(prev => [...prev, { x, y }]);
            } else if (activeTool === 'recSelect') {
                // For rectangular selection, generate 4 points so it acts as a polygon
                // This enables the overlap detection logic (which checks length > 2)
                const p1 = shapeStart;
                const p3 = { x, y };
                const p2 = { x: p3.x, y: p1.y };
                const p4 = { x: p1.x, y: p3.y };
                setAreaSelectPoints([p1, p2, p3, p4]);
            }
        } else if (!activeTool && dragMode && selectedObject) {
            if (dragMode === 'move') {
                // VISUAL DRAG OPTIMIZATION
                // Instead of updating React state, we update a visual offset ref
                const refStart = dragStartRef.current || dragStart;
                const dx = x - refStart.x;
                const dy = y - refStart.y;

                // Sync the ref
                dragOffsetRef.current = { x: dx, y: dy };

                // Update state immediately for live text wrapping (no throttle - RAF batcher handles timing)
                setDragOffset({ x: dx, y: dy });

                // PERFORMANCE: Schedule canvas redraw via RAF batcher (batches multiple requests per frame)
                if (!redrawBatcherRef.current) {
                    redrawBatcherRef.current = createRAFBatcher(() => {
                        if (redrawCanvasRef.current) redrawCanvasRef.current();
                    });
                }
                redrawBatcherRef.current.schedule();
            } else if (dragMode.startsWith('resize-')) {
                // RESIZING
                const handle = dragMode.split('-')[1];
                const dx = x - dragStart.x;
                const dy = y - dragStart.y;
                const init = dragStart.initialObj;

                setObjects(prev => prev.map(o => {
                    if (o.id === selectedObject.id) {
                        let newObj = { ...o };

                        // Handle shape-based resizing (rect/circle/line use start/end)
                        if (o.type === 'rect' || o.type === 'circle' || o.type === 'line' || o.type === 'triangle') {
                            let { start, end } = init;
                            // Normalize start/end so start is topleft for calculation
                            let minX = Math.min(start.x, end.x);
                            let maxX = Math.max(start.x, end.x);
                            let minY = Math.min(start.y, end.y);
                            let maxY = Math.max(start.y, end.y);

                            if (handle === 'se') { maxX += dx; maxY += dy; }
                            else if (handle === 'sw') { minX += dx; maxY += dy; }
                            else if (handle === 'ne') { maxX += dx; minY += dy; }
                            else if (handle === 'nw') { minX += dx; minY += dy; }

                            // Prevent collapse
                            if (maxX - minX < 5) maxX = minX + 5;
                            if (maxY - minY < 5) maxY = minY + 5;

                            // Update start/end preserving original orientation
                            const startIsLeft = init.start.x <= init.end.x;
                            const startIsTop = init.start.y <= init.end.y;
                            newObj.start = { x: startIsLeft ? minX : maxX, y: startIsTop ? minY : maxY };
                            newObj.end = { x: startIsLeft ? maxX : minX, y: startIsTop ? maxY : minY };
                        }
                        // Handle stroke/bezier resizing (scale points)
                        else if (o.type === 'stroke' || o.type === 'bezier') {
                            const bounds = getObjectBounds(init);
                            let minX = bounds.x, maxX = bounds.x + bounds.width;
                            let minY = bounds.y, maxY = bounds.y + bounds.height;
                            const origWidth = bounds.width, origHeight = bounds.height;

                            if (handle === 'se') { maxX += dx; maxY += dy; }
                            else if (handle === 'sw') { minX += dx; maxY += dy; }
                            else if (handle === 'ne') { maxX += dx; minY += dy; }
                            else if (handle === 'nw') { minX += dx; minY += dy; }

                            const newWidth = Math.max(5, maxX - minX);
                            const newHeight = Math.max(5, maxY - minY);
                            const scaleX = newWidth / origWidth;
                            const scaleY = newHeight / origHeight;

                            newObj.points = init.points.map(p => ({
                                x: minX + (p.x - bounds.x) * scaleX,
                                y: minY + (p.y - bounds.y) * scaleY
                            }));
                        }
                        // Handle Shape Resizing (Scale points + Update bounds)
                        else if (o.type === 'shape') {
                            const init = dragStart.initialObj;
                            let { x: ix, y: iy, width: iw, height: ih } = init;
                            let newW = iw, newH = ih, newX = ix, newY = iy;

                            // Calculate new bounds
                            if (handle === 'se') { newW = Math.max(10, iw + dx); newH = Math.max(10, ih + dy); }
                            else if (handle === 'sw') {
                                newW = Math.max(10, iw - dx);
                                newX = ix + (iw - newW);
                                newH = Math.max(10, ih + dy);
                            }
                            else if (handle === 'ne') {
                                newW = Math.max(10, iw + dx);
                                newH = Math.max(10, ih - dy);
                                newY = iy + (ih - newH);
                            }
                            else if (handle === 'nw') {
                                newW = Math.max(10, iw - dx);
                                newX = ix + (iw - newW);
                                newH = Math.max(10, ih - dy);
                                newY = iy + (ih - newH);
                            }

                            // Update bounds
                            newObj.x = newX;
                            newObj.y = newY;
                            newObj.width = newW;
                            newObj.height = newH;

                            // Scale points
                            const scaleX = newW / iw;
                            const scaleY = newH / ih;
                            newObj.points = init.points.map(p => ({
                                x: newX + (p.x - ix) * scaleX,
                                y: newY + (p.y - iy) * scaleY
                            }));
                        }
                        else if (o.type === 'image') {
                            const init = dragStart.initialObj;
                            const aspectRatio = init.width / init.height;

                            let { x: ix, y: iy, width: iw, height: ih } = init;
                            let newW = iw, newH = ih, newX = o.x, newY = o.y;

                            if (handle === 'se') {
                                newW = Math.max(20, iw + dx);
                                newH = newW / aspectRatio;
                            } else if (handle === 'sw') {
                                newW = Math.max(20, iw - dx);
                                newX = ix + (iw - newW);
                                newH = newW / aspectRatio;
                            } else if (handle === 'ne') {
                                newW = Math.max(20, iw + dx);
                                newH = newW / aspectRatio;
                                newY = iy + (ih - newH);
                            } else if (handle === 'nw') {
                                newW = Math.max(20, iw - dx);
                                newX = ix + (iw - newW);
                                newH = newW / aspectRatio;
                                newY = iy + (ih - newH);
                            }

                            newObj.x = newX;
                            newObj.y = newY;
                            newObj.width = newW;
                            newObj.height = newH;
                        }
                        // Handle pos/size based resizing (textbox, audio)
                        else {
                            let { x: ix, y: iy, width: iw, height: ih } = init;
                            if (handle === 'se') { newObj.width = Math.max(20, iw + dx); newObj.height = Math.max(20, ih + dy); }
                            else if (handle === 'sw') { newObj.x = ix + dx; newObj.width = Math.max(20, iw - dx); newObj.height = Math.max(20, ih + dy); }
                            else if (handle === 'ne') { newObj.y = iy + dy; newObj.width = Math.max(20, iw + dx); newObj.height = Math.max(20, ih - dy); }
                            else if (handle === 'nw') { newObj.x = ix + dx; newObj.y = iy + dy; newObj.width = Math.max(20, iw - dx); newObj.height = Math.max(20, ih - dy); }

                            // For groups: also scale children
                            if (o.type === 'group' && init.children) {

                                newObj.children = init.children.map(child => {
                                    const childBounds = getObjectBounds(child);
                                    const relX = (childBounds.x - ix) / iw;
                                    const relY = (childBounds.y - iy) / ih;
                                    const relW = childBounds.width / iw;
                                    const relH = childBounds.height / ih;

                                    const newChildX = newObj.x + relX * newObj.width;
                                    const newChildY = newObj.y + relY * newObj.height;
                                    const newChildW = relW * newObj.width;
                                    const newChildH = relH * newObj.height;

                                    if (child.type === 'rect' || child.type === 'circle' || child.type === 'line') {
                                        return { ...child, start: { x: newChildX, y: newChildY }, end: { x: newChildX + newChildW, y: newChildY + newChildH } };
                                    } else if (child.type === 'stroke' || child.type === 'bezier') {
                                        return { ...child, points: child.points.map(p => ({ x: newObj.x + ((p.x - ix) / iw) * newObj.width, y: newObj.y + ((p.y - iy) / ih) * newObj.height })) };
                                    } else {
                                        return { ...child, x: newChildX, y: newChildY, width: newChildW, height: newChildH };
                                    }
                                });
                            }
                        }
                        return newObj;
                    }
                    return o;
                }));
            } else if (dragMode === 'rotate') {
                const init = dragStart.initialObj;
                // Use unrotated bounds for correct pivot calculation (matching redrawCanvas)
                const localBounds = getObjectBounds({ ...init, rotation: 0 });
                const cx = localBounds.x + localBounds.width / 2;
                const cy = localBounds.y + localBounds.height / 2;

                const startAngle = Math.atan2(dragStart.y - cy, dragStart.x - cx) * 180 / Math.PI;
                const currentAngle = Math.atan2(y - cy, x - cx) * 180 / Math.PI;
                let angleDiff = currentAngle - startAngle;

                setObjects(prev => prev.map(o => {
                    if (o.id === selectedObject.id) {
                        // Normalize rotation to 0-360
                        // Normalize rotation to 0-360
                        let newRotation = ((init.rotation || 0) + angleDiff) % 360;
                        if (newRotation < 0) newRotation += 360;

                        // Rotation Snapping (Magnetism)
                        const snapThreshold = 5;
                        if (Math.abs(newRotation) < snapThreshold || Math.abs(newRotation - 360) < snapThreshold) newRotation = 0;
                        else if (Math.abs(newRotation - 90) < snapThreshold) newRotation = 90;
                        else if (Math.abs(newRotation - 180) < snapThreshold) newRotation = 180;
                        else if (Math.abs(newRotation - 270) < snapThreshold) newRotation = 270;

                        return { ...o, rotation: newRotation };
                    }
                    return o;
                }));
            }
        }
    };

    const handleMouseUp = (e) => {
        isDrawingRef.current = false;

        // Show text formatting menu if there's a valid selection
        // BUT NOT if we are using the highlighter tool (user request: "text selection box context menu shouldn't appear")
        if (isDraggingTextRef.current && textSelectStart !== null && textSelectEnd !== null && textSelectStart !== textSelectEnd) {
            const min = Math.min(textSelectStart, textSelectEnd);
            const max = Math.max(textSelectStart, textSelectEnd);
            const selectedTextLength = typedText.substring(min, max).trim().length;

            // Auto-Apply Highlighter if tool is active
            if (activeTool === 'highlighter') {
                // Safety check: ensure within bounds to prevent "whole text" bug
                if (min >= 0 && max <= typedText.length && selectedTextLength > 0) {
                    const existingStyle = getCharStyle(min) || {};
                    applyStyleToRange(min, max, { ...existingStyle, highlightColor: '#fde047' });
                    // Handle Dump Preference for highlighter (text selection)
                    if (toolPreferences['highlighter'] === 'dump') {
                        setActiveTool(null);
                    }
                }
            }

            // Manual coordinate calculation to ensure ZOOM COMPATIBILITY
            const canvas = canvasRef.current;
            if (canvas && activeTool !== 'highlighter' && selectedTextLength > 0) { // FIX: Don't show menu for highlighter or empty selection
                const rect = canvas.getBoundingClientRect();
                const x = (e.clientX - rect.left) / zoomLevel;
                const y = (e.clientY - rect.top) / zoomLevel;
                // Position menu near the end of selection
                setTextFormatMenu({ x, y });
            }
        }
        isDraggingTextRef.current = false; // Stop text drag-selection
        // Cancel any in-flight RAF loops used by drag-select
        if (dragSelectRafRef.current) { cancelAnimationFrame(dragSelectRafRef.current); dragSelectRafRef.current = null; }
        if (edgeScrollRafRef.current) { cancelAnimationFrame(edgeScrollRafRef.current); edgeScrollRafRef.current = null; }

        // End slider drag
        if (isDraggingSlider) {
            setIsDraggingSlider(false);
            return;
        }

        if (activeTool === 'pen' || activeTool === 'highlighter') {
            if (activeTool === 'highlighter' && highlightStart !== null) {
                const s = Math.min(highlightStart, highlightEnd ?? highlightStart);
                const e = Math.max(highlightStart, highlightEnd ?? highlightStart);
                if (s !== e) {
                    const newHighlight = {
                        id: generateId(),
                        type: 'highlight',
                        start: s,
                        end: e,
                        color: penColor + '50'
                    };
                    setObjects(prev => [...prev, newHighlight]);
                }
                setHighlightStart(null);
                setHighlightEnd(null);
                currentStrokeRef.current = []; // Clear any potential freehand stroke
            }

            if (currentStrokeRef.current.length > 0) {
                const newStroke = {
                    id: generateId(),
                    type: 'stroke',
                    tool: activeTool,
                    color: activeTool === 'highlighter' ? penColor + '50' : penColor,
                    size: activeTool === 'highlighter' ? 20 : penSize,
                    points: currentStrokeRef.current,
                    wrapByWord: false // Default to character wrapping
                };
                setObjects(prev => [...prev, newStroke]);
                currentStrokeRef.current = [];

                record({
                    type: 'ADD_OBJECT',
                    data: { object: newStroke },
                    inverse: { id: newStroke.id }
                });

                // Check Tool Preference for Pen/Highlighter
                if (toolPreferences[activeTool] === 'dump') {
                    setActiveTool(null);
                    setAreaSelectPoints([]);
                }
            }
        } else if (activeTool === 'eraser') {
            // Commit Eraser Recording
            if (erasedObjectsRef.current.length > 0) {
                // Deduplicate erased objects (just in case)
                const uniqueErased = Array.from(new Set(erasedObjectsRef.current.map(o => o.id)))
                    .map(id => erasedObjectsRef.current.find(o => o.id === id));

                record({
                    type: 'REMOVE_OBJECTS',
                    data: { ids: uniqueErased.map(o => o.id) },
                    inverse: { objects: uniqueErased }
                });
                erasedObjectsRef.current = [];
            }
        } else if (shapePreview) {
            // Check minimum size to prevent tiny accidental shapes
            const MIN_SIZE = 4; // pixels
            const width = Math.abs(shapePreview.end.x - shapePreview.start.x);
            const height = Math.abs(shapePreview.end.y - shapePreview.start.y);

            // Only create the shape if it meets minimum size requirements
            // UPDATED: Check max dimension to allow thin lines (e.g. horizontal/vertical lines)
            if (Math.max(width, height) >= MIN_SIZE) {
                // FIX: Clamp shape coordinates to logical page bounds [0, LOGICAL_W] to ensure
                // shapes do not extend past the canvas right edge. This prevents visual
                // inconsistency when zooming (where the canvas boundary clips at 1364 logical px).
                const { width: VISUAL_W } = getPageDimensions();
                const LOGICAL_W = VISUAL_W / zoomLevel; // Always 1364 (baseWidth)
                const clampX = (v) => Math.max(0, Math.min(LOGICAL_W, v));

                const newShape = {
                    id: generateId(),
                    type: shapePreview.type,
                    start: { x: clampX(shapePreview.start.x), y: shapePreview.start.y },
                    end: { x: clampX(shapePreview.end.x), y: shapePreview.end.y },
                    color: penColor,
                    size: penSize,
                    fillShape: fillShape,
                    fillColor: fillColor,
                    fillOpacity: fillOpacity,
                    lineStyle: lineStyle,
                    cornerRadius: (activeTool === 'rect') ? cornerRadius : undefined,
                    angles: activeTool === 'triangle' ? triangleAngles : undefined,
                    wrapByWord: false // When true, text wraps around by word boundaries instead of character
                };
                setObjects(prev => [...prev, newShape]);

                record({
                    type: 'ADD_OBJECT',
                    data: { object: newShape },
                    inverse: { id: newShape.id }
                });

                // AUTO-SWITCH TO TEXT MODE
                // Only if preference is 'dump' (default behavior previously)
                if (toolPreferences[activeTool] === 'dump') {
                    setActiveTool(null); // Deselect tool
                    setAreaSelectPoints([]);
                    setIsFocused(true);
                    setCursorBlink(true);
                    if (textAreaRef.current) {
                        // Place cursor at end of text to prevent accidental insertion in middle
                        const newCursorPos = typedText.length;
                        setCursorIndex(newCursorPos);
                        textAreaRef.current.selectionStart = newCursorPos;
                        textAreaRef.current.selectionEnd = newCursorPos;
                        setTimeout(() => textAreaRef.current?.focus(), 0);
                    }
                }
            }
            setShapePreview(null);
        } else if (activeTool === 'bezier' && roughBezier.length > 3 && draggingPoint === null) {
            // Convert rough bezier to control points (like PDFReader)
            let curveLength = 0;
            for (let i = 1; i < roughBezier.length; i++) {
                const dx = roughBezier[i].x - roughBezier[i - 1].x;
                const dy = roughBezier[i].y - roughBezier[i - 1].y;
                curveLength += Math.sqrt(dx * dx + dy * dy);
            }

            // 1 point per ~30px, min 3, max 20
            const pointDensity = 30;
            const targetPoints = Math.max(3, Math.min(20, Math.ceil(curveLength / pointDensity)));

            // Resample based on Arc Length for uniform distribution
            const pts = [roughBezier[0]];
            const segmentDist = curveLength / (targetPoints - 1);
            let currentDist = 0;
            let nextTarget = segmentDist;

            // Iterate using distance accumulation
            for (let i = 1; i < roughBezier.length; i++) {
                const prev = roughBezier[i - 1];
                const curr = roughBezier[i];
                const d = Math.sqrt((curr.x - prev.x) ** 2 + (curr.y - prev.y) ** 2);
                currentDist += d;

                if (currentDist >= nextTarget && pts.length < targetPoints - 1) {
                    pts.push(curr);
                    nextTarget += segmentDist;
                }
            }
            // Ensure last point matches exactly
            pts.push(roughBezier[roughBezier.length - 1]);
            setBezierPoints(pts);
            setRoughBezier([]);
        }

        if (draggingPoint !== null) setDraggingPoint(null);

        // Commit VISUAL DRAG to state & Record
        if (dragMode === 'move' && selectedObject && (dragOffsetRef.current.x !== 0 || dragOffsetRef.current.y !== 0)) {
            const dx = dragOffsetRef.current.x;
            const dy = dragOffsetRef.current.y;
            const offset = { x: dx, y: dy };

            // Apply State Change to objects AND the currently selected object to prevent stale render reversion.
            const newObj = getEffectiveObject(selectedObject, offset);
            setObjects(prev => prev.map(o => o.id === selectedObject.id ? newObj : o));
            setSelectedObject(newObj);

            // Record Operation
            if (dragStart?.initialObj) {
                const initial = dragStart.initialObj;
                record({
                    type: 'MODIFY_OBJECT',
                    data: { id: initial.id, changes: { x: newObj.x, y: newObj.y, start: newObj.start, end: newObj.end, points: newObj.points, children: newObj.children } },
                    inverse: { id: initial.id, changes: { x: initial.x, y: initial.y, start: initial.start, end: initial.end, points: initial.points, children: initial.children } }
                });
            }
        }

        if (dragMode && (dragMode.startsWith('resize-') || dragMode === 'rotate') && selectedObject && dragStart.initialObj) {
            // Record Resize/Rotate Op
            // dragStart.initialObj is the BEFORE state
            // objects (in state) is the AFTER state
            const finalObj = objects.find(o => o.id === selectedObject.id);
            if (finalObj) {
                // Calculate Changed Props
                const changes = {};
                const inverseChanges = {};
                // Helper for minimal diff? For now just store key props
                const keys = ['x', 'y', 'width', 'height', 'start', 'end', 'points', 'rotation'];
                keys.forEach(k => {
                    if (JSON.stringify(finalObj[k]) !== JSON.stringify(dragStart.initialObj[k])) {
                        changes[k] = finalObj[k];
                        inverseChanges[k] = dragStart.initialObj[k];
                    }
                });

                if (Object.keys(changes).length > 0) {
                    record({
                        type: 'MODIFY_OBJECT',
                        data: { id: finalObj.id, changes },
                        inverse: { id: finalObj.id, changes: inverseChanges }
                    });
                }

                // Update selectedObject to the perfectly synced version so zooming/re-rendering doesn't resurrect stale object props
                setSelectedObject(finalObj);
            }
        }

        setDragMode(null);
        setDragStart(null);
        setDragOffset({ x: 0, y: 0 }); // CRITICAL FIX: Clear offset state
        dragOffsetRef.current = { x: 0, y: 0 }; // CRITICAL FIX: Clear offset ref
        isDraggingObjectRef.current = false; // Mark drag end
        dragStartRef.current = null; // Clear synchronous ref

        // Force redraw to ensure handles reappear immediately
        requestAnimationFrame(redrawCanvas);

        // Clean up any pending RAF
        if (dragRAFRef.current) {
            cancelAnimationFrame(dragRAFRef.current);
            dragRAFRef.current = null;
        }
        pendingDragRef.current = null;

        // Handle areaSelect completion
        if ((activeTool === 'areaSelect' && areaSelectPoints.length > 5) || (activeTool === 'recSelect' && areaSelectPoints.length >= 2)) {
            // For rectangular selection, ensure points are normalized to a rect
            let finalPoints = areaSelectPoints;
            if (activeTool === 'recSelect' && areaSelectPoints.length === 2) {
                const p1 = areaSelectPoints[0];
                const p2 = areaSelectPoints[1];
                finalPoints = [
                    { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y) },
                    { x: Math.max(p1.x, p2.x), y: Math.min(p1.y, p2.y) },
                    { x: Math.max(p1.x, p2.x), y: Math.max(p1.y, p2.y) },
                    { x: Math.min(p1.x, p2.x), y: Math.max(p1.y, p2.y) },
                ];
                // IMPORTANT: Update areaSelectPoints with the 4 corners so menu actions work
                setAreaSelectPoints(finalPoints);
            }

            // Check if any objects are actually selected (> 50% overlap)
            const containedObjects = objects.filter(obj => calculateSelectionOverlap(obj, finalPoints) > 0.5);

            if (containedObjects.length > 0) {
                // Compute bounding circle from points (min enclosing circle approximation)
                // Use center of mass + max distance for performance
                let sumX = 0, sumY = 0;
                finalPoints.forEach(p => { sumX += p.x; sumY += p.y; });
                const cx = sumX / finalPoints.length;
                const cy = sumY / finalPoints.length;
                let maxR = 0;
                finalPoints.forEach(p => {
                    const d = Math.hypot(p.x - cx, p.y - cy);
                    if (d > maxR) maxR = d;
                });
                // Show menu at edge of circle (right side)
                setAreaSelectMenu({ x: cx + maxR + 10, y: cy, center: { x: cx, y: cy }, radius: maxR, type: activeTool });
                // Keep points for rendering during menu display
            } else {
                setAreaSelectPoints([]);
                // Handle Dump Preference if no objects selected
                if (toolPreferences[activeTool] === 'dump') {
                    setActiveTool(null);
                    setAreaSelectPoints([]);
                }
            }
        } else {
            setAreaSelectPoints([]);
            // Check Tool Preference if selection canceled/too small
            // ONLY dump if we actually DRAGGED (more than 1 point = real selection attempt)
            // A single click (mousedown sets 1 point) should NOT dump the tool
            const wasActualDrag = areaSelectPoints.length > 1;
            if (wasActualDrag && toolPreferences[activeTool] === 'dump') {
                setActiveTool(null);
                setAreaSelectPoints([]);
            }
        }
    };

    // Text Input Handling (with 900ms burst undo grouping)
    const scrollToCursor = useCallback(() => {
        if (!containerRef.current || !textLayoutRef.current || !canvasRef.current) return;

        const cursorIndex = cursorIndexRef.current;
        const layout = textLayoutRef.current;
        const container = containerRef.current;

        // Find cursor line
        const line = layout.find(l => cursorIndex >= l.startIndex && cursorIndex <= l.startIndex + l.text.length);

        // CRITICAL: If cursor not found in current layout (stale layout), bail out completely.
        // Do NOT fall back to last line — that causes the viewport to jump to end-of-doc!
        if (!line) return;

        const targetLine = line;

        let logicalX = 0;
        let logicalY = targetLine.y;

        // Calculate X
        const ctx = canvasRef.current.getContext('2d');
        const activeFont = 18; // Use fixed base size for layout consistency
        ctx.font = `${isItalic ? 'italic' : 'normal'} ${isBold ? 'bold' : 'normal'} ${activeFont}px '${fontFamily}', sans-serif`;

        let textBefore = "";
        if (targetLine && cursorIndex >= targetLine.startIndex) {
            const liveText = typedTextRef.current;
            textBefore = liveText.substring(targetLine.startIndex, Math.min(cursorIndex, liveText.length));
        }

        const measuredWidth = ctx.measureText(textBefore).width;
        logicalX = (targetLine.segments[0]?.x || 50) + measuredWidth;

        // Convert to Visual
        const visualX = logicalX * zoomLevel;
        const visualY = logicalY * zoomLevel;

        // Viewport dimensions
        const { scrollTop, scrollLeft, clientHeight, clientWidth } = container;

        const PADDING = 100; // Keep cursor away from edges

        // Vertical Scroll — use 'auto' (instant) to prevent animated judder during rapid typing
        if (visualY < scrollTop + PADDING) {
            container.scrollTo({ top: Math.max(0, visualY - PADDING), behavior: 'auto' });
        } else if (visualY > scrollTop + clientHeight - PADDING) {
            container.scrollTo({ top: visualY - clientHeight + PADDING, behavior: 'auto' });
        }

        // Horizontal Scroll
        const isLeftHidden = visualX < scrollLeft + PADDING;
        const isRightHidden = visualX > scrollLeft + clientWidth - PADDING;

        if (isLeftHidden) {
            container.scrollTo({ left: Math.max(0, visualX - PADDING), behavior: 'auto' });
        } else if (isRightHidden) {
            container.scrollTo({ left: visualX - clientWidth + PADDING, behavior: 'auto' });
        }

    }, [zoomLevel, fontFamily, isBold, isItalic]);

    // Keep a ref synced with scrollToCursor for use in hooks declared before it (e.g. syncCursor)
    const scrollToCursorRef = useRef(null);
    useEffect(() => { scrollToCursorRef.current = scrollToCursor; }, [scrollToCursor]);

    // PERF: GapBuffer for fast text updates
    const gapBufferRef = useRef(null);
    if (!gapBufferRef.current) {
        gapBufferRef.current = new GapBuffer(typedText);
    }
    // Sync gapBuffer AND the uncontrolled textarea with typedText on external changes (undo/redo).
    // Without this, after an Undo the textarea still holds the NEW text, and the next keystroke
    // diffs new-textarea against old-GapBuffer, producing garbage insertions.
    useEffect(() => {
        if (gapBufferRef.current && gapBufferRef.current.text !== typedText) {
            gapBufferRef.current = new GapBuffer(typedText);
            typedTextRef.current = typedText;
            // Sync the uncontrolled textarea DOM value to match the undone/redone text.
            if (textAreaRef.current && textAreaRef.current.value !== typedText) {
                textAreaRef.current.value = typedText;
                // Clamp cursor to valid range within the new text
                const clampedPos = Math.min(cursorIndexRef.current, typedText.length);
                textAreaRef.current.selectionStart = clampedPos;
                textAreaRef.current.selectionEnd = clampedPos;
                // Only overwrite cursorIndexRef if we actually had to clamp (prevents resetting to 0 on initial load)
                if (cursorIndexRef.current > typedText.length) {
                    cursorIndexRef.current = clampedPos;
                }
            }
        }
    }, [typedText]);

    const handleTextChange = (e) => {
        const prevTextSelectStart = textSelectStart;
        const prevTextSelectEnd = textSelectEnd;

        targetXPositionRef.current = null;
        // Text Selection Dismissal: Clear selection on text change
        if (textSelectStart !== null || textSelectEnd !== null) {
            setTextSelectStart(null);
            setTextSelectEnd(null);
        }

        // Use native input length changes instead of full string diffing if possible,
        // but react onChange gives us the full string. We rely on the event details if available.
        // Modern React often synthetic events don't provide reliable insertion details.
        // We'll use a fast bounded diff instead of full string comparison.

        const newText = e.target.value;
        const oldText = gapBufferRef.current.text;
        const cursorPos = e.target.selectionStart;

        // Diff Logic: Bound by the cursor to avoid scanning the whole megabyte string
        // The change *must* have happened near the cursor.
        const prevCursor = cursorIndexRef.current;

        // Bound the diff to not accidentally overshoot the cursor if identical characters are typed
        let changeStart = Math.min(prevCursor, cursorPos);
        if (prevTextSelectStart !== null && prevTextSelectEnd !== null) {
            changeStart = Math.min(prevTextSelectStart, prevTextSelectEnd);
        }

        let deletionCount = 0;
        let insertionCount = 0;
        let commonStart = 0;
        let insertedText = '';
        let deletedText = '';

        // Deterministic Diffing: Find exactly what changed by stripping common prefixes/suffixes
        // This is much safer than relying purely on lengths and cursor positions which can drift
        // during rapid typing, mobile autocorrects, or multiline pastes.
        while (commonStart < oldText.length && commonStart < newText.length && oldText[commonStart] === newText[commonStart]) {
            if (commonStart >= changeStart) break;
            commonStart++;
        }

        let commonEnd = 0;
        while (
            commonEnd < oldText.length - commonStart &&
            commonEnd < newText.length - commonStart &&
            oldText[oldText.length - 1 - commonEnd] === newText[newText.length - 1 - commonEnd]
        ) {
            commonEnd++;
        }

        deletionCount = oldText.length - commonStart - commonEnd;
        insertionCount = newText.length - commonStart - commonEnd;

        if (deletionCount > 0) {
            deletedText = oldText.slice(commonStart, commonStart + deletionCount);
            gapBufferRef.current.delete(commonStart, deletionCount);
        }

        if (insertionCount > 0) {
            insertedText = newText.slice(commonStart, commonStart + insertionCount);
            gapBufferRef.current.insert(commonStart, insertedText);
        }

        // Record Operations
        if (deletionCount > 0) {
            // Clean formatting first
            deleteStyledChars(commonStart, deletionCount);

            recordRef.current({
                type: 'DELETE_TEXT',
                data: { pos: commonStart, length: deletionCount },
                inverse: { pos: commonStart, text: deletedText }
            });
        }

        if (insertionCount > 0) {
            // Insert formatting
            insertStyledChars(commonStart, insertionCount);

            recordRef.current({
                type: 'INSERT_TEXT',
                data: { pos: commonStart, text: insertedText },
                inverse: { pos: commonStart, length: insertionCount }
            });
        }

        cursorIndexRef.current = cursorPos;
        typedTextRef.current = gapBufferRef.current.text;

        // FAST-PATH DRAWING: Immediate visual feedback for single-character insertions
        // Only safely apply this zero-latency draw if we are appending to the end of the text/line.
        // If inserting mid-text, we skip the fast-path to avoid drawing over existing characters
        // before the main redrawCanvas has a chance to shift them to the right.
        const isAppendingToLine = commonStart === oldText.length || oldText[commonStart] === '\n';

        if (insertionCount === 1 && deletionCount === 0 && isAppendingToLine && canvasRef.current) {
            const ctx = canvasRef.current.getContext('2d', { alpha: false, desynchronized: true });
            if (ctx && textLayoutRef.current.length > 0) {
                // Find the line where the cursor was before insertion
                const prevLine = textLayoutRef.current.find(l => prevCursor >= l.startIndex && prevCursor <= l.startIndex + l.text.length);
                if (prevLine) {
                    ctx.save();
                    // 1. Get exact style for the newly inserted char
                    const style = getCharStyle(commonStart);
                    const activeFontSize = fontSize || 18;
                    const cSize = parseInt(style?.fontSize || activeFontSize, 10);
                    const cFam = style?.fontFamily || 'Segoe UI';
                    const cWeight = style?.bold ? 'bold' : 'normal';
                    const cStyle = style?.italic ? 'italic' : 'normal';
                    ctx.font = `${cStyle} ${cWeight} ${cSize}px '${cFam}', sans-serif`;
                    ctx.fillStyle = style?.color || fontColor || '#ffffff';

                    // 2. Measure text up to cursor for X positioning
                    // CRITICAL: Must use live gapBuffer text, not stale prevLine text
                    const liveText = gapBufferRef.current.text;
                    const textBefore = liveText.substring(prevLine.startIndex, prevCursor);
                    const measuredX = ctx.measureText(textBefore).width;

                    // 3. Apply exact scale and offset as redrawCanvas
                    const dpr = window.devicePixelRatio || 1;
                    const effectiveZoom = zoomLevel; // Assuming standard zoom usage
                    ctx.setTransform(1, 0, 0, 1, 0, 0);
                    ctx.scale(dpr * effectiveZoom, dpr * effectiveZoom);

                    // Calculate visual coordinates
                    const logicalX = (prevLine.segments[0]?.x || 50) + measuredX;
                    const logicalY = prevLine.y;

                    // Draw the inserted character
                    ctx.fillText(insertedText, logicalX, logicalY);
                    // NOTE: Do NOT draw a manual cursor here — redrawCanvas (called via RAF below)
                    // renders the correct cursor immediately after, avoiding a double/misaligned cursor.

                    ctx.restore();
                }
            }
        }

        // DEBOUNCE REACT STATE: Use a SEPARATE timer just for text content.
        // Do NOT debounce setCursorIndex here — handleSelectionChange fires immediately after
        // and owns cursor position state, preventing conflicting updates.
        if (window._textStateDebounce) clearTimeout(window._textStateDebounce);
        window._textStateDebounce = setTimeout(() => {
            const currentText = typedTextRef.current;
            lastCommittedTextRef.current = currentText;
            setTypedText(currentText);
        }, 150);

        // IMMEDIATE CURSOR REPAINT: Schedule a requestAnimationFrame to redraw the canvas
        // within ~16ms so the cursor visually moves to its new position RIGHT AWAY.
        // Without this, the cursor stays at the old position for 80-120ms (the idle timers below),
        // appearing LEFT of the newly typed character.
        // Uses a coalescing guard so rapid keystrokes only cause ONE repaint per animation frame.
        if (window._cursorRAF) cancelAnimationFrame(window._cursorRAF);
        window._cursorRAF = requestAnimationFrame(() => {
            if (redrawCanvasRef.current) redrawCanvasRef.current();
        });

        // IDLE-BASED FULL LAYOUT + SCROLL: After typing pause (120ms idle), run the full
        // redrawCanvas + scrollToCursor. This handles word-wrap settling, page overflow, etc.
        // The immediate RAF above handles cursor positioning; this handles everything else.
        if (window._idleLayoutTimer) clearTimeout(window._idleLayoutTimer);
        window._idleLayoutTimer = setTimeout(() => {
            if (redrawCanvasRef.current) redrawCanvasRef.current();
            if (typeof scrollToCursorRef?.current === 'function') {
                scrollToCursorRef.current();
            }
        }, 120);

        // PERF: Defer noteContent update off the keystroke critical path.
        if (window._noteContentUpdateTimer) clearTimeout(window._noteContentUpdateTimer);
        window._noteContentUpdateTimer = setTimeout(() => {
            setNoteContent(prev => prev ? { ...prev, content: newText } : null);
        }, 300);


        // _layoutRAF above handles redraw + scrollToCursor in the correct order (after layout is rebuilt).
        // DO NOT add extra bare requestAnimationFrame(scrollToCursor) here — it fires with a STALE
        // textLayoutRef and causes cursor to fall back to layout[last], jumping the viewport to end-of-doc.
    };

    const handleSelectionChange = (e) => {
        const newCursorPos = e.target.selectionStart;

        // IMMEDIATE: Sync ref for fast tracking, BUT read directly from DOM to bypass React synthetic batching lag
        let actualCursorPos = newCursorPos;
        if (textAreaRef.current && document.activeElement === textAreaRef.current) {
            actualCursorPos = textAreaRef.current.selectionStart;
        }

        // Fast-path: If the cursor hasn't changed, do nothing
        if (cursorIndexRef.current === actualCursorPos) return;

        targetXPositionRef.current = null; // Reset visual X tracking on selection change
        cursorIndexRef.current = actualCursorPos;

        // Reset blink timer to keep cursor visible during movement
        resetCursorBlink();

        // DEBOUNCE REACT CURSOR STATE: Prevent full Component re-renders on selection changes 
        // (which fire on every keystroke due to the native textarea cursor advancing)
        // Stamp lastCommittedCursorIndexRef BEFORE setCursorIndex so the useEffect([cursorIndex])
        // recognises this as a typing-path commit and does NOT overwrite cursorIndexRef backwards.
        if (window._reactStateDebounce) clearTimeout(window._reactStateDebounce);
        window._reactStateDebounce = setTimeout(() => {
            const currentIndex = cursorIndexRef.current;
            lastCommittedCursorIndexRef.current = currentIndex; // ← prevent useEffect from clobbering live ref
            setCursorIndex(currentIndex);
        }, 80);

        // IMMEDIATE CURSOR REPAINT: Redraw on next animation frame so cursor visually
        // jumps to the new position within ~16ms, not 80ms.
        if (window._cursorRAF) cancelAnimationFrame(window._cursorRAF);
        window._cursorRAF = requestAnimationFrame(() => {
            if (redrawCanvasRef.current) redrawCanvasRef.current();
        });

        // IDLE SCROLL: Only scroll-to-cursor after a brief pause to avoid jitter
        // during rapid arrow/shift key navigation.
        if (window._selectionIdleTimer) clearTimeout(window._selectionIdleTimer);
        window._selectionIdleTimer = setTimeout(() => {
            if (typeof scrollToCursorRef?.current === 'function') {
                scrollToCursorRef.current();
            }
        }, 80);

    };

    // Text Box Input Commit
    const handleTextBoxCommit = (text) => {
        if (textBoxInput && text.trim()) {
            const newText = {
                id: generateId(),
                type: 'textbox',
                x: textBoxInput.x,
                y: textBoxInput.y,
                width: textBoxInput.width,
                height: textBoxInput.height,
                text,
                color: fontColor,
                fontSize: 16
            };
            setObjects(prev => [...prev, newText]);
            record({
                type: 'ADD_OBJECT',
                data: { object: newText },
                inverse: { id: newText.id }
            });
        }
        setTextBoxInput(null);
    };

    // IMAGE IMPORT HANDLER
    const handleDrop = async (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            const files = Array.from(e.dataTransfer.files).slice(0, 5); // Process max 5 files

            for (const file of files) {
                try {
                    // Check if Electron file object has 'path'
                    if (file.path) {
                        if (file.type.startsWith('image/')) {
                            // Import Image
                            const result = await window.electron.invoke('copy-asset-to-note', file.path, noteData);
                            if (result.success) {
                                const tempImg = new window.Image();
                                tempImg.src = `file:///${result.path.replace(/\\/g, '/')}`;
                                tempImg.onload = () => {
                                    // Use mouse coordinates if possible
                                    let insertX = 0, insertY = 0;
                                    const canvas = canvasRef.current;
                                    if (canvas) {
                                        const rect = canvas.getBoundingClientRect();
                                        insertX = (e.clientX - rect.left) / zoomLevel;
                                        insertY = (e.clientY - rect.top) / zoomLevel;
                                        // Center image
                                        insertX -= (tempImg.naturalWidth / 2);
                                        insertY -= (tempImg.naturalHeight / 2);
                                    }
                                    // Clamp to positive
                                    insertX = Math.max(0, insertX);
                                    insertY = Math.max(0, insertY);

                                    const newImage = {
                                        id: Date.now() + Math.floor(Math.random() * 1000),
                                        type: 'image',
                                        x: insertX,
                                        y: insertY,
                                        width: tempImg.naturalWidth,
                                        height: tempImg.naturalHeight,
                                        src: tempImg.src,
                                        originalPath: result.path
                                    };
                                    setObjects(prev => [...prev, newImage]);
                                    record({
                                        type: 'ADD_OBJECT',
                                        data: { object: newImage },
                                        inverse: { id: newImage.id }
                                    });
                                };
                            }
                        } else if (file.type.startsWith('audio/')) {
                            // Import Audio
                            const result = await window.electron.invoke('copy-asset-to-note', file.path, noteData);
                            if (result.success) {
                                let insertX = 0, insertY = 0;
                                const canvas = canvasRef.current;
                                if (canvas) {
                                    const rect = canvas.getBoundingClientRect();
                                    insertX = (e.clientX - rect.left) / zoomLevel;
                                    insertY = (e.clientY - rect.top) / zoomLevel;
                                }

                                const newAudio = {
                                    id: generateId(),
                                    type: 'audio',
                                    x: insertX,
                                    y: insertY,
                                    width: 300,
                                    height: 50,
                                    src: `file:///${result.path.replace(/\\/g, '/')}`,
                                    originalPath: result.path,
                                    fileName: result.fileName,
                                    displayName: result.fileName,
                                    duration: 0, // Duration unknown without loading
                                    audioData: true
                                };
                                setObjects(prev => [...prev, newAudio]);
                                record({
                                    type: 'ADD_OBJECT',
                                    data: { object: newAudio },
                                    inverse: { id: newAudio.id }
                                });
                            }
                        }
                    }
                } catch (err) {
                    console.error("Drop import failed:", err);
                }
            }
        }
    };

    // IMAGE IMPORT HANDLER
    const handleImageUpload = async () => {
        try {
            const filePaths = await window.electron.invoke('select-image-file');
            if (filePaths && filePaths.length > 0) {
                const sourcePath = filePaths[0];
                const result = await window.electron.invoke('copy-asset-to-note', sourcePath, noteData);

                if (result.success) {
                    const tempImg = new window.Image();
                    tempImg.src = `file:///${result.path.replace(/\\/g, '/')}`;
                    tempImg.onload = () => {
                        const container = containerRef.current;
                        const scrollLeft = container.scrollLeft;
                        const scrollTop = container.scrollTop;
                        const clientWidth = container.clientWidth;
                        const clientHeight = container.clientHeight;

                        const centerX = (scrollLeft + clientWidth / 2) / zoomLevel;
                        const centerY = (scrollTop + clientHeight / 2) / zoomLevel;

                        const newImage = {
                            id: Date.now(),
                            type: 'image',
                            x: Math.max(0, centerX - (tempImg.naturalWidth / 2)),
                            y: Math.max(0, centerY - (tempImg.naturalHeight / 2)),
                            width: tempImg.naturalWidth,
                            height: tempImg.naturalHeight,
                            src: tempImg.src,
                            originalPath: result.path
                        };
                        setObjects(prev => [...prev, newImage]);
                        record({
                            type: 'ADD_OBJECT',
                            data: { object: newImage },
                            inverse: { id: newImage.id }
                        });
                        setActiveTool(null);
                        setShowToolsPanel(false);
                        setTimeout(() => saveNote(false), 500);
                    };
                    setTimeout(() => saveNote(false), 500);
                } else {
                    console.error("Failed to copy image asset", result.error);
                }
            }
        } catch (error) {
            console.error("Error importing image:", error);
        }
    };

    // AUDIO HANDLERS



    // Start Recording
    const startRecording = async (targetId) => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false,
                    // Advanced/Legacy Chrome constraints to force raw audio
                    googEchoCancellation: false,
                    googAutoGainControl: false,
                    googNoiseSuppression: false,
                    googHighpassFilter: false,
                    googTypingNoiseDetection: false,
                    channelCount: 2, // Force Stereo to avoid "Voice Call" mode
                    latency: 0
                }
            });
            mediaRecorderRef.current = new MediaRecorder(stream);
            streamRef.current = stream; // Store stream for cleanup
            audioChunksRef.current = [];

            mediaRecorderRef.current.ondataavailable = (event) => {
                if (event.data.size > 0) audioChunksRef.current.push(event.data);
            };

            mediaRecorderRef.current.onstop = async () => {
                // CHECK CANCELLATION FIRST
                if (isRecordingCancelledRef.current) {
                    console.log("Recording cancelled. Discarding data.");
                    return; // Exit without saving
                }

                // IMMEDIATELY stop mic tracks to prevent audio interference
                if (streamRef.current) {
                    streamRef.current.getTracks().forEach(track => track.stop());
                    streamRef.current = null;
                }

                // Calculate final precise duration in MILLISECONDS
                // Use the stop time captured synchronously in stopRecording() for accuracy
                const stopTime = recordingStopTimeRef.current || Date.now();
                let finalDurationMs = recordingAccumulatedRef.current;
                if (!isPodcastPausedRef.current && recordingStartTimeRef.current) {
                    finalDurationMs += (stopTime - recordingStartTimeRef.current);
                }
                // Convert to seconds (floor for consistency with display timer)
                const finalDuration = Math.floor(finalDurationMs / 1000);

                try {
                    // Create blob from chunks
                    const rawBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });

                    // FIX WEBM DURATION: This is critical for proper playback
                    const fixedBlob = await new Promise((resolve) => {
                        fixWebmDuration(rawBlob, finalDurationMs, (fixedBlob) => {
                            resolve(fixedBlob || rawBlob);
                        });
                    });

                    const arrayBuffer = await fixedBlob.arrayBuffer();
                    const result = await window.electron.invoke('save-audio-buffer', arrayBuffer, noteData);

                    if (result.success) {
                        // Smart naming: find highest existing "Recording N" number
                        let maxRecordingNum = 0;
                        objects.forEach(o => {
                            if (o.type === 'audio' && o.displayName) {
                                const match = o.displayName.match(/^Recording (\d+)$/);
                                if (match) {
                                    const num = parseInt(match[1], 10);
                                    if (num > maxRecordingNum) maxRecordingNum = num;
                                }
                            }
                        });
                        const newRecordingNum = maxRecordingNum + 1;
                        const recordingDisplayName = `Recording ${newRecordingNum}`;
                        const audioSrc = `file:///${result.path.replace(/\\/g, '/')}`;



                        if (targetId) {
                            // Update existing placeholder or object
                            const changes = {
                                src: audioSrc,
                                originalPath: result.path,
                                fileName: result.fileName,
                                displayName: recordingDisplayName,
                                duration: finalDuration,
                                audioData: true
                            };

                            // Capture inverse state from objectsRef (latest state)
                            const oldObj = objectsRef.current.find(o => o.id === targetId);
                            if (oldObj) {
                                record({
                                    type: 'MODIFY_OBJECT',
                                    data: { id: targetId, changes },
                                    inverse: {
                                        id: targetId,
                                        changes: {
                                            src: oldObj.src,
                                            originalPath: oldObj.originalPath,
                                            fileName: oldObj.fileName,
                                            displayName: oldObj.displayName,
                                            duration: oldObj.duration,
                                            audioData: oldObj.audioData
                                        }
                                    }
                                });
                            }

                            setObjects(prev => prev.map(o => o.id === targetId ? {
                                ...o,
                                ...changes
                            } : o));
                        } else {
                            // Create new audio object
                            const container = containerRef.current;
                            const scrollLeft = container.scrollLeft;
                            const scrollTop = container.scrollTop;
                            const clientWidth = container.clientWidth;
                            const clientHeight = container.clientHeight;

                            const centerX = (scrollLeft + clientWidth / 2) / zoomLevel;
                            const centerY = (scrollTop + clientHeight / 2) / zoomLevel;

                            const newAudio = {
                                id: generateId(),
                                type: 'audio',
                                x: centerX - 150, // Center width 300
                                y: centerY - 25,  // Center height 50
                                width: 300,
                                height: 50,
                                src: audioSrc,
                                originalPath: result.path,
                                fileName: result.fileName,
                                displayName: recordingDisplayName,
                                duration: finalDuration,
                                audioData: true
                            };
                            setObjects(prev => [...prev, newAudio]);
                            record({
                                type: 'ADD_OBJECT',
                                data: { object: newAudio },
                                inverse: { id: newAudio.id }
                            });
                        }

                        setActiveTool(null);
                        setShowToolsPanel(false); // Auto-close menu on stop
                        setTimeout(() => saveNote(false), 500);
                    }
                } catch (e) {
                    console.error('Error processing recording:', e);
                }
            };

            // Start recording with 1000ms timeslice for reliable data collection
            // This ensures audio chunks are collected regularly, preventing data loss
            mediaRecorderRef.current.start(1000);
            setIsRecording(true);

            const now = Date.now();
            setRecordingStartTime(now);
            setRecordingAccumulatedTime(0);
            setIsPodcastPaused(false);

            // Refs for event handlers (avoid closure staleness)
            recordingStartTimeRef.current = now;
            recordingAccumulatedRef.current = 0;
            isPodcastPausedRef.current = false;
            isRecordingCancelledRef.current = false; // Reset cancellation state
            recordingStopTimeRef.current = null; // Reset stop time ref

        } catch (e) {
            console.error("Mic error:", e);
            alert("Could not access microphone.");
        }
    };

    // Toggle Pause/Resume Recording
    // Toggle Pause/Resume Recording
    const togglePauseRecording = () => {
        if (!mediaRecorderRef.current) return;
        const now = Date.now();

        if (mediaRecorderRef.current.state === 'recording') {
            // PAUSING
            mediaRecorderRef.current.pause();
            setIsPodcastPaused(true);
            isPodcastPausedRef.current = true;

            // Update accumulated time with the segment just finished
            const segmentDuration = now - recordingStartTime;
            const newAccumulated = recordingAccumulatedTime + segmentDuration;
            setRecordingAccumulatedTime(newAccumulated);
            recordingAccumulatedRef.current = newAccumulated; // Sync ref
            setRecordingStartTime(null);
            recordingStartTimeRef.current = null;

        } else if (mediaRecorderRef.current.state === 'paused') {
            // RESUMING
            mediaRecorderRef.current.resume();
            setIsPodcastPaused(false);
            isPodcastPausedRef.current = false;

            setRecordingStartTime(now);
            recordingStartTimeRef.current = now; // Sync ref
        }
    };



    const stopRecording = () => {
        // Capture stop time IMMEDIATELY before any async operations
        // This ensures duration calculation matches the displayed timer
        recordingStopTimeRef.current = Date.now();

        if (mediaRecorderRef.current && isRecording) {
            // Request final data and stop
            if (mediaRecorderRef.current.state === 'recording') {
                // mediaRecorderRef.current.requestData(); // REMOVED: Redundant and causes race conditions with stop()
                mediaRecorderRef.current.stop();
            } else if (mediaRecorderRef.current.state === 'paused') {
                // If stopped while paused, just stop (no additional time to add)
                mediaRecorderRef.current.stop();
            }
            setIsRecording(false);
        }

        // Fallback: ensure stream is stopped even if onstop doesn't fire
        setTimeout(() => {
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(track => track.stop());
                streamRef.current = null;
            }
        }, 100);
    };

    // Cancel Recording (Discard Data)
    const cancelRecording = () => {
        isRecordingCancelledRef.current = true;
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stop(); // This triggers onstop, which will see the flag and return early
            setIsRecording(false);
        }

        // Cleanup streams manually since we return early in onstop
        setTimeout(() => {
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(track => track.stop());
                streamRef.current = null;
            }
        }, 100);

        setRecordingStartTime(null);
        setRecordingAccumulatedTime(0);
        setIsPodcastPaused(false);
        audioChunksRef.current = []; // Clear data

        setActiveTool(null); // Deselect tool
        setShowToolsPanel(false); // Close menu
    };


    // Import Audio File (New or Replace)
    const handleAudioUpload = async (targetId = null) => {
        try {
            const filePaths = await window.electron.invoke('select-audio-file');
            if (filePaths && filePaths.length > 0) {
                const sourcePath = filePaths[0];
                const result = await window.electron.invoke('copy-asset-to-note', sourcePath, noteData);
                if (result.success) {
                    const originalName = result.originalName || result.fileName;
                    const audioSrc = `file:///${result.path.replace(/\\/g, '/')}`;

                    // Get audio duration using AudioContext (fast and accurate)
                    let duration = 0;
                    try {
                        const response = await fetch(audioSrc);
                        const arrayBuffer = await response.arrayBuffer();
                        let audioContext = preloadedAudioContextRef.current;
                        if (!audioContext || audioContext.state === 'closed') {
                            audioContext = new (window.AudioContext || window.webkitAudioContext)();
                        }
                        const audioBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0));
                        duration = audioBuffer.duration; // Accurate duration in seconds
                    } catch (e) {
                        console.warn('Could not detect audio duration:', e);
                        duration = 0; // Fallback, will be detected on first play
                    }

                    if (targetId) {
                        setObjects(prev => prev.map(o => o.id === targetId ? {
                            ...o,
                            src: audioSrc,
                            originalPath: result.path,
                            fileName: result.fileName,
                            displayName: originalName,
                            duration: duration,
                            audioData: true
                        } : o));

                        const originalObj = objects.find(o => o.id === targetId);
                        if (originalObj) {
                            record({
                                type: 'MODIFY_OBJECT',
                                data: {
                                    id: targetId,
                                    changes: {
                                        src: audioSrc,
                                        originalPath: result.path,
                                        fileName: result.fileName,
                                        displayName: originalName,
                                        duration: duration,
                                        audioData: true
                                    }
                                },
                                inverse: {
                                    id: targetId,
                                    changes: {
                                        src: originalObj.src,
                                        originalPath: originalObj.originalPath,
                                        fileName: originalObj.fileName,
                                        displayName: originalObj.displayName,
                                        duration: originalObj.duration,
                                        audioData: originalObj.audioData
                                    }
                                }
                            });
                        }
                        setAudioDialogId(null);
                    } else {
                        // Create new audio object (CENTERED)
                        const container = containerRef.current;
                        const scrollLeft = container.scrollLeft;
                        const scrollTop = container.scrollTop;
                        const clientWidth = container.clientWidth;
                        const clientHeight = container.clientHeight;

                        const centerX = (scrollLeft + clientWidth / 2) / zoomLevel;
                        const centerY = (scrollTop + clientHeight / 2) / zoomLevel;

                        const newAudio = {
                            id: generateId(),
                            type: 'audio',
                            x: centerX - 150,
                            y: centerY - 25,
                            width: 300,
                            height: 50,
                            src: audioSrc,
                            originalPath: result.path,
                            fileName: result.fileName,
                            displayName: originalName,
                            duration: duration,
                            audioData: true
                        };

                        setObjects(prev => [...prev, newAudio]);
                        record({
                            type: 'ADD_OBJECT',
                            data: { object: newAudio },
                            inverse: { id: newAudio.id }
                        });
                    }

                    // Auto-dismiss menu on import (User Request)
                    setActiveTool(null);
                    setShowToolsPanel(false);

                    setTimeout(() => saveNote(false), 500);
                }
            }
        } catch (e) {
            console.error("Error importing audio:", e);
        }
    };

    // Alias for explicit new import if needed, but handleAudioUpload handles both
    const importAudioFile = () => handleAudioUpload(null);

    const handleDoubleClick = (e) => {
        const coords = getCanvasCoords(e);
        if (!coords) return;
        const { x, y } = coords;

        // Check for objects to interact with
        for (let i = objects.length - 1; i >= 0; i--) {
            const obj = objects[i];
            const bounds = getObjectBounds(obj);
            if (x >= bounds.x && x <= bounds.x + bounds.width && y >= bounds.y && y <= bounds.y + bounds.height) {

                // Double-click on audio -> open options dialog
                if (obj.type === 'audio') {
                    setAudioDialogId(obj.id);
                    return;
                }
            }
        }
    };


    // Window controls - using IPC like PDFReader
    const handleMinimize = useCallback(() => {
        try {
            window.electron.send('minimize-window');
        } catch { /* Minimize not available */ }
    }, []);

    const handleMaximize = useCallback(async () => {
        try {
            const maximized = await window.electron.invoke('window-is-maximized');
            window.electron.send('window-maximize');
            setIsMaximized(!maximized);
        } catch { /* Maximize not available */ }
    }, []);

    const handleClose = useCallback(() => {
        // CRITICAL SAFETY GUARD: Do NOT save or cleanup if content was never loaded
        if (!isContentLoadedRef.current) {
            return;
        }

        // Auto-save before close
        if (noteContent && noteData) {
            saveNoteContent(noteData.notebookId, noteData.chapterId, noteData.noteId, {
                ...noteContent,
                backgroundColor,
                fontSize,
                fontColor,
                lineHeight,
                fontFamily,
                bgStyle,
                patternType,
                patternColor,
                patternBgColor,
                patternSecondaryColor,
                patternSpacingMM,
                patternSpacingVMM,
                patternAngle,
                patternStrokeWidth,
                patternDotRadius,
                gradientStart,
                gradientEnd,
                gradientAngle,
                gradientPreset,
                bgOpacity,
                pageBackgrounds,
                isBold,
                isItalic,
                isUnderline,
                content: { typedText, objects }
            });
            flushSave(); // Ensure data hits disk
        }

        // --- EXPLICIT CLEANUP TRIGGER (Fix for unreliable beforeunload) ---
        try {
            if (noteData && noteData.notebookId && noteData.chapterId && noteData.id) {
                const { notebookId, chapterId, id: noteId } = noteData;

                try {
                    // FORCE STRING IDs to prevent "path" type errors
                    const cleanNid = String(notebookId);
                    const cleanCid = String(chapterId);
                    const cleanNoteId = String(noteId);

                    // Safe retrieval of Note Directory
                    const noteDir = getNoteDir(cleanNid, cleanCid, cleanNoteId);

                    if (noteDir) {
                        // Calculate used assets (source of truth)
                        const usedAssets = [];
                        if (objects && Array.isArray(objects)) {
                            objects.forEach(o => {
                                if ((o.type === 'image' || o.type === 'audio') && o.src) {
                                    try {
                                        const src = o.src.split('?')[0];
                                        const parts = src.split(/[/\\]/);
                                        const filename = decodeURIComponent(parts[parts.length - 1]);
                                        usedAssets.push(filename);
                                    } catch { /* ignore */ }
                                }
                            });
                        }

                        // Send authoritative list to Main (Sync)
                        if (getIpcRenderer()) {
                            getIpcRenderer().sendSync('sync-used-assets', { noteDir, usedAssets });
                        }
                    }
                } catch (dirErr) {
                    console.error('[NoteEditor] Failed in cleanup block:', dirErr);
                }
            }
        } catch (cleanupErr) {
            console.error('[NoteEditor] Cleanup failed in handleClose (Non-fatal):', cleanupErr);
        }
        // ------------------------------------------------------------------
        try {
            window.electron.send('close-note-window');
        } catch {
            onClose(); // Fallback
        }
    }, [noteData, noteContent, objects, typedText, backgroundColor, fontSize, fontColor, lineHeight, onClose,
        fontFamily, bgStyle, patternType, patternColor, patternBgColor, patternSecondaryColor,
        patternSpacingMM, patternSpacingVMM, patternAngle, patternStrokeWidth, patternDotRadius,
        gradientStart, gradientEnd, gradientAngle, gradientPreset, bgOpacity, pageBackgrounds, isBold, isItalic, isUnderline]);

    // Toolbar auto-hide handlers
    const handleToolbarEnter = useCallback(() => {
        setToolbarVisible(true);
    }, []);

    const handleToolbarLeave = useCallback(() => {
        // Only hide if NO menu is open AND NO tool is selected
        const anyMenuOpen = showToolsPanel || showObjectsPanel || showSettingsPanel || showObjectList || showBookmarksPanel || pageMenuOpen;
        if (!initialGracePeriod && !anyMenuOpen && !activeTool) {
            setToolbarVisible(false);
        }
    }, [showToolsPanel, showObjectsPanel, showSettingsPanel, showObjectList, showBookmarksPanel, pageMenuOpen, initialGracePeriod, activeTool]);

    // Window mouse move for toolbar show trigger and custom cursor tracking
    const handleWindowMouseMove = useCallback((e) => {
        if (e.clientY < 60) {
            setToolbarVisible(true);
        }

        // Track mouse for custom cursor (Pen/Highlighter)
        if (activeTool === 'pen' || activeTool === 'highlighter') {
            setMousePosition({ x: e.clientX, y: e.clientY });
        } else if (mousePosition) {
            setMousePosition(null);
        }
    }, [activeTool, mousePosition]);

    // Ensure toolbar stays visible when menus are open or tool is selected
    useEffect(() => {
        if (showToolsPanel || showObjectsPanel || showSettingsPanel || showObjectList || showBookmarksPanel || pageMenuOpen || activeTool) {
            setToolbarVisible(true);
        }
    }, [showToolsPanel, showObjectsPanel, showSettingsPanel, showObjectList, showBookmarksPanel, pageMenuOpen, activeTool]);


    // Helper for tool buttons

    // Helper for tool buttons
    // eslint-disable-next-line no-unused-vars
    const ToolBtn = ({ tool, icon: BtnIcon, label, compact = false, onClick }) => (
        <button
            onClick={onClick || (() => { setActiveTool(activeTool === tool ? null : tool); setBezierPoints([]); })}
            className={`flex items-center gap-2 rounded-lg w-full transition-colors ${compact ? 'px-2 py-1.5' : 'px-3 py-2'} ${activeTool === tool ? 'bg-blue-600 text-white' : 'hover:bg-zinc-700 text-zinc-300 hover:text-white'}`}
            title={label}
        >
            <BtnIcon className={compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} />
            <span className={compact ? 'text-xs' : 'text-sm'}>{label}</span>
        </button>
    );

    const getToolIcon = () => {
        const icons = { pen: Pencil, line: LineIcon, rect: Square, circle: Circle, triangle: Triangle, bezier: PenTool, image: Image, audio: Mic, areaSelect: MousePointer2, recSelect: BoxSelect };
        return icons[activeTool] || Pencil;
    };
    const ActiveToolIcon = activeTool ? getToolIcon() : null;
    const colors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#000000', '#ffffff'];

    const { width: PAGE_WIDTH, height: PAGE_HEIGHT } = getPageDimensions();


    // Custom Scrollbar Logic
    const [isCompact, setIsCompact] = useState(false); // Default to roomier (desktop-first)

    // Resize Observer for Container Responsiveness
    useEffect(() => {
        if (!containerRef.current) return;

        const resizeObserver = new ResizeObserver(entries => {
            for (const entry of entries) {
                // Switch to compact mode only if container is VERY narrow (mobile/small tablet split)
                setIsCompact(entry.contentRect.width < 600);
            }
        });

        resizeObserver.observe(containerRef.current);
        return () => resizeObserver.disconnect();
    }, []);

    const updateScrollbars = useCallback(() => {
        const container = containerRef.current;
        if (!container) return;
        const { scrollTop, scrollHeight, clientHeight, scrollLeft, scrollWidth, clientWidth } = container;

        // Vertical
        if (vThumbRef.current) {
            const vRatio = clientHeight / scrollHeight;
            if (vRatio >= 1) {
                vThumbRef.current.style.display = 'none';
            } else {
                vThumbRef.current.style.display = 'block';
                const thumbHeight = Math.max(20, clientHeight * vRatio);
                const maxTop = clientHeight - thumbHeight;
                const top = (scrollTop / (scrollHeight - clientHeight)) * maxTop;
                vThumbRef.current.style.height = `${thumbHeight}px`;
                vThumbRef.current.style.transform = `translateY(${top}px)`;
            }
        }

        // Horizontal
        if (hThumbRef.current) {
            const hRatio = clientWidth / scrollWidth;
            // STRICT REQUIREMENT: Hide if ratio >= 1 (100% zoom or fits)
            if (hRatio >= 0.999) { // Tolerance for float precision
                hThumbRef.current.style.display = 'none';
            } else {
                hThumbRef.current.style.display = 'block';
                const thumbWidth = Math.max(20, clientWidth * hRatio);
                const maxLeft = clientWidth - thumbWidth;
                const left = (scrollLeft / (scrollWidth - clientWidth)) * maxLeft;
                hThumbRef.current.style.width = `${thumbWidth}px`;
                hThumbRef.current.style.transform = `translateX(${left}px)`;
            }
        }
    }, []);

    // Scrollbar Drag Handlers
    const handleScrollDragStart = (e, axis) => {
        e.stopPropagation();
        e.preventDefault();
        const container = containerRef.current;
        if (!container) return;

        isDraggingScroll.current = true;
        scrollDragStart.current = {
            x: e.clientX,
            y: e.clientY,
            scrollLeft: container.scrollLeft,
            scrollTop: container.scrollTop,
            axis
        };

        // Disable pointer events on content slightly to prevent selection during scroll drag
        container.style.userSelect = 'none';

        const handleDragMove = (moveEvent) => {
            if (!isDraggingScroll.current) return;
            const deltaX = moveEvent.clientX - scrollDragStart.current.x;
            const deltaY = moveEvent.clientY - scrollDragStart.current.y;

            const { scrollHeight, clientHeight, scrollWidth, clientWidth } = container;

            if (axis === 'v') {
                const vRatio = clientHeight / scrollHeight;
                const thumbHeight = Math.max(20, clientHeight * vRatio);
                const maxTop = clientHeight - thumbHeight;
                const scrollableHeight = scrollHeight - clientHeight;
                // proportion
                const deltaScroll = (deltaY / maxTop) * scrollableHeight;
                container.scrollTop = scrollDragStart.current.scrollTop + deltaScroll;
            } else {
                const hRatio = clientWidth / scrollWidth;
                const thumbWidth = Math.max(20, clientWidth * hRatio);
                const maxLeft = clientWidth - thumbWidth;
                const scrollableWidth = scrollWidth - clientWidth;
                const deltaScroll = (deltaX / maxLeft) * scrollableWidth;
                container.scrollLeft = scrollDragStart.current.scrollLeft + deltaScroll;
            }
        };

        const handleDragUp = () => {
            isDraggingScroll.current = false;
            container.style.userSelect = '';
            document.removeEventListener('mousemove', handleDragMove);
            document.removeEventListener('mouseup', handleDragUp);
        };

        document.addEventListener('mousemove', handleDragMove);
        document.addEventListener('mouseup', handleDragUp);
    };

    // Update on resize/zoom too
    useEffect(() => {
        updateScrollbars();
        window.addEventListener('resize', updateScrollbars);
        return () => window.removeEventListener('resize', updateScrollbars);
    }, [zoomLevel, updateScrollbars, objects, typedText]); // Re-calc when content might change size

    const generatePDF = useCallback(async () => {
        setIsExporting(true);
        try {
            // 1. Select Save Path
            const defaultName = noteData ? `${noteData.title?.replace(/[^a-z0-9]/gi, '_') || 'Note'}.pdf` : 'Note.pdf';
            const ipc = getIpcRenderer();
            const filePath = ipc ? await ipc.invoke('show-save-dialog', defaultName) : null;

            if (!filePath) {
                setIsExporting(false);
                return;
            }

            // 2. Setup PDF Document
            const pdfDoc = await PDFDocument.create();
            // Embed Fonts (Standard Helvetica, Times, Courier variants)
            const [
                helvRegular, helvBold, helvOblique, helvBoldOblique,
                timesRegular, timesBold, timesItalic, timesBoldItalic,
                courRegular, courBold, courOblique, courBoldOblique
            ] = await Promise.all([
                pdfDoc.embedFont(StandardFonts.Helvetica),
                pdfDoc.embedFont(StandardFonts.HelveticaBold),
                pdfDoc.embedFont(StandardFonts.HelveticaOblique),
                pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
                pdfDoc.embedFont(StandardFonts.TimesRoman),
                pdfDoc.embedFont(StandardFonts.TimesRomanBold),
                pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
                pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
                pdfDoc.embedFont(StandardFonts.Courier),
                pdfDoc.embedFont(StandardFonts.CourierBold),
                pdfDoc.embedFont(StandardFonts.CourierOblique),
                pdfDoc.embedFont(StandardFonts.CourierBoldOblique)
            ]);

            const fonts = {
                helvetica: { regular: helvRegular, bold: helvBold, italic: helvOblique, boldItalic: helvBoldOblique },
                times: { regular: timesRegular, bold: timesBold, italic: timesItalic, boldItalic: timesBoldItalic },
                courier: { regular: courRegular, bold: courBold, italic: courOblique, boldItalic: courBoldOblique }
            };

            // Get Dimensions - VISUAL width, convert to LOGICAL
            const { width: VISUAL_PAGE_W } = getPageDimensions();
            const LOGICAL_PAGE_W = VISUAL_PAGE_W / zoomLevel; // Convert to 100% zoom

            // Target A4 Dimensions (Points) - 595.28 x 841.89
            const A4_W_PTS = 595.28;
            const A4_H_PTS = 841.89;
            const A4_ASPECT_RATIO = A4_W_PTS / A4_H_PTS; // ≈ 0.707

            // Calculate FIXED page height based on A4 aspect ratio
            // This ensures consistent pages regardless of zoom or viewport
            const PAGE_HEIGHT_LOGICAL = LOGICAL_PAGE_W / A4_ASPECT_RATIO;
            const PAGE_GAP_LOGICAL = 0; // No gaps in PDF - seamless pages

            // Calculate total pages based on content height 
            // IMPORTANT: contentHeightRef is ALREADY in LOGICAL coordinates (updated in redrawCanvas)
            const logicalContentHeight = (contentHeightRef.current || PAGE_HEIGHT_LOGICAL);
            const PAGE_GAP_EDITOR = 24; // Must match editor's PAGE_GAP

            // Use a small epsilon (subtract 1px) to prevent 1.0001 triggers for floating point variance
            // FIX: Respect minPages so manually added pages are included in PDF
            // FIX: Account for PAGE_GAP in contentHeightRef to prevent inflation (e.g. 2 pages = 2010px -> 3 PDF pages)
            const calculatedPages = Math.ceil((logicalContentHeight + PAGE_GAP_EDITOR) / (PAGE_HEIGHT_LOGICAL + PAGE_GAP_EDITOR));
            const numPages = Math.min(MAX_PAGES, Math.max(minPages || 1, calculatedPages));

            // Calculate Scale Factor (Logical Px -> PDF Pts)
            const RENDER_SCALE = A4_W_PTS / LOGICAL_PAGE_W;

            // Dummy Canvas for measureText delegation
            const dummyCanvas = document.createElement('canvas');
            const dummyCtx = dummyCanvas.getContext('2d');

            for (let i = 0; i < numPages; i++) {
                // Create PDF Page
                const pdfPage = pdfDoc.addPage([A4_W_PTS, A4_H_PTS]);

                // Create Adapter (pass pdfDoc for image embedding)
                const adapter = new PdfCanvasAdapter(pdfPage, fonts, dummyCtx, pdfDoc);

                // Setup Transform
                // 1. Scale Visual -> PDF
                adapter.scale(RENDER_SCALE, RENDER_SCALE);

                // 2. Translate for page offset (in logical coordinates)
                const offsetYLogic = i * (PAGE_HEIGHT_LOGICAL + PAGE_GAP_EDITOR);
                adapter.translate(0, -offsetYLogic);

                // Render via redrawCanvas
                // Render at 100% zoom (logical coordinates)
                // PASS 1: BACKGROUND (Gradients/Patterns which might use async images)
                redrawCanvas(adapter, {
                    zoomLevel: 1,
                    scale: 1,
                    pageIndex: i,
                    overridePageHeight: PAGE_HEIGHT_LOGICAL,
                    renderPhase: 'background'
                });

                // Process queued background images immediately so they are written to PDF stream BEFORE text
                await adapter.processImageQueue();

                // PASS 2: CONTENT (Text, Shapes, etc.)
                redrawCanvas(adapter, {
                    zoomLevel: 1,
                    scale: 1,
                    pageIndex: i,
                    overridePageHeight: PAGE_HEIGHT_LOGICAL,
                    renderPhase: 'content'
                });

                // Process queued images (async)
                await adapter.processImageQueue();

                // Yield
                await new Promise(r => setTimeout(r, 0));
            }

            // 3. Save
            const pdfBytes = await pdfDoc.save();
            // Reuse ipc if already declared in scope, or just call helper
            const ipcSave = getIpcRenderer();
            if (ipcSave) await ipcSave.invoke('save-pdf-file', filePath, pdfBytes);

        } catch (error) {
            console.error('PDF Gen Error:', error);
            alert('Failed to generate PDF: ' + error.message);
        } finally {
            setIsExporting(false);
        }
    }, [getPageDimensions, redrawCanvas, zoomLevel, noteData]);

    // ============================================
    // AGENTIC API (Exposed to AI Agent via IPC)
    // ============================================
    useEffect(() => {
        window.__noteAgentAPI = {
            addPage: () => {
                setMinPages(prev => Math.min(MAX_PAGES, prev + 1));
                return "Page added.";
            },
            insertPage: (pageIndex) => {
                const shiftY = PAGE_HEIGHT + PAGE_GAP;
                const pageStartY = pageIndex * (PAGE_HEIGHT + PAGE_GAP);
                setObjects(prev => prev.map(obj => {
                    const bounds = getObjectBounds(obj);
                    if (bounds.minY >= pageStartY) {
                        if (obj.type === 'path') {
                            return { ...obj, points: obj.points.map(p => ({ ...p, y: p.y + shiftY })) };
                        }
                        return { ...obj, y: obj.y + shiftY };
                    }
                    return obj;
                }));
                setMinPages(prev => Math.min(MAX_PAGES, prev + 1));
                return `Inserted page at index ${pageIndex}.`;
            },
            deletePage: (pageIndex) => {
                const shiftY = -(PAGE_HEIGHT + PAGE_GAP);
                const pageStartY = pageIndex * (PAGE_HEIGHT + PAGE_GAP);
                const pageEndY = pageStartY + PAGE_HEIGHT;
                setObjects(prev => {
                    const remaining = prev.filter(obj => {
                        const bounds = getObjectBounds(obj);
                        return !(bounds.minY >= pageStartY && bounds.maxY <= pageEndY);
                    });
                    return remaining.map(obj => {
                        const bounds = getObjectBounds(obj);
                        if (bounds.minY >= pageEndY) {
                            if (obj.type === 'path') {
                                return { ...obj, points: obj.points.map(p => ({ ...p, y: p.y + shiftY })) };
                            }
                            return { ...obj, y: obj.y + shiftY };
                        }
                        return obj;
                    });
                });
                setMinPages(prev => Math.max(1, prev - 1));
                return `Deleted page at index ${pageIndex}.`;
            },
            writeNativeText: ({ text, append = true }) => {
                if (!gapBufferRef.current) return "Error: Buffer not ready";
                
                const parseMarkdown = (markdownStr, startOffset) => {
                    let parsedText = "";
                    let parsedStyles = [];
                    let lines = markdownStr.split('\n');
                    let currentOffset = startOffset;
                    
                    for (let i = 0; i < lines.length; i++) {
                        let line = lines[i];
                        let isHeading = false;
                        let fontSize = 18;
                        let bold = false;
                        
                        if (line.startsWith('# ')) {
                            line = line.substring(2);
                            fontSize = 32; bold = true; isHeading = true;
                        } else if (line.startsWith('## ')) {
                            line = line.substring(3);
                            fontSize = 24; bold = true; isHeading = true;
                        } else if (line.startsWith('### ')) {
                            line = line.substring(4);
                            fontSize = 20; bold = true; isHeading = true;
                        }
                        
                        let finalLineText = "";
                        let cursor = 0;
                        let boldRegex = /\*\*(.*?)\*\*/g;
                        let match;
                        
                        while ((match = boldRegex.exec(line)) !== null) {
                            finalLineText += line.substring(cursor, match.index);
                            let boldStart = currentOffset + finalLineText.length;
                            let boldText = match[1];
                            finalLineText += boldText;
                            parsedStyles.push({ start: boldStart, end: boldStart + boldText.length, bold: true, fontSize: isHeading ? fontSize : 18 });
                            cursor = match.index + match[0].length;
                        }
                        finalLineText += line.substring(cursor);
                        
                        if (isHeading) {
                            parsedStyles.push({ start: currentOffset, end: currentOffset + finalLineText.length, bold: true, fontSize });
                        }
                        
                        parsedText += finalLineText + (i < lines.length - 1 ? "\n" : "");
                        currentOffset += finalLineText.length + (i < lines.length - 1 ? 1 : 0);
                    }
                    return { parsedText, parsedStyles };
                };
                
                const pos = append ? gapBufferRef.current.text.length : 0;
                const prefix = (append && pos > 0) ? "\n\n" : "";
                const startOffset = pos + prefix.length;
                
                const { parsedText, parsedStyles } = parseMarkdown(text, startOffset);
                
                gapBufferRef.current.insert(pos, prefix + parsedText);
                setTypedText(gapBufferRef.current.text);
                
                if (parsedStyles.length > 0) {
                    setCharStyles(prev => [...prev, ...parsedStyles]);
                }
                
                return `Inserted ${parsedText.length} characters with native markdown styling.`;
            },
            writeText: ({ text, x, y, width = 200, fontSize = "18", fontColor = "#fff", bold = false, italic = false, underline = false, highlightColor = null }) => {
                const newObj = {
                    id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
                    type: 'textbox',
                    x, y, width,
                    text,
                    fontSize,
                    color: fontColor,
                    bold, italic, underline,
                    highlightColor,
                    fontFamily: 'system-ui, sans-serif'
                };
                setObjects(prev => [...prev, newObj]);
                return newObj.id;
            },
            drawShape: ({ type, x, y, width = 100, height = 100, fill = 'transparent', stroke = '#fff', strokeWidth = 2, rx = 0, ry = 0, angles }) => {
                const newObj = {
                    id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
                    type: 'shape',
                    shapeType: type, // 'rect', 'circle', 'triangle', 'polygon'
                    x, y, width, height,
                    fill, stroke, strokeWidth, rx, ry, angles
                };
                setObjects(prev => [...prev, newObj]);
                return newObj.id;
            },
            drawPath: ({ points, color = '#fff', size = 2, isHighlighter = false, isBezier = false }) => {
                const newObj = {
                    id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
                    type: 'path',
                    points, 
                    color, 
                    size,
                    isHighlighter,
                    isBezier
                };
                setObjects(prev => [...prev, newObj]);
                return newObj.id;
            },
            updateObject: (id, updates) => {
                setObjects(prev => prev.map(obj => obj.id === id ? { ...obj, ...updates } : obj));
                return `Updated object ${id}`;
            },
            deleteObject: (id) => {
                setObjects(prev => prev.filter(obj => obj.id !== id));
                return `Deleted object ${id}`;
            },
            setPageBackground: (pageIndex, options) => {
                if (pageIndex === 'all') {
                    if (options.bgType) setBgStyle(options.bgType);
                    setPageBackgrounds({}); 
                } else {
                    setPageBackgrounds(prev => ({ ...prev, [pageIndex]: { ...prev[pageIndex], ...options } }));
                }
                return `Background set for page ${pageIndex}`;
            }
        };
        return () => { delete window.__noteAgentAPI; };
    }, [setMinPages, setObjects, setPageBackgrounds, setBgStyle, getObjectBounds]);

    return (
        <ErrorBoundary>
            {/* Loading screen is handled by note-loader.html */}

            <div
                className="fixed inset-0 z-50 bg-zinc-900 flex flex-col font-sans select-none"
                style={{ cursor: addingBookmark ? 'grab' : undefined }}
                onMouseMove={handleWindowMouseMove}
                onContextMenu={(e) => e.preventDefault()}
                onMouseDown={() => {
                    // Global click handler for auto-closing menus
                    // We only close if the click is NOT inside a menu (handled by stopPropagation on menus)
                    const anyMenuOpen = showToolsPanel || showSettingsPanel || showObjectList || showBookmarksPanel || pageMenuOpen;
                    if (showToolsPanel) setShowToolsPanel(false);
                    if (showSettingsPanel) setShowSettingsPanel(false);
                    if (showObjectList) setShowObjectList(false);
                    if (showBookmarksPanel) setShowBookmarksPanel(false);
                    if (pageMenuOpen) { setPageMenuOpen(false); setAddPageSubmenu(null); }

                    // Prevent canvas from processing this click as a tool action
                    if (anyMenuOpen) {
                        menuJustClosedRef.current = true;
                        requestAnimationFrame(() => { menuJustClosedRef.current = false; });
                    }
                }}
            >

                {/* Toolbar - auto-hide like Windows taskbar */}
                <div
                    className={`fixed top-0 left-0 right-0 z-[200] transition-transform duration-200 ${toolbarVisible ? 'translate-y-0' : '-translate-y-full'}`}
                    onMouseEnter={handleToolbarEnter}
                    onMouseLeave={handleToolbarLeave}
                    style={{ cursor: 'default' }}
                >

                    <div className="bg-zinc-900/95 backdrop-blur border-b border-zinc-700 px-4 py-2 shadow-lg">
                        <div className="flex items-center justify-between gap-2">
                            {/* Left: Page Counter & Title */}
                            <div className="flex-1 flex items-center gap-2 min-w-0">
                                {/* Page Counter with Menu */}
                                <div className="relative flex items-center">
                                    <div className="flex items-center px-2 py-0.5 text-sm text-zinc-400 bg-zinc-800/50 rounded select-none">
                                        <span>Page {currentPageIndex + 1} / {getTotalPages()}</span>
                                    </div>

                                    {/* Three-dot menu trigger */}
                                    <button
                                        onClick={(e) => { e.stopPropagation(); setPageMenuOpen(!pageMenuOpen); setAddPageSubmenu(null); }}
                                        className="ml-1 p-1 hover:bg-zinc-700 rounded text-zinc-400 hover:text-white transition-colors"
                                        title="Page Options"
                                    >
                                        <MoreHorizontal size={16} />
                                    </button>

                                    {/* Page Menu Dropdown */}
                                    {pageMenuOpen && (
                                        <div
                                            className="absolute top-full left-0 mt-1 bg-zinc-800 border border-zinc-600 rounded-lg shadow-xl z-[300] min-w-[160px] py-1"
                                            onClick={(e) => e.stopPropagation()}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            {/* Add Page - with hover submenu */}
                                            <div
                                                className="relative"
                                                onMouseEnter={() => setAddPageSubmenu('open')}
                                                onMouseLeave={() => setAddPageSubmenu(null)}
                                            >
                                                <button className="w-full px-3 py-2 text-left text-sm text-zinc-300 hover:bg-zinc-700 flex justify-between items-center gap-4">
                                                    <span className="flex items-center gap-2">
                                                        <FilePlus size={14} />
                                                        Add Page
                                                    </span>
                                                    <ChevronDown size={14} className="-rotate-90" />
                                                </button>

                                                {/* Add Page Submenu */}
                                                {/* Add Page Submenu */}
                                                {addPageSubmenu === 'open' && (
                                                    <div className="absolute left-full top-0 pl-2 -ml-1 h-full flex items-start">
                                                        {/* Invisible Bridge (Outer Div padding) ^ */}
                                                        {/* Visible Menu (Inner Div) */}
                                                        <div className="bg-zinc-800 border border-zinc-600 rounded-lg shadow-xl min-w-[180px] py-1">
                                                            {/* At Start */}
                                                            <button
                                                                onClick={() => addPageAt('start')}
                                                                className="w-full px-3 py-2 text-left text-sm text-zinc-300 hover:bg-zinc-700"
                                                            >
                                                                At Start
                                                            </button>

                                                            {/* In Between - only show if more than 1 page */}
                                                            {getTotalPages() > 1 && (
                                                                <div className="px-3 py-2 border-t border-zinc-700">
                                                                    <div className="text-xs text-zinc-500 mb-2">Insert between pages:</div>
                                                                    <div className="flex items-center gap-2">
                                                                        <input
                                                                            type="number"
                                                                            min={1}
                                                                            max={getTotalPages() - 1}
                                                                            value={inBetweenPageStart}
                                                                            onChange={(e) => {
                                                                                const val = Math.max(1, Math.min(getTotalPages() - 1, parseInt(e.target.value) || 1));
                                                                                setInBetweenPageStart(val);
                                                                            }}
                                                                            className="w-14 px-2 py-1 bg-zinc-700 border border-zinc-600 rounded text-sm text-white text-center"
                                                                        />
                                                                        <span className="text-zinc-400">to</span>
                                                                        <div className="w-14 px-2 py-1 bg-zinc-600 border border-zinc-500 rounded text-sm text-zinc-300 text-center">
                                                                            {Math.min(inBetweenPageStart + 1, getTotalPages())}
                                                                        </div>
                                                                        <button
                                                                            onClick={() => addPageAt(inBetweenPageStart)}
                                                                            className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs rounded"
                                                                        >
                                                                            Add
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {/* At End */}
                                                            <button
                                                                onClick={() => addPageAt('end')}
                                                                className="w-full px-3 py-2 text-left text-sm text-zinc-300 hover:bg-zinc-700 border-t border-zinc-700"
                                                            >
                                                                At End
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Delete Page */}
                                            <button
                                                onClick={() => { if (getTotalPages() > 1) { setDeletePageOpen(true); setPageMenuOpen(false); } }}
                                                disabled={getTotalPages() <= 1}
                                                className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 border-t border-zinc-700 ${getTotalPages() <= 1 ? 'text-zinc-600 cursor-not-allowed' : 'text-red-400 hover:bg-zinc-700'}`}
                                            >
                                                <Trash2 size={14} />
                                                Delete Page
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {isEditingTitle ? (
                                    <input
                                        autoFocus
                                        className="ml-2 border-l border-zinc-700 pl-3 bg-transparent text-sm font-medium text-zinc-100 outline-none w-32 focus:w-48 transition-all"
                                        value={editableTitle}
                                        onChange={(e) => setEditableTitle(e.target.value)}
                                        onBlur={handleTitleSave}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') handleTitleSave();
                                            if (e.key === 'Escape') {
                                                setEditableTitle(noteData.title);
                                                setIsEditingTitle(false);
                                            }
                                        }}
                                    />
                                ) : (
                                    <span 
                                        onClick={() => setIsEditingTitle(true)}
                                        className="font-medium truncate max-w-[200px] text-sm text-zinc-300 ml-2 border-l border-zinc-700 pl-3 cursor-pointer hover:text-white transition-colors"
                                        title="Click to rename"
                                    >
                                        {editableTitle.length > 15 ? editableTitle.substring(0, 15) + '...' : editableTitle}
                                    </span>
                                )}
                                <div className="flex items-center gap-2 ml-2 border-l border-zinc-700/50 pl-2">
                                    <span className={`text-[10px] font-bold uppercase tracking-wider select-none ${saveStatus === 'saving' ? 'text-yellow-500' : 'text-emerald-400'}`}>
                                        {saveStatus === 'saving' ? 'Saving...' : 'Saved'}
                                    </span>
                                </div>
                            </div>

                            {/* Center: Tools & Actions */}
                            <div className="flex items-center gap-1">
                                {/* Tools Dropdown */}
                                <div className="relative" data-tool-panel>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setShowToolsPanel(!showToolsPanel);
                                            setShowObjectsPanel(false);
                                            setSelectedObject(null); // Dismiss selection menu
                                        }}
                                        className={`flex items-center gap-1 px-3 py-1.5 rounded transition-colors ${showToolsPanel || activeTool ? 'bg-blue-600 text-white' : 'hover:bg-zinc-700 text-zinc-300'}`}
                                    >
                                        <span className="text-xs font-medium">Tools</span>
                                        {activeTool && ActiveToolIcon && (
                                            <>
                                                <span className="text-blue-200 mx-1">|</span>
                                                <ActiveToolIcon size={14} />
                                            </>
                                        )}
                                        <ChevronDown size={14} className={`ml-1 transition-transform ${showToolsPanel ? 'rotate-180' : ''}`} />
                                    </button>

                                    {showToolsPanel && (
                                        <div
                                            className={`absolute top-full left-1/2 -translate-x-1/2 mt-2 bg-zinc-800 border border-zinc-600 rounded-xl shadow-2xl z-[300] max-h-[calc(100vh-100px)] overflow-y-auto ${isCompact ? 'p-2 w-[260px]' : 'p-3 w-[320px]'}`}
                                            onMouseDown={(e) => e.stopPropagation()} // PROTECT CLICKS
                                        >
                                            <div className={`grid grid-cols-2 ${isCompact ? 'gap-1 mb-1' : 'gap-2 mb-2'}`}>
                                                {[
                                                    { id: 'pen', icon: Pencil, label: 'Pen', action: () => { setActiveTool(prev => prev === 'pen' ? null : 'pen'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'line', icon: LineIcon, label: 'Line', action: () => { setActiveTool(prev => prev === 'line' ? null : 'line'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'rect', icon: Square, label: 'Rectangle', action: () => { setActiveTool(prev => prev === 'rect' ? null : 'rect'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'circle', icon: Circle, label: 'Circle', action: () => { setActiveTool(prev => prev === 'circle' ? null : 'circle'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'triangle', icon: Triangle, label: 'Triangle', action: () => { setActiveTool(prev => prev === 'triangle' ? null : 'triangle'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'bezier', icon: PenTool, label: 'Curve', action: () => { setActiveTool(prev => prev === 'bezier' ? null : 'bezier'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'areaSelect', icon: MousePointer2, label: 'Free Select', action: () => { setActiveTool(prev => prev === 'areaSelect' ? null : 'areaSelect'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'recSelect', icon: BoxSelect, label: 'Rect Select', action: () => { setActiveTool(prev => prev === 'recSelect' ? null : 'recSelect'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'image', icon: Image, label: 'Image', action: () => { handleImageUpload(); /* File dialog blocks */ menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                    { id: 'audio', icon: Mic, label: 'Audio', action: () => { setActiveTool(prev => prev === 'audio' ? null : 'audio'); menuJustClosedRef.current = true; setTimeout(() => { menuJustClosedRef.current = false; }, 50); } },
                                                ].map(toolDef => (
                                                    <ToolBtn
                                                        key={toolDef.id}
                                                        tool={toolDef.id}
                                                        icon={toolDef.icon}
                                                        label={toolDef.label}
                                                        compact={isCompact}
                                                        onClick={toolDef.action}
                                                    />
                                                ))}
                                            </div>

                                            {activeTool && activeTool !== 'areaSelect' && activeTool !== 'recSelect' && <hr className="my-1.5 lg:my-2.5 border-zinc-700" />}

                                            {/* AUDIO TOOL CONTROLS */}
                                            {activeTool === 'audio' && (
                                                <div className="space-y-2 lg:space-y-3 p-1 lg:p-1.5">
                                                    <div className="text-xs lg:text-sm text-zinc-400 font-bold uppercase tracking-wider mb-1.5">Audio Controls</div>

                                                    <button
                                                        onClick={importAudioFile}
                                                        className="w-full bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg px-3 py-2 lg:px-4 lg:py-2.5 text-sm lg:text-base font-medium flex items-center justify-center gap-2.5 mb-2"
                                                    >
                                                        <Download className="w-4 h-4 lg:w-5 lg:h-5" />
                                                        Import Audio File
                                                    </button>

                                                    <div className="border-t border-zinc-700 pt-2 lg:pt-3 space-y-2 lg:space-y-3">
                                                        {isRecording ? (
                                                            <>
                                                                <div className="flex flex-col gap-2 lg:gap-3">
                                                                    <div className="flex gap-2 lg:gap-3">
                                                                        <button
                                                                            onClick={togglePauseRecording}
                                                                            className={`flex-1 ${isPodcastPaused ? 'bg-amber-600 hover:bg-amber-700' : 'bg-zinc-700 hover:bg-zinc-600'} text-white rounded-lg px-3 py-2 lg:px-4 lg:py-2.5 text-sm lg:text-base font-medium flex items-center justify-center gap-2.5 transition-colors`}
                                                                            title={isPodcastPaused ? "Resume Recording" : "Pause Recording"}
                                                                        >
                                                                            {isPodcastPaused ? <Play className="w-4 h-4 lg:w-5 lg:h-5" fill="currentColor" /> : <PauseCircle className="w-4 h-4 lg:w-5 lg:h-5" />}
                                                                            {isPodcastPaused ? 'Resume' : 'Pause'}
                                                                        </button>
                                                                        <button
                                                                            onClick={stopRecording}
                                                                            className="flex-1 bg-red-600 hover:bg-red-700 text-white rounded-lg px-3 py-2 lg:px-4 lg:py-2.5 text-sm lg:text-base font-medium flex items-center justify-center gap-2.5 transition-colors"
                                                                        >
                                                                            <Square className="w-4 h-4 lg:w-5 lg:h-5" fill="currentColor" />
                                                                            <span>Stop</span>
                                                                            <RecordingTimer startTime={recordingStartTime} accumulatedTime={recordingAccumulatedTime} isPaused={isPodcastPaused} />
                                                                        </button>
                                                                    </div>

                                                                    <button
                                                                        onClick={cancelRecording}
                                                                        className="w-full bg-zinc-800 hover:bg-red-900/30 text-zinc-500 hover:text-red-400 border border-zinc-700 hover:border-red-800/50 rounded-lg px-3 py-1.5 lg:px-4 lg:py-2 text-xs lg:text-sm font-medium flex items-center justify-center gap-2 transition-colors"
                                                                        title="Discard Recording"
                                                                    >
                                                                        <X className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                                                                        Discard Recording
                                                                    </button>
                                                                </div>
                                                            </>
                                                        ) : (
                                                            <button
                                                                onClick={() => startRecording(null)}
                                                                className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-3 py-2 lg:px-4 lg:py-2.5 text-sm lg:text-base font-medium flex items-center justify-center gap-2.5 transition-colors"
                                                            >
                                                                <Mic className="w-4 h-4 lg:w-5 lg:h-5" />
                                                                Start Recording
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Tool Settings */}
                                            {/* Tool Settings */}
                                            {activeTool && !['image', 'audio', 'areaSelect', 'recSelect'].includes(activeTool) && (
                                                <div className="space-y-3 lg:space-y-4 p-1 lg:p-1.5">


                                                    {/* SHAPE TOOLS */}
                                                    {['rect', 'circle', 'triangle', 'bezier', 'line'].includes(activeTool) && (
                                                        <div className="space-y-3">
                                                            {/* Margin Section */}
                                                            <div className="space-y-2">
                                                                <div className="text-xs lg:text-sm text-zinc-400 font-bold uppercase tracking-wider">Margin</div>
                                                                <div className="bg-zinc-900/50 p-2 lg:p-2.5 rounded-lg space-y-2">
                                                                    {/* Row 1: Color & Style */}
                                                                    <div className="flex items-center gap-3">
                                                                        <span className="text-xs text-zinc-500">Color</span>
                                                                        <input type="color" value={penColor} onChange={(e) => setPenColor(e.target.value)} className="w-20 h-6 lg:h-7 rounded cursor-pointer border-none bg-transparent p-0" />

                                                                        <div className="flex items-center gap-2">
                                                                            <span className="text-xs text-zinc-500">Style</span>
                                                                            <select value={lineStyle} onChange={(e) => setLineStyle(e.target.value)} className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-300 focus:ring-1 focus:ring-violet-500 outline-none">
                                                                                <option value="solid">Solid</option>
                                                                                <option value="dotted">Dotted</option>
                                                                                <option value="dashed">Dashed</option>
                                                                            </select>
                                                                        </div>
                                                                    </div>

                                                                    {/* Row 2: Size Label */}
                                                                    <div className="flex justify-between text-xs text-zinc-500">
                                                                        <span>Size</span>
                                                                        <span>{penSize}px</span>
                                                                    </div>

                                                                    {/* Row 3: Size Slider */}
                                                                    <input type="range" min={1} max={20} value={penSize} onChange={(e) => setPenSize(parseInt(e.target.value))} className="w-full h-2 lg:h-2.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-violet-500" />
                                                                </div>
                                                            </div>


                                                            {/* Fill Section (Closed Shapes) */}
                                                            {['rect', 'circle', 'triangle'].includes(activeTool) && (
                                                                <div className="pt-2 lg:pt-3 border-t border-zinc-700 space-y-2">
                                                                    <div className="text-xs lg:text-sm text-zinc-400 font-bold uppercase tracking-wider">Fill</div>
                                                                    <div className="flex items-center justify-between gap-3">
                                                                        <label className="flex items-center gap-2 text-xs lg:text-sm cursor-pointer select-none hover:text-white transition-colors w-fit whitespace-nowrap">
                                                                            <input type="checkbox" checked={fillShape} onChange={(e) => setFillShape(e.target.checked)} className="rounded border-zinc-600 bg-zinc-700 text-blue-500 focus:ring-0 w-4 h-4 lg:w-4.5 lg:h-4.5 cursor-pointer" />
                                                                            <span>Fill Shape</span>
                                                                        </label>
                                                                        {fillShape && (
                                                                            <input type="color" value={fillColor} onChange={(e) => setFillColor(e.target.value)} className="flex-1 h-6 lg:h-7 rounded cursor-pointer border-none bg-transparent" />
                                                                        )}
                                                                    </div>
                                                                    {fillShape && (
                                                                        <div className="pt-1.5 lg:pt-2 space-y-1">
                                                                            <div className="flex items-center gap-3">
                                                                                <span className="text-xs text-zinc-500 w-12">Opacity</span>
                                                                                <input type="range" min={0} max={100} step={5} value={fillOpacity} onChange={(e) => setFillOpacity(parseInt(e.target.value))} className="flex-1 h-2 lg:h-2.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
                                                                                <span className="text-xs text-zinc-400 w-9 text-right">{fillOpacity}%</span>
                                                                            </div>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            )}

                                                            {/* Triangle Angles */}
                                                            {activeTool === 'triangle' && (
                                                                <div className="pt-2 lg:pt-3 border-t border-zinc-700 space-y-2 lg:space-y-2.5">
                                                                    <div className="text-xs lg:text-sm text-zinc-400 font-bold">Angles</div>
                                                                    <div className="flex gap-1.5 lg:gap-2">
                                                                        {['a', 'b', 'c'].map((angle) => (
                                                                            <div key={angle} className="space-y-1 lg:space-y-1.5 flex-1">
                                                                                <label className="text-[10px] lg:text-xs text-zinc-500 uppercase font-bold text-center block">{angle}</label>
                                                                                <input type="number" value={triangleAngles[angle]} onChange={(e) => {
                                                                                    const val = parseInt(e.target.value) || 0;
                                                                                    setTriangleAngles(prev => {
                                                                                        let { a, b, c } = prev;
                                                                                        if (angle === 'a') { a = val; c = 180 - a - b; }
                                                                                        else if (angle === 'b') { b = val; c = 180 - a - b; }
                                                                                        else if (angle === 'c') { c = val; a = 180 - b - c; }
                                                                                        return { a, b, c };
                                                                                    });
                                                                                }} className="w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 lg:px-2 lg:py-1.5 text-xs lg:text-sm text-center focus:ring-1 focus:ring-blue-500 outline-none" />
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            )}


                                                        </div>
                                                    )}

                                                    {/* PEN */}
                                                    {activeTool === 'pen' && (
                                                        <>
                                                            <div className="space-y-1.5 lg:space-y-2">
                                                                <div className="text-xs lg:text-sm text-zinc-400 font-bold uppercase tracking-wider">Color</div>
                                                                <div className="flex flex-wrap gap-1.5 lg:gap-2">
                                                                    {colors.map(c => (
                                                                        <button key={c} onClick={() => setPenColor(c)} className={`w-6 h-6 lg:w-8 lg:h-8 rounded-full border-2 transition-transform hover:scale-110 ${penColor === c ? 'border-white ring-1 ring-offset-1 ring-offset-zinc-800 ring-white' : 'border-transparent'}`} style={{ backgroundColor: c }} />
                                                                    ))}
                                                                </div>
                                                                <div className="mt-1.5 lg:mt-2">
                                                                    <RGBInput value={penColor} onChange={setPenColor} label="" />
                                                                </div>
                                                            </div>
                                                            <div className="space-y-1.5 lg:space-y-2">
                                                                <div className="flex justify-between text-xs lg:text-sm text-zinc-400 font-bold uppercase tracking-wider">
                                                                    <span>Size</span>
                                                                    <span>{penSize}px</span>
                                                                </div>
                                                                <input type="range" min={1} max={20} value={penSize} onChange={(e) => setPenSize(+e.target.value)} className="w-full h-2 lg:h-2.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* RECORDING ISLAND (Inline) */}
                                {isRecording && (!showToolsPanel || activeTool !== 'audio') && (
                                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-900 border border-zinc-800 rounded-full shadow-xl animate-in fade-in slide-in-from-left-2 duration-300 mx-2">
                                        <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse ml-1" />
                                        <span className="text-zinc-200 font-mono text-xs font-medium min-w-[32px]">
                                            <RecordingTimer startTime={recordingStartTime} accumulatedTime={recordingAccumulatedTime} isPaused={isPodcastPaused} />
                                        </span>
                                        <div className="h-4 w-px bg-zinc-700" />

                                        <div className="flex items-center gap-1">
                                            <button
                                                onClick={(e) => { e.stopPropagation(); togglePauseRecording(); }}
                                                className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors ${isPodcastPaused ? 'bg-amber-500 text-black hover:bg-amber-400' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`}
                                                title={isPodcastPaused ? "Resume" : "Pause"}
                                            >
                                                {isPodcastPaused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
                                            </button>

                                            <button
                                                onClick={(e) => { e.stopPropagation(); stopRecording(); }}
                                                className="w-7 h-7 flex items-center justify-center rounded-full bg-red-600 hover:bg-red-500 text-white transition-colors"
                                                title="Stop & Save"
                                            >
                                                <Square size={12} fill="currentColor" />
                                            </button>

                                            <button
                                                onClick={(e) => { e.stopPropagation(); cancelRecording(); }}
                                                className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-zinc-800 text-zinc-500 hover:text-red-400 transition-colors"
                                                title="Discard"
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* FORMATTING SHORTCUT PILL */}
                                {isFormattingShortcutEnabled && (
                                    <div className="flex items-center gap-1 mx-1 bg-zinc-800/80 border border-zinc-700 rounded-full p-0.5 shadow-inner">
                                        <button
                                            onClick={(e) => { e.stopPropagation(); applyTextStyle('bold', !isBold); }}
                                            className={`w-7 h-6 rounded-full flex items-center justify-center text-sm font-bold transition-colors ${isBold ? 'bg-indigo-600 text-white shadow-md' : 'text-zinc-400 hover:text-white hover:bg-zinc-700 font-medium'}`}
                                            title="Bold"
                                        >
                                            B
                                        </button>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); applyTextStyle('italic', !isItalic); }}
                                            className={`w-7 h-6 rounded-full flex items-center justify-center text-sm italic transition-colors ${isItalic ? 'bg-purple-600 text-white shadow-md' : 'text-zinc-400 hover:text-white hover:bg-zinc-700 font-medium'}`}
                                            title="Italic"
                                        >
                                            I
                                        </button>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); applyTextStyle('underline', !isUnderline); }}
                                            className={`w-7 h-6 rounded-full flex items-center justify-center text-sm transition-colors ${isUnderline ? 'bg-rose-600 text-white shadow-md' : 'text-zinc-400 hover:text-white hover:bg-zinc-700 font-medium'}`}
                                            title="Underline"
                                        >
                                            <span className="underline decoration-2 underline-offset-2">U</span>
                                        </button>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); applyTextStyle('highlight', !isHighlight); }}
                                            className={`w-7 h-6 rounded-full flex items-center justify-center text-sm font-bold transition-colors ${isHighlight ? 'bg-amber-500 text-white shadow-md' : 'text-zinc-400 hover:text-white hover:bg-zinc-700 font-medium'}`}
                                            title="Highlight"
                                        >
                                            H
                                        </button>
                                    </div>
                                )}

                                {/* Objects Panel Toggle */}
                                <div className="relative" data-objects-panel>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setShowObjectList(!showObjectList); // Toggle state
                                            setShowToolsPanel(false);
                                            setShowSettingsPanel(false);
                                            setShowBookmarksPanel(false);
                                        }}
                                        className={`p-2 rounded transition-colors ${showObjectList ? 'bg-blue-600 text-white' : 'hover:bg-zinc-700 text-zinc-300'}`}
                                        title="Objects"
                                    >
                                        <Layers size={18} />
                                    </button>

                                    {/* Object List Dropdown Menu (Hangs from Toolbar) */}
                                    {showObjectList && (
                                        <div
                                            className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-64 bg-zinc-900 border border-zinc-700/50 rounded-xl shadow-2xl flex flex-col z-[300] animate-in fade-in slide-in-from-top-2 duration-150"
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between">
                                                <h3 className="text-zinc-100 text-sm font-semibold flex items-center gap-2">
                                                    <List size={14} />
                                                    Objects ({objects.length})
                                                </h3>
                                                <button
                                                    onClick={() => setShowObjectList(false)}
                                                    className="p-1 hover:bg-zinc-800 rounded text-zinc-400 hover:text-white"
                                                >
                                                    <X size={14} />
                                                </button>
                                            </div>

                                            <div className="overflow-y-auto max-h-[280px] p-2 styled-scrollbars-dark">
                                                {objects.length === 0 ? (
                                                    <div className="text-zinc-500 text-center py-8 text-xs italic">
                                                        No objects
                                                    </div>
                                                ) : (
                                                    <div className="space-y-3">
                                                        {(() => {
                                                            const PAGE_H = getPageDimensions().height / zoomLevel; // Use actual page height
                                                            const validObjects = objects.filter(o => o && (o.y !== undefined || (o.points && o.points.length > 0) || o.start));
                                                            const grouped = validObjects.reduce((acc, obj, index) => {
                                                                let objY = 0;
                                                                if (obj.y !== undefined && !isNaN(obj.y)) objY = obj.y;
                                                                else if (obj.start && !isNaN(obj.start.y)) objY = obj.start.y;
                                                                else if (obj.points && obj.points[0] && !isNaN(obj.points[0].y)) objY = obj.points[0].y;

                                                                // Ensure objY is valid positive number, default to 0
                                                                if (isNaN(objY) || objY < 0) objY = 0;

                                                                const pageIndex = Math.floor(objY / PAGE_H);
                                                                if (!acc[pageIndex]) acc[pageIndex] = [];
                                                                acc[pageIndex].push({ ...obj, globalIndex: index + 1 });
                                                                return acc;
                                                            }, {});
                                                            const sortedPages = Object.keys(grouped).sort((a, b) => Number(a) - Number(b));
                                                            return sortedPages.map(pageIdx => (
                                                                <div key={pageIdx} className="space-y-1">
                                                                    <div className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider px-1">
                                                                        Page {Number(pageIdx) + 1}
                                                                    </div>
                                                                    <div className="space-y-0.5">
                                                                        {grouped[pageIdx].map((obj) => {
                                                                            const typeName = (obj.type || 'Object').charAt(0).toUpperCase() + (obj.type || 'Object').slice(1);
                                                                            const isSelected = selectedObject?.id === obj.id;
                                                                            return (
                                                                                <div
                                                                                    key={obj.id}
                                                                                    className={`flex items-center justify-between p-1.5 rounded cursor-pointer transition-all ${isSelected ? 'bg-indigo-600/40' : 'hover:bg-zinc-700/50'}`}
                                                                                    onClick={() => {
                                                                                        setSelectedObject(obj);
                                                                                        const bounds = getObjectBounds(obj);
                                                                                        const centerX = (bounds.x + bounds.width / 2) * zoomLevel;
                                                                                        const centerY = (bounds.y + bounds.height / 2) * zoomLevel;
                                                                                        const container = containerRef.current;
                                                                                        if (container) {
                                                                                            container.scrollTo({
                                                                                                left: centerX - container.clientWidth / 2,
                                                                                                top: centerY - container.clientHeight / 2,
                                                                                                behavior: 'smooth'
                                                                                            });
                                                                                        }
                                                                                    }}
                                                                                >
                                                                                    <div className="flex items-center gap-2 overflow-hidden">
                                                                                        <div className="flex-shrink-0 w-5 h-5 rounded bg-indigo-600 flex items-center justify-center text-[9px] font-bold text-white">
                                                                                            {obj.globalIndex}
                                                                                        </div>
                                                                                        <span className="text-[11px] text-zinc-200 truncate">
                                                                                            {typeName}
                                                                                        </span>
                                                                                    </div>
                                                                                    <button
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            setObjects(prev => prev.filter(o => o.id !== obj.id));
                                                                                            if (selectedObject?.id === obj.id) setSelectedObject(null);
                                                                                            record({
                                                                                                type: 'REMOVE_OBJECT',
                                                                                                data: { id: obj.id },
                                                                                                inverse: { object: obj }
                                                                                            });
                                                                                        }}
                                                                                        className="p-0.5 rounded hover:bg-red-500/20 text-red-400 opacity-50 hover:opacity-100 transition-colors"
                                                                                        title="Delete"
                                                                                    >
                                                                                        <Trash2 size={12} />
                                                                                    </button>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            ));
                                                        })()}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Bookmarks */}
                                <div className="relative" data-bookmark-panel>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setShowBookmarksPanel(!showBookmarksPanel);
                                            setShowToolsPanel(false);
                                            setShowSettingsPanel(false);
                                            setShowObjectList(false);
                                        }}
                                        className={`flex items-center gap-1 px-2 py-1.5 rounded transition-colors ${showBookmarksPanel ? 'bg-yellow-500 text-black' : 'hover:bg-zinc-700 text-zinc-300'}`}
                                        title="Bookmarks"
                                    >
                                        {bookmarks.length > 0 ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
                                        <span className="text-xs">{bookmarks.length}</span>
                                    </button>
                                    {showBookmarksPanel && (
                                        <div
                                            className="absolute top-full left-1/2 -translate-x-1/2 mt-2 bg-zinc-800 border border-zinc-600 rounded-xl p-3 w-72 shadow-2xl z-[300] max-h-80 overflow-y-auto styled-scrollbars animate-in fade-in zoom-in-95"
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            <div className="flex items-center justify-between mb-3 pb-2 border-b border-zinc-700">
                                                <span className="font-semibold text-sm text-zinc-200">Bookmarks</span>
                                                <button
                                                    onClick={() => { setAddingBookmark(true); setShowBookmarksPanel(false); }}
                                                    className="text-xs px-2.5 py-1 bg-yellow-500 hover:bg-yellow-400 text-black font-medium rounded-lg transition-colors"
                                                >
                                                    + Add
                                                </button>
                                            </div>
                                            {bookmarks.length === 0 ? (
                                                <p className="text-xs text-zinc-400 text-center py-4">No bookmarks yet</p>
                                            ) : (
                                                <div className="space-y-1">
                                                    {bookmarks.map(bm => (
                                                        <div key={bm.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-zinc-700/50 group text-xs transition-colors">
                                                            {editingBookmarkId === bm.id ? (
                                                                <input
                                                                    autoFocus
                                                                    className="flex-1 bg-zinc-900 border border-zinc-600 rounded px-2 py-1 text-sm mr-2 focus:ring-1 focus:ring-yellow-500 outline-none"
                                                                    defaultValue={bm.label}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter') {
                                                                            setBookmarks(prev => prev.map(b => b.id === bm.id ? { ...b, label: e.target.value } : b));
                                                                            setEditingBookmarkId(null);
                                                                        }
                                                                        if (e.key === 'Escape') setEditingBookmarkId(null);
                                                                    }}
                                                                    onBlur={(e) => {
                                                                        setBookmarks(prev => prev.map(b => b.id === bm.id ? { ...b, label: e.target.value } : b));
                                                                        setEditingBookmarkId(null);
                                                                    }}
                                                                />
                                                            ) : (
                                                                <button
                                                                    onClick={() => {
                                                                        // Scroll to bookmark position
                                                                        const container = document.querySelector('.note-editor-container');
                                                                        if (container) {
                                                                            container.scrollTo({ top: bm.y * zoomLevel - 100, behavior: 'smooth' });
                                                                        }
                                                                        setShowBookmarksPanel(false);
                                                                    }}
                                                                    className="text-left flex-1"
                                                                >
                                                                    <div className="font-medium text-zinc-200">{bm.label}</div>
                                                                    <div className="text-zinc-400">Page {bm.page + 1}</div>
                                                                </button>
                                                            )}
                                                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                                <button onClick={() => setEditingBookmarkId(bm.id)} className="p-1.5 hover:bg-blue-500/20 text-blue-400 rounded" title="Edit">
                                                                    <Pencil size={12} />
                                                                </button>
                                                                <button
                                                                    onClick={() => setBookmarks(prev => prev.filter(b => b.id !== bm.id))}
                                                                    className="p-1.5 hover:bg-red-500/20 text-red-400 rounded"
                                                                    title="Delete"
                                                                >
                                                                    <Trash2 size={12} />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Settings Dropdown */}
                                <div className="h-6 w-px bg-zinc-700 mx-1" />
                                <div className="relative" data-settings-panel>
                                    <button
                                        onClick={() => {
                                            if (!showSettingsPanel) syncPreviewFromCurrent();
                                            setShowSettingsPanel(!showSettingsPanel);
                                            setShowToolsPanel(false);
                                            setShowObjectsPanel(false);
                                            setSelectedObject(null); // Dismiss selection menu
                                        }}
                                        className={`flex items-center gap-1 px-2 py-1.5 rounded transition-colors ${showSettingsPanel ? 'bg-blue-600 text-white' : 'hover:bg-zinc-700 text-zinc-300'}`}
                                        title="Text Settings"
                                    >
                                        <Settings size={16} />
                                        <ChevronDown size={12} className={`transition-transform ${showSettingsPanel ? 'rotate-180' : ''}`} />
                                    </button>


                                    {showSettingsPanel && (
                                        <div
                                            id="settings-panel-container"
                                            className="absolute top-full mt-2 rounded-2xl shadow-2xl z-[300] overflow-y-auto overflow-x-auto styled-scrollbars animate-in fade-in zoom-in-95 duration-200"
                                            style={{
                                                width: 'min(780px, 95vw)',
                                                maxHeight: 'calc(90vh - 60px)',
                                                left: '50%',
                                                transform: 'translateX(-50%)',
                                                background: '#18181b', // Solid Zinc-900
                                                border: '1px solid rgba(255,255,255,0.08)',
                                                boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255,255,255,0.05)'
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >

                                            {/* Wrapper for horizontal scroll on small screens */}
                                            <div className="min-w-[700px] p-6">
                                                {/* Premium Header with Icon */}
                                                <div className="flex items-center gap-3 mb-5 pb-4 border-b border-white/10">
                                                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 via-purple-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-violet-500/30">
                                                        <Type size={20} className="text-white" />
                                                    </div>
                                                    <div>
                                                        <div className="text-base font-bold text-white tracking-tight">Text Settings</div>
                                                        <div className="text-[11px] text-zinc-500 font-medium">Typography & Formatting</div>
                                                    </div>
                                                </div>

                                                {/* Line Spacing & Font Size - Side by Side */}
                                                <div className="grid grid-cols-2 gap-4 mb-5">
                                                    {/* Line Spacing */}
                                                    <div className="p-4 rounded-xl bg-zinc-800/50 border border-white/[0.06] hover:border-white/10 transition-colors">
                                                        <div className="flex items-center justify-between mb-3">
                                                            <div className="flex items-center gap-2">
                                                                <div className="w-1 h-4 rounded-full bg-gradient-to-b from-cyan-400 to-blue-500" />
                                                                <span className="text-sm font-semibold text-zinc-200">Line Spacing</span>
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                {/* Apply To Dropdown Button */}
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.preventDefault();
                                                                        e.stopPropagation();
                                                                        if (lineSpacingMenuPos) {
                                                                            setLineSpacingMenuPos(null);
                                                                        } else {
                                                                            const rect = e.currentTarget.getBoundingClientRect();
                                                                            setLineSpacingMenuPos({
                                                                                top: rect.bottom + 8,
                                                                                left: rect.left,
                                                                                width: 160
                                                                            });
                                                                        }
                                                                    }}
                                                                    className={`flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-white rounded-md transition-colors whitespace-nowrap ${lineSpacingMenuPos ? 'bg-cyan-500' : 'bg-cyan-600 hover:bg-cyan-500'
                                                                        }`}
                                                                >
                                                                    <span>Apply to</span>
                                                                    <ChevronDown size={12} className={`transition-transform duration-200 ${lineSpacingMenuPos ? 'rotate-180' : ''}`} />
                                                                </button>

                                                                {/* Portal for Dropdown */}
                                                                {lineSpacingMenuPos && createPortal(
                                                                    <>
                                                                        <div className="fixed inset-0 z-[10000]" onClick={() => setLineSpacingMenuPos(null)} />
                                                                        <div
                                                                            className="fixed z-[10001] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl p-1.5 animate-in fade-in zoom-in-95 duration-100"
                                                                            style={{
                                                                                top: lineSpacingMenuPos.top,
                                                                                left: lineSpacingMenuPos.left,
                                                                                width: lineSpacingMenuPos.width
                                                                            }}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                        >
                                                                            {[
                                                                                { id: 'all', label: 'All Pages' },
                                                                                { id: 'current', label: 'Current Page' },
                                                                                { id: 'custom', label: 'Custom' }
                                                                            ].map(mode => (
                                                                                <div key={mode.id}>
                                                                                    <button
                                                                                        onClick={() => {
                                                                                            setLineSpacingApplyMode(mode.id);
                                                                                            if (mode.id !== 'custom') {
                                                                                                setLineSpacingMenuPos(null);
                                                                                            }
                                                                                        }}
                                                                                        className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-between ${lineSpacingApplyMode === mode.id
                                                                                            ? 'bg-cyan-500/10 text-cyan-400'
                                                                                            : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                                                                                            }`}
                                                                                    >
                                                                                        {mode.label}
                                                                                        {lineSpacingApplyMode === mode.id && <Check size={14} />}
                                                                                    </button>
                                                                                    {mode.id === 'custom' && lineSpacingApplyMode === 'custom' && (
                                                                                        <div className="mt-1 pl-2 border-l border-zinc-700 ml-3 space-y-1 max-h-[200px] overflow-y-auto styled-scrollbars animate-in fade-in slide-in-from-top-1">
                                                                                            {Array.from({ length: Math.max(1, Math.ceil((contentHeightRef.current || (getPageDimensions().height / zoomLevel)) / ((getPageDimensions().height / zoomLevel)))) }).map((_, idx) => (
                                                                                                <label key={idx} className="flex items-center gap-3 px-2 py-1.5 rounded hover:bg-white/5 cursor-pointer group transition-colors">
                                                                                                    <div className="relative flex items-center">
                                                                                                        <input
                                                                                                            type="checkbox"
                                                                                                            checked={customLineSpacingPages.has(idx)}
                                                                                                            onChange={(e) => {
                                                                                                                const newSet = new Set(customLineSpacingPages);
                                                                                                                if (e.target.checked) newSet.add(idx);
                                                                                                                else newSet.delete(idx);
                                                                                                                setCustomLineSpacingPages(newSet);
                                                                                                            }}
                                                                                                            className="peer w-3.5 h-3.5 rounded border-zinc-600 bg-zinc-800 text-cyan-500 focus:ring-0 focus:ring-offset-0 checked:bg-cyan-500 checked:border-cyan-500 transition-all"
                                                                                                        />
                                                                                                    </div>
                                                                                                    <span className={`text-xs font-medium transition-colors ${customLineSpacingPages.has(idx) ? 'text-cyan-100' : 'text-zinc-400 group-hover:text-zinc-300'}`}>
                                                                                                        Page {idx + 1}
                                                                                                    </span>
                                                                                                </label>
                                                                                            ))}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    </>,
                                                                    document.body
                                                                )}

                                                                <span className="text-sm font-bold text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-3 py-1 rounded-lg shadow-sm">
                                                                    {((lineSpacingApplyMode === 'all' ? lineHeight : (lineSpacingApplyMode === 'current' ? (pageBackgrounds[Math.floor((containerRef.current?.scrollTop || 0) / ((getPageDimensions().height / zoomLevel) + PAGE_GAP))]?.lineHeight || lineHeight) : lineHeight)) / ((window.screen?.width || 1920) / 210)).toFixed(1)}mm
                                                                </span>
                                                                <button
                                                                    onClick={() => {
                                                                        const defaultVal = 31;
                                                                        if (lineSpacingApplyMode === 'all') {
                                                                            setLineHeight(defaultVal);
                                                                            setPageBackgrounds(prev => {
                                                                                const next = { ...prev };
                                                                                Object.keys(next).forEach(k => delete next[k].lineHeight);
                                                                                return next;
                                                                            });
                                                                        } else if (lineSpacingApplyMode === 'current') {
                                                                            const pIdx = Math.floor((containerRef.current?.scrollTop || 0) / ((getPageDimensions().height / zoomLevel) + PAGE_GAP));
                                                                            setPageBackgrounds(prev => ({
                                                                                ...prev,
                                                                                [pIdx]: { ...prev[pIdx], lineHeight: defaultVal }
                                                                            }));
                                                                        } else {
                                                                            setPageBackgrounds(prev => {
                                                                                const next = { ...prev };
                                                                                customLineSpacingPages.forEach(pIdx => {
                                                                                    next[pIdx] = { ...next[pIdx], lineHeight: defaultVal };
                                                                                });
                                                                                return next;
                                                                            });
                                                                        }
                                                                        if (fontSize > defaultVal) setFontSize(defaultVal);
                                                                    }}
                                                                    className="text-[10px] px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-400 hover:text-white rounded-md transition-all duration-200"
                                                                >
                                                                    Default
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <input
                                                            type="range"
                                                            min={16}
                                                            max={100}
                                                            step={1}
                                                            value={
                                                                lineSpacingApplyMode === 'all' ? lineHeight :
                                                                    lineSpacingApplyMode === 'current' ? (pageBackgrounds[Math.floor((containerRef.current?.scrollTop || 0) / ((getPageDimensions().height / zoomLevel) + PAGE_GAP))]?.lineHeight || lineHeight) :
                                                                        lineHeight
                                                            }
                                                            onChange={(e) => {
                                                                const newLH = parseInt(e.target.value);
                                                                if (lineSpacingApplyMode === 'all') {
                                                                    setLineHeight(newLH);
                                                                    setPageBackgrounds(prev => {
                                                                        const next = { ...prev };
                                                                        Object.keys(next).forEach(k => delete next[k].lineHeight);
                                                                        return next;
                                                                    });
                                                                } else if (lineSpacingApplyMode === 'current') {
                                                                    const pIdx = Math.floor((containerRef.current?.scrollTop || 0) / ((getPageDimensions().height / zoomLevel) + PAGE_GAP));
                                                                    setPageBackgrounds(prev => ({
                                                                        ...prev,
                                                                        [pIdx]: { ...prev[pIdx], lineHeight: newLH }
                                                                    }));
                                                                } else {
                                                                    setPageBackgrounds(prev => {
                                                                        const next = { ...prev };
                                                                        customLineSpacingPages.forEach(pIdx => {
                                                                            next[pIdx] = { ...next[pIdx], lineHeight: newLH };
                                                                        });
                                                                        return next;
                                                                    });
                                                                }
                                                                if (fontSize > newLH) setFontSize(newLH);
                                                            }}
                                                            className="w-full h-2.5 bg-zinc-700 rounded-full accent-cyan-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-cyan-400 [&::-webkit-slider-thumb]:to-blue-500 [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-cyan-500/30 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                        />


                                                    </div>

                                                    {/* Font Size */}
                                                    <div className="p-4 rounded-xl bg-zinc-800/50 border border-white/[0.06] hover:border-white/10 transition-colors">
                                                        <div className="flex items-center justify-between mb-3">
                                                            <div className="flex items-center gap-2">
                                                                <div className="w-1 h-4 rounded-full bg-gradient-to-b from-amber-400 to-orange-500" />
                                                                <span className="text-sm font-semibold text-zinc-200">Font Size</span>
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-xs font-semibold text-zinc-400 bg-zinc-900 border border-white/5 px-2.5 py-1 rounded">
                                                                    Max: {(lineHeight / ((window.screen?.width || 1920) / 210)).toFixed(1)}mm
                                                                </span>
                                                                <span className="text-sm font-bold text-amber-400 bg-amber-500/10 border border-amber-500/20 px-3 py-1 rounded-lg shadow-sm">
                                                                    {(fontSize / ((window.screen?.width || 1920) / 210)).toFixed(1)}mm
                                                                </span>
                                                                <button
                                                                    onClick={() => setFontSize(18)}
                                                                    className="text-[10px] px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-400 hover:text-white rounded-md transition-all duration-200"
                                                                >
                                                                    Default
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <input
                                                            type="range"
                                                            min={8}
                                                            max={lineHeight}
                                                            value={fontSize}
                                                            onChange={(e) => setFontSize(parseInt(e.target.value))}
                                                            className="w-full h-2.5 bg-zinc-700 rounded-full accent-amber-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-amber-400 [&::-webkit-slider-thumb]:to-orange-500 [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-amber-500/30 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                        />
                                                    </div>
                                                </div>

                                                {/* Font Colour & Font Family - Side by Side */}
                                                <div className="grid grid-cols-2 gap-4 mb-5">
                                                    {/* Font Colour */}
                                                    <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] hover:border-white/10 transition-colors">
                                                        <div className="flex items-center gap-2 mb-3">
                                                            <div className="w-1 h-4 rounded-full bg-gradient-to-b from-rose-400 to-pink-500" />
                                                            <span className="text-sm font-semibold text-zinc-200">Font Colour</span>
                                                        </div>
                                                        <RGBInput value={fontColor} onChange={setFontColor} />
                                                    </div>

                                                    {/* Font Family - Custom Dropdown using Portal */}
                                                    <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] hover:border-white/10 transition-colors relative">
                                                        <div className="flex items-center gap-2 mb-3">
                                                            <div className="w-1 h-4 rounded-full bg-gradient-to-b from-emerald-400 to-teal-500" />
                                                            <span className="text-sm font-semibold text-zinc-200">Font Family</span>
                                                        </div>

                                                        {/* Font Dropdown Button */}
                                                        <button
                                                            id="font-family-dropdown-btn"
                                                            onMouseDown={(e) => {
                                                                e.preventDefault();
                                                                const btn = e.currentTarget;

                                                                if (fontMenuPos) {
                                                                    setFontMenuPos(null);
                                                                } else {
                                                                    const rect = btn.getBoundingClientRect();
                                                                    const spaceBelow = window.innerHeight - rect.bottom;
                                                                    const top = spaceBelow < 300 ? Math.min(rect.bottom + 8, window.innerHeight - 300) : rect.bottom + 8;
                                                                    setFontMenuPos({
                                                                        top: top,
                                                                        left: rect.left,
                                                                        width: rect.width
                                                                    });
                                                                }
                                                            }}
                                                            className="w-full bg-zinc-800/80 border border-white/10 rounded-lg px-3 py-2.5 text-sm text-zinc-200 flex items-center justify-between hover:bg-zinc-800 transition-colors"
                                                        >
                                                            <span className="truncate mr-2" style={{ fontFamily }}>{fontFamily}</span>
                                                            <ChevronDown size={14} className={`text-zinc-500 transition-transform ${fontMenuPos ? 'rotate-180' : ''}`} />
                                                        </button>

                                                        {/* Font Menu rendered via Portal (No Overlay - using global listeners) */}
                                                        {fontMenuPos && createPortal(
                                                            <>
                                                                {/* Dropdown Menu */}
                                                                <div
                                                                    className="portal-dropdown-menu fixed z-[10001] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-y-auto p-1.5 styled-scrollbars"
                                                                    style={{
                                                                        top: fontMenuPos.top,
                                                                        left: fontMenuPos.left,
                                                                        width: fontMenuPos.width,
                                                                        height: 'auto'
                                                                    }}
                                                                    onClick={(e) => e.stopPropagation()}
                                                                >
                                                                    {[
                                                                        "Segoe UI", "Arial", "Times New Roman", "Georgia", "Courier New", "Verdana", "Tahoma", "Trebuchet MS",
                                                                        "Helvetica", "Gill Sans", "Garamond", "Comic Sans MS", "Impact", "Lucida Console",
                                                                        "Palatino Linotype", "Arial Black", "Franklin Gothic Medium", "Calibri", "Cambria", "Roboto", "Open Sans"
                                                                    ].sort().map((font) => (
                                                                        <button
                                                                            key={font}
                                                                            onClick={() => {
                                                                                applyTextStyle('fontFamily', font);
                                                                                setFontMenuPos(null);
                                                                            }}
                                                                            className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-between ${fontFamily === font ? 'bg-emerald-500/10 text-emerald-400' : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'}`}
                                                                            style={{ fontFamily: font }}
                                                                        >
                                                                            {font}
                                                                            {fontFamily === font && <Check size={14} />}
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            </>,
                                                            document.body
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Text Formatting */}
                                                <div className="mb-5 p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] hover:border-white/10 transition-colors">
                                                    <div className="flex items-center justify-between mb-3">
                                                        <div className="flex items-center gap-2">
                                                            <div className="w-1 h-4 rounded-full bg-gradient-to-b from-indigo-400 to-purple-500" />
                                                            <span className="text-sm font-semibold text-zinc-200">Text Formatting</span>
                                                        </div>
                                                        <button 
                                                            onClick={() => setIsFormattingShortcutEnabled(!isFormattingShortcutEnabled)}
                                                            className="text-xs px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-colors border border-white/5 hover:border-white/10"
                                                        >
                                                            {isFormattingShortcutEnabled ? "Remove Shortcut from Toolbar" : "Add Shortcut to Toolbar"}
                                                        </button>
                                                    </div>
                                                    <div className="flex gap-3">
                                                        <button
                                                            onClick={() => applyTextStyle('bold', !isBold)}
                                                            className={`flex-1 px-4 py-3 rounded-xl text-base font-bold transition-all duration-200 flex items-center justify-center ${isBold
                                                                ? 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-500/30 scale-[1.02]'
                                                                : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white border border-white/5 hover:border-white/10'
                                                                }`}
                                                            title="Bold"
                                                        >
                                                            B
                                                        </button>
                                                        <button
                                                            onClick={() => applyTextStyle('italic', !isItalic)}
                                                            className={`flex-1 px-4 py-3 rounded-xl text-base transition-all duration-200 flex items-center justify-center ${isItalic
                                                                ? 'bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-lg shadow-violet-500/30 scale-[1.02]'
                                                                : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white border border-white/5 hover:border-white/10'
                                                                }`}
                                                            title="Italic"
                                                        >
                                                            <span className="italic">I</span>
                                                        </button>
                                                        <button
                                                            onClick={() => applyTextStyle('underline', !isUnderline)}
                                                            className={`flex-1 px-4 py-3 rounded-xl text-base transition-all duration-200 flex items-center justify-center ${isUnderline
                                                                ? 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-lg shadow-rose-500/30 scale-[1.02]'
                                                                : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white border border-white/5 hover:border-white/10'
                                                                }`}
                                                            title="Underline"
                                                        >
                                                            <span className="underline decoration-2 underline-offset-4">U</span>
                                                        </button>
                                                        <button
                                                            onClick={() => applyTextStyle('highlight', !isHighlight)}
                                                            className={`flex-1 px-4 py-3 rounded-xl text-base transition-all duration-200 flex items-center justify-center ${isHighlight
                                                                ? 'bg-gradient-to-br from-yellow-400 to-amber-500 text-white shadow-lg shadow-amber-500/30 scale-[1.02]'
                                                                : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white border border-white/5 hover:border-white/10'
                                                                }`}
                                                            title="Highlight"
                                                        >
                                                            <span className="font-bold">H</span>
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Gradient Divider */}
                                                <div className="h-px bg-gradient-to-r from-transparent via-white/10 to-transparent my-6" />

                                                {/* Background Style Section - Modern Header */}
                                                <div className="flex items-center gap-3 mb-5">
                                                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center shadow-lg shadow-sky-500/30">
                                                        <Layers size={18} className="text-white" />
                                                    </div>
                                                    <div>
                                                        <div className="text-base font-bold text-white tracking-tight">Background Style</div>
                                                        <div className="text-[11px] text-zinc-500 font-medium">Page Appearance</div>
                                                    </div>
                                                </div>

                                                <div className="flex gap-4">
                                                    {/* Column 1: Background Type Selector - Modern Cards */}
                                                    <div className="flex flex-col gap-2 min-w-[120px]">
                                                        {[
                                                            { type: 'solid', icon: <Square size={14} fill="currentColor" />, color: 'from-red-500 to-rose-600', shadow: 'shadow-rose-500/20' },
                                                            { type: 'gradient', icon: <Circle size={14} />, color: 'from-emerald-500 to-teal-600', shadow: 'shadow-emerald-500/20' },
                                                            { type: 'pattern', icon: <Grid size={14} />, color: 'from-blue-500 to-indigo-600', shadow: 'shadow-blue-500/20' }
                                                        ].map(({ type, icon, color, shadow }) => (
                                                            <button
                                                                key={type}
                                                                onClick={() => setPreviewBgStyle(type)}
                                                                className={`px-4 py-3 rounded-xl text-sm capitalize text-left flex items-center gap-3 transition-all duration-200 ${previewBgStyle === type
                                                                    ? `bg-gradient-to-r ${color} text-white shadow-lg ${shadow} scale-[1.02] font-semibold border border-transparent`
                                                                    : 'bg-zinc-800/50 text-zinc-400 hover:bg-zinc-700 hover:text-white border border-white/5 hover:border-white/10'
                                                                    }`}
                                                            >
                                                                {icon}
                                                                {type}
                                                            </button>
                                                        ))}
                                                    </div>

                                                    {/* Column 2: Type-Specific Options */}
                                                    <div className="flex-1 min-w-[180px] space-y-2">
                                                        {/* Solid Color Controls */}
                                                        {previewBgStyle === 'solid' && (
                                                            <div className="space-y-3">
                                                                <RGBInput
                                                                    value={previewBgColor}
                                                                    onChange={setPreviewBgColor}
                                                                    label="Colour"
                                                                />
                                                                {/* Intensity Slider */}
                                                                <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                    <div className="flex justify-between items-center mb-2">
                                                                        <div className="flex items-center gap-2">
                                                                            <div className="w-1 h-3 rounded-full bg-gradient-to-b from-violet-400 to-purple-500" />
                                                                            <span className="text-xs font-semibold text-zinc-300">Intensity</span>
                                                                        </div>
                                                                        <span className="text-sm font-bold text-violet-400 bg-violet-500/10 border border-violet-500/20 px-2 py-0.5 rounded">{Math.round(previewBgOpacity * 100)}%</span>
                                                                    </div>
                                                                    <input
                                                                        type="range"
                                                                        min="0"
                                                                        max="1"
                                                                        step="0.05"
                                                                        value={previewBgOpacity}
                                                                        onChange={(e) => setPreviewBgOpacity(parseFloat(e.target.value))}
                                                                        className="w-full h-2 bg-zinc-700 rounded-full accent-violet-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-violet-400 [&::-webkit-slider-thumb]:to-purple-500 [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-violet-500/30 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                    />
                                                                </div>
                                                            </div>
                                                        )}

                                                        {/* Gradient Controls */}
                                                        {previewBgStyle === 'gradient' && (
                                                            <div className="space-y-3">
                                                                {/* Preset Selector */}
                                                                <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                    <div className="flex items-center gap-2 mb-2">
                                                                        <div className="w-1 h-3 rounded-full bg-gradient-to-b from-emerald-400 to-teal-500" />
                                                                        <span className="text-xs font-semibold text-zinc-300">Preset</span>
                                                                    </div>
                                                                    <select
                                                                        value={previewGradientPreset}
                                                                        onChange={(e) => {
                                                                            const preset = e.target.value;
                                                                            setPreviewGradientPreset(preset);
                                                                            setPreviewGradientTheme(getPresetDefaultTheme(preset));
                                                                        }}
                                                                        className="w-full bg-zinc-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-200 outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/20 cursor-pointer transition-all"
                                                                    >
                                                                        <option value="simple">Custom Colors</option>
                                                                        <option value="nightSky">Night Sky</option>
                                                                        <option value="sunsetGlow">Sunset Glow</option>
                                                                        <option value="oceanWaves">Ocean Waves</option>
                                                                        <option value="tropical">Tropical</option>
                                                                        <option value="pastelDream">Pastel Dream</option>
                                                                    </select>
                                                                </div>

                                                                {previewGradientPreset === 'simple' ? (
                                                                    <div className="space-y-2">
                                                                        <RGBInput value={previewGradientStart} onChange={setPreviewGradientStart} label="Start Color" />
                                                                        <RGBInput value={previewGradientEnd} onChange={setPreviewGradientEnd} label="End Color" />
                                                                    </div>
                                                                ) : (
                                                                    <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                        <div className="flex justify-between items-center mb-2">
                                                                            <div className="flex items-center gap-2">
                                                                                <div className="w-1 h-3 rounded-full bg-gradient-to-b from-emerald-400 to-teal-500" />
                                                                                <span className="text-xs font-semibold text-zinc-300">Theme Colour</span>
                                                                            </div>
                                                                            <button
                                                                                onClick={() => setPreviewGradientTheme(getPresetDefaultTheme(previewGradientPreset))}
                                                                                className="text-[10px] px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-400 hover:text-white rounded-md transition-all"
                                                                            >Default</button>
                                                                        </div>
                                                                        <RGBInput value={previewGradientTheme} onChange={setPreviewGradientTheme} />
                                                                    </div>
                                                                )}

                                                                {/* Angle Slider */}
                                                                <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                    <div className="flex justify-between items-center mb-2">
                                                                        <div className="flex items-center gap-2">
                                                                            <div className="w-1 h-3 rounded-full bg-gradient-to-b from-emerald-400 to-teal-500" />
                                                                            <span className="text-xs font-semibold text-zinc-300">Angle</span>
                                                                        </div>
                                                                        <span className="text-sm font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded">{previewGradientAngle}°</span>
                                                                    </div>
                                                                    <input
                                                                        type="range"
                                                                        min={0}
                                                                        max={360}
                                                                        value={previewGradientAngle}
                                                                        onChange={(e) => setPreviewGradientAngle(parseInt(e.target.value))}
                                                                        className="w-full h-2 bg-zinc-700 rounded-full accent-emerald-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-emerald-400 [&::-webkit-slider-thumb]:to-teal-500 [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-emerald-500/30 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                    />
                                                                </div>

                                                                {/* Intensity Slider */}
                                                                <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                    <div className="flex justify-between items-center mb-2">
                                                                        <div className="flex items-center gap-2">
                                                                            <div className="w-1 h-3 rounded-full bg-gradient-to-b from-violet-400 to-purple-500" />
                                                                            <span className="text-xs font-semibold text-zinc-300">Intensity</span>
                                                                        </div>
                                                                        <span className="text-sm font-bold text-violet-400 bg-violet-500/10 border border-violet-500/20 px-2 py-0.5 rounded">{Math.round(previewBgOpacity * 100)}%</span>
                                                                    </div>
                                                                    <input
                                                                        type="range"
                                                                        min="0"
                                                                        max="1"
                                                                        step="0.05"
                                                                        value={previewBgOpacity}
                                                                        onChange={(e) => setPreviewBgOpacity(parseFloat(e.target.value))}
                                                                        className="w-full h-2 bg-zinc-700 rounded-full accent-violet-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-violet-400 [&::-webkit-slider-thumb]:to-purple-500 [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-violet-500/30 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                    />
                                                                </div>
                                                            </div>
                                                        )}

                                                        {/* Pattern Controls */}
                                                        {previewBgStyle === 'pattern' && (
                                                            <div className="space-y-3">
                                                                {/* Pattern Type Selector */}
                                                                <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                    <div className="flex items-center gap-2 mb-2">
                                                                        <div className="w-1 h-3 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                        <span className="text-xs font-semibold text-zinc-300">Pattern Type</span>
                                                                    </div>
                                                                    <select
                                                                        value={previewPatternType}
                                                                        onChange={(e) => setPreviewPatternType(e.target.value)}
                                                                        className="w-full bg-zinc-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-200 outline-none focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/20 cursor-pointer transition-all"
                                                                    >
                                                                        <option value="dots">Dots</option>
                                                                        <option value="grid">Grid</option>
                                                                        <option value="graphPaper">Graph</option>
                                                                        <option value="lines">Horizontal Lines</option>
                                                                        <option value="verticalLines">Vertical Lines</option>
                                                                        <option value="diagonal">Diagonal Lines</option>
                                                                    </select>
                                                                </div>

                                                                {/* Background Type Toggle */}
                                                                <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                    <div className="flex items-center gap-2 mb-2">
                                                                        <div className="w-1 h-3 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                        <span className="text-xs font-semibold text-zinc-300">Background</span>
                                                                    </div>
                                                                    <div className="flex gap-1.5 bg-zinc-900/50 p-1 rounded-lg border border-white/5">
                                                                        <button
                                                                            onClick={() => setPreviewPatternBgType('solid')}
                                                                            className={`flex-1 py-1.5 px-3 rounded-md text-xs font-medium transition-all ${previewPatternBgType === 'solid'
                                                                                ? 'bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-500/20'
                                                                                : 'text-zinc-400 hover:text-white hover:bg-zinc-700/50'
                                                                                }`}
                                                                        >
                                                                            Solid
                                                                        </button>
                                                                        <button
                                                                            onClick={() => setPreviewPatternBgType('gradient')}
                                                                            className={`flex-1 py-1.5 px-3 rounded-md text-xs font-medium transition-all ${previewPatternBgType === 'gradient'
                                                                                ? 'bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-500/20'
                                                                                : 'text-zinc-400 hover:text-white hover:bg-zinc-700/50'
                                                                                }`}
                                                                        >
                                                                            Gradient
                                                                        </button>
                                                                    </div>

                                                                    {previewPatternBgType === 'solid' ? (
                                                                        <RGBInput value={previewPatternBgColor} onChange={setPreviewPatternBgColor} label="Background Colour" />
                                                                    ) : (
                                                                        <div className="space-y-3 mt-3 p-3 rounded-lg bg-zinc-900/50 border border-white/5">
                                                                            {/* Preset Selector */}
                                                                            <div>
                                                                                <div className="flex items-center gap-2 mb-2">
                                                                                    <div className="w-1 h-2.5 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                                    <span className="text-[11px] font-semibold text-zinc-400">Preset</span>
                                                                                </div>
                                                                                <select
                                                                                    value={previewPatternGradientPreset}
                                                                                    onChange={(e) => {
                                                                                        const preset = e.target.value;
                                                                                        setPreviewPatternGradientPreset(preset);
                                                                                        setPreviewPatternGradientTheme(getPresetDefaultTheme(preset));
                                                                                    }}
                                                                                    className="w-full bg-zinc-800 border border-white/10 rounded-lg px-2.5 py-1.5 text-sm text-zinc-200 outline-none focus:border-blue-500/50 cursor-pointer transition-all"
                                                                                >
                                                                                    <option value="simple">Custom Colors</option>
                                                                                    <option value="nightSky">Night Sky</option>
                                                                                    <option value="sunsetGlow">Sunset Glow</option>
                                                                                    <option value="oceanWaves">Ocean Waves</option>
                                                                                    <option value="tropical">Tropical</option>
                                                                                    <option value="pastelDream">Pastel Dream</option>
                                                                                </select>
                                                                            </div>

                                                                            {previewPatternGradientPreset === 'simple' ? (
                                                                                <div className="space-y-2">
                                                                                    <RGBInput value={previewPatternGradientStart} onChange={setPreviewPatternGradientStart} label="Start Color" />
                                                                                    <RGBInput value={previewPatternGradientEnd} onChange={setPreviewPatternGradientEnd} label="End Color" />
                                                                                </div>
                                                                            ) : (
                                                                                <div>
                                                                                    <div className="flex justify-between items-center mb-2">
                                                                                        <div className="flex items-center gap-2">
                                                                                            <div className="w-1 h-2.5 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                                            <span className="text-[11px] font-semibold text-zinc-400">Theme Colour</span>
                                                                                        </div>
                                                                                        <button
                                                                                            onClick={() => setPreviewPatternGradientTheme(getPresetDefaultTheme(previewPatternGradientPreset))}
                                                                                            className="text-[10px] px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-400 hover:text-white rounded-md transition-all"
                                                                                        >Default</button>
                                                                                    </div>
                                                                                    <RGBInput value={previewPatternGradientTheme} onChange={setPreviewPatternGradientTheme} />
                                                                                </div>
                                                                            )}

                                                                            {/* Angle Slider */}
                                                                            <div>
                                                                                <div className="flex justify-between items-center mb-2">
                                                                                    <div className="flex items-center gap-2">
                                                                                        <div className="w-1 h-2.5 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                                        <span className="text-[11px] font-semibold text-zinc-400">Angle</span>
                                                                                    </div>
                                                                                    <span className="text-xs font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">{previewPatternGradientAngle}°</span>
                                                                                </div>
                                                                                <input
                                                                                    type="range"
                                                                                    min={0}
                                                                                    max={360}
                                                                                    value={previewPatternGradientAngle}
                                                                                    onChange={(e) => setPreviewPatternGradientAngle(parseInt(e.target.value))}
                                                                                    className="w-full h-2 bg-zinc-700 rounded-full accent-blue-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-blue-400 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-blue-500/30 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                                />
                                                                            </div>
                                                                        </div>
                                                                    )}

                                                                    {/* Intensity (Background Opacity) */}
                                                                    <div className="mt-3 pt-3 border-t border-white/5">
                                                                        <div className="flex justify-between items-center mb-2">
                                                                            <div className="flex items-center gap-2">
                                                                                <div className="w-1 h-2.5 rounded-full bg-gradient-to-b from-violet-400 to-purple-500" />
                                                                                <span className="text-[11px] font-semibold text-zinc-400">Intensity</span>
                                                                            </div>
                                                                            <span className="text-xs font-bold text-violet-400 bg-violet-500/10 border border-violet-500/20 px-2 py-0.5 rounded">{Math.round(previewBgOpacity * 100)}%</span>
                                                                        </div>
                                                                        <input
                                                                            type="range"
                                                                            min="0"
                                                                            max="1"
                                                                            step="0.05"
                                                                            value={previewBgOpacity}
                                                                            onChange={(e) => setPreviewBgOpacity(parseFloat(e.target.value))}
                                                                            className="w-full h-2 bg-zinc-700 rounded-full accent-violet-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-violet-400 [&::-webkit-slider-thumb]:to-purple-500 [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-violet-500/30 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                        />
                                                                    </div>
                                                                </div>

                                                                {/* Pattern Colours */}
                                                                <div className="space-y-1">
                                                                    <RGBInput
                                                                        value={previewPatternColor}
                                                                        onChange={setPreviewPatternColor}
                                                                        label={previewPatternType === 'dots' ? 'Dot Colour' : previewPatternType === 'graphPaper' ? 'Primary Line Colour' : 'Line Colour'}
                                                                    />
                                                                    {previewPatternType === 'graphPaper' && (
                                                                        <RGBInput value={previewPatternSecondaryColor} onChange={setPreviewPatternSecondaryColor} label="Minor Line Colour" />
                                                                    )}
                                                                </div>

                                                                {/* Spacing Controls */}
                                                                <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                    <div className="flex items-center gap-2 mb-2">
                                                                        <div className="w-1 h-3 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                        <span className="text-xs font-semibold text-zinc-300">Spacing</span>
                                                                    </div>
                                                                    {(previewPatternType === 'grid' || previewPatternType === 'graphPaper') ? (
                                                                        <div className="flex gap-3">
                                                                            <div className="flex-1">
                                                                                <div className="flex justify-between items-center mb-1">
                                                                                    <span className="text-[11px] text-zinc-400">H</span>
                                                                                    <span className="text-xs font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">{previewPatternSpacingMM}mm</span>
                                                                                </div>
                                                                                <input
                                                                                    type="range" min={1} max={50} step={0.5}
                                                                                    value={previewPatternSpacingMM}
                                                                                    onChange={(e) => setPreviewPatternSpacingMM(parseFloat(e.target.value))}
                                                                                    className="w-full h-2 bg-zinc-700 rounded-full accent-blue-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-blue-400 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                                />
                                                                            </div>
                                                                            <div className="flex-1">
                                                                                <div className="flex justify-between items-center mb-1">
                                                                                    <span className="text-[11px] text-zinc-400">V</span>
                                                                                    <span className="text-xs font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">{previewPatternSpacingVMM}mm</span>
                                                                                </div>
                                                                                <input
                                                                                    type="range" min={1} max={50} step={0.5}
                                                                                    value={previewPatternSpacingVMM}
                                                                                    onChange={(e) => setPreviewPatternSpacingVMM(parseFloat(e.target.value))}
                                                                                    className="w-full h-2 bg-zinc-700 rounded-full accent-blue-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-blue-400 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                                />
                                                                            </div>
                                                                        </div>
                                                                    ) : (
                                                                        <div>
                                                                            <div className="flex justify-between items-center mb-2">
                                                                                <span className="text-xs font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">{previewPatternSpacingMM}mm</span>
                                                                                {previewPatternType === 'lines' && (
                                                                                    <button
                                                                                        onClick={() => {
                                                                                            const screenWidth = window.screen?.width || 1920;
                                                                                            const scaledMmToPx = screenWidth / 210;
                                                                                            const mmSpacing = Math.round((lineHeight / scaledMmToPx) * 10) / 10;
                                                                                            setPreviewPatternSpacingMM(mmSpacing);
                                                                                        }}
                                                                                        className="text-[10px] px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-400 hover:text-white rounded-md transition-all"
                                                                                        title="Sync line spacing with text line height"
                                                                                    >
                                                                                        Align with Text
                                                                                    </button>
                                                                                )}
                                                                            </div>
                                                                            <input
                                                                                type="range"
                                                                                min={0.5}
                                                                                max={50}
                                                                                step={0.5}
                                                                                value={previewPatternSpacingMM}
                                                                                onChange={(e) => setPreviewPatternSpacingMM(parseFloat(e.target.value))}
                                                                                className="w-full h-2 bg-zinc-700 rounded-full accent-blue-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-blue-400 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                            />
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                {/* Line Thickness / Dot Size */}
                                                                <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                    {previewPatternType !== 'dots' ? (
                                                                        <div>
                                                                            <div className="flex justify-between items-center mb-2">
                                                                                <div className="flex items-center gap-2">
                                                                                    <div className="w-1 h-3 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                                    <span className="text-xs font-semibold text-zinc-300">Thickness</span>
                                                                                </div>
                                                                                <div className="flex items-center gap-2">
                                                                                    <span className="text-xs font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">{(previewPatternStrokeWidth * 0.265).toFixed(2)}mm</span>
                                                                                    <button
                                                                                        onClick={() => setPreviewPatternStrokeWidth(1)}
                                                                                        className="text-[10px] px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-400 hover:text-white rounded-md transition-all"
                                                                                    >Default</button>
                                                                                </div>
                                                                            </div>
                                                                            <input
                                                                                type="range" min={0.5} max={8} step={0.5}
                                                                                value={previewPatternStrokeWidth}
                                                                                onChange={(e) => setPreviewPatternStrokeWidth(parseFloat(e.target.value))}
                                                                                className="w-full h-2 bg-zinc-700 rounded-full accent-blue-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-blue-400 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                            />
                                                                        </div>
                                                                    ) : (
                                                                        <div>
                                                                            <div className="flex justify-between items-center mb-2">
                                                                                <div className="flex items-center gap-2">
                                                                                    <div className="w-1 h-3 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                                    <span className="text-xs font-semibold text-zinc-300">Dot Size</span>
                                                                                </div>
                                                                                <div className="flex items-center gap-2">
                                                                                    <span className="text-xs font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">{(previewPatternDotRadius * 0.265).toFixed(2)}mm</span>
                                                                                    <button
                                                                                        onClick={() => setPreviewPatternDotRadius(1)}
                                                                                        className="text-[10px] px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-zinc-400 hover:text-white rounded-md transition-all"
                                                                                    >Default</button>
                                                                                </div>
                                                                            </div>
                                                                            <input
                                                                                type="range" min={0.5} max={8} step={0.5}
                                                                                value={previewPatternDotRadius}
                                                                                onChange={(e) => setPreviewPatternDotRadius(parseFloat(e.target.value))}
                                                                                className="w-full h-2 bg-zinc-700 rounded-full accent-blue-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-blue-400 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                            />
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                {/* Angle for Diagonal */}
                                                                {previewPatternType === 'diagonal' && (
                                                                    <div className="p-3 rounded-lg bg-zinc-800/60 border border-white/5">
                                                                        <div className="flex justify-between items-center mb-2">
                                                                            <div className="flex items-center gap-2">
                                                                                <div className="w-1 h-3 rounded-full bg-gradient-to-b from-blue-400 to-indigo-500" />
                                                                                <span className="text-xs font-semibold text-zinc-300">Angle</span>
                                                                            </div>
                                                                            <span className="text-xs font-bold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">{previewPatternAngle}°</span>
                                                                        </div>
                                                                        <input
                                                                            type="range" min={0} max={180} step={5}
                                                                            value={previewPatternAngle}
                                                                            onChange={(e) => setPreviewPatternAngle(parseInt(e.target.value))}
                                                                            className="w-full h-2 bg-zinc-700 rounded-full accent-blue-500 cursor-pointer appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-gradient-to-br [&::-webkit-slider-thumb]:from-blue-400 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white/20"
                                                                        />
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                        {/* Intensity slider moved to Background section */}

                                                        {/* Export Section */}
                                                        <div className="mt-4 pt-3 border-t border-white/10">
                                                            <div className="flex items-center gap-2 mb-2 text-zinc-200">
                                                                <Download size={16} className="text-green-400" />
                                                                <div className="text-sm font-semibold">Export</div>
                                                            </div>
                                                            <button
                                                                onClick={generatePDF}
                                                                disabled={isExporting}
                                                                className={`w-full py-2 rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-all ${isExporting
                                                                    ? 'bg-zinc-700 text-zinc-500 cursor-not-allowed'
                                                                    : 'bg-green-600 hover:bg-green-700 text-white shadow-lg shadow-green-900/20'
                                                                    }`}
                                                            >
                                                                {isExporting ? (
                                                                    <>
                                                                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                                        <span>Generating...</span>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Download size={16} />
                                                                        <span>Export to PDF</span>
                                                                    </>
                                                                )}
                                                            </button>
                                                            <div className="text-[10px] text-zinc-500 mt-1 text-center">
                                                                Export note as high-quality A4 PDF
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Column 3: Live Preview + Apply Options */}
                                                    <div className="flex flex-col gap-2 min-w-[280px]">
                                                        {/* A4 Aspect Ratio Preview Box - on WHITE base for accurate opacity */}
                                                        <div className="bg-white rounded-lg p-1.5 border-2 border-zinc-500 shadow-lg">
                                                            <div
                                                                className="w-full rounded relative overflow-hidden"
                                                                style={{
                                                                    aspectRatio: '1 / 1.414', // A4 aspect ratio
                                                                    minHeight: '350px',
                                                                }}
                                                            >
                                                                {/* Background Layer - with opacity */}
                                                                <div
                                                                    className="absolute inset-0"
                                                                    style={{
                                                                        opacity: previewBgOpacity,
                                                                        ...(previewBgStyle === 'solid' && {
                                                                            backgroundColor: previewBgColor
                                                                        }),
                                                                        ...(previewBgStyle === 'gradient' && (() => {
                                                                            if (previewGradientPreset === 'simple') {
                                                                                return { background: `linear-gradient(${previewGradientAngle}deg, ${previewGradientStart} 0%, ${previewGradientEnd} 100%)` };
                                                                            }
                                                                            const colours = generateGradientColours(previewGradientTheme, previewGradientPreset, getPresetDefaultTheme(previewGradientPreset));
                                                                            const stops = previewGradientPreset === 'nightSky'
                                                                                ? [0, 50, 100]
                                                                                : previewGradientPreset === 'oceanWaves'
                                                                                    ? [0, 25, 50, 75, 100]
                                                                                    : [0, 20, 40, 60, 80, 100];
                                                                            const gradientStops = colours.map((c, i) => `${c} ${stops[i] || i * 20}%`).join(', ');
                                                                            return { background: `linear-gradient(${previewGradientAngle}deg, ${gradientStops})` };
                                                                        })()),
                                                                        ...(previewBgStyle === 'pattern' && (() => {
                                                                            // Background only (solid or gradient) - pattern is rendered separately
                                                                            if (previewPatternBgType === 'gradient') {
                                                                                let gradientString = '';
                                                                                if (previewPatternGradientPreset === 'simple') {
                                                                                    gradientString = `linear-gradient(${previewPatternGradientAngle}deg, ${previewPatternGradientStart} 0%, ${previewPatternGradientEnd} 100%)`;
                                                                                } else {
                                                                                    const colours = generateGradientColours(previewPatternGradientTheme, previewPatternGradientPreset, getPresetDefaultTheme(previewPatternGradientPreset));
                                                                                    const stops = previewPatternGradientPreset === 'nightSky'
                                                                                        ? [0, 50, 100]
                                                                                        : previewPatternGradientPreset === 'oceanWaves'
                                                                                            ? [0, 25, 50, 75, 100]
                                                                                            : [0, 20, 40, 60, 80, 100];
                                                                                    const gradientStops = colours.map((c, i) => `${c} ${stops[i] || i * 20}%`).join(', ');
                                                                                    gradientString = `linear-gradient(${previewPatternGradientAngle}deg, ${gradientStops})`;
                                                                                }
                                                                                return { backgroundImage: gradientString };
                                                                            } else {
                                                                                return { backgroundColor: previewPatternBgColor };
                                                                            }
                                                                        })())
                                                                    }}
                                                                />
                                                                {/* Pattern Layer - without opacity (on top of background) */}
                                                                {previewBgStyle === 'pattern' && (
                                                                    <div
                                                                        className="absolute inset-0"
                                                                        style={(() => {
                                                                            const patternImage = previewPatternType === 'dots'
                                                                                ? `radial-gradient(circle, ${previewPatternColor} ${previewPatternDotRadius || 1.5}px, transparent ${previewPatternDotRadius || 1.5}px)`
                                                                                : previewPatternType === 'grid'
                                                                                    ? `linear-gradient(${previewPatternColor} ${previewPatternStrokeWidth || 1}px, transparent ${previewPatternStrokeWidth || 1}px), linear-gradient(90deg, ${previewPatternColor} ${previewPatternStrokeWidth || 1}px, transparent ${previewPatternStrokeWidth || 1}px)`
                                                                                    : previewPatternType === 'graphPaper'
                                                                                        ? `repeating-linear-gradient(transparent, transparent ${((previewPatternSpacingVMM || previewPatternSpacingMM || 7) * 3) - (previewPatternStrokeWidth || 1)}px, ${previewPatternColor} ${((previewPatternSpacingVMM || previewPatternSpacingMM || 7) * 3) - (previewPatternStrokeWidth || 1)}px, ${previewPatternColor} ${(previewPatternSpacingVMM || previewPatternSpacingMM || 7) * 3}px), repeating-linear-gradient(90deg, transparent, transparent ${((previewPatternSpacingMM || 7) * 3) - (previewPatternStrokeWidth || 1)}px, ${previewPatternColor} ${((previewPatternSpacingMM || 7) * 3) - (previewPatternStrokeWidth || 1)}px, ${previewPatternColor} ${(previewPatternSpacingMM || 7) * 3}px), repeating-linear-gradient(transparent, transparent ${(((previewPatternSpacingVMM || previewPatternSpacingMM || 7) * 3 / 5) - ((previewPatternStrokeWidth || 1) / 2))}px, ${previewPatternSecondaryColor || '#d4d4d8'} ${(((previewPatternSpacingVMM || previewPatternSpacingMM || 7) * 3 / 5) - ((previewPatternStrokeWidth || 1) / 2))}px, ${previewPatternSecondaryColor || '#d4d4d8'} ${((previewPatternSpacingVMM || previewPatternSpacingMM || 7) * 3 / 5)}px), repeating-linear-gradient(90deg, transparent, transparent ${(((previewPatternSpacingMM || 7) * 3 / 5) - ((previewPatternStrokeWidth || 1) / 2))}px, ${previewPatternSecondaryColor || '#d4d4d8'} ${(((previewPatternSpacingMM || 7) * 3 / 5) - ((previewPatternStrokeWidth || 1) / 2))}px, ${previewPatternSecondaryColor || '#d4d4d8'} ${((previewPatternSpacingMM || 7) * 3 / 5)}px)`
                                                                                        : previewPatternType === 'lines'
                                                                                            ? `repeating-linear-gradient(transparent, transparent ${((previewPatternSpacingMM || 7) * 3) - (previewPatternStrokeWidth || 1)}px, ${previewPatternColor} ${((previewPatternSpacingMM || 7) * 3) - (previewPatternStrokeWidth || 1)}px, ${previewPatternColor} ${(previewPatternSpacingMM || 7) * 3}px)`
                                                                                            : previewPatternType === 'verticalLines'
                                                                                                ? `repeating-linear-gradient(90deg, transparent, transparent ${((previewPatternSpacingMM || 7) * 3) - (previewPatternStrokeWidth || 1)}px, ${previewPatternColor} ${((previewPatternSpacingMM || 7) * 3) - (previewPatternStrokeWidth || 1)}px, ${previewPatternColor} ${(previewPatternSpacingMM || 7) * 3}px)`
                                                                                                : previewPatternType === 'diagonal'
                                                                                                    ? `repeating-linear-gradient(${previewPatternAngle || 45}deg, transparent, transparent ${(previewPatternSpacingMM || 7) * 3}px, ${previewPatternColor} ${(previewPatternSpacingMM || 7) * 3}px, ${previewPatternColor} ${((previewPatternSpacingMM || 7) * 3) + (previewPatternStrokeWidth || 1)}px)`
                                                                                                    : 'none';

                                                                            const patternSize = previewPatternType === 'dots'
                                                                                ? `${(previewPatternSpacingMM || 7) * 3}px ${(previewPatternSpacingMM || 7) * 3}px`
                                                                                : previewPatternType === 'grid'
                                                                                    ? `${previewPatternSpacingMM * 3}px ${(previewPatternSpacingVMM || previewPatternSpacingMM || 7) * 3}px`
                                                                                    : previewPatternType === 'graphPaper'
                                                                                        ? 'auto' // Graph Paper uses repeating-linear-gradient, so size should be auto to allow it to repeat naturally
                                                                                        : 'auto';

                                                                            return {
                                                                                backgroundImage: patternImage !== 'none' ? patternImage : undefined,
                                                                                backgroundSize: patternSize !== 'auto' ? patternSize : undefined
                                                                            };
                                                                        })()}
                                                                    />
                                                                )}
                                                            </div>
                                                        </div>

                                                        {/* Apply Mode Selector */}
                                                        <div className="space-y-1 text-xs">
                                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                                <input
                                                                    type="radio"
                                                                    name="applyMode"
                                                                    checked={bgApplyMode === 'current'}
                                                                    onChange={() => setBgApplyMode('current')}
                                                                    className="w-3 h-3 accent-blue-500"
                                                                />
                                                                <span className="text-zinc-300">Current Page</span>
                                                            </label>
                                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                                <input
                                                                    type="radio"
                                                                    name="applyMode"
                                                                    checked={bgApplyMode === 'all'}
                                                                    onChange={() => setBgApplyMode('all')}
                                                                    className="w-3 h-3 accent-blue-500"
                                                                />
                                                                <span className="text-zinc-300">All Pages</span>
                                                            </label>
                                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                                <input
                                                                    type="radio"
                                                                    name="applyMode"
                                                                    checked={bgApplyMode === 'custom'}
                                                                    onChange={() => setBgApplyMode('custom')}
                                                                    className="w-3 h-3 accent-blue-500"
                                                                />
                                                                <span className="text-zinc-300">Custom</span>
                                                            </label>
                                                        </div>

                                                        {/* Custom Page Selection */}
                                                        {bgApplyMode === 'custom' && (
                                                            <div className="max-h-40 overflow-y-auto bg-zinc-900 rounded p-1 space-y-0.5">
                                                                {Array.from({ length: getTotalPages() }, (_, i) => (
                                                                    <label key={i} className="flex items-center gap-1.5 text-xs cursor-pointer hover:bg-zinc-800 rounded px-1">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={customPageSelection.includes(i)}
                                                                            onChange={(e) => {
                                                                                if (e.target.checked) {
                                                                                    setCustomPageSelection(prev => [...prev, i]);
                                                                                } else {
                                                                                    setCustomPageSelection(prev => prev.filter(p => p !== i));
                                                                                }
                                                                            }}
                                                                            className="w-3 h-3 accent-blue-500"
                                                                        />
                                                                        <span className="text-zinc-300">Page {i + 1}</span>
                                                                    </label>
                                                                ))}
                                                            </div>
                                                        )}

                                                        {/* Apply Button */}
                                                        <button
                                                            onClick={applyBackgroundSettings}
                                                            className="mt-auto px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded transition-colors"
                                                        >
                                                            Apply
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* PREFERENCES & SNAPSHOT SECTION */}
                                                <div className="mt-4 pt-4 border-t border-white/10 flex gap-4 bg-white/5 backdrop-blur-lg rounded-xl p-4 shadow-lg">
                                                    {/* Left: Preferences */}
                                                    {/* Left: Preferences */}
                                                    <div className="w-[35%] pr-4 border-r border-white/10">
                                                        <div className="flex items-center gap-2 mb-3 text-zinc-200">
                                                            <Wrench size={16} className="text-blue-400" />
                                                            <div className="text-sm font-semibold">Preferences</div>
                                                        </div>

                                                        {/* Tool Use & Keep/Dump */}
                                                        <div className="mb-4">
                                                            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">Tool Behaviour</div>
                                                            <div className="space-y-0.5 max-h-40 overflow-y-auto pr-1 styled-scrollbars">
                                                                {Object.entries(toolPreferences)
                                                                    .filter(([tool]) => tool !== 'noiseGenerator')
                                                                    .map(([tool, mode]) => (
                                                                        <div key={tool} className="flex items-center justify-between text-xs py-1 hover:bg-zinc-800/50 rounded px-2 group">
                                                                            <span className="text-zinc-400 font-medium group-hover:text-zinc-200 transition-colors text-xs">
                                                                                {tool === 'recSelect' ? 'Rect Select' :
                                                                                    tool === 'areaSelect' ? 'Free Select' :
                                                                                        tool === 'rect' ? 'Rectangle' :
                                                                                            tool === 'bezier' ? 'Curve' :
                                                                                                tool.charAt(0).toUpperCase() + tool.slice(1)}
                                                                            </span>
                                                                            <div className="flex bg-zinc-900 rounded p-1 border border-white/10">
                                                                                <button
                                                                                    onClick={() => setToolPreferences(prev => ({ ...prev, [tool]: 'keep' }))}
                                                                                    className={`px-2 py-0.5 rounded text-[10px] transition-colors ${mode === 'keep' ? 'bg-emerald-600 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'}`}
                                                                                >
                                                                                    Keep
                                                                                </button>
                                                                                <button
                                                                                    onClick={() => setToolPreferences(prev => ({ ...prev, [tool]: 'dump' }))}
                                                                                    className={`px-2 py-0.5 rounded text-[10px] transition-colors ${mode === 'dump' ? 'bg-amber-600 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'}`}
                                                                                >
                                                                                    Dump
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    ))}
                                                            </div>
                                                        </div>

                                                        {/* Open Note Mode */}
                                                        <div>
                                                            <div className="h-px bg-white/10 my-4" />
                                                            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">Open Note To</div>
                                                            <div className="flex bg-zinc-900 rounded p-1 border border-white/5">
                                                                <button
                                                                    onClick={() => setNoteOpenMode('windowed')}
                                                                    className={`flex-1 py-2 rounded text-sm transition-colors ${noteOpenMode === 'windowed' ? 'bg-indigo-600 text-white shadow-md' : 'text-zinc-400 hover:text-zinc-200'}`}
                                                                >
                                                                    Windowed
                                                                </button>
                                                                <button
                                                                    onClick={() => setNoteOpenMode('fullscreen')}
                                                                    className={`flex-1 py-2 rounded text-sm transition-colors ${noteOpenMode === 'fullscreen' ? 'bg-yellow-500 text-zinc-950 font-bold shadow-md' : 'text-zinc-400 hover:text-zinc-200'}`}
                                                                >
                                                                    Full Screen
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="flex-1 pl-4 flex flex-col">
                                                        <div className="flex flex-col gap-3 mb-2 flex-shrink-0">
                                                            <div className="flex justify-between items-center">
                                                                <div className="flex items-center gap-2 text-zinc-200">
                                                                    <Clock size={16} className="text-emerald-400" />
                                                                    <div className="text-sm font-semibold">Snapshots</div>
                                                                </div>
                                                            </div>

                                                            {/* Take Snapshot Area */}
                                                            {isCreatingSnapshot ? (
                                                                <div className="flex gap-1">
                                                                    <input
                                                                        type="text"
                                                                        value={newSnapshotName}
                                                                        onChange={(e) => setNewSnapshotName(e.target.value)}
                                                                        placeholder="Snapshot name..."
                                                                        autoFocus
                                                                        className="flex-1 bg-zinc-900 border border-blue-500/50 rounded px-3 py-2 text-sm text-white placeholder-zinc-400 outline-none shadow-[0_0_12px_rgba(59,130,246,0.3)]"
                                                                        onKeyDown={(e) => {
                                                                            if (e.key === 'Enter') {
                                                                                const name = newSnapshotName.trim() || `Snapshot ${snapshots.length + 1}`;
                                                                                const newSnapshot = {
                                                                                    id: Date.now().toString(),
                                                                                    name: name,
                                                                                    timestamp: Date.now(),
                                                                                    data: {
                                                                                        objects: JSON.parse(JSON.stringify(objects)),
                                                                                        content: typedText,
                                                                                        bookmarks: JSON.parse(JSON.stringify(bookmarks))
                                                                                    }
                                                                                };
                                                                                setSnapshots(prev => [newSnapshot, ...prev]);
                                                                                setNewSnapshotName('');
                                                                                setIsCreatingSnapshot(false);
                                                                            }
                                                                            if (e.key === 'Escape') {
                                                                                setIsCreatingSnapshot(false);
                                                                                setNewSnapshotName('');
                                                                            }
                                                                        }}
                                                                    />
                                                                    <button
                                                                        onClick={() => {
                                                                            const name = newSnapshotName.trim() || `Snapshot ${snapshots.length + 1}`;
                                                                            const newSnapshot = {
                                                                                id: Date.now().toString(),
                                                                                name: name,
                                                                                timestamp: Date.now(),
                                                                                data: {
                                                                                    objects: JSON.parse(JSON.stringify(objects)),
                                                                                    content: typedText,
                                                                                    bookmarks: JSON.parse(JSON.stringify(bookmarks))
                                                                                }
                                                                            };
                                                                            setSnapshots(prev => [newSnapshot, ...prev]);
                                                                            setNewSnapshotName('');
                                                                            setIsCreatingSnapshot(false);
                                                                        }}
                                                                        className="bg-green-600 hover:bg-green-500 text-white p-1.5 rounded transition-colors shadow-sm flex items-center justify-center aspect-square"
                                                                        title="Confirm Save"
                                                                    >
                                                                        <Check size={14} />
                                                                    </button>
                                                                    <button
                                                                        onClick={() => {
                                                                            setIsCreatingSnapshot(false);
                                                                            setNewSnapshotName('');
                                                                        }}
                                                                        className="bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white p-1.5 rounded transition-colors shadow-sm flex items-center justify-center aspect-square"
                                                                        title="Cancel"
                                                                    >
                                                                        <X size={14} />
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <button
                                                                    onClick={() => {
                                                                        setIsCreatingSnapshot(true);
                                                                        setNewSnapshotName('');
                                                                    }}
                                                                    className="w-full flex items-center justify-center gap-2 bg-yellow-500/10 border border-yellow-500/20 hover:bg-yellow-500/20 hover:border-yellow-500/40 text-yellow-200 hover:text-yellow-100 text-sm py-2 rounded-lg transition-all group"
                                                                    title="Save a snapshot of the current version of the note so that you can later rollback."
                                                                >
                                                                    <Camera size={16} className="group-hover:scale-110 transition-transform" />
                                                                    <span>Take Snapshot</span>
                                                                </button>
                                                            )}
                                                        </div>

                                                        <div className="h-px bg-white/10 my-3" />

                                                        <div className="overflow-y-auto max-h-[220px] pr-1 styled-scrollbars space-y-2 pb-2">
                                                            {snapshots.length === 0 ? (
                                                                <div className="flex flex-col items-center justify-center h-32 text-zinc-500 gap-3 border border-dashed border-white/10 rounded-xl mx-1 bg-white/5">
                                                                    <RotateCcw size={24} className="opacity-40" />
                                                                    <div className="text-sm font-medium">No snapshots yet</div>
                                                                </div>
                                                            ) : (
                                                                snapshots.map(snap => (
                                                                    <div key={snap.id} className="group relative flex items-center justify-between bg-emerald-900/20 border border-emerald-500/30 p-3 rounded-lg hover:bg-emerald-900/40 hover:border-emerald-500/50 transition-all shadow-sm">
                                                                        {editingSnapshotId === snap.id ? (
                                                                            <div className="flex flex-1 items-center gap-1">
                                                                                <input
                                                                                    type="text"
                                                                                    value={editingName}
                                                                                    onChange={(e) => setEditingName(e.target.value)}
                                                                                    className="flex-1 bg-zinc-800 border border-blue-500/30 rounded px-1.5 py-1 text-[11px] text-white outline-none focus:ring-1 focus:ring-blue-500"
                                                                                    autoFocus
                                                                                    onKeyDown={(e) => {
                                                                                        if (e.key === 'Enter') {
                                                                                            setSnapshots(prev => prev.map(s => s.id === snap.id ? { ...s, name: editingName.trim() || s.name } : s));
                                                                                            setEditingSnapshotId(null);
                                                                                        }
                                                                                        if (e.key === 'Escape') {
                                                                                            setEditingSnapshotId(null);
                                                                                        }
                                                                                    }}
                                                                                />
                                                                                <button
                                                                                    onClick={() => {
                                                                                        setSnapshots(prev => prev.map(s => s.id === snap.id ? { ...s, name: editingName.trim() || s.name } : s));
                                                                                        setEditingSnapshotId(null);
                                                                                    }}
                                                                                    className="text-green-400 hover:text-green-300 p-1 hover:bg-zinc-800 rounded"
                                                                                ><Check size={12} /></button>
                                                                                <button
                                                                                    onClick={() => setEditingSnapshotId(null)}
                                                                                    className="text-red-400 hover:text-red-300 p-1 hover:bg-zinc-800 rounded"
                                                                                ><X size={12} /></button>
                                                                            </div>
                                                                        ) : (
                                                                            <div className="min-w-0 flex-1">
                                                                                <div className="text-sm font-medium text-emerald-100 truncate pr-2 group-hover:text-white transition-colors">{snap.name}</div>
                                                                                <div className="text-xs text-emerald-400/80 font-mono mt-0.5 group-hover:text-emerald-300 transition-colors">
                                                                                    {(() => {
                                                                                        const d = new Date(snap.timestamp);
                                                                                        const day = d.getDate();
                                                                                        const suffix = ['th', 'st', 'nd', 'rd'][(day % 10 > 3 || [11, 12, 13].includes(day % 100)) ? 0 : day % 10];
                                                                                        const month = d.toLocaleString('default', { month: 'short' });
                                                                                        const time = d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0');
                                                                                        return `${day}${suffix} ${month}, ${d.getFullYear()} | ${time}`;
                                                                                    })()}
                                                                                </div>
                                                                            </div>
                                                                        )}

                                                                        {/* Hover Actions - 4 Buttons */}
                                                                        {editingSnapshotId !== snap.id && (
                                                                            <div className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 flex gap-1 bg-zinc-950/90 backdrop-blur-sm rounded-md border border-white/10 shadow-lg p-1 transition-all duration-200 translate-x-2 group-hover:translate-x-0 z-10">
                                                                                <button
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        // Stash current work
                                                                                        setPreviewStash({ objects, typedText, bookmarks });
                                                                                        // Load snapshot
                                                                                        setObjects(snap.data.objects || []);
                                                                                        setTypedText(snap.data.content || '');
                                                                                        setBookmarks(snap.data.bookmarks || []);
                                                                                        setNoteContent(prev => ({ ...prev, content: snap.data.content || '' }));
                                                                                        setShowSettingsPanel(false); // Close settings to see preview
                                                                                    }}
                                                                                    className="p-1 hover:bg-blue-500/20 rounded text-zinc-400 hover:text-blue-400 transition-colors"
                                                                                    title="Preview"
                                                                                >
                                                                                    <Eye size={14} />
                                                                                </button>
                                                                                <button
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        if (window.confirm("Rollback to this snapshot? Current unsaved changes will be replaced.")) {
                                                                                            const currentSnapshot = { objects: [...objects], content: typedText };
                                                                                            record({
                                                                                                type: 'SNAPSHOT',
                                                                                                data: { objects: snap.data.objects, text: snap.data.content },
                                                                                                inverse: { objects: currentSnapshot.objects, text: currentSnapshot.content }
                                                                                            });
                                                                                            setObjects(snap.data.objects || []);
                                                                                            setTypedText(snap.data.content || '');
                                                                                            setBookmarks(snap.data.bookmarks || []);
                                                                                            setNoteContent(prev => ({ ...prev, content: snap.data.content || '' }));
                                                                                            // Stay open
                                                                                        }
                                                                                    }}
                                                                                    className="p-1 hover:bg-green-500/20 rounded text-zinc-400 hover:text-green-400 transition-colors"
                                                                                    title="Rollback"
                                                                                >
                                                                                    <RotateCcw size={14} />
                                                                                </button>
                                                                                <button
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        setEditingSnapshotId(snap.id);
                                                                                        setEditingName(snap.name);
                                                                                    }}
                                                                                    className="p-1 hover:bg-zinc-700 rounded text-zinc-400 hover:text-white transition-colors"
                                                                                    title="Rename"
                                                                                >
                                                                                    <Edit2 size={14} />
                                                                                </button>
                                                                                <button
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        if (window.confirm("Delete this snapshot?")) {
                                                                                            setSnapshots(prev => prev.filter(s => s.id !== snap.id));
                                                                                        }
                                                                                    }}
                                                                                    className="p-1 hover:bg-red-500/20 rounded text-zinc-400 hover:text-red-400 transition-colors"
                                                                                    title="Delete"
                                                                                >
                                                                                    <Trash2 size={14} />
                                                                                </button>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                ))
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                </div>

                                {/* Undo / Redo */}
                                <div className="h-6 w-px bg-zinc-700 mx-1" />
                                <button onClick={performUndo} disabled={!canUndo} className="p-2 hover:bg-zinc-700 rounded disabled:opacity-30 transition-colors" title="Undo"><Undo size={16} /></button>
                                <button onClick={performRedo} disabled={!canRedo} className="p-2 hover:bg-zinc-700 rounded disabled:opacity-30 transition-colors" title="Redo"><Redo size={16} /></button>




                            </div>



                            {/* Right Group: Zoom, Page Count, Maximize */}
                            <div className="flex-1 flex items-center justify-end gap-2">
                                {/* Zoom Controls */}
                                <div className="flex items-center gap-1 bg-zinc-800 rounded px-1">
                                    <button
                                        onClick={() => {
                                            const newZoom = Math.max(0.25, zoomLevel - 0.1);
                                            setZoomLevel(newZoom);
                                            setZoomInput(`${Math.round(newZoom * 100)}%`);
                                        }}
                                        className="p-1 hover:bg-zinc-700 rounded text-zinc-300"
                                        title="Zoom Out"
                                    >
                                        <ZoomOut size={14} />
                                    </button>
                                    <input
                                        type="text"
                                        value={zoomInput}
                                        onChange={(e) => setZoomInput(e.target.value)}
                                        onBlur={() => {
                                            let val = parseFloat(zoomInput.replace('%', ''));
                                            if (isNaN(val)) val = zoomLevel * 100;
                                            val = Math.max(25, Math.min(400, val)); // Safe limits 25% - 400%
                                            const newZoom = val / 100;
                                            setZoomLevel(newZoom);
                                            setZoomInput(`${val}%`);
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.target.blur();
                                            }
                                        }}
                                        className="w-12 bg-transparent text-center text-xs text-zinc-300 outline-none"
                                    />
                                    <button
                                        onClick={() => {
                                            const newZoom = Math.min(4.0, zoomLevel + 0.1);
                                            setZoomLevel(newZoom);
                                            setZoomInput(`${Math.round(newZoom * 100)}%`);
                                        }}
                                        className="p-1 hover:bg-zinc-700 rounded text-zinc-300"
                                        title="Zoom In"
                                    >
                                        <ZoomIn size={14} />
                                    </button>
                                </div>



                                <div className="w-px h-6 bg-zinc-700 mx-1" />

                                {/* Window Controls: Minimize -> Maximize -> Close */}
                                <button onClick={handleMinimize} className="p-2 hover:bg-zinc-700 rounded transition-colors" title="Minimize"><Minus size={16} /></button>
                                <button onClick={handleMaximize} className="p-2 hover:bg-zinc-700 rounded transition-colors" title="Maximize">
                                    {isMaximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                                </button>
                                <button onClick={handleClose} className="p-2 hover:bg-red-500/20 hover:text-red-400 rounded transition-colors" title="Close"><X size={18} /></button>
                            </div>
                        </div>
                    </div>
                </div>




                <style>{`
                    /* Hide native scrollbars completely */
                    .note-editor-container::-webkit-scrollbar {
                        display: none;
                    }
                    .note-editor-container {
                        scrollbar-width: none; /* Firefox */
                        -ms-overflow-style: none; /* IE */
                    }

                    /* Native Scrollbar W/ Override */
                    .styled-scrollbars::-webkit-scrollbar {
                        display: block !important;
                        width: 6px;
                        height: 6px;
                    }
                    .styled-scrollbars::-webkit-scrollbar-track {
                        background: transparent;
                    }
                    .styled-scrollbars::-webkit-scrollbar-thumb {
                        background: rgba(255, 255, 255, 0.2);
                        border-radius: 3px;
                    }
                    .styled-scrollbars::-webkit-scrollbar-thumb:hover {
                        background: rgba(255, 255, 255, 0.4);
                    }
                    .styled-scrollbars {
                        scrollbar-width: thin !important;
                        scrollbar-color: rgba(255, 255, 255, 0.2) transparent !important;
                    }
                    
                    /* Custom Scrollbars - FIXED POSITIONING relative to wrapper */
                    .custom-scrollbar {
                        position: absolute;
                        background: rgba(82, 82, 91, 0.5); /* Zinc-600 with opacity */
                        border-radius: 99px;
                        opacity: 0; 
                        transition: opacity 0.2s, background 0.2s;
                        z-index: 100;
                    }
                    /* Show when specific classes are added to WRAPPER OR when dragging */
                    .scroll-wrapper.show-scroll-v .custom-v,
                    .scroll-wrapper.show-scroll-h .custom-h,
                    .scroll-wrapper.is-scrolling .custom-scrollbar,
                    .custom-scrollbar.dragging {
                        opacity: 1;
                    }

                    .custom-scrollbar:hover {
                        background: rgba(82, 82, 91, 0.9) !important;
                    }
                    /* Hide native scrollbar for container */
                    .no-scrollbar::-webkit-scrollbar {
                        display: none;
                    }
                    .no-scrollbar {
                        -ms-overflow-style: none;
                        scrollbar-width: none;
                    }
                `}</style>

                {/* WRAPPER: Handles positioning of scrollbars and edge detection */}
                <div
                    className="scroll-wrapper flex-1 relative overflow-hidden flex flex-col"
                    onMouseMove={(e) => {
                        // Edge Detection for Scrollbars - RELATIVE TO WRAPPER
                        const wrapper = e.currentTarget;
                        const rect = wrapper.getBoundingClientRect();
                        const distRight = rect.right - e.clientX;
                        const distBottom = rect.bottom - e.clientY;

                        // Vertical Zone (Right 80px)
                        if (distRight < 80) wrapper.classList.add('show-scroll-v');
                        else wrapper.classList.remove('show-scroll-v');

                        // Horizontal Zone (Bottom 80px)
                        if (distBottom < 80) wrapper.classList.add('show-scroll-h');
                        else wrapper.classList.remove('show-scroll-h');
                    }}
                    onMouseLeave={(e) => {
                        e.currentTarget.classList.remove('show-scroll-v', 'show-scroll-h');
                    }}
                >
                    <div
                        ref={containerRef}
                        className={`note-editor-container flex-1 bg-transparent overflow-auto relative no-scrollbar ${addingBookmark ? '' : 'cursor-text'}`}
                        onScroll={(e) => {
                            updateScrollbars(e);
                            handleEditorScroll(e);
                            const wrapper = containerRef.current?.parentElement;
                            if (wrapper) {
                                wrapper.classList.add('is-scrolling');
                                if (wrapper.scrollTimeout) clearTimeout(wrapper.scrollTimeout);
                                wrapper.scrollTimeout = setTimeout(() => {
                                    wrapper.classList.remove('is-scrolling');
                                }, 800);
                            }
                        }}
                        onMouseDown={handleMouseDown}
                        onMouseMove={handleMouseMove}
                        onMouseUp={handleMouseUp}
                        onDoubleClick={handleDoubleClick}
                        onContextMenu={handleContextMenu}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={handleDrop}
                        style={{ overflow: 'auto', cursor: addingBookmark ? 'grab' : undefined }}
                    >
                        {/* Hidden Textarea for Input (Uncontrolled for performance) */}
                        <textarea
                            ref={textAreaRef}
                            className="fixed top-0 left-0 w-px h-px opacity-0 z-0 overflow-hidden"
                            style={{ caretColor: 'transparent' }}
                            defaultValue={typedText}
                            onChange={handleTextChange}
                            onSelect={handleSelectionChange}
                            onBlur={() => { setIsFocused(false); setCursorBlink(false); }}
                            onFocus={() => { setIsFocused(true); setCursorBlink(true); }}
                            onKeyDown={(e) => {
                                const isShift = e.shiftKey;
                                const isCtrl = e.ctrlKey || e.metaKey;

                                // LEFT/RIGHT: Let browser handle natively for smooth movement
                                // Only intercept vertical navigation (Up/Down/PageUp/PageDown)
                                const verticalNavKeys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'];
                                const interceptedKeys = ['Home', 'End', ...verticalNavKeys];

                                // Ctrl+A: Select all
                                if (e.key === 'a' && isCtrl) {
                                    e.preventDefault();
                                    setTextSelectStart(0);
                                    setTextSelectEnd(typedText.length);
                                    setCursorIndex(typedText.length);
                                    if (textAreaRef.current) {
                                        textAreaRef.current.selectionStart = 0;
                                        textAreaRef.current.selectionEnd = typedText.length;
                                    }

                                    // Trigger menu at view center (setTimeout to avoid race conditions)
                                    setTimeout(() => {
                                        const container = containerRef.current;
                                        if (container) {
                                            const centerX = (container.scrollLeft + container.clientWidth / 2) / zoomLevel;
                                            const centerY = (container.scrollTop + container.clientHeight / 2) / zoomLevel;
                                            setTextFormatMenu({ x: centerX, y: centerY, centered: true });
                                        }
                                    }, 10);

                                    return;
                                }

                                // Let Left/Right (including Ctrl+Left/Right) be handled natively
                                if (!interceptedKeys.includes(e.key)) return;

                                e.preventDefault();

                                // Helper: debounced cursor sync
                                const localSyncCursor = (newIdx) => syncCursor(newIdx, isShift);

                                // Helper: Get current visual line from textLayoutRef
                                const getVisualLineForIndex = (idx) => {
                                    const layout = textLayoutRef.current;
                                    if (!layout || layout.length === 0) return { lineIdx: 0, offsetInLine: 0 };

                                    for (let i = 0; i < layout.length; i++) {
                                        const line = layout[i];
                                        const lineEnd = line.startIndex + line.text.length;
                                        const isLastLine = i === layout.length - 1;

                                        // For all lines except last: use strict < to avoid overlap
                                        // For last line: use <= to include cursor at end of text
                                        const inLine = isLastLine
                                            ? (idx >= line.startIndex && idx <= lineEnd)
                                            : (idx >= line.startIndex && idx < lineEnd);

                                        if (inLine) {
                                            return {
                                                lineIdx: i,
                                                offsetInLine: idx - line.startIndex,
                                                line
                                            };
                                        }
                                    }
                                    // Past end - return last line
                                    const lastLine = layout[layout.length - 1];
                                    return {
                                        lineIdx: layout.length - 1,
                                        offsetInLine: lastLine ? idx - lastLine.startIndex : 0,
                                        line: lastLine
                                    };
                                };

                                // Helper: Get index from visual line and offset
                                const getIndexFromVisualLine = (lineIdx, offsetInLine) => {
                                    const layout = textLayoutRef.current;
                                    if (!layout || layout.length === 0) return 0;
                                    const targetLineIdx = Math.max(0, Math.min(layout.length - 1, lineIdx));
                                    const targetLine = layout[targetLineIdx];
                                    if (!targetLine) return 0;
                                    const clampedOffset = Math.min(offsetInLine, targetLine.text.length);
                                    return targetLine.startIndex + clampedOffset;
                                };

                                const currentIdx = cursorIndexRef.current;

                                if (e.key === 'Home') {
                                    targetXPositionRef.current = null; // Reset visual X tracking
                                    if (isCtrl) {
                                        localSyncCursor(0);
                                    } else {
                                        const { line } = getVisualLineForIndex(currentIdx);
                                        localSyncCursor(line ? line.startIndex : 0);
                                    }
                                } else if (e.key === 'End') {
                                    targetXPositionRef.current = null; // Reset visual X tracking
                                    if (isCtrl) {
                                        localSyncCursor(typedText.length);
                                    } else {
                                        const { line } = getVisualLineForIndex(currentIdx);
                                        localSyncCursor(line ? line.startIndex + line.text.length : typedText.length);
                                    }
                                } else if (e.key === 'ArrowUp') {
                                    // Ctrl+Up: jump to previous paragraph boundary
                                    if (isCtrl) {
                                        let pos = currentIdx;
                                        // Skip past any newlines directly before cursor
                                        while (pos > 0 && typedText[pos - 1] === '\n') pos--;
                                        // Find previous newline
                                        const prevNewline = typedText.lastIndexOf('\n', pos - 1);
                                        localSyncCursor(prevNewline === -1 ? 0 : prevNewline + 1);
                                        return;
                                    }
                                    const layout = textLayoutRef.current;
                                    const drawVals = drawValuesRef.current;
                                    const { lineIdx, offsetInLine, line } = getVisualLineForIndex(currentIdx);

                                    if (lineIdx > 0 && layout && layout[lineIdx - 1]) {
                                        const targetLine = layout[lineIdx - 1];

                                        // Get or calculate target visual X position
                                        let targetX = targetXPositionRef.current;
                                        if (targetX === null && drawVals && drawVals.length > 0 && line) {
                                            // Find cursor's visual X position
                                            if (offsetInLine === 0) {
                                                // At line start - use segment X or first char X
                                                const firstChar = drawVals.find(dv => dv.index === line.startIndex);
                                                targetX = firstChar ? firstChar.x : (line.segments?.[0]?.x || 50);
                                            } else {
                                                // Find char at cursor position
                                                const cursorChar = drawVals.find(dv => dv.index === currentIdx);
                                                if (cursorChar) {
                                                    targetX = cursorChar.x;
                                                } else {
                                                    // At end of line - find last char's right edge
                                                    for (let i = drawVals.length - 1; i >= 0; i--) {
                                                        const dv = drawVals[i];
                                                        if (dv.index >= line.startIndex && dv.index < line.startIndex + line.text.length) {
                                                            targetX = dv.x + dv.width;
                                                            break;
                                                        }
                                                    }
                                                }
                                            }
                                            if (targetX !== null) targetXPositionRef.current = targetX;
                                        }

                                        // Find best position on target line using visual X AND Y position
                                        // Search by Y position (not index) to correctly handle text wrapping around objects
                                        let navigated = false;
                                        const targetY = targetLine.y;
                                        let yTolerance = (targetLine.height || 20) / 2 + 5; // Allow some tolerance for Y matching

                                        if (targetX !== null && drawVals && drawVals.length > 0) {
                                            let bestIdx = targetLine.startIndex;
                                            let bestDist = Infinity;
                                            let hasChars = false;

                                            // Progressive search: expand Y tolerance if no chars found (handles blocked lines)
                                            for (let attempt = 0; attempt < 3 && !hasChars; attempt++) {
                                                for (const dv of drawVals) {
                                                    // Match by Y position (visual line) instead of index
                                                    if (Math.abs(dv.y - targetY) <= yTolerance) {
                                                        hasChars = true;
                                                        // Check left edge
                                                        const leftDist = Math.abs(dv.x - targetX);
                                                        if (leftDist < bestDist) {
                                                            bestDist = leftDist;
                                                            bestIdx = dv.index;
                                                        }
                                                        // Check right edge
                                                        const rightDist = Math.abs(dv.x + dv.width - targetX);
                                                        if (rightDist < bestDist) {
                                                            bestDist = rightDist;
                                                            bestIdx = dv.index + 1;
                                                        }
                                                    }
                                                }
                                                // Expand search radius if no content found at exact Y
                                                if (!hasChars && attempt < 2) yTolerance += 15;
                                            }
                                            if (hasChars) {
                                                localSyncCursor(bestIdx);
                                                navigated = true;
                                            }
                                        }

                                        // Fallback: use targetX with segment positions if available
                                        if (!navigated) {
                                            if (targetX !== null && targetLine.segments && targetLine.segments.length > 0) {
                                                // Find the segment closest to targetX
                                                let bestSegmentIdx = 0;
                                                let bestSegmentDist = Infinity;

                                                for (let i = 0; i < targetLine.segments.length; i++) {
                                                    const seg = targetLine.segments[i];
                                                    const segLeft = seg.x;
                                                    const segRight = seg.x + seg.width;

                                                    // Check if targetX is within this segment
                                                    if (targetX >= segLeft && targetX <= segRight) {
                                                        bestSegmentIdx = i;
                                                        break;
                                                    }

                                                    // Otherwise find closest segment
                                                    const distToLeft = Math.abs(targetX - segLeft);
                                                    const distToRight = Math.abs(targetX - segRight);
                                                    const minDist = Math.min(distToLeft, distToRight);

                                                    if (minDist < bestSegmentDist) {
                                                        bestSegmentDist = minDist;
                                                        bestSegmentIdx = i;
                                                    }
                                                }

                                                // Calculate offset within best segment based on targetX
                                                const bestSeg = targetLine.segments[bestSegmentIdx];
                                                const segWidth = bestSeg.width || 1;
                                                const avgCharWidth = targetLine.text.length > 0 ? segWidth / targetLine.text.length : 10;

                                                let charOffset = 0;
                                                if (targetX >= bestSeg.x && targetX <= bestSeg.x + segWidth) {
                                                    charOffset = Math.round((targetX - bestSeg.x) / avgCharWidth);
                                                } else if (targetX > bestSeg.x + segWidth) {
                                                    charOffset = targetLine.text.length;
                                                }

                                                const targetIdx = Math.min(targetLine.startIndex + charOffset, targetLine.startIndex + targetLine.text.length);
                                                localSyncCursor(targetIdx);
                                            } else {
                                                // Ultimate fallback: use offset-based navigation
                                                const targetOffset = Math.min(offsetInLine, targetLine.text.length);
                                                localSyncCursor(targetLine.startIndex + targetOffset);
                                            }
                                        }
                                    } else if (typedText && currentIdx > 0) {
                                        // Ultimate fallback: find previous newline and go there
                                        const prevNewline = typedText.lastIndexOf('\n', currentIdx - 1);
                                        if (prevNewline !== -1) {

                                            // Find the start of previous line
                                            const prevLineStart = typedText.lastIndexOf('\n', prevNewline - 1) + 1;
                                            const prevLineLength = prevNewline - prevLineStart;
                                            localSyncCursor(prevLineStart + Math.min(offsetInLine, prevLineLength));
                                        } else if (currentIdx > 0) {
                                            // We're on the first line but not at the start - go to start
                                            localSyncCursor(0);
                                        }
                                    }
                                } else if (e.key === 'ArrowDown') {
                                    // Ctrl+Down: jump to next paragraph boundary
                                    if (isCtrl) {
                                        let pos = currentIdx;
                                        // Find next newline
                                        const nextNewline = typedText.indexOf('\n', pos);
                                        if (nextNewline === -1) {
                                            localSyncCursor(typedText.length);
                                        } else {
                                            // Skip past consecutive newlines
                                            let target = nextNewline + 1;
                                            while (target < typedText.length && typedText[target] === '\n') target++;
                                            localSyncCursor(target);
                                        }
                                        return;
                                    }
                                    const layout = textLayoutRef.current;
                                    const drawVals = drawValuesRef.current;
                                    const { lineIdx, offsetInLine, line } = getVisualLineForIndex(currentIdx);

                                    const nextLine = layout ? layout[lineIdx + 1] : null;

                                    if (nextLine) {
                                        const targetLine = nextLine;

                                        // Get or calculate target visual X position
                                        let targetX = targetXPositionRef.current;
                                        if (targetX === null && drawVals && drawVals.length > 0 && line) {
                                            // Find cursor's visual X position
                                            if (offsetInLine === 0) {
                                                // At line start - use segment X or first char X
                                                const firstChar = drawVals.find(dv => dv.index === line.startIndex);
                                                targetX = firstChar ? firstChar.x : (line.segments?.[0]?.x || 50);
                                            } else {
                                                // Find char at cursor position
                                                const cursorChar = drawVals.find(dv => dv.index === currentIdx);
                                                if (cursorChar) {
                                                    targetX = cursorChar.x;
                                                } else {
                                                    // At end of line - find last char's right edge
                                                    for (let i = drawVals.length - 1; i >= 0; i--) {
                                                        const dv = drawVals[i];
                                                        if (dv.index >= line.startIndex && dv.index < line.startIndex + line.text.length) {
                                                            targetX = dv.x + dv.width;
                                                            break;
                                                        }
                                                    }
                                                }
                                            }
                                            if (targetX !== null) targetXPositionRef.current = targetX;
                                        }

                                        // Find best position on target line using visual X AND Y position
                                        // Search by Y position (not index) to correctly handle text wrapping around objects
                                        let navigated = false;
                                        const targetY = targetLine.y;
                                        let yTolerance = (targetLine.height || 20) / 2 + 5; // Initial tolerance (will expand if needed)

                                        if (targetX !== null && drawVals && drawVals.length > 0) {
                                            let bestIdx = targetLine.startIndex;
                                            let bestDist = Infinity;
                                            let hasChars = false;

                                            // Progressive search: expand Y tolerance if no chars found (handles blocked lines)
                                            for (let attempt = 0; attempt < 3 && !hasChars; attempt++) {
                                                for (const dv of drawVals) {
                                                    // Match by Y position (visual line) instead of index
                                                    if (Math.abs(dv.y - targetY) <= yTolerance) {
                                                        hasChars = true;
                                                        // Check left edge
                                                        const leftDist = Math.abs(dv.x - targetX);
                                                        if (leftDist < bestDist) {
                                                            bestDist = leftDist;
                                                            bestIdx = dv.index;
                                                        }
                                                        // Check right edge
                                                        const rightDist = Math.abs(dv.x + dv.width - targetX);
                                                        if (rightDist < bestDist) {
                                                            bestDist = rightDist;
                                                            bestIdx = dv.index + 1;
                                                        }
                                                    }
                                                }
                                                // Expand search radius if no content found at exact Y
                                                if (!hasChars && attempt < 2) yTolerance += 15;
                                            }
                                            if (hasChars) {
                                                localSyncCursor(bestIdx);
                                                navigated = true;
                                            }
                                        }

                                        // Fallback: use targetX with segment positions if available
                                        if (!navigated) {
                                            if (targetX !== null && targetLine.segments && targetLine.segments.length > 0) {
                                                // Find the segment closest to targetX
                                                let bestSegmentIdx = 0;
                                                let bestSegmentDist = Infinity;

                                                for (let i = 0; i < targetLine.segments.length; i++) {
                                                    const seg = targetLine.segments[i];
                                                    const segLeft = seg.x;
                                                    const segRight = seg.x + seg.width;

                                                    // Check if targetX is within this segment
                                                    if (targetX >= segLeft && targetX <= segRight) {
                                                        bestSegmentIdx = i;
                                                        break;
                                                    }

                                                    // Otherwise find closest segment
                                                    const distToLeft = Math.abs(targetX - segLeft);
                                                    const distToRight = Math.abs(targetX - segRight);
                                                    const minDist = Math.min(distToLeft, distToRight);

                                                    if (minDist < bestSegmentDist) {
                                                        bestSegmentDist = minDist;
                                                        bestSegmentIdx = i;
                                                    }
                                                }

                                                // Calculate offset within best segment based on targetX
                                                const bestSeg = targetLine.segments[bestSegmentIdx];
                                                const segWidth = bestSeg.width || 1;
                                                const avgCharWidth = targetLine.text.length > 0 ? segWidth / targetLine.text.length : 10;

                                                let charOffset = 0;
                                                if (targetX >= bestSeg.x && targetX <= bestSeg.x + segWidth) {
                                                    charOffset = Math.round((targetX - bestSeg.x) / avgCharWidth);
                                                } else if (targetX > bestSeg.x + segWidth) {
                                                    charOffset = targetLine.text.length;
                                                }

                                                const targetIdx = Math.min(targetLine.startIndex + charOffset, targetLine.startIndex + targetLine.text.length);
                                                localSyncCursor(targetIdx);
                                            } else {
                                                // Ultimate fallback: use offset-based navigation
                                                const targetOffset = Math.min(offsetInLine, targetLine.text.length);
                                                localSyncCursor(targetLine.startIndex + targetOffset);
                                            }
                                        }
                                    } else {
                                        // No next visual line — cursor is on the last line.
                                        // Jump to absolute end of the document.
                                        localSyncCursor(typedText.length);
                                    }
                                } else if (e.key === 'PageUp') {
                                    const layout = textLayoutRef.current;
                                    const { lineIdx, offsetInLine } = getVisualLineForIndex(currentIdx);
                                    const targetLineIdx = Math.max(0, lineIdx - 15);
                                    if (layout && targetLineIdx !== lineIdx) {
                                        const targetLine = layout[targetLineIdx];
                                        if (targetLine) {
                                            const targetOffset = Math.min(offsetInLine, targetLine.text.length);
                                            localSyncCursor(targetLine.startIndex + targetOffset);
                                        } else {
                                            localSyncCursor(getIndexFromVisualLine(targetLineIdx, offsetInLine));
                                        }
                                        targetXPositionRef.current = null; // Reset for next vertical nav
                                    }
                                } else if (e.key === 'PageDown') {
                                    const layout = textLayoutRef.current;
                                    const { lineIdx, offsetInLine } = getVisualLineForIndex(currentIdx);
                                    const maxLine = layout ? layout.length - 1 : 0;
                                    const targetLineIdx = Math.min(maxLine, lineIdx + 15);
                                    if (layout && targetLineIdx !== lineIdx) {
                                        const targetLine = layout[targetLineIdx];
                                        if (targetLine) {
                                            const targetOffset = Math.min(offsetInLine, targetLine.text.length);
                                            localSyncCursor(targetLine.startIndex + targetOffset);
                                        } else {
                                            localSyncCursor(getIndexFromVisualLine(targetLineIdx, offsetInLine));
                                        }
                                        targetXPositionRef.current = null; // Reset for next vertical nav
                                    }
                                }
                            }}
                            autoFocus
                        />
                        <canvas
                            ref={canvasRef}
                            className="block mx-auto"
                            style={{
                                cursor: (showToolsPanel || showObjectList) ? 'default' : addingBookmark ? 'grab' : (activeTool === 'eraser' ? 'none' : activeTool === 'pen' || activeTool === 'highlighter' ? 'none' : activeTool ? 'crosshair' : dragMode ? 'move' : canvasCursor || 'text'),
                                width: PAGE_WIDTH,
                                height: getTotalPages() * (PAGE_HEIGHT + PAGE_GAP),
                                willChange: 'transform'
                            }}
                        />

                        {/* HTML Badge Overlay (Inside Container for Scroll/Zoom Sync) */}
                        {showObjectList && (
                            <div className="absolute top-0 left-0 right-0 mx-auto pointer-events-none z-[30]" style={{ width: PAGE_WIDTH * zoomLevel, height: (getTotalPages() * (PAGE_HEIGHT + PAGE_GAP)) * zoomLevel }}>
                                {(() => {
                                    // 1. Filter valid objects first (to match List logic)
                                    const validObjects = objects
                                        .map((obj, i) => ({ ...obj, originalIndex: i }))
                                        .filter(o => o && (o.y !== undefined || (o.points && o.points.length > 0) || o.start));

                                    return validObjects.map((obj, index) => {
                                        // Use 'index + 1' to match the visually sequential list
                                        const badgeNumber = index + 1;

                                        // Advanced Badge Positioning with Rotation Support
                                        let pageX = 0;
                                        let pageY = 0;
                                        let rotation = obj.rotation || 0;
                                        let cx = 0;
                                        let cy = 0;

                                        // 1. Determine Local Anchor Point (Unrotated) & Center of Rotation
                                        if (obj.points && obj.points.length > 0) {
                                            // Strokes/Lines
                                            // Use first point as anchor
                                            pageX = obj.points[0].x - 15;
                                            pageY = obj.points[0].y;

                                            // Approximate center for rotation if needed (strokes usually rotate around center of bounds)
                                            // But strokes often don't have 'rotation' prop unless grouped or specially handled.
                                            // If they do, we need their bounds center.
                                            const b = getObjectBounds(obj);
                                            cx = b.x + b.width / 2;
                                            cy = b.y + b.height / 2;

                                        } else if (obj.start) {
                                            // Shapes (Rect, Triangle, etc.)
                                            pageX = obj.start.x - 15;
                                            pageY = obj.start.y;

                                            // Center of rotation
                                            const b = getObjectBounds(obj); // This returns Axis Aligned Box of rotated object, which shares center with unrotated
                                            // Actually simpler: center is (start + end) / 2 for rects/circles
                                            // But getObjectBounds handles all types. 
                                            // Let's rely on standard center calculation:
                                            // Note: getObjectBounds returns the AABB. Its center IS the rotation center for standard shapes.
                                            cx = b.x + b.width / 2;
                                            cy = b.y + b.height / 2;

                                            // Refined logic: getObjectBounds returns AABB of the *rotated* shape. 
                                            // The center of the AABB is the center of rotation.
                                            // So (cx, cy) is correct.

                                        } else if (obj.x !== undefined && obj.y !== undefined) {
                                            // Audio / Images
                                            pageX = obj.x - 15;
                                            pageY = obj.y;

                                            const b = getObjectBounds(obj);
                                            cx = b.x + b.width / 2;
                                            cy = b.y + b.height / 2;
                                        }

                                        // 2. Apply Rotation Transform if object is rotated
                                        if (rotation !== 0) {
                                            const rad = rotation * Math.PI / 180;
                                            const cos = Math.cos(rad);
                                            const sin = Math.sin(rad);

                                            // Translate point to origin (relative to center)
                                            const dx = pageX - cx;
                                            const dy = pageY - cy;

                                            // Rotate
                                            const rotatedX = dx * cos - dy * sin;
                                            const rotatedY = dx * sin + dy * cos;

                                            // Translate back
                                            pageX = cx + rotatedX;
                                            pageY = cy + rotatedY;
                                        }

                                        // Apply zoom for positioning
                                        const left = pageX * zoomLevel;
                                        const top = pageY * zoomLevel;

                                        return (
                                            <div
                                                key={obj.id || index}
                                                className="absolute flex items-center justify-center w-6 h-6 rounded-full bg-indigo-600 border border-white text-white text-[11px] font-bold shadow-sm"
                                                style={{ left, top, transform: 'translate(-50%, -50%)' }}
                                            >
                                                {badgeNumber}
                                            </div>
                                        );
                                    });
                                })()}
                            </div>
                        )}

                        {/* Custom cursors */}
                        {activeTool === 'eraser' && !showToolsPanel && !showObjectsPanel && (
                            <div
                                className="fixed pointer-events-none z-[100] border-2 border-white shadow-sm rounded-full bg-white/20"
                                style={{
                                    left: 0,
                                    top: 0,
                                    width: eraserSize * zoomLevel,
                                    height: eraserSize * zoomLevel,
                                    transform: `translate(${lastPointRef.current ? lastPointRef.current.x * zoomLevel : 0}px, ${lastPointRef.current ? lastPointRef.current.y * zoomLevel : 0}px)`
                                }}
                                ref={el => {
                                    if (el && lastPointRef.current) {
                                        const rect = canvasRef.current?.getBoundingClientRect();
                                        if (rect) {
                                            el.style.left = (rect.left + lastPointRef.current.x * zoomLevel) + 'px';
                                            el.style.top = (rect.top + lastPointRef.current.y * zoomLevel) + 'px';
                                            el.style.transform = 'translate(-50%, -50%)';
                                        }
                                    }
                                }}
                            />
                        )}

                        {/* Area Select Menu - MOVED inside container for correct relative positioning */}
                        {
                            areaSelectMenu && (
                                <>
                                    {/* Backdrop removed to allow scrolling */}

                                    <div
                                        className="absolute z-[350] bg-zinc-800 border border-zinc-600 rounded-lg shadow-2xl p-2 animate-in fade-in slide-in-from-left-2 duration-200"
                                        style={{
                                            left: (() => {
                                                const container = containerRef.current;
                                                const scrollL = container?.scrollLeft || 0;
                                                const containerW = container?.clientWidth || window.innerWidth;
                                                // Clamp to visible viewport (accounting for scroll)
                                                return Math.max(scrollL + 10, Math.min(areaSelectMenu.x * zoomLevel, scrollL + containerW - 220));
                                            })(),
                                            top: (() => {
                                                const container = containerRef.current;
                                                const scrollT = container?.scrollTop || 0;
                                                const containerH = container?.clientHeight || window.innerHeight;
                                                // Clamp to visible viewport + offset for toolbar (approx 60px)
                                                return Math.max(scrollT + 70, Math.min(areaSelectMenu.y * zoomLevel - 20, scrollT + containerH - 250));
                                            })(),
                                            maxWidth: '200px'
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <button
                                            onClick={() => {
                                                combineSelectedObjects();
                                                setAreaSelectMenu(null);
                                                // Handle Dump Preference deferred
                                                if (toolPreferences[areaSelectMenu.type] === 'dump') {
                                                    setActiveTool(null);
                                                    setAreaSelectPoints([]);
                                                }
                                            }}
                                            className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded text-sm text-zinc-200 w-full"
                                        >
                                            <Layers size={14} />
                                            Group
                                        </button>
                                        <button
                                            onClick={() => {
                                                copyAreaSelection();
                                                setAreaSelectMenu(null);
                                                // Handle Dump Preference deferred
                                                if (toolPreferences[areaSelectMenu.type] === 'dump') {
                                                    setActiveTool(null);
                                                    setAreaSelectPoints([]);
                                                }
                                            }}
                                            className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded text-sm text-zinc-200 w-full"
                                        >
                                            <Copy size={14} />
                                            Copy
                                        </button>
                                        <button
                                            onClick={() => {
                                                const toDeleteIds = objects
                                                    .filter(obj => calculateSelectionOverlap(obj, areaSelectPoints) > 0.5)
                                                    .map(o => o.id);

                                                const deletedObjects = objects.filter(o => toDeleteIds.includes(o.id));

                                                if (toDeleteIds.length > 0) {
                                                    record({
                                                        type: 'REMOVE_OBJECTS',
                                                        data: { ids: toDeleteIds },
                                                        inverse: { objects: deletedObjects }
                                                    });
                                                    setObjects(prev => prev.filter(o => !toDeleteIds.includes(o.id)));
                                                }
                                                setAreaSelectMenu(null);
                                                // Handle Dump Preference deferred
                                                if (toolPreferences[areaSelectMenu.type] === 'dump') {
                                                    setActiveTool(null);
                                                    setAreaSelectPoints([]);
                                                }
                                            }}
                                            className="flex items-center gap-2 px-3 py-2 hover:bg-zinc-700 rounded text-sm text-zinc-200 w-full hover:text-red-400"
                                        >
                                            <Trash2 size={14} />
                                            Delete
                                        </button>
                                        {(() => {
                                            // Check if selection can form a closed shape (inline validation for UI)
                                            const contained = objects.filter(obj => calculateSelectionOverlap(obj, areaSelectPoints) > 0.5);
                                            const shapeResult = canMakeShape(contained);

                                            return (
                                                <button
                                                    onClick={() => {
                                                        makeShapeFromSelection();
                                                        setAreaSelectMenu(null);
                                                        // Handle Dump Preference deferred
                                                        if (toolPreferences[areaSelectMenu.type] === 'dump') {
                                                            setActiveTool(null);
                                                            setAreaSelectPoints([]);
                                                        }
                                                    }}
                                                    disabled={!shapeResult.valid}
                                                    className={`flex items-center gap-2 px-3 py-2 rounded text-sm w-full ${shapeResult.valid
                                                        ? 'hover:bg-zinc-700 text-zinc-200'
                                                        : 'text-zinc-500 cursor-not-allowed opacity-50'
                                                        }`}
                                                    title={shapeResult.valid ? 'Convert to a closed shape' : 'Selection must be lines/curves forming a closed loop'}
                                                >
                                                    <PenTool size={14} />
                                                    Make a Shape
                                                </button>
                                            );
                                        })()}
                                    </div>
                                </>
                            )
                        }

                        {/* Snapshot Preview Banner */}
                        {previewStash && (
                            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-yellow-600/90 text-white px-6 py-2 rounded-full shadow-lg z-[500] flex items-center gap-4 border border-yellow-400/50 backdrop-blur-sm animate-in fade-in slide-in-from-top-2">
                                <span className="font-bold flex items-center gap-2">
                                    <Eye size={18} />
                                    Preview Mode
                                </span>
                                <span className="text-sm opacity-90">Viewing snapshot.</span>
                                <button
                                    onClick={() => {
                                        // Restore Stash
                                        setObjects(previewStash.objects);
                                        setBookmarks(previewStash.bookmarks);
                                        setTypedText(previewStash.typedText);
                                        setPreviewStash(null);
                                        setNoteContent(prev => ({ ...prev, content: previewStash.typedText }));
                                        // Force redraw
                                        setTimeout(redrawCanvas, 0);
                                    }}
                                    className="bg-white/20 hover:bg-white/30 px-3 py-1 rounded-full text-xs font-bold transition-colors ml-2"
                                >
                                    Exit Preview
                                </button>
                            </div>
                        )}

                        {/* Right-Click Paste Context Menu */}
                        {rightClickMenu && (
                            <>
                                <div
                                    className="fixed inset-0 z-[349]"
                                    onClick={() => setRightClickMenu(null)}
                                    onContextMenu={(e) => { e.preventDefault(); setRightClickMenu(null); }}
                                />
                                <div
                                    className="fixed z-[350] bg-zinc-800 border border-zinc-600 rounded-lg shadow-2xl p-1 animate-in fade-in zoom-in-95 duration-100"
                                    style={{
                                        left: rightClickMenu.x,
                                        top: rightClickMenu.y,
                                        minWidth: '120px'
                                    }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    {/* Paste Button */}
                                    <button
                                        onClick={() => pasteAtPosition(rightClickMenu.canvasX, rightClickMenu.canvasY)}
                                        className="flex items-center gap-2 px-3 py-2 rounded text-sm w-full transition-colors hover:bg-zinc-700 text-zinc-200"
                                        title="Paste"
                                    >
                                        <ClipboardPaste size={14} />
                                        Paste
                                    </button>
                                </div>
                            </>
                        )}
                        {/* Selected Object Context Menu - MOVED inside container */}
                        {
                            selectedObject && !activeTool && (() => {
                                const currentObj = objects.find(o => o.id === selectedObject.id) || selectedObject;
                                const bounds = getObjectBounds(currentObj);

                                // ACTION CLUSTER Position
                                // Calculate Live Position with Drag Offset
                                const offset = (dragMode === 'move' && dragOffset) ? dragOffset : { x: 0, y: 0 };
                                const liveBounds = {
                                    x: bounds.x + offset.x,
                                    y: bounds.y + offset.y,
                                    width: bounds.width,
                                    height: bounds.height
                                };

                                // Get container bounds for proper positioning
                                const container = containerRef.current;
                                const containerRect = container ? container.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

                                // Get Canvas bounds (handles mx-auto centering and zoom implicitly for the origin)
                                const canvasRect = canvasRef.current ? canvasRef.current.getBoundingClientRect() : containerRect;

                                // Calculate base position (canvas coords -> screen coords)
                                // CanvasRect.left is the screen X of logical (0,0)
                                const baseLeft = canvasRect.left - containerRect.left + (liveBounds.x + liveBounds.width) * zoomLevel;
                                const baseTop = canvasRect.top - containerRect.top + (liveBounds.y * zoomLevel) - 50;

                                // Mini menu dimensions
                                const MINI_MENU_WIDTH = 120;
                                const MINI_MENU_HEIGHT = 40;
                                const PADDING = 10;

                                // Clamp mini menu to container
                                let miniLeft = Math.max(PADDING, Math.min(baseLeft, containerRect.width - MINI_MENU_WIDTH - PADDING));
                                let miniTop = Math.max(PADDING, Math.min(baseTop + 50, containerRect.height - MINI_MENU_HEIGHT - PADDING));

                                // 1. TOP-RIGHT CLUSTER MENU (Pill Style)
                                if (!showFullSelectionMenu) {
                                    return (
                                        <div
                                            className="z-[40] flex items-center gap-1 p-1 bg-zinc-900/95 backdrop-blur-md border border-zinc-700/80 rounded-lg shadow-xl animate-in fade-in zoom-in duration-200"
                                            style={{
                                                position: 'fixed',
                                                left: miniLeft + containerRect.left,
                                                top: miniTop + containerRect.top
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <button
                                                onClick={copySelectedObject}
                                                className="w-8 h-8 flex items-center justify-center rounded hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors"
                                                title="Copy"
                                            >
                                                <Copy size={16} />
                                            </button>
                                            <div className="w-px h-4 bg-zinc-700 mx-0.5" />
                                            <button
                                                onClick={() => {
                                                    if (currentObj.type === 'audio' && playingAudioId === currentObj.id) {
                                                        cleanupAudioProgress();
                                                        if (currentAudioRef.current) currentAudioRef.current.pause();
                                                        setPlayingAudioId(null);
                                                    }
                                                    record({
                                                        type: 'REMOVE_OBJECT',
                                                        data: { id: selectedObject.id },
                                                        inverse: { object: currentObj }
                                                    });
                                                    setObjects(prev => prev.filter(o => o.id !== selectedObject.id));
                                                    setSelectedObject(null);
                                                }}
                                                className="w-8 h-8 flex items-center justify-center rounded hover:bg-red-500/20 text-zinc-400 hover:text-red-400 transition-colors"
                                                title="Delete"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                            <div className="w-px h-4 bg-zinc-700 mx-0.5" />
                                            <button
                                                onClick={() => setShowFullSelectionMenu(true)}
                                                className="w-8 h-8 flex items-center justify-center rounded hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors"
                                                title="Settings"
                                            >
                                                <Settings size={16} />
                                            </button>
                                        </div>
                                    );
                                }

                                // 2. FULL SETTINGS MENU - Use container-relative positioning
                                const MENU_WIDTH = 240;
                                const MENU_HEIGHT = 400;

                                // Calculate raw position for full menu
                                // Use same canvas-relative logic
                                let fullMenuLeft = canvasRect.left - containerRect.left + (liveBounds.x + liveBounds.width + 30) * zoomLevel;
                                let fullMenuTop = canvasRect.top - containerRect.top + (liveBounds.y * zoomLevel);

                                // Clamp to container bounds
                                const maxLeft = containerRect.width - MENU_WIDTH - PADDING;
                                const maxTop = containerRect.height - MENU_HEIGHT - PADDING;

                                // If menu would go off right edge, position to left of object
                                if (fullMenuLeft > maxLeft) {
                                    fullMenuLeft = canvasRect.left - containerRect.left + (liveBounds.x - MENU_WIDTH - 30) * zoomLevel;
                                }

                                fullMenuLeft = Math.max(PADDING, Math.min(fullMenuLeft, maxLeft));
                                fullMenuTop = Math.max(PADDING, Math.min(fullMenuTop, maxTop));

                                // 2. FULL SETTINGS MENU
                                return (
                                    <>
                                        {/* Overlay removed to allow scrolling */}
                                        <div
                                            className="z-[40] bg-zinc-800 border border-zinc-600 rounded-lg shadow-2xl p-2 animate-in fade-in duration-150"
                                            style={{
                                                position: 'fixed',
                                                left: fullMenuLeft + containerRect.left,
                                                top: fullMenuTop + containerRect.top,
                                                maxWidth: '240px',
                                                maxHeight: '500px',
                                                overflowY: 'auto',
                                                overflowX: 'hidden'
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            {/* Audio Rename Option */}
                                            {selectedObject.type === 'audio' && (
                                                <div className="mb-3">
                                                    <div className="text-[10px] text-zinc-400 uppercase font-bold mb-1 px-1">Rename Audio</div>
                                                    <input
                                                        type="text"
                                                        value={typeof selectedObject.displayName === 'string' ? selectedObject.displayName : (selectedObject.fileName || '')}
                                                        onChange={(e) => {
                                                            const newName = e.target.value;
                                                            setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, displayName: newName } : o));
                                                            setSelectedObject(prev => ({ ...prev, displayName: newName }));
                                                        }}
                                                        className="w-full bg-zinc-900 border border-zinc-600 rounded px-2 py-1.5 text-xs text-zinc-200 focus:border-blue-500 outline-none placeholder-zinc-500"
                                                        placeholder="Enter name..."
                                                    />
                                                </div>
                                            )}
                                            {/* Audio-specific text wrapping options */}
                                            {selectedObject.type === 'audio' && (
                                                <>
                                                    <label className={`flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700 rounded text-sm cursor-pointer ${selectedObject.sentBackward ? 'opacity-50 pointer-events-none' : ''}`}>
                                                        <input
                                                            type="checkbox"
                                                            checked={selectedObject.preciseTextWrap !== false}
                                                            disabled={selectedObject.sentBackward}
                                                            onChange={(e) => {
                                                                setObjects(prev => prev.map(o =>
                                                                    o.id === selectedObject.id
                                                                        ? { ...o, preciseTextWrap: e.target.checked }
                                                                        : o
                                                                ));
                                                                setSelectedObject(prev => ({ ...prev, preciseTextWrap: e.target.checked }));
                                                            }}
                                                            className="w-4 h-4 rounded border-zinc-500 bg-zinc-700 text-blue-500 disabled:opacity-50"
                                                        />
                                                        <span className={selectedObject.sentBackward ? 'text-zinc-500' : 'text-zinc-200'}>Precise Text Wrapping</span>
                                                    </label>
                                                    <label className={`flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700 rounded text-sm cursor-pointer ${selectedObject.sentBackward ? 'opacity-50 pointer-events-none' : ''}`}>
                                                        <input
                                                            type="checkbox"
                                                            checked={selectedObject.wrapByWord || false}
                                                            disabled={selectedObject.sentBackward}
                                                            onChange={(e) => {
                                                                setObjects(prev => prev.map(o =>
                                                                    o.id === selectedObject.id
                                                                        ? { ...o, wrapByWord: e.target.checked }
                                                                        : o
                                                                ));
                                                                setSelectedObject(prev => ({ ...prev, wrapByWord: e.target.checked }));
                                                            }}
                                                            className="w-4 h-4 rounded border-zinc-500 bg-zinc-700 text-blue-500 disabled:opacity-50"
                                                        />
                                                        <span className={selectedObject.sentBackward ? 'text-zinc-500' : 'text-zinc-200'}>Wrap Text by Word</span>
                                                    </label>
                                                </>
                                            )}
                                            {!['image', 'audio', 'line'].includes(selectedObject.type) && (
                                                <>
                                                    <label className={`flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700 rounded text-sm cursor-pointer ${selectedObject.sentBackward ? 'opacity-50 pointer-events-none' : ''}`}>
                                                        <input
                                                            type="checkbox"
                                                            checked={selectedObject.includeTextInside || false}
                                                            disabled={selectedObject.sentBackward}
                                                            onChange={(e) => {
                                                                setObjects(prev => prev.map(o =>
                                                                    o.id === selectedObject.id
                                                                        ? { ...o, includeTextInside: e.target.checked }
                                                                        : o
                                                                ));
                                                                setSelectedObject(prev => ({ ...prev, includeTextInside: e.target.checked }));
                                                            }}
                                                            className="w-4 h-4 rounded border-zinc-500 bg-zinc-700 text-blue-500 disabled:opacity-50"
                                                        />
                                                        <span className={selectedObject.sentBackward ? 'text-zinc-500' : 'text-zinc-200'}>Include Text Inside</span>
                                                    </label>
                                                    {!['image', 'audio'].includes(selectedObject.type) && !(selectedObject.type === 'group' && selectedObject.children && selectedObject.children.length > 1) && (
                                                        <label className={`flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700 rounded text-sm cursor-pointer ${selectedObject.includeTextInside ? 'text-zinc-500' : 'text-zinc-200'} ${selectedObject.sentBackward ? 'opacity-50 pointer-events-none' : ''}`}>
                                                            <input
                                                                type="checkbox"
                                                                checked={selectedObject.preciseTextWrap !== false}
                                                                disabled={selectedObject.includeTextInside || selectedObject.sentBackward}
                                                                onChange={(e) => {
                                                                    setObjects(prev => prev.map(o =>
                                                                        o.id === selectedObject.id
                                                                            ? { ...o, preciseTextWrap: e.target.checked }
                                                                            : o
                                                                    ));
                                                                    setSelectedObject(prev => ({ ...prev, preciseTextWrap: e.target.checked }));
                                                                }}
                                                                className="w-4 h-4 rounded border-zinc-500 bg-zinc-700 text-blue-500 disabled:opacity-50"
                                                            />
                                                            <span className={selectedObject.sentBackward ? 'text-zinc-500' : ''}>Precise Text Wrapping</span>
                                                        </label>
                                                    )}
                                                </>
                                            )}
                                            {/* Wrap by Word - available for all objects except image and audio */}
                                            {!['image', 'audio'].includes(selectedObject.type) && (
                                                <label className={`flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700 rounded text-sm cursor-pointer ${selectedObject.sentBackward ? 'opacity-50 pointer-events-none' : ''}`}>
                                                    <input
                                                        type="checkbox"
                                                        checked={selectedObject.wrapByWord || false}
                                                        disabled={selectedObject.sentBackward}
                                                        onChange={(e) => {
                                                            setObjects(prev => prev.map(o =>
                                                                o.id === selectedObject.id
                                                                    ? { ...o, wrapByWord: e.target.checked }
                                                                    : o
                                                            ));
                                                            setSelectedObject(prev => ({ ...prev, wrapByWord: e.target.checked }));
                                                        }}
                                                        className="w-4 h-4 rounded border-zinc-500 bg-zinc-700 text-blue-500 disabled:opacity-50"
                                                    />
                                                    <span className={selectedObject.sentBackward ? 'text-zinc-500' : 'text-zinc-200'}>Wrap Text by Word</span>
                                                </label>
                                            )}

                                            {/* Shape Options (Margin Color, Line Style, Fill) - inline for shape types */}
                                            {['rect', 'circle', 'triangle', 'shape'].includes(selectedObject.type) && (
                                                <div className="space-y-2 pt-1 border-t border-zinc-700 mt-1">
                                                    {/* MARGIN Section Header */}
                                                    <div className="text-[10px] text-zinc-400 uppercase font-bold px-2">Margin</div>

                                                    <div className="bg-zinc-900/50 mx-2 p-2 rounded-lg space-y-2">
                                                        {/* Color Row: Presets + Custom Picker */}
                                                        <div className="flex items-center gap-1.5">
                                                            {colors.map(c => (
                                                                <button
                                                                    key={c}
                                                                    onClick={() => {
                                                                        setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, color: c, penColor: c } : o));
                                                                        setSelectedObject(prev => ({ ...prev, color: c, penColor: c }));
                                                                    }}
                                                                    className={`w-4 h-4 rounded-full border border-zinc-600 hover:scale-110 transition-transform ${(selectedObject.color || selectedObject.penColor) === c ? 'ring-1 ring-white' : ''}`}
                                                                    style={{ backgroundColor: c }}
                                                                />
                                                            ))}
                                                            {/* Custom Color Picker */}
                                                            <input
                                                                type="color"
                                                                value={selectedObject.color || selectedObject.penColor || '#ffffff'}
                                                                onChange={(e) => {
                                                                    const c = e.target.value;
                                                                    setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, color: c, penColor: c } : o));
                                                                    setSelectedObject(prev => ({ ...prev, color: c, penColor: c }));
                                                                }}
                                                                className="w-5 h-4 rounded cursor-pointer border border-zinc-600 bg-transparent p-0 ml-1"
                                                                title="Custom Color"
                                                            />
                                                        </div>

                                                        {/* Style Row */}
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-[10px] text-zinc-500">Style</span>
                                                            <select
                                                                value={selectedObject.lineStyle || 'solid'}
                                                                onChange={(e) => {
                                                                    const style = e.target.value;
                                                                    setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, lineStyle: style } : o));
                                                                    setSelectedObject(prev => ({ ...prev, lineStyle: style }));
                                                                }}
                                                                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 text-[10px] text-zinc-300 outline-none"
                                                            >
                                                                <option value="solid">Solid</option>
                                                                <option value="dashed">Dashed</option>
                                                                <option value="dotted">Dotted</option>
                                                            </select>
                                                        </div>

                                                        {/* Size Row */}
                                                        <div className="space-y-1">
                                                            <div className="flex justify-between text-[10px] text-zinc-500">
                                                                <span>Size</span>
                                                                <span>{selectedObject.size || 2}px</span>
                                                            </div>
                                                            <input
                                                                type="range"
                                                                min={1}
                                                                max={20}
                                                                value={selectedObject.size || 2}
                                                                onChange={(e) => {
                                                                    const size = parseInt(e.target.value);
                                                                    setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, size: size } : o));
                                                                    setSelectedObject(prev => ({ ...prev, size: size }));
                                                                }}
                                                                className="w-full h-1.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-violet-500"
                                                            />
                                                        </div>


                                                    </div>


                                                    <div className="flex items-center justify-between px-2 py-1 gap-2">
                                                        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer w-fit whitespace-nowrap">
                                                            <input
                                                                type="checkbox"
                                                                checked={selectedObject.fillShape || false}
                                                                onChange={(e) => {
                                                                    const fill = e.target.checked;
                                                                    setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, fillShape: fill, fillColor: fill ? (o.fillColor || (o.color || '#ffffff')) : o.fillColor } : o));
                                                                    setSelectedObject(prev => ({ ...prev, fillShape: fill, fillColor: fill ? (prev.fillColor || (prev.color || '#ffffff')) : prev.fillColor }));
                                                                }}
                                                                className="rounded border-zinc-600 bg-zinc-700 text-blue-500 cursor-pointer"
                                                            />
                                                            <span>Fill Shape</span>
                                                        </label>
                                                        {selectedObject.fillShape && (
                                                            <input
                                                                type="color"
                                                                value={selectedObject.fillColor || '#ffffff'}
                                                                onChange={(e) => {
                                                                    const color = e.target.value;
                                                                    setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, fillColor: color } : o));
                                                                    setSelectedObject(prev => ({ ...prev, fillColor: color }));
                                                                }}
                                                                className="flex-1 h-5 bg-transparent cursor-pointer rounded border-none p-0"
                                                            />
                                                        )}
                                                    </div>

                                                    {selectedObject.fillShape && (
                                                        <div className="px-2 pb-1 space-y-1">
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-[10px] text-zinc-500 w-10">Opacity</span>
                                                                <input
                                                                    type="range"
                                                                    min={0}
                                                                    max={100}
                                                                    step={5}
                                                                    value={selectedObject.fillOpacity !== undefined ? selectedObject.fillOpacity : 100}
                                                                    onChange={(e) => {
                                                                        const opacity = parseInt(e.target.value);
                                                                        setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, fillOpacity: opacity } : o));
                                                                        setSelectedObject(prev => ({ ...prev, fillOpacity: opacity }));
                                                                    }}
                                                                    className="flex-1 h-1.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
                                                                />
                                                                <span className="text-[10px] text-zinc-400 w-8 text-right">{selectedObject.fillOpacity !== undefined ? selectedObject.fillOpacity : 100}%</span>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Allow Dots & Lines Inside - disabled when Fill is enabled OR not using pattern background */}
                                                    {(() => {
                                                        // Mirror exact logic from redrawCanvas for consistent pattern detection
                                                        const dims = getPageDimensions();
                                                        const pHeight = dims.logicalHeight;
                                                        const pIndex = Math.floor((selectedObject.y || selectedObject.start?.y || 0) / (pHeight + 10));
                                                        const defaultSettings = { bgStyle, patternType };
                                                        const pageSettings = pageBackgrounds?.[pIndex] || pageBackgrounds?.[String(pIndex)] || defaultSettings;
                                                        const effBgStyle = pageSettings.bgStyle !== undefined ? pageSettings.bgStyle : bgStyle;
                                                        const effPatternType = pageSettings.patternType !== undefined ? pageSettings.patternType : patternType;
                                                        const isPatternActive = effBgStyle === 'pattern' && effPatternType !== 'none';
                                                        const isDisabled = selectedObject.fillShape || !isPatternActive;

                                                        return (
                                                            <label className={`flex items-center gap-2 px-2 py-1 text-xs cursor-pointer ${isDisabled ? 'text-zinc-500' : 'text-zinc-300'}`}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={selectedObject.allowPatternInside !== false}
                                                                    disabled={isDisabled}
                                                                    onChange={(e) => {
                                                                        const allow = e.target.checked;
                                                                        setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, allowPatternInside: allow } : o));
                                                                        setSelectedObject(prev => ({ ...prev, allowPatternInside: allow }));
                                                                    }}
                                                                    className="rounded border-zinc-600 bg-zinc-700 text-blue-500 disabled:opacity-50"
                                                                />
                                                                <span>Allow Dots & Lines Inside</span>
                                                            </label>
                                                        );
                                                    })()}
                                                </div>
                                            )}

                                            {/* Flip/Rotate Controls */}
                                            {selectedObject.type !== 'audio' && (
                                                <div className="flex gap-1 mt-1 border-t border-zinc-700 pt-1">
                                                    <button onClick={() => transformSelectedObject('flipH')} className="flex-1 py-1 hover:bg-zinc-700 rounded text-xs text-zinc-300" title="Flip Horizontal">Flip H</button>
                                                    <button onClick={() => transformSelectedObject('flipV')} className="flex-1 py-1 hover:bg-zinc-700 rounded text-xs text-zinc-300" title="Flip Vertical">Flip V</button>
                                                </div>
                                            )}

                                            <div className="h-px bg-zinc-600 my-1" />

                                            <div className="flex gap-1">
                                                <button
                                                    onClick={() => moveLayer('forward')}
                                                    className="flex-1 px-2 py-1.5 hover:bg-zinc-700 rounded text-xs text-zinc-300"
                                                    title="Bring Forward"
                                                >
                                                    <ArrowUp size={14} className="mx-auto" />
                                                </button>
                                                <button
                                                    onClick={() => moveLayer('backward')}
                                                    className="flex-1 px-2 py-1.5 hover:bg-zinc-700 rounded text-xs text-zinc-300"
                                                    title="Send Backward"
                                                >
                                                    <ArrowDown size={14} className="mx-auto" />
                                                </button>
                                            </div>

                                            {selectedObject.type === 'group' && (
                                                <>
                                                    {/* Allow Dots & Lines Inside for Groups */}
                                                    {(() => {
                                                        const dims = getPageDimensions();
                                                        const pHeight = dims.logicalHeight;
                                                        const objY = selectedObject.y || selectedObject.start?.y || 0;
                                                        const pIndex = Math.floor(objY / (pHeight + 10));
                                                        const defaultSettings = { bgStyle, patternType };
                                                        const pageSettings = pageBackgrounds?.[pIndex] || pageBackgrounds?.[String(pIndex)] || defaultSettings;
                                                        const effBgStyle = pageSettings.bgStyle !== undefined ? pageSettings.bgStyle : bgStyle;
                                                        const effPatternType = pageSettings.patternType !== undefined ? pageSettings.patternType : patternType;
                                                        const isPatternActive = effBgStyle === 'pattern' && effPatternType !== 'none';
                                                        const isDisabled = !isPatternActive;

                                                        return (
                                                            <label className={`flex items-center gap-2 px-2 py-1 text-xs cursor-pointer ${isDisabled ? 'text-zinc-500' : 'text-zinc-300'}`}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={selectedObject.allowPatternInside !== false}
                                                                    disabled={isDisabled}
                                                                    onChange={(e) => {
                                                                        const allow = e.target.checked;
                                                                        setObjects(prev => prev.map(o => o.id === selectedObject.id ? { ...o, allowPatternInside: allow } : o));
                                                                        setSelectedObject(prev => ({ ...prev, allowPatternInside: allow }));
                                                                    }}
                                                                    className="rounded border-zinc-600 bg-zinc-700 text-blue-500 disabled:opacity-50"
                                                                />
                                                                <span>Allow Dots & Lines Inside</span>
                                                            </label>
                                                        );
                                                    })()}
                                                    <button
                                                        onClick={uncombineSelectedObject}
                                                        className="flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-700 rounded text-sm text-red-400 w-full mt-1"
                                                    >
                                                        <Layers size={14} /> Un-Group
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </>
                                );
                            })()
                        }



                        {/* Text Formatting Context Menu - ABSOLUTE POSITIONING relative to canvas */}
                        {
                            textFormatMenu && textSelectStart !== null && textSelectEnd !== null && textSelectStart !== textSelectEnd && !activeTool && !dragMode && (
                                <div
                                    ref={contextMenuRef}
                                    className="absolute z-[40] bg-zinc-900 border border-zinc-600 rounded-xl shadow-2xl p-3 animate-in fade-in zoom-in-95 duration-150"
                                    style={(() => {
                                        const MENU_WIDTH = 260;
                                        const MENU_HEIGHT = 300;
                                        const PADDING = 10;
                                        const TOP_BAR_CLEARANCE = 80;

                                        // Get the actual visible container bounds
                                        const container = containerRef.current;
                                        const containerRect = container ? container.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

                                        // Calculate raw position (canvas coords * zoom)
                                        const rawX = textFormatMenu.x * zoomLevel;
                                        const rawY = textFormatMenu.y * zoomLevel;

                                        // Get scroll offsets
                                        const scrollLeft = container ? container.scrollLeft : 0;
                                        const scrollTop = container ? container.scrollTop : 0;

                                        // Calculate position relative to container's visible area
                                        let left, top;

                                        if (textFormatMenu.centered) {
                                            // For centered (Ctrl+A), position in center of visible area
                                            left = containerRect.width / 2;
                                            top = containerRect.height / 2;
                                        } else {
                                            // Normal positioning - adjust for scroll
                                            left = rawX - scrollLeft + 10;
                                            top = rawY - scrollTop - 190;

                                            // If positioning above text hits the toolbar, position it below instead
                                            if (top < TOP_BAR_CLEARANCE) {
                                                top = rawY - scrollTop + 30;
                                            }
                                        }

                                        // Clamp to stay within visible container bounds
                                        const maxLeft = containerRect.width - MENU_WIDTH - PADDING;
                                        const maxTop = containerRect.height - MENU_HEIGHT - PADDING;

                                        left = Math.max(PADDING, Math.min(left, maxLeft));
                                        top = Math.max(TOP_BAR_CLEARANCE, Math.min(top, maxTop));

                                        return {
                                            left: left,
                                            top: top,
                                            transform: textFormatMenu.centered ? 'translate(-50%, -50%)' : 'none',
                                            minWidth: '260px',
                                            position: 'fixed',
                                            // Position relative to container, not canvas
                                            marginLeft: containerRect.left,
                                            marginTop: containerRect.top
                                        };
                                    })()}
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {/* "Format Selection" Label */}
                                    <div className="text-xs text-zinc-500 font-bold mb-1 uppercase tracking-wide">Format Selection</div>

                                    {/* Row 1: B, I, U, H, Copy Buttons */}
                                    <div className="flex gap-1 mb-2">
                                        <button
                                            onClick={() => {
                                                const start = Math.min(textSelectStart, textSelectEnd);
                                                const end = Math.max(textSelectStart, textSelectEnd);
                                                const rawStyle = getCharStyle(start) || {};
                                                const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                applyStyleToRange(start, end, { ...existingStyle, bold: !existingStyle.bold });
                                                setTimeout(() => redrawCanvas(), 0);
                                            }}
                                            className={`flex-1 py-2 rounded-lg font-bold transition-colors ${(getCharStyle(Math.min(textSelectStart, textSelectEnd)) || {}).bold
                                                ? "bg-red-600 text-white"
                                                : "bg-zinc-800 hover:bg-zinc-700 text-white"
                                                }`}
                                        >
                                            B
                                        </button>
                                        <button
                                            onClick={() => {
                                                const start = Math.min(textSelectStart, textSelectEnd);
                                                const end = Math.max(textSelectStart, textSelectEnd);
                                                const rawStyle = getCharStyle(start) || {};
                                                const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                applyStyleToRange(start, end, { ...existingStyle, italic: !existingStyle.italic });
                                                setTimeout(() => redrawCanvas(), 0);
                                            }}
                                            className={`flex-1 py-2 rounded-lg italic transition-colors ${(getCharStyle(Math.min(textSelectStart, textSelectEnd)) || {}).italic
                                                ? "bg-green-600 text-white"
                                                : "bg-zinc-800 hover:bg-zinc-700 text-white"
                                                }`}
                                        >
                                            I
                                        </button>
                                        <button
                                            onClick={() => {
                                                const start = Math.min(textSelectStart, textSelectEnd);
                                                const end = Math.max(textSelectStart, textSelectEnd);
                                                const rawStyle = getCharStyle(start) || {};
                                                const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                applyStyleToRange(start, end, { ...existingStyle, underline: !existingStyle.underline });
                                                setTimeout(() => redrawCanvas(), 0);
                                            }}
                                            className={`flex-1 py-2 rounded-lg underline transition-colors ${(getCharStyle(Math.min(textSelectStart, textSelectEnd)) || {}).underline
                                                ? "bg-blue-600 text-white"
                                                : "bg-zinc-800 hover:bg-zinc-700 text-white"
                                                }`}
                                        >
                                            U
                                        </button>
                                        <button
                                            onClick={() => {
                                                const start = Math.min(textSelectStart, textSelectEnd);
                                                const end = Math.max(textSelectStart, textSelectEnd);

                                                if (start !== end) {
                                                    // Selection exists - apply to selection
                                                    const rawStyle = getCharStyle(start) || {};
                                                    const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                    const isHighlighted = !!existingStyle.highlightColor;
                                                    const newHighlightState = !isHighlighted;
                                                    applyStyleToRange(start, end, { ...existingStyle, highlightColor: newHighlightState ? '#fde047' : undefined });
                                                    // setIsHighlight(newHighlightState); // Fix: Don't change global tool state
                                                    setTimeout(() => redrawCanvas(), 0);
                                                } else {
                                                    // No selection - toggle global state
                                                    setIsHighlight(!isHighlight);
                                                }
                                            }}
                                            className={`flex-1 py-2 rounded-lg font-bold transition-colors ${(textSelectStart !== textSelectEnd
                                                ? (getCharStyle(Math.min(textSelectStart, textSelectEnd)) || {}).highlightColor
                                                : isHighlight)
                                                ? "bg-yellow-400 text-black"
                                                : "bg-zinc-800 hover:bg-zinc-700 text-white"
                                                }`}
                                            title="Highlight"
                                        >
                                            H
                                        </button>
                                        {/* Copy Button - copies selected text to clipboard */}
                                        <button
                                            onClick={() => {
                                                const start = Math.min(textSelectStart, textSelectEnd);
                                                const end = Math.max(textSelectStart, textSelectEnd);
                                                const selectedText = typedText.slice(start, end);
                                                navigator.clipboard.writeText(selectedText).catch(console.error);
                                            }}
                                            className="flex-1 py-2 rounded-lg transition-colors bg-zinc-800 hover:bg-zinc-700 text-white flex items-center justify-center"
                                            title="Copy selected text"
                                        >
                                            <Copy size={14} />
                                        </button>
                                    </div>

                                    {/* Row 2: Conditional Highlight Colors */}
                                    {(() => {
                                        const start = Math.min(textSelectStart || 0, textSelectEnd || 0);
                                        const style = getCharStyle(start) || {};
                                        const isHighlightActive = !!style.highlightColor;

                                        if (!isHighlightActive) return null;

                                        return (
                                            <div className="mb-2 px-1 py-1 bg-zinc-800/50 rounded-lg border border-white/5 relative">
                                                <div className="flex gap-1 flex-wrap justify-between items-center">
                                                    {/* Vibrant Colors: Yellow, Green, Cyan, Magenta, Purple, Orange, Red, White */}
                                                    {['#FFFF00', '#00FF00', '#00FFFF', '#FF00FF', '#9D00FF', '#FF8C00', '#FF0000', '#FFFFFF'].map(color => (
                                                        <button
                                                            key={color}
                                                            onClick={() => {
                                                                const start = Math.min(textSelectStart, textSelectEnd);
                                                                const end = Math.max(textSelectStart, textSelectEnd);
                                                                const rawStyle = getCharStyle(start) || {};
                                                                const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                                applyStyleToRange(start, end, { ...existingStyle, highlightColor: color });
                                                                setTimeout(() => redrawCanvas(), 0);
                                                            }}
                                                            className={`w-5 h-5 rounded border transition-transform hover:scale-110 ${style.highlightColor === color ? 'border-white scale-110 shadow-sm' : 'border-zinc-600'}`}
                                                            style={{ backgroundColor: color }}
                                                            title={color}
                                                        />
                                                    ))}

                                                    {/* Custom Picker - Styled with rainbow gradient */}
                                                    <div className="relative w-5 h-5 rounded border border-zinc-600 overflow-hidden cursor-pointer hover:scale-110 transition-transform flex items-center justify-center bg-gradient-to-tr from-yellow-400 via-red-500 to-blue-500">
                                                        <input
                                                            type="color"
                                                            defaultValue={style.highlightColor || "#FFFF00"}
                                                            onChange={(e) => {
                                                                const start = Math.min(textSelectStart, textSelectEnd);
                                                                const end = Math.max(textSelectStart, textSelectEnd);
                                                                const rawStyle = getCharStyle(start) || {};
                                                                const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                                applyStyleToRange(start, end, { ...existingStyle, highlightColor: e.target.value });
                                                            }}
                                                            className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                                                            title="Custom Highlight Color"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })()}

                                    {/* Font Family - Custom Dropdown for controlled height */}
                                    <div className="mb-3">
                                        <label className="text-xs text-zinc-400 block mb-1">Font Style</label>
                                        <details
                                            className="relative w-full group"
                                            onBlur={(e) => {
                                                // Close on outside click/blur
                                                if (!e.currentTarget.contains(e.relatedTarget)) {
                                                    e.currentTarget.removeAttribute('open');
                                                }
                                            }}
                                        >
                                            <summary className="w-full px-2 py-1 bg-zinc-700 border border-zinc-600 rounded-lg text-white text-xs outline-none focus:ring-1 focus:ring-blue-500 list-none cursor-pointer flex justify-between items-center h-7 select-none">
                                                <span className="truncate" style={{
                                                    fontFamily: (() => {
                                                        const start = Math.min(textSelectStart || 0, textSelectEnd || 0);
                                                        const style = getCharStyle(start);
                                                        return style?.fontFamily || fontFamily || 'Segoe UI';
                                                    })()
                                                }}>
                                                    {(() => {
                                                        const start = Math.min(textSelectStart || 0, textSelectEnd || 0);
                                                        const style = getCharStyle(start);
                                                        return style?.fontFamily || fontFamily || 'Segoe UI';
                                                    })()}
                                                </span>
                                                <span className="text-zinc-500 text-[8px]">▼</span>
                                            </summary>

                                            <div className="absolute top-full left-0 w-full max-h-24 overflow-y-auto bg-zinc-800 border border-zinc-600 rounded-lg mt-1 z-[60] shadow-xl">
                                                {[
                                                    "Arial", "Arial Black", "Calibri", "Cambria", "Comic Sans MS", "Courier New",
                                                    "Franklin Gothic Medium", "Garamond", "Georgia", "Gill Sans", "Helvetica",
                                                    "Impact", "Lucida Console", "Open Sans", "Palatino Linotype", "Roboto",
                                                    "Segoe UI", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana"
                                                ].map(font => (
                                                    <div
                                                        key={font}
                                                        className="px-2 py-1.5 hover:bg-blue-600 cursor-pointer text-xs text-white"
                                                        style={{ fontFamily: font }}
                                                        onMouseDown={(e) => {
                                                            // Prevent default to avoid focus loss/blur before execution (optional but safer)
                                                            e.preventDefault();
                                                            const start = Math.min(textSelectStart, textSelectEnd);
                                                            const end = Math.max(textSelectStart, textSelectEnd);
                                                            const rawStyle = getCharStyle(start) || {};
                                                            const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                            applyStyleToRange(start, end, { ...existingStyle, fontFamily: font });
                                                            setTimeout(() => redrawCanvas(), 0);
                                                            e.currentTarget.closest('details').removeAttribute('open');
                                                        }}
                                                    >
                                                        {font}
                                                    </div>
                                                ))}
                                            </div>
                                        </details>
                                    </div>

                                    {/* Font Size */}
                                    <div className="mb-3">
                                        <label className="text-xs text-zinc-400 block mb-1">
                                            Font Size: {(() => {
                                                const start = Math.min(textSelectStart || 0, textSelectEnd || 0);
                                                const style = getCharStyle(start);
                                                return style?.fontSize || fontSize;
                                            })()}px (max 25px)
                                        </label>
                                        <input
                                            type="range"
                                            min="8"
                                            max="25"
                                            value={(() => {
                                                const start = Math.min(textSelectStart || 0, textSelectEnd || 0);
                                                const style = getCharStyle(start);
                                                return style?.fontSize || fontSize;
                                            })()}
                                            onChange={(e) => {
                                                const newSize = parseInt(e.target.value);
                                                const start = Math.min(textSelectStart, textSelectEnd);
                                                const end = Math.max(textSelectStart, textSelectEnd);
                                                const rawStyle = getCharStyle(start) || {};
                                                const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                applyStyleToRange(start, end, { ...existingStyle, fontSize: newSize });
                                            }}
                                            className="w-full h-2 rounded-lg appearance-none cursor-pointer bg-zinc-700 accent-blue-500"
                                        />
                                    </div>

                                    {/* Font Colour */}
                                    <div className="mb-2">
                                        <label className="text-xs text-zinc-400 block mb-1">Font Colour</label>
                                        <div className="flex gap-1 flex-wrap">
                                            {['#ffffff', '#ef4444', '#22c55e', '#3b82f6', '#eab308', '#f97316', '#a855f7', '#ec4899'].map(color => (
                                                <button
                                                    key={color}
                                                    onClick={() => {
                                                        const start = Math.min(textSelectStart, textSelectEnd);
                                                        const end = Math.max(textSelectStart, textSelectEnd);
                                                        const rawStyle = getCharStyle(start) || {};
                                                        const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                        applyStyleToRange(start, end, { ...existingStyle, color });
                                                    }}
                                                    className="w-7 h-7 rounded border border-zinc-600 hover:scale-110 transition-transform"
                                                    style={{ backgroundColor: color }}
                                                />
                                            ))}
                                            <div className="relative w-7 h-7 rounded border border-zinc-600 overflow-hidden cursor-pointer hover:scale-110 transition-transform flex items-center justify-center bg-gradient-to-tr from-yellow-400 via-red-500 to-blue-500">
                                                <input
                                                    type="color"
                                                    defaultValue={fontColor}
                                                    onChange={(e) => {
                                                        const start = Math.min(textSelectStart, textSelectEnd);
                                                        const end = Math.max(textSelectStart, textSelectEnd);
                                                        const rawStyle = getCharStyle(start) || {};
                                                        const { start: _s, end: _e, ...existingStyle } = rawStyle;
                                                        applyStyleToRange(start, end, { ...existingStyle, color: e.target.value });
                                                    }}
                                                    className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                                                    title="Custom Font Color"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )
                        }

                        {/* Text Box Input Overlay - MOVED INSIDE */}
                        {
                            textBoxInput && (
                                <div className="absolute bg-zinc-800 border border-zinc-600 rounded p-1 z-50 shadow-xl" style={{ left: textBoxInput.x * zoomLevel, top: textBoxInput.y * zoomLevel }}>
                                    <textarea
                                        id="textbox-input-area"
                                        autoFocus
                                        defaultValue={textBoxInput.text || ''}
                                        className="bg-transparent text-white outline-none resize-none"
                                        style={{
                                            width: textBoxInput.width * zoomLevel,
                                            height: textBoxInput.height * zoomLevel,
                                            fontSize: `${16 * zoomLevel}px`,
                                            fontFamily: 'sans-serif'
                                        }}
                                        placeholder="Type here..."
                                        onBlur={(e) => handleTextBoxCommit(e.target.value)}
                                        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.blur(); } }}
                                    />
                                </div>
                            )
                        }

                        {/* Audio Rename Popup - Simple inline rename */}
                        {
                            renamingAudioId && (() => {
                                const audioObj = objects.find(o => o.id === renamingAudioId);
                                if (!audioObj) return null;
                                return (
                                    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/60 backdrop-blur-sm"
                                        onClick={(e) => { if (e.target === e.currentTarget) { setRenamingAudioId(null); setRenameInput(''); } }}>
                                        <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-5 w-72 shadow-2xl animate-in zoom-in-95 duration-200">
                                            <label className="text-xs text-zinc-400 mb-1 block">Rename Audio</label>
                                            <input
                                                type="text"
                                                value={renameInput}
                                                onChange={(e) => setRenameInput(e.target.value)}
                                                className="w-full bg-zinc-800 border border-zinc-600 rounded-lg px-3 py-2 text-white text-sm outline-none focus:border-blue-500"
                                                placeholder="Enter name..."
                                                autoFocus
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        // Allow saving empty string to clear the name
                                                        setObjects(prev => prev.map(o => o.id === renamingAudioId ? { ...o, displayName: renameInput.trim() } : o));
                                                        setTimeout(() => saveNote(false), 300);
                                                        setRenamingAudioId(null);
                                                        setRenameInput('');
                                                    } else if (e.key === 'Escape') {
                                                        setRenamingAudioId(null);
                                                        setRenameInput('');
                                                    }
                                                }}
                                            />
                                            <div className="flex gap-2 mt-3">
                                                <button
                                                    onClick={() => {
                                                        // Allow saving empty string to clear the name
                                                        setObjects(prev => prev.map(o => o.id === renamingAudioId ? { ...o, displayName: renameInput.trim() } : o));
                                                        setTimeout(() => saveNote(false), 300);
                                                        setRenamingAudioId(null);
                                                        setRenameInput('');
                                                    }}
                                                    className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg text-white text-sm font-medium transition-colors"
                                                >
                                                    Save
                                                </button>
                                                <button
                                                    onClick={() => { setRenamingAudioId(null); setRenameInput(''); }}
                                                    className="flex-1 py-2 bg-zinc-700 hover:bg-zinc-600 rounded-lg text-zinc-300 text-sm font-medium transition-colors"
                                                >
                                                    Cancel
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()
                        }


                        {/* Delete Page Modal */}
                        {deletePageOpen && (
                            <div
                                className="fixed inset-0 z-[500] flex items-center justify-center bg-black/60 backdrop-blur-sm"
                                onClick={(e) => { if (e.target === e.currentTarget) { setDeletePageOpen(false); setSelectedPagesToDelete([]); } }}
                            >
                                <div
                                    className="bg-zinc-900 border border-zinc-700 rounded-xl p-5 w-80 shadow-2xl animate-in zoom-in-95 duration-200"
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onMouseUp={(e) => e.stopPropagation()}
                                    onMouseMove={(e) => e.stopPropagation()}
                                >
                                    <div className="flex items-center gap-2 mb-4">
                                        <Trash2 size={18} className="text-red-400" />
                                        <h3 className="text-lg font-semibold text-white">Delete Pages</h3>
                                    </div>

                                    <div className="text-xs text-zinc-500 mb-3">Select pages to delete:</div>

                                    <div className="max-h-[300px] overflow-y-auto space-y-1 pr-2 styled-scrollbars">
                                        {Array.from({ length: getTotalPages() }, (_, i) => (
                                            <label
                                                key={i}
                                                className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors ${selectedPagesToDelete.includes(i + 1)
                                                    ? 'bg-red-500/20 border border-red-500/30'
                                                    : 'hover:bg-zinc-800 border border-transparent'
                                                    }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={selectedPagesToDelete.includes(i + 1)}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedPagesToDelete(prev => [...prev, i + 1]);
                                                        } else {
                                                            setSelectedPagesToDelete(prev => prev.filter(p => p !== i + 1));
                                                        }
                                                    }}
                                                    className="w-4 h-4 rounded border-zinc-600 bg-zinc-700 accent-red-500"
                                                />
                                                <span className={`text-sm ${selectedPagesToDelete.includes(i + 1) ? 'text-red-300' : 'text-zinc-300'}`}>
                                                    Page {i + 1}
                                                </span>
                                                {currentPageIndex === i && (
                                                    <span className="text-[10px] text-blue-400 bg-blue-500/20 px-1.5 py-0.5 rounded">Current</span>
                                                )}
                                            </label>
                                        ))}
                                    </div>

                                    <div className="flex gap-2 mt-4 pt-3 border-t border-zinc-700">
                                        <button
                                            onClick={() => deletePages(selectedPagesToDelete)}
                                            disabled={selectedPagesToDelete.length === 0}
                                            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 ${selectedPagesToDelete.length === 0
                                                ? 'bg-zinc-700 text-zinc-500 cursor-not-allowed'
                                                : 'bg-red-600 hover:bg-red-700 text-white'
                                                }`}
                                        >
                                            <Trash2 size={14} />
                                            Delete {selectedPagesToDelete.length > 0 ? `(${selectedPagesToDelete.length})` : ''}
                                        </button>
                                        <button
                                            onClick={() => { setDeletePageOpen(false); setSelectedPagesToDelete([]); }}
                                            className="flex-1 py-2 bg-zinc-700 hover:bg-zinc-600 rounded-lg text-zinc-300 text-sm font-medium transition-colors"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                    </div>

                    {/* Custom Cursor Overlay */}
                    {(activeTool === 'pen' || activeTool === 'highlighter') && mousePosition && (
                        <div
                            className="pointer-events-none fixed z-[9999] rounded-full border border-white/50 -translate-x-1/2 -translate-y-1/2 transition-transform duration-75"
                            style={{
                                left: mousePosition.x,
                                top: mousePosition.y,
                                width: (activeTool === 'pen' ? penSize : 20) * zoomLevel,
                                height: (activeTool === 'pen' ? penSize : 20) * zoomLevel,
                                backgroundColor: penColor,
                                opacity: activeTool === 'highlighter' ? 0.5 : 0.8,
                                boxShadow: '0 0 4px rgba(0,0,0,0.3)'
                            }}
                        />
                    )}

                    {/* Custom Scrollbars - FIXED POSITIONING relative to wrapper (Sibling to container) */}
                    <div
                        ref={vThumbRef}
                        className="custom-scrollbar custom-v"
                        style={{ right: 4, width: 8, display: 'none', top: 60 }} // Fixed positioning at 60px
                        onMouseDown={(e) => handleScrollDragStart(e, 'v')}
                    />
                    <div
                        ref={hThumbRef}
                        className="custom-scrollbar custom-h"
                        style={{ bottom: 4, height: 8, display: 'none' }}
                        onMouseDown={(e) => handleScrollDragStart(e, 'h')}
                    />





                    {/* Custom Scrollbar Styles for Panel */}
                    <style>{`
                .custom-scrollbar::-webkit-scrollbar { width: 4px; }
                .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
                .custom-scrollbar::-webkit-scrollbar-thumb { background: #52525b; border-radius: 4px; }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #71717a; }
            `}</style>

                    {/* Adding Bookmark Mode Toast */}
                    {
                        addingBookmark && (
                            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-yellow-500 text-black px-4 py-2.5 rounded-full text-sm z-[500] flex items-center gap-3 shadow-xl animate-in fade-in zoom-in-95">
                                <Bookmark size={18} />
                                <input
                                    type="text"
                                    value={bookmarkLabel}
                                    onChange={(e) => setBookmarkLabel(e.target.value)}
                                    placeholder="Bookmark name..."
                                    className="px-2 py-1 rounded-lg text-sm bg-white/80 w-32 outline-none focus:ring-2 focus:ring-yellow-600"
                                    autoFocus
                                />
                                <span className="font-medium">Click on canvas to place</span>
                                <button
                                    onClick={() => { setAddingBookmark(false); setBookmarkLabel(''); }}
                                    className="hover:bg-yellow-600 p-1.5 rounded-full transition-colors"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        )
                    }


                </div>
            </div>
        </ErrorBoundary >
    );
});

export default NoteEditor;
