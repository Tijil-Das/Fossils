import React, { useState, useEffect, useRef, useCallback, useMemo, memo } from 'react';
import {
    X, Undo, Redo, ZoomIn, ZoomOut, Save, Minus, Maximize2, Minimize2,
    Search, Replace, ReplaceAll, ChevronDown, ChevronUp, MoreHorizontal
} from 'lucide-react';
import { getNoteContent, saveNoteContentAsync } from '../utils/store';
import { throttleRAF } from '../utils/throttle';
import { useBasicUndoRedo_V2 } from '../hooks/useBasicUndoRedo_V2';

// Constants for A4 layout (matching NoteEditor.jsx)
// Constants for Layout
const LOGICAL_PAGE_W = 1142;
const PAGE_PADDING = 50;

const FONT_OPTIONS = [
    { name: 'Cambria', value: 'Cambria, serif' },
    { name: 'Inter', value: 'Inter, -apple-system, sans-serif' },
    { name: 'Georgia', value: 'Georgia, serif' },
    { name: 'Times New Roman', value: '"Times New Roman", serif' },
    { name: 'Garamond', value: 'Garamond, serif' },
    { name: 'Palatino', value: '"Palatino Linotype", serif' },
    { name: 'Arial', value: 'Arial, sans-serif' },
    { name: 'Helvetica', value: 'Helvetica, sans-serif' },
    { name: 'Verdana', value: 'Verdana, sans-serif' },
    { name: 'Tahoma', value: 'Tahoma, sans-serif' },
    { name: 'Trebuchet MS', value: '"Trebuchet MS", sans-serif' },
    { name: 'Gill Sans', value: '"Gill Sans", sans-serif' },
    { name: 'Calibri', value: 'Calibri, sans-serif' },
    { name: 'Consolas', value: 'Consolas, monospace' },
    { name: 'Monaco', value: 'Monaco, monospace' },
    { name: 'Courier New', value: '"Courier New", monospace' },
    { name: 'Lucida Console', value: '"Lucida Console", monospace' },
    { name: 'Impact', value: 'Impact, sans-serif' },
    { name: 'Copperplate', value: 'Copperplate, serif' },
    { name: 'Optima', value: 'Optima, sans-serif' },
    { name: 'Didot', value: 'Didot, serif' },
    { name: 'American Typewriter', value: '"American Typewriter", serif' }
];

const NoteEditor_Basic = memo(({ noteData }) => {
    const [loading, setLoading] = useState(true);
    const [title, setTitle] = useState(noteData.title || 'Untitled Note');
    const [typedText, setTypedText] = useState('');
    const [objects, setObjects] = useState([]);
    const [zoom, setZoom] = useState(1);
    const [fontFamily, setFontFamily] = useState('Cambria, serif');
    const [caretIndex, setCaretIndex] = useState(0);
    const [selection, setSelection] = useState({ start: null, end: null });
    const [isMaximized, setIsMaximized] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [lastSaved, setLastSaved] = useState(null);
    const [isEditingTitle, setIsEditingTitle] = useState(false);

    // Find/Replace State
    const [isFindOpen, setIsFindOpen] = useState(false);
    const [isReplaceOpen, setIsReplaceOpen] = useState(false);
    const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
    const [findText, setFindText] = useState('');
    const [replaceText, setReplaceText] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [currentResultIndex, setCurrentResultIndex] = useState(0);
    const isDraggingRef = useRef(false);
    const hasCenteredRef = useRef(false);

    // Search Logic
    useEffect(() => {
        if (!findText) {
            setSearchResults([]);
            setCurrentResultIndex(0);
            return;
        }

        try {
            const regex = new RegExp(findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
            const matches = [];
            let match;
            while ((match = regex.exec(typedText)) !== null) {
                matches.push({ start: match.index, end: match.index + match[0].length });
            }
            setSearchResults(matches);
            setCurrentResultIndex(prev => (matches.length > 0 ? Math.min(prev, matches.length - 1) : 0));
        } catch (e) {
            console.error('Search regex error:', e);
            setSearchResults([]);
        }
    }, [findText, typedText]);

    // Save content
    const saveContent = useCallback(() => {
        if (loading) return;
        const content = {
            typedText,
            objects,
            fontFamily,
            modifiedAt: new Date().toISOString()
        };
        saveNoteContentAsync(noteData.notebookId, noteData.chapterId, noteData.noteId, {
            ...noteData,
            title,
            content
        });
        setLastSaved(new Date());
    }, [noteData, title, typedText, objects, loading]);

    // Auto-save logic
    useEffect(() => {
        if (loading) return;

        setIsSaving(true);
        const timer = setTimeout(() => {
            saveContent();
            setIsSaving(false);
        }, 1500);

        return () => clearTimeout(timer);
    }, [typedText, title, objects, loading, saveContent]);

    // Window controls
    const handleMinimize = useCallback(() => {
        try {
            window.electron.send('window-minimize');
        } catch { /* ignore */ }
    }, []);

    const handleMaximize = useCallback(async () => {
        try {
            const maximized = await window.electron.invoke('window-is-maximized');
            window.electron.send('window-maximize');
            setIsMaximized(!maximized);
        } catch { /* ignore */ }
    }, []);

    const handleClose = useCallback(() => {
        if (loading) return;
        saveContent();
        try {
            window.electron.send('window-close');
        } catch { /* ignore */ }
    }, [loading, saveContent]);

    const canvasRef = useRef(null);
    const containerRef = useRef(null);
    const lineRectsRef = useRef([]);

    // Text Engine Constants
    const activeFontSize = 17;
    const lineHeight = 1.6;

    // Undo/Redo Hook
    const { record, undo, redo, canUndo, canRedo } = useBasicUndoRedo_V2(70, 800);

    const applyState = useCallback((state) => {
        if (!state) return;
        setTypedText(state.typedText);
        setObjects(state.objects);
        setCaretIndex(state.caretIndex);
        setSelection({ start: null, end: null });
    }, []);

    const handleUndo = () => undo({ typedText, objects, caretIndex }, applyState);
    const handleRedo = () => redo({ typedText, objects, caretIndex }, applyState);

    // Find/Replace Actions
    const handleFindNext = () => {
        if (searchResults.length === 0) return;
        const nextIdx = (currentResultIndex + 1) % searchResults.length;
        setCurrentResultIndex(nextIdx);
        setCaretIndex(searchResults[nextIdx].start);
    };

    const handleFindPrev = () => {
        if (searchResults.length === 0) return;
        const prevIdx = (currentResultIndex - 1 + searchResults.length) % searchResults.length;
        setCurrentResultIndex(prevIdx);
        setCaretIndex(searchResults[prevIdx].start);
    };

    const handleReplace = () => {
        if (searchResults.length === 0) return;
        const match = searchResults[currentResultIndex];
        const prevState = { typedText, objects, caretIndex };

        const newText = typedText.substring(0, match.start) + replaceText + typedText.substring(match.end);
        setTypedText(newText);
        record(prevState, true);

        // Let the useEffect recalculate searchResults, then we stay at same index or move next
    };

    const handleReplaceAll = () => {
        if (!findText) return;
        const prevState = { typedText, objects, caretIndex };

        const regex = new RegExp(findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        const newText = typedText.replace(regex, replaceText);

        if (newText !== typedText) {
            setTypedText(newText);
            record(prevState, true);
        }
    };

    const closeFind = () => {
        setIsFindOpen(false);
        setIsReplaceOpen(false);
        setIsMoreMenuOpen(false);
        setFindText('');
        setSearchResults([]);
        containerRef.current?.focus();
    };

    // Load initial content
    useEffect(() => {
        const loadContent = async () => {
            try {
                const saved = getNoteContent(noteData.notebookId, noteData.chapterId, noteData.noteId);
                if (saved) {
                    const initialText = saved.content?.typedText || '';
                    const initialObjects = saved.content?.objects || [];
                    const initialFont = saved.content?.fontFamily || 'Cambria, serif';
                    setTypedText(initialText);
                    setObjects(initialObjects);
                    setFontFamily(initialFont);
                    setCaretIndex(initialText.length);
                }
            } catch (err) {
                console.error('[NoteEditor_Basic] Failed to load content:', err);
            } finally {
                setLoading(false);
            }
        };
        loadContent();

        // Listen for remote updates (e.g., from Agentic AI writing)
        const handleNoteUpdated = (event, data) => {
            if (data.notebookId === noteData.notebookId &&
                data.chapterId === noteData.chapterId &&
                data.noteId === noteData.noteId) {

                if (data.replace) {
                    setTypedText(data.text);
                } else {
                    setTypedText(prev => prev ? prev + '\n' + data.text : data.text);
                }
            }
        };

        let unsubscribe;
        if (window.electron) {
            unsubscribe = window.electron.on('broadcast-note-updated', handleNoteUpdated);
        }

        return () => {
            if (unsubscribe) unsubscribe();
        };
    }, [noteData.notebookId, noteData.chapterId, noteData.noteId, record]);

    // Handle initial loading overlay dismissal
    useEffect(() => {
        if (!loading) {
            if (typeof window.hideNoteLoader === 'function') {
                window.hideNoteLoader();
            }
        }
    }, [loading]);

    // Close More Menu on outside click
    useEffect(() => {
        if (!isMoreMenuOpen) return;
        const handleOutsideClick = (e) => {
            if (!e.target.closest('.relative')) { // Simple check for the More button/dropdown container
                setIsMoreMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, [isMoreMenuOpen]);

    // Default horizontal scroll to center on first load
    useEffect(() => {
        if (!loading && containerRef.current && !hasCenteredRef.current) {
            // Wait for layout to settle
            const timer = requestAnimationFrame(() => {
                const container = containerRef.current;
                if (container) {
                    const scrollWidth = container.scrollWidth;
                    const clientWidth = container.clientWidth;
                    if (scrollWidth > clientWidth) {
                        container.scrollLeft = (scrollWidth - clientWidth) / 2;
                    }
                    hasCenteredRef.current = true;
                }
            });
            return () => cancelAnimationFrame(timer);
        }
    }, [loading]);


    const layout = useMemo(() => {
        const tempCanvas = document.createElement('canvas');
        const ctx = tempCanvas.getContext('2d');
        ctx.font = `400 ${activeFontSize}px ${fontFamily}`;

        const lines = [];
        const margin = 50;
        const maxWidth = LOGICAL_PAGE_W - (margin * 2);

        const paragraphs = typedText.split('\n');
        let currentY = margin + activeFontSize;
        let charOffset = 0;

        paragraphs.forEach((para) => {
            const words = para.split(/(\s+)/);
            let currentLine = { text: '', x: margin, y: Math.floor(currentY), width: 0, charStart: charOffset };

            words.forEach(word => {
                const metrics = ctx.measureText(word);
                if (currentLine.width + metrics.width > maxWidth && currentLine.text.trim() !== '') {
                    lines.push(currentLine);
                    currentY += Math.floor(activeFontSize * lineHeight);
                    currentLine = { text: word, x: margin, y: Math.floor(currentY), width: metrics.width, charStart: charOffset + (lines.length > 0 ? lines[lines.length - 1].text.length : 0) };
                } else {
                    currentLine.text += word;
                    currentLine.width += metrics.width;
                }
            });
            lines.push(currentLine);
            currentY += Math.floor(activeFontSize * lineHeight);
            charOffset += para.length + 1; // +1 for newline
        });

        // Recalculate charStart precisely
        let acc = 0;
        lines.forEach(l => {
            l.charStart = acc;
            acc += l.text.length + (typedText[acc + l.text.length] === '\n' ? 1 : 0);
        });

        const totalH = Math.max(800, currentY + 100);

        return { lines, totalH };
    }, [typedText, activeFontSize, fontFamily]);

    const { lines, totalH: contentHeight } = layout;

    useEffect(() => {
        lineRectsRef.current = lines;
    }, [lines]);

    const getWordBoundary = useCallback((text, index, direction) => {
        if (direction === -1) { // Left
            let i = index;
            // Skip initial whitespace if moving left
            while (i > 0 && /\s/.test(text[i - 1])) i--;
            // Move to start of word
            while (i > 0 && !/\s/.test(text[i - 1])) i--;
            return Math.max(0, i);
        } else { // Right
            let i = index;
            // Skip initial whitespace if moving right
            while (i < text.length && /\s/.test(text[i])) i++;
            // Move to end of word
            while (i < text.length && !/\s/.test(text[i])) i++;
            return Math.min(text.length, i);
        }
    }, []);

    const findIndexAtCoords = useCallback((lx, ly) => {
        const lines = lineRectsRef.current;
        const canvas = canvasRef.current;
        if (!canvas) return 0;
        const ctx = canvas.getContext('2d');
        ctx.font = `400 ${activeFontSize}px ${fontFamily}`;

        let bestLine = lines[0];
        let minDist = Infinity;
        for (const line of lines) {
            const d = Math.abs(ly - line.y + activeFontSize / 2);
            if (d < minDist) {
                minDist = d;
                bestLine = line;
            }
        }
        if (!bestLine) return 0;

        let relativeX = lx - bestLine.x;
        let bestChar = 0;
        let minCharDist = Infinity;
        for (let i = 0; i <= bestLine.text.length; i++) {
            const w = ctx.measureText(bestLine.text.substring(0, i)).width;
            const d = Math.abs(relativeX - w);
            if (d < minCharDist) {
                minCharDist = d;
                bestChar = i;
            }
        }
        return bestLine.charStart + bestChar;
    }, [activeFontSize, fontFamily]);

    // Redraw Canvas
    const redrawCanvas = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        const dpr = window.devicePixelRatio || 1;
        const logicalW = LOGICAL_PAGE_W;
        const logicalH = contentHeight;

        const physicalW = Math.round(logicalW * zoom * dpr);
        const physicalH = Math.round(logicalH * zoom * dpr);

        canvas.width = physicalW;
        canvas.height = physicalH;

        const scaleX = physicalW / logicalW;
        const scaleY = physicalH / logicalH;
        ctx.scale(scaleX, scaleY);

        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, logicalW, logicalH);

        const lines = lineRectsRef.current || [];

        // Set font before ANY measurement!
        ctx.font = `400 ${activeFontSize}px ${fontFamily}`;
        ctx.textBaseline = 'alphabetic';

        // Selection Background
        if (selection.start !== null && selection.end !== null && selection.start !== selection.end) {
            const s = Math.min(selection.start, selection.end);
            const e = Math.max(selection.start, selection.end);
            const margin = 50;
            const rightMargin = LOGICAL_PAGE_W - margin;

            ctx.fillStyle = 'rgba(0, 112, 255, 0.4)';
            lines.forEach((line) => {
                const lStart = line.charStart;
                const lTextEnd = lStart + line.text.length;
                // Check if selection extends past this line's text (includes newline)
                const hasNewline = typedText[lTextEnd] === '\n';
                const lFullEnd = lTextEnd + (hasNewline ? 1 : 0);

                const selStart = Math.max(s, lStart);
                const selEnd = Math.min(e, lFullEnd);

                if (selStart < selEnd) {
                    // Start relative to line
                    let x1;
                    if (s <= lStart) {
                        x1 = margin;
                    } else {
                        x1 = line.x + ctx.measureText(line.text.substring(0, selStart - lStart)).width;
                    }

                    // End relative to line
                    let x2;
                    if (e >= lFullEnd) {
                        x2 = rightMargin;
                    } else {
                        const textInSel = line.text.substring(0, Math.min(selEnd - lStart, line.text.length));
                        x2 = line.x + ctx.measureText(textInSel).width;
                    }

                    // Height and Y offset - reduced thickness for better aesthetic
                    const h = activeFontSize * 1.2;
                    const y = line.y - (activeFontSize * 1.02);

                    if (x2 > x1) {
                        ctx.fillRect(Math.round(x1), Math.round(y), Math.round(x2 - x1), Math.round(h));
                    }
                }
            });
        }

        // Search Highlights
        if (isFindOpen && searchResults.length > 0) {
            const margin = 50;
            const rightMargin = LOGICAL_PAGE_W - margin;

            lines.forEach((line) => {
                const lStart = line.charStart;
                const lTextEnd = lStart + line.text.length;
                const hasNewline = typedText[lTextEnd] === '\n';
                const lFullEnd = lTextEnd + (hasNewline ? 1 : 0);

                searchResults.forEach((match, idx) => {
                    const selStart = Math.max(match.start, lStart);
                    const selEnd = Math.min(match.end, lFullEnd);

                    if (selStart < selEnd) {
                        ctx.fillStyle = idx === currentResultIndex ? 'rgba(255, 150, 0, 0.6)' : 'rgba(255, 255, 0, 0.25)';

                        let x1;
                        if (match.start <= lStart) {
                            x1 = margin;
                        } else {
                            x1 = line.x + ctx.measureText(line.text.substring(0, selStart - lStart)).width;
                        }

                        let x2;
                        if (match.end >= lFullEnd) {
                            x2 = rightMargin;
                        } else {
                            const textInSel = line.text.substring(0, Math.min(selEnd - lStart, line.text.length));
                            x2 = line.x + ctx.measureText(textInSel).width;
                        }

                        const h = activeFontSize * 1.25;
                        const y = line.y - (activeFontSize * 1.05);

                        if (x2 > x1) {
                            ctx.fillRect(Math.round(x1), Math.round(y), Math.round(x2 - x1), Math.round(h));
                        }
                    }
                });
            });
        }

        // Draw Text
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';

        lines.forEach(line => {
            // Further align to integer for maximum crispness
            ctx.fillText(line.text, Math.round(line.x), Math.round(line.y));
        });

        // Draw Caret
        if (!loading && document.activeElement === containerRef.current) {
            let caretX = 50;
            let caretY = 50 + activeFontSize;

            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                if (caretIndex >= line.charStart && caretIndex <= line.charStart + line.text.length) {
                    const textBeforeCaret = line.text.substring(0, caretIndex - line.charStart);
                    caretX = line.x + ctx.measureText(textBeforeCaret).width;
                    caretY = line.y;
                    break;
                }
            }

            ctx.strokeStyle = '#0070ff'; // Vibrant bright blue
            const dpr = window.devicePixelRatio || 1;
            const scrollZoom = zoom * dpr;
            ctx.lineWidth = 1 / scrollZoom;
            ctx.shadowBlur = 0;

            // Align to physical pixel grid for 100% sharpness
            const physicalX = Math.round(caretX * scrollZoom);
            const drawX = (physicalX + 0.5) / scrollZoom;

            ctx.beginPath();
            ctx.moveTo(drawX, caretY - activeFontSize + 2);
            ctx.lineTo(drawX, caretY + 2);
            ctx.stroke();
        }
    }, [zoom, loading, caretIndex, contentHeight, selection, activeFontSize, fontFamily, typedText, isFindOpen, searchResults, currentResultIndex]);

    useEffect(() => {
        const throttled = throttleRAF(redrawCanvas);
        throttled();
        return () => throttled.cancel?.();
    }, [redrawCanvas]);

    // Auto-scroll to caret
    useEffect(() => {
        if (loading || !containerRef.current || !lines || lines.length === 0) return;

        let caretX = 50;
        let caretY = 50 + activeFontSize;
        let found = false;

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (caretIndex >= line.charStart && caretIndex <= line.charStart + line.text.length) {
                const tempCanvas = document.createElement('canvas');
                const ctx = tempCanvas.getContext('2d');
                ctx.font = `400 ${activeFontSize}px ${fontFamily}`;
                const textBeforeCaret = line.text.substring(0, caretIndex - line.charStart);
                caretX = line.x + ctx.measureText(textBeforeCaret).width;
                caretY = line.y;
                found = true;
                break;
            }
        }

        if (!found) return;

        const container = containerRef.current;
        const canvas = canvasRef.current;
        if (!canvas || !container) return;

        // Account for centering/padding offsets by using offsetLeft/Top of the canvas parent
        const dX = (caretX * zoom) + canvas.parentElement.offsetLeft;
        const dY = (caretY * zoom) + canvas.parentElement.offsetTop;

        const scrollPadding = 40;
        const viewH = container.clientHeight;
        const viewW = container.clientWidth;
        const sT = container.scrollTop;
        const sL = container.scrollLeft;

        // Vertical scroll
        if (dY < sT + scrollPadding) {
            container.scrollTop = dY - scrollPadding;
        } else if (dY > sT + viewH - scrollPadding) {
            container.scrollTop = dY - viewH + scrollPadding;
        }

        // Horizontal scroll
        if (dX < sL + scrollPadding) {
            container.scrollLeft = dX - scrollPadding;
        } else if (dX > sL + viewW - scrollPadding) {
            container.scrollLeft = dX - viewW + scrollPadding;
        }
    }, [caretIndex, zoom, lines, loading, activeFontSize, fontFamily]);

    useEffect(() => {
        const handleGlobalMouseMove = (e) => {
            if (isDraggingRef.current && canvasRef.current) {
                const rect = canvasRef.current.getBoundingClientRect();
                const lx = (e.clientX - rect.left) / zoom;
                const ly = (e.clientY - rect.top) / zoom;
                const index = findIndexAtCoords(lx, ly);
                setSelection(prev => ({ ...prev, end: index }));
                setCaretIndex(index);
            }
        };
        const handleGlobalMouseUp = () => {
            isDraggingRef.current = false;
        };
        window.addEventListener('mousemove', handleGlobalMouseMove);
        window.addEventListener('mouseup', handleGlobalMouseUp);
        return () => {
            window.removeEventListener('mousemove', handleGlobalMouseMove);
            window.removeEventListener('mouseup', handleGlobalMouseUp);
        };
    }, [zoom, findIndexAtCoords]);

    const handleMouseDown = (e) => {
        const rect = canvasRef.current.getBoundingClientRect();
        const lx = (e.clientX - rect.left) / zoom;
        const ly = (e.clientY - rect.top) / zoom;
        const index = findIndexAtCoords(lx, ly);
        setCaretIndex(index);
        setSelection({ start: index, end: index });
        isDraggingRef.current = true;
        containerRef.current.focus();
    };

    const handleKeyDown = (e) => {
        if (e.ctrlKey || e.metaKey) {
            if (e.key === 'z') {
                e.preventDefault();
                handleUndo();
                return;
            } else if (e.key === 'y') {
                e.preventDefault();
                handleRedo();
                return;
            } else if (e.key === 'a') {
                e.preventDefault();
                setSelection({ start: 0, end: typedText.length });
                return;
            } else if (e.key === 'f') {
                e.preventDefault();
                setIsFindOpen(true);
                setIsReplaceOpen(false);
                setIsMoreMenuOpen(false);
                return;
            } else if (e.key === 'h') {
                e.preventDefault();
                setIsFindOpen(true);
                setIsReplaceOpen(true);
                setIsMoreMenuOpen(false);
                return;
            } else if (e.key === 'c') {
                if (selection.start !== null && selection.end !== null) {
                    const s = Math.min(selection.start, selection.end);
                    const ei = Math.max(selection.start, selection.end);
                    navigator.clipboard.writeText(typedText.substring(s, ei));
                }
                return;
            } else if (e.key === 'x') {
                if (selection.start !== null && selection.end !== null && selection.start !== selection.end) {
                    const s = Math.min(selection.start, selection.end);
                    const ei = Math.max(selection.start, selection.end);
                    navigator.clipboard.writeText(typedText.substring(s, ei));

                    const prevState = { typedText, objects, caretIndex };
                    const newText = typedText.substring(0, s) + typedText.substring(ei);
                    setTypedText(newText);
                    setCaretIndex(s);
                    setSelection({ start: null, end: null });
                    record(prevState, true); // Force record for Cut
                }
                return;
            }
        }

        if (e.key === 'Backspace') {
            if (selection.start !== null && selection.end !== null && selection.start !== selection.end) {
                const s = Math.min(selection.start, selection.end);
                const ei = Math.max(selection.start, selection.end);

                const prevState = { typedText, objects, caretIndex };
                const newText = typedText.substring(0, s) + typedText.substring(ei);
                setTypedText(newText);
                setCaretIndex(s);
                setSelection({ start: null, end: null });
                record(prevState, true); // Force record for selection delete
            } else if (caretIndex > 0) {
                const prevState = { typedText, objects, caretIndex };

                let deleteCount = 1;
                if (e.ctrlKey) {
                    const newIndex = getWordBoundary(typedText, caretIndex, -1);
                    deleteCount = caretIndex - newIndex;
                }

                const newText = typedText.substring(0, caretIndex - deleteCount) + typedText.substring(caretIndex);
                const newIndex = caretIndex - deleteCount;
                setTypedText(newText);
                setCaretIndex(newIndex);
                setSelection({ start: null, end: null });
                record(prevState, e.ctrlKey); // Force record for whole word delete
            }
        } else if (e.key === 'Delete') {
            if (selection.start !== null && selection.end !== null && selection.start !== selection.end) {
                const s = Math.min(selection.start, selection.end);
                const ei = Math.max(selection.start, selection.end);
                const prevState = { typedText, objects, caretIndex };
                const newText = typedText.substring(0, s) + typedText.substring(ei);
                setTypedText(newText);
                setCaretIndex(s);
                setSelection({ start: null, end: null });
                record(prevState, true); // Force record for selection delete
            } else if (caretIndex < typedText.length) {
                const prevState = { typedText, objects, caretIndex };

                let deleteCount = 1;
                if (e.ctrlKey) {
                    const newIndex = getWordBoundary(typedText, caretIndex, 1);
                    deleteCount = newIndex - caretIndex;
                }

                const newText = typedText.substring(0, caretIndex) + typedText.substring(caretIndex + deleteCount);
                setTypedText(newText);
                setSelection({ start: null, end: null });
                record(prevState, e.ctrlKey); // Force record for whole word delete
            }
        } else if (e.key === 'ArrowLeft') {
            let newIndex;
            if (e.ctrlKey) {
                newIndex = getWordBoundary(typedText, caretIndex, -1);
            } else {
                newIndex = Math.max(0, caretIndex - 1);
            }

            if (e.shiftKey) {
                setSelection(prev => {
                    const anchor = prev.start !== null ? prev.start : caretIndex;
                    return { start: anchor, end: newIndex };
                });
            } else {
                setSelection({ start: null, end: null });
            }
            setCaretIndex(newIndex);
        } else if (e.key === 'ArrowRight') {
            let newIndex;
            if (e.ctrlKey) {
                newIndex = getWordBoundary(typedText, caretIndex, 1);
            } else {
                newIndex = Math.min(typedText.length, caretIndex + 1);
            }

            if (e.shiftKey) {
                setSelection(prev => {
                    const anchor = prev.start !== null ? prev.start : caretIndex;
                    return { start: anchor, end: newIndex };
                });
            } else {
                setSelection({ start: null, end: null });
            }
            setCaretIndex(newIndex);
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const isUp = e.key === 'ArrowUp';

            // 1. Find Current Line and X position
            let currentLineIndex = -1;
            let currentX = 50;

            const tempCanvas = document.createElement('canvas');
            const ctx = tempCanvas.getContext('2d');
            ctx.font = `${activeFontSize}px ${fontFamily}`;

            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                if (caretIndex >= line.charStart && caretIndex <= line.charStart + line.text.length) {
                    currentLineIndex = i;
                    const textBefore = line.text.substring(0, caretIndex - line.charStart);
                    currentX = line.x + ctx.measureText(textBefore).width;
                    break;
                }
            }

            if (currentLineIndex === -1) return;

            // 2. Find Target Line
            const targetLineIndex = isUp ? currentLineIndex - 1 : currentLineIndex + 1;
            if (targetLineIndex < 0 || targetLineIndex >= lines.length) {
                // Top or bottom boundary
                const newIdx = isUp ? 0 : typedText.length;
                if (e.shiftKey) {
                    setSelection(prev => {
                        const anchor = prev.start !== null ? prev.start : caretIndex;
                        return { start: anchor, end: newIdx };
                    });
                } else {
                    setSelection({ start: null, end: null });
                }
                setCaretIndex(newIdx);
                return;
            }

            const targetLine = lines[targetLineIndex];

            // 3. Find closest index in target line for same X
            let bestChar = 0;
            let minCharDist = Infinity;
            for (let i = 0; i <= targetLine.text.length; i++) {
                const w = ctx.measureText(targetLine.text.substring(0, i)).width;
                const charX = targetLine.x + w;
                const d = Math.abs(currentX - charX);
                if (d < minCharDist) {
                    minCharDist = d;
                    bestChar = i;
                }
            }

            const newIndex = targetLine.charStart + bestChar;

            if (e.shiftKey) {
                setSelection(prev => {
                    const anchor = prev.start !== null ? prev.start : caretIndex;
                    return { start: anchor, end: newIndex };
                });
            } else {
                setSelection({ start: null, end: null });
            }
            setCaretIndex(newIndex);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const prevState = { typedText, objects, caretIndex };
            const newText = typedText.substring(0, caretIndex) + '\n' + typedText.substring(caretIndex);
            const newIndex = caretIndex + 1;
            setTypedText(newText);
            setCaretIndex(newIndex);
            setSelection({ start: null, end: null });
            record(prevState, true); // Force record for Enter
        } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            const prevState = { typedText, objects, caretIndex };
            const targetIndex = (selection.start !== null && selection.end !== null && selection.start !== selection.end)
                ? Math.min(selection.start, selection.end)
                : caretIndex;

            let textRoot = typedText;
            if (selection.start !== null && selection.end !== null && selection.start !== selection.end) {
                const s = Math.min(selection.start, selection.end);
                const ei = Math.max(selection.start, selection.end);
                textRoot = typedText.substring(0, s) + typedText.substring(ei);
            }

            const newText = textRoot.substring(0, targetIndex) + e.key + textRoot.substring(targetIndex);
            const newIndex = targetIndex + 1;
            setTypedText(newText);
            setCaretIndex(newIndex);
            setSelection({ start: null, end: null });
            record(prevState);
        } else if (e.ctrlKey && e.key === 'v') {
            // Paste support
            navigator.clipboard.readText().then(clipText => {
                if (!clipText) return;
                const prevState = { typedText, objects, caretIndex };
                const s = (selection.start !== null && selection.end !== null) ? Math.min(selection.start, selection.end) : caretIndex;
                const ei = (selection.start !== null && selection.end !== null) ? Math.max(selection.start, selection.end) : caretIndex;

                const newText = typedText.substring(0, s) + clipText + typedText.substring(ei);
                const newIndex = s + clipText.length;

                setTypedText(newText);
                setCaretIndex(newIndex);
                setSelection({ start: null, end: null });
                record(prevState, true); // Force record for Paste
            }).catch(err => {
                console.error('Failed to read clipboard:', err);
            });
        }
    };


    if (loading) return <div className="h-screen w-screen bg-black flex items-center justify-center text-white">Loading...</div>;

    return (
        <div className="h-screen w-screen bg-black flex flex-col overflow-hidden text-zinc-300">
            <div className="h-12 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between px-4 z-50 shrink-0 relative" style={{ WebkitAppRegion: 'drag' }}>
                <div className="flex items-center h-full px-2" style={{ WebkitAppRegion: 'no-drag' }}>
                    <div className="flex items-baseline gap-2">
                        {isEditingTitle ? (
                            <input
                                autoFocus
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                onBlur={() => setIsEditingTitle(false)}
                                onKeyDown={(e) => { if (e.key === 'Enter') setIsEditingTitle(false); }}
                                className="bg-zinc-800/40 border-none focus:ring-1 focus:ring-zinc-700 rounded px-2 py-0.5 text-white font-medium text-sm outline-none min-w-[80px] h-7"
                            />
                        ) : (
                            <div
                                onClick={() => setIsEditingTitle(true)}
                                className="text-white font-medium text-sm cursor-text hover:bg-zinc-800/40 px-2 rounded transition-colors whitespace-nowrap overflow-hidden max-w-[200px]"
                            >
                                {title.length > 20 ? title.substring(0, 20) + '...' : title}
                            </div>
                        )}

                        {(isSaving || lastSaved) && (
                            <div className="flex items-baseline gap-2 shrink-0">
                                <span className="text-zinc-700 text-xs font-light select-none leading-none">|</span>
                                <span className={`text-[10px] font-bold tracking-widest leading-none ${isSaving ? 'text-yellow-500/90 animate-pulse' : 'text-emerald-500/90'}`}>
                                    {isSaving ? 'SAVING...' : 'SAVED'}
                                </span>
                            </div>
                        )}
                    </div>
                </div>

                {/* Absolutely Centered Toolbar */}
                <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-1.5" style={{ WebkitAppRegion: 'no-drag' }}>
                    <button onClick={handleUndo} disabled={!canUndo} title="Undo (Ctrl+Z)" className="p-1.5 hover:bg-zinc-700/50 rounded-full disabled:opacity-20 transition-colors">
                        <Undo size={16} />
                    </button>
                    <button onClick={handleRedo} disabled={!canRedo} title="Redo (Ctrl+Y)" className="p-1.5 hover:bg-zinc-700/50 rounded-full disabled:opacity-20 transition-colors">
                        <Redo size={16} />
                    </button>
                    <div className="w-px h-4 bg-zinc-700/50 mx-0.5" />
                    <button onClick={() => setZoom(prev => Math.max(0.2, prev - 0.1))} title="Zoom Out" className="p-1.5 hover:bg-zinc-700/50 rounded-full transition-colors">
                        <ZoomOut size={16} />
                    </button>
                    <span className="text-[11px] font-mono w-10 text-center text-zinc-400 select-none">
                        {Math.round(zoom * 100)}%
                    </span>
                    <button onClick={() => setZoom(prev => Math.min(3, prev + 0.1))} title="Zoom In" className="p-1.5 hover:bg-zinc-700/50 rounded-full transition-colors text-zinc-400 hover:text-white">
                        <ZoomIn size={16} />
                    </button>
                    <div className="w-px h-4 bg-zinc-700/50 mx-0.5" />

                    <div className="relative">
                        <button
                            onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)}
                            title="More"
                            className={`p-1.5 hover:bg-zinc-700/50 rounded-full transition-colors ${isMoreMenuOpen ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'}`}
                        >
                            <MoreHorizontal size={16} />
                        </button>

                        {isMoreMenuOpen && (
                            <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 bg-zinc-900 border border-zinc-800 shadow-2xl rounded-xl p-1.5 min-w-[180px] z-[70] animate-in fade-in zoom-in-95 duration-150">
                                <div className="px-3 py-1.5 text-[10px] font-bold text-zinc-500 tracking-wider uppercase">Tools</div>
                                <button
                                    onClick={() => { setIsFindOpen(true); setIsReplaceOpen(false); setIsMoreMenuOpen(false); }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors"
                                >
                                    <Search size={14} />
                                    <span>Find</span>
                                </button>
                                <button
                                    onClick={() => { setIsFindOpen(true); setIsReplaceOpen(true); setIsMoreMenuOpen(false); }}
                                    className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors"
                                >
                                    <Replace size={14} />
                                    <span>Replace</span>
                                </button>

                                <div className="h-px bg-zinc-800 my-1.5 mx-1" />
                                <div className="px-3 py-1.5 text-[10px] font-bold text-zinc-500 tracking-wider uppercase">Font Style</div>
                                <div className="max-h-[240px] overflow-y-auto custom-scrollbar pr-1">
                                    {FONT_OPTIONS.map((f) => (
                                        <button
                                            key={f.name}
                                            onClick={() => { setFontFamily(f.value); setIsMoreMenuOpen(false); }}
                                            className={`flex items-center justify-between w-full px-3 py-2 text-sm rounded-lg transition-all group ${fontFamily === f.value ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white hover:bg-white/5'}`}
                                            style={{ fontFamily: f.value }}
                                        >
                                            <span className="truncate">{f.name}</span>
                                            {fontFamily === f.value && (
                                                <div className="w-1.5 h-1.5 rounded-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.6)]" />
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-4" style={{ WebkitAppRegion: 'no-drag' }}>
                    <div className="w-px h-6 bg-zinc-700 mx-1" />
                    <div className="flex items-center gap-1">
                        <button onClick={handleMinimize} className="p-2 hover:bg-zinc-800 rounded-lg transition-colors" title="Minimize">
                            <Minus size={18} />
                        </button>
                        <button onClick={handleMaximize} className="p-2 hover:bg-zinc-800 rounded-lg transition-colors" title="Maximize">
                            {isMaximized ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                        </button>
                        <button onClick={handleClose} className="p-2 hover:bg-red-500/20 hover:text-red-400 rounded-lg transition-colors" title="Close">
                            <X size={18} />
                        </button>
                    </div>
                </div>
            </div>

            <div
                ref={containerRef}
                className="flex-1 overflow-auto bg-[#0d0d0d] px-8 pb-12 outline-none"
                tabIndex={0}
                onKeyDown={handleKeyDown}
            >
                <div className="relative shadow-2xl h-fit border border-zinc-800 mx-auto w-fit">
                    <canvas
                        ref={canvasRef}
                        className="bg-black cursor-text"
                        style={{ width: LOGICAL_PAGE_W * zoom, height: contentHeight * zoom }}
                        onMouseDown={handleMouseDown}
                    />
                </div>
            </div>

            {/* Find and Replace Bar */}
            {isFindOpen && (
                <div className="absolute top-14 right-8 z-[60] bg-zinc-900/95 backdrop-blur-md border border-zinc-800 shadow-2xl rounded-xl p-3 flex flex-col gap-3 min-w-[320px] animate-slide-in-right">
                    <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-2 bg-zinc-800/50 px-2.5 py-1.5 rounded-lg border border-zinc-700/50 flex-1">
                            <Search size={14} className="text-zinc-500" />
                            <input
                                autoFocus
                                value={findText}
                                onChange={(e) => setFindText(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleFindNext();
                                    if (e.key === 'Escape') closeFind();
                                }}
                                placeholder="Find..."
                                className="bg-transparent border-none text-sm text-white outline-none w-full"
                            />
                            {findText && (
                                <span className="text-[10px] font-mono text-zinc-500 whitespace-nowrap">
                                    {searchResults.length > 0 ? `${currentResultIndex + 1} of ${searchResults.length}` : 'No results'}
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-1">
                            <button onClick={handleFindPrev} className="p-1.5 hover:bg-zinc-800 rounded-md text-zinc-400 hover:text-white transition-colors">
                                <ChevronUp size={16} />
                            </button>
                            <button onClick={handleFindNext} className="p-1.5 hover:bg-zinc-800 rounded-md text-zinc-400 hover:text-white transition-colors">
                                <ChevronDown size={16} />
                            </button>
                            <button onClick={closeFind} className="p-1.5 hover:bg-zinc-800 rounded-md text-zinc-400 hover:text-white transition-colors">
                                <X size={16} />
                            </button>
                        </div>
                    </div>

                    {isReplaceOpen && (
                        <div className="flex items-center gap-2">
                            <div className="flex items-center gap-2 bg-zinc-800/50 px-2.5 py-1.5 rounded-lg border border-zinc-700/50 flex-1">
                                <Replace size={14} className="text-zinc-500" />
                                <input
                                    value={replaceText}
                                    onChange={(e) => setReplaceText(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleReplace();
                                    }}
                                    placeholder="Replace with..."
                                    className="bg-transparent border-none text-sm text-white outline-none w-full"
                                />
                            </div>
                            <div className="flex items-center gap-1">
                                <button onClick={handleReplace} disabled={searchResults.length === 0} title="Replace" className="p-1.5 hover:bg-zinc-800 rounded-md text-zinc-400 hover:text-white disabled:opacity-30 transition-colors">
                                    <Replace size={16} />
                                </button>
                                <button onClick={handleReplaceAll} disabled={searchResults.length === 0} title="Replace All" className="p-1.5 hover:bg-zinc-800 rounded-md text-zinc-400 hover:text-white disabled:opacity-30 transition-colors">
                                    <ReplaceAll size={16} />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
});

NoteEditor_Basic.displayName = 'NoteEditor_Basic';

export default NoteEditor_Basic;
