import { useState, useEffect, useRef, memo, useMemo, useCallback } from 'react';
import { Plus, Book, Trash2, Pencil, Check, X, Pin, FileEdit, Download, Settings, FolderPlus, Folder, ChevronRight, Home, Network, FileQuestion, File, Layers, Video } from 'lucide-react';
import { getLibrary, addBook, removeBook, updateBook, getAnnotationsFresh, flushSave, invalidateCache, getCurrentAccount, getFolders, createFolder, renameFolder, updateFolder, deleteFolder, moveBooksToFolder, getLibrarySettings, togglePinBook, removeBooksBulk } from '../utils/store';
import SelectionOverlay from './SelectionOverlay';

const Library = memo(({ onOpenBook }) => {
    const [books, setBooks] = useState([]);
    const [folders, setFoldersState] = useState([]);
    const [settings, setSettingsState] = useState({ sortBy: 'dateAdded', showRecents: true });
    const [activeFolder, setActiveFolder] = useState(null); // null = root
    const [isCreatingFolder, setIsCreatingFolder] = useState(false);
    const [newFolderName, setNewFolderName] = useState('New Folder');
    const [selectedItems, setSelectedItems] = useState(new Set());
    const [dragSelectedItems, setDragSelectedItems] = useState(new Set());
    const [contextMenu, setContextMenu] = useState(null);
    const [dragOverFolder, setDragOverFolder] = useState(null);
    const [showPlusMenu, setShowPlusMenu] = useState(false);
    const [customTypePrompt, setCustomTypePrompt] = useState({ isOpen: false, value: '' });
    const [ytPrompt, setYtPrompt] = useState({ isOpen: false, url: '', name: '' });

    const containerRef = useRef(null);
    const newFolderInputRef = useRef(null);
    const contextMenuRef = useRef(null);
    const plusMenuRef = useRef(null);

    useEffect(() => {
        setBooks(getLibrary());
        setFoldersState(getFolders());
        setSettingsState(getLibrarySettings());
    }, []);

    // Close settings menu and context menu when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (contextMenuRef.current && !contextMenuRef.current.contains(e.target)) {
                setContextMenu(null);
                setSelectedItems(new Set());
            }
            if (plusMenuRef.current && !plusMenuRef.current.contains(e.target)) {
                setShowPlusMenu(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Focus new folder input when creating
    useEffect(() => {
        if (isCreatingFolder && newFolderInputRef.current) {
            newFolderInputRef.current.focus();
            newFolderInputRef.current.select();
        }
    }, [isCreatingFolder]);

    const handleOpenBook = (book) => {
        // Update lastReadDate to now
        updateBook(book.id, { lastReadDate: new Date().toISOString() });
        // Refresh local state to reflect change immediately (for recents list)
        setBooks(getLibrary());
        // Navigate
        onOpenBook(book);
    };

    // Get books for current folder view
    const currentFolderBooks = useMemo(() => {
        return books.filter(b => (b.folderId || null) === activeFolder);
    }, [books, activeFolder]);

    // Get folders for current folder view (nested folders)
    const currentFolders = useMemo(() => {
        return folders.filter(f => (f.parentFolderId || null) === activeFolder);
    }, [folders, activeFolder]);

    // Get unique custom file types from books database (which are not PDF, HTML templates, or YouTube)
    const customFileTypesInDb = useMemo(() => {
        const types = new Set();
        books.forEach(b => {
            if (b.fileType && !['Mind-map', 'Test paper', 'Flash cards', 'youtube'].includes(b.fileType)) {
                types.add(b.fileType);
            }
        });
        return Array.from(types).sort();
    }, [books]);

    // Sort books based on settings
    const sortedBooks = useMemo(() => {
        const sorted = [...currentFolderBooks];
        if (settings.sortBy === 'alphabetical') {
            sorted.sort((a, b) => a.title.localeCompare(b.title));
        } else {
            // dateAdded - newest first
            sorted.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded));
        }
        // Pinned items always first
        sorted.sort((a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0));
        return sorted;
    }, [currentFolderBooks, settings.sortBy]);




    const handleImportFile = async (extension, description, fileTypeLabel) => {
        try {
            const { ipcRenderer } = window.require('electron');
            const fs = window.require('fs');
            const pathModule = window.require('path');

            // 1. Open the file picker
            const sourcePath = await window.electron.invoke('library:pick-file', [extension], description);
            if (!sourcePath) return;

            // 2. Prepare destination path
            const userDataPath = await ipcRenderer.invoke('get-user-data-path');
            const currentAccount = getCurrentAccount();
            const libraryDir = pathModule.join(userDataPath, 'Data', currentAccount, 'library');

            if (!fs.existsSync(libraryDir)) {
                fs.mkdirSync(libraryDir, { recursive: true });
            }

            const fileName = pathModule.basename(sourcePath);
            const timestamp = Date.now();
            const safeFileName = fileName.replace(/[^a-z0-9.]/gi, '_');
            const destFileName = `${timestamp}_${safeFileName}`;
            const destPath = pathModule.join(libraryDir, destFileName);

            // 3. Copy file
            fs.copyFileSync(sourcePath, destPath);

            // 4. Register in library database
            const newBook = {
                title: fileName.substring(0, fileName.lastIndexOf('.')),
                path: destPath,
                category: 'Uncategorized',
                lastReadPage: 1,
                totalPages: 0,
                isPinned: false,
                folderId: activeFolder,
                fileType: fileTypeLabel
            };

            addBook(newBook);
            setBooks(getLibrary());
        } catch (error) {
            console.error('Error importing file:', error);
            alert(`Failed to import file: ${error.message}`);
        }
    };

    const handleCustomTypeSubmit = () => {
        const ext = customTypePrompt.value.trim().replace(/^\./, '').toLowerCase();
        if (!ext) return;
        setCustomTypePrompt({ isOpen: false, value: '' });
        handleImportFile(ext, `${ext.toUpperCase()} Files`, ext);
    };



    const handleYtSubmit = () => {
        const url = ytPrompt.url.trim();
        const name = ytPrompt.name.trim();
        if (!url || !name) {
            alert('Please fill in both fields.');
            return;
        }

        const newBook = {
            title: name,
            path: url,
            category: 'Uncategorized',
            lastReadPage: 1,
            totalPages: 0,
            isPinned: false,
            folderId: activeFolder,
            fileType: 'youtube'
        };

        addBook(newBook);
        setBooks(getLibrary());
        setYtPrompt({ isOpen: false, url: '', name: '' });
    };

    const handleDelete = async (e, id) => {
        e.stopPropagation();
        await removeBook(id);
        setBooks(getLibrary());
    };


    const handleRename = (id, newTitle) => {
        updateBook(id, { title: newTitle });
        setBooks(getLibrary());
    };

    const handleTogglePin = (e, id) => {
        e.stopPropagation();
        togglePinBook(id);
        setBooks(getLibrary());
    };

    const handleUpdateTotalPages = (id, totalPages) => {
        updateBook(id, { totalPages });
        // Update local state without full refresh
        setBooks(prev => prev.map(b => b.id === id ? { ...b, totalPages } : b));
    };



    // Folder handlers
    const handleCreateFolder = () => {
        if (newFolderName.trim()) {
            createFolder(newFolderName.trim(), activeFolder);
            setFoldersState(getFolders());
            setIsCreatingFolder(false);
            setNewFolderName('New Folder');
        }
    };

    const handleDeleteFolder = async (e, folderId) => {
        e.stopPropagation();
        await deleteFolder(folderId);
        setFoldersState(getFolders());
        setBooks(getLibrary());
        if (activeFolder === folderId) {
            setActiveFolder(null);
        }
    };


    const handleRenameFolder = (folderId, newName) => {
        renameFolder(folderId, newName);
        setFoldersState(getFolders());
    };

    const handleUpdateFolderColor = (folderId, newColor) => {
        updateFolder(folderId, { color: newColor });
        setFoldersState(getFolders());
    };

    // Drag and drop for folders
    const handleDragStart = (e, bookId) => {
        e.dataTransfer.setData('bookId', bookId.toString());
        e.dataTransfer.effectAllowed = 'move';
    };

    const handleDragOver = (e, folderId) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDragOverFolder(folderId);
    };

    const handleDragLeave = () => {
        setDragOverFolder(null);
    };

    const handleDrop = (e, folderId) => {
        e.preventDefault();
        setDragOverFolder(null);
        const bookId = parseInt(e.dataTransfer.getData('bookId'));
        if (bookId) {
            moveBooksToFolder([bookId], folderId);
            setBooks(getLibrary());
        }
    };

    // Drag selection handlers
    const handleDragSelectionChange = useCallback((ids) => {
        setDragSelectedItems(new Set(ids.map(id => parseInt(id))));
    }, []);

    const handleDragSelectionEnd = useCallback(() => {
        if (dragSelectedItems.size > 0) {
            setSelectedItems(prev => {
                const next = new Set(prev);
                dragSelectedItems.forEach(id => next.add(id));
                return next;
            });
            // Show context menu
            setContextMenu({
                x: window.innerWidth / 2 - 100,
                y: window.innerHeight / 2 - 50
            });
        }
        setDragSelectedItems(new Set());
    }, [dragSelectedItems]);

    // Bulk actions
    const handleBulkDelete = async () => {
        const ids = Array.from(selectedItems);
        await removeBooksBulk(ids);
        setBooks(getLibrary());
        setSelectedItems(new Set());
        setContextMenu(null);
    };


    const handleBulkPin = () => {
        const ids = Array.from(selectedItems);
        ids.forEach(id => togglePinBook(id));
        setBooks(getLibrary());
        setSelectedItems(new Set());
        setContextMenu(null);
    };

    const handleBulkMoveToFolder = (folderId) => {
        const ids = Array.from(selectedItems);
        moveBooksToFolder(ids, folderId);
        setBooks(getLibrary());
        setSelectedItems(new Set());
        setContextMenu(null);
    };

    const handleExport = async (e, book) => {
        e.stopPropagation();
        try {
            const { ipcRenderer } = window.require('electron');
            const fs = window.require('fs');
            const pathModule = window.require('path');
            const { PDFDocument, rgb, StandardFonts, LineCapStyle } = await import('pdf-lib');

            // Show folder selection dialog
            const folderPath = await ipcRenderer.invoke('select-folder');
            if (!folderPath) return;

            // Get annotations directly from open PDF windows via IPC (100% reliable, bypasses disk)
            let annotations = null;
            try {
                const openPdfAnnotations = await ipcRenderer.invoke('get-open-pdf-annotations');
                if (openPdfAnnotations && openPdfAnnotations[book.id]) {
                    // Use annotations directly from the open PDF window (in memory)
                    annotations = openPdfAnnotations[book.id];
                }
            } catch (err) {
                console.log('Could not get annotations from open PDF windows:', err);
            }

            // If no open window had annotations, fall back to disk read
            if (!annotations) {
                // Also trigger a background flush for any open windows (for future exports)
                try {
                    await ipcRenderer.invoke('request-pdf-windows-flush');
                } catch {
                    // Ignore flush errors
                }

                flushSave();
                invalidateCache();
                annotations = getAnnotationsFresh(book.id);
            }

            // If no annotations, we just proceed to save as-is without alerting (user request)
            if (!annotations || Object.keys(annotations).length === 0) {
                // Silent fall-through
            }

            // Load the original PDF
            const existingPdfBytes = fs.readFileSync(book.path);
            const pdfDoc = await PDFDocument.load(existingPdfBytes);

            // Embed font for text annotations
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

            // Helper to convert hex color to rgb
            const hexToRgb = (hex) => {
                const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})?$/i.exec(hex);
                if (result) {
                    return rgb(
                        parseInt(result[1], 16) / 255,
                        parseInt(result[2], 16) / 255,
                        parseInt(result[3], 16) / 255
                    );
                }
                return rgb(0, 0, 0);
            };

            // Helper to invert a hex color (for inverted color mode export)
            const invertHexColor = (hex) => {
                const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})?$/i.exec(hex);
                if (result) {
                    const r = 255 - parseInt(result[1], 16);
                    const g = 255 - parseInt(result[2], 16);
                    const b = 255 - parseInt(result[3], 16);
                    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
                }
                return hex;
            };

            // Check if book has inverted colors preference
            const shouldInvertColors = book.invertColors || false;

            // Process each page with annotations
            const pages = pdfDoc.getPages();
            for (const [pageNumStr, pageAnnotations] of Object.entries(annotations)) {
                const pageNum = parseInt(pageNumStr);
                if (pageNum < 1 || pageNum > pages.length) continue;

                const page = pages[pageNum - 1];
                const { height } = page.getSize();

                // PDF coordinates have origin at bottom-left, canvas at top-left
                // We need to flip Y coordinates
                const flipY = (y) => height - y;

                for (const item of pageAnnotations) {
                    // Apply color inversion if the book was viewed with inverted colors
                    const itemColor = shouldInvertColors ? invertHexColor(item.color || '#000000') : (item.color || '#000000');
                    const itemFillColor = shouldInvertColors && item.fillColor ? invertHexColor(item.fillColor) : item.fillColor;
                    const color = hexToRgb(itemColor);
                    const lineWidth = item.size || 2;

                    if (item.type === 'stroke' && item.points?.length >= 2) {
                        // Draw freehand stroke as a series of lines with round caps for smooth corners
                        for (let i = 0; i < item.points.length - 1; i++) {
                            page.drawLine({
                                start: { x: item.points[i].x, y: flipY(item.points[i].y) },
                                end: { x: item.points[i + 1].x, y: flipY(item.points[i + 1].y) },
                                thickness: lineWidth,
                                color: color,
                                lineCap: LineCapStyle.Round,
                            });
                        }
                    } else if (item.type === 'line') {
                        page.drawLine({
                            start: { x: item.start.x, y: flipY(item.start.y) },
                            end: { x: item.end.x, y: flipY(item.end.y) },
                            thickness: lineWidth,
                            color: color,
                        });
                    } else if (item.type === 'rect') {
                        const x = Math.min(item.start.x, item.end.x);
                        const y = Math.max(item.start.y, item.end.y);
                        const w = Math.abs(item.end.x - item.start.x);
                        const h = Math.abs(item.end.y - item.start.y);

                        if (item.fill && itemFillColor) {
                            page.drawRectangle({
                                x: x,
                                y: flipY(y),
                                width: w,
                                height: h,
                                color: hexToRgb(itemFillColor),
                            });
                        }
                        page.drawRectangle({
                            x: x,
                            y: flipY(y),
                            width: w,
                            height: h,
                            borderColor: color,
                            borderWidth: lineWidth,
                        });
                    } else if (item.type === 'circle') {
                        const cx = (item.start.x + item.end.x) / 2;
                        const cy = (item.start.y + item.end.y) / 2;
                        const rx = Math.abs(item.end.x - item.start.x) / 2;
                        const ry = Math.abs(item.end.y - item.start.y) / 2;

                        if (item.fill && itemFillColor) {
                            page.drawEllipse({
                                x: cx,
                                y: flipY(cy),
                                xScale: rx,
                                yScale: ry,
                                color: hexToRgb(itemFillColor),
                            });
                        }
                        page.drawEllipse({
                            x: cx,
                            y: flipY(cy),
                            xScale: rx,
                            yScale: ry,
                            borderColor: color,
                            borderWidth: lineWidth,
                        });
                    } else if (item.type === 'bezier' && item.points?.length >= 2) {
                        // Draw smooth bezier curve with interpolation
                        const pts = item.points;
                        const interpolatedPoints = [];

                        // Generate smooth curve through control points
                        for (let i = 0; i < pts.length - 1; i++) {
                            const p0 = pts[Math.max(0, i - 1)];
                            const p1 = pts[i];
                            const p2 = pts[i + 1];
                            const p3 = pts[Math.min(pts.length - 1, i + 2)];

                            // Catmull-Rom to Bezier conversion for smooth interpolation
                            const segments = 10; // More segments = smoother curve
                            for (let t = 0; t < segments; t++) {
                                const tNorm = t / segments;
                                const t2 = tNorm * tNorm;
                                const t3 = t2 * tNorm;

                                // Catmull-Rom spline formula
                                const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * tNorm +
                                    (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
                                    (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
                                const y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * tNorm +
                                    (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
                                    (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);

                                interpolatedPoints.push({ x, y });
                            }
                        }
                        // Add final point
                        interpolatedPoints.push(pts[pts.length - 1]);

                        // Draw the smooth curve as connected lines with round caps
                        for (let i = 0; i < interpolatedPoints.length - 1; i++) {
                            page.drawLine({
                                start: { x: interpolatedPoints[i].x, y: flipY(interpolatedPoints[i].y) },
                                end: { x: interpolatedPoints[i + 1].x, y: flipY(interpolatedPoints[i + 1].y) },
                                thickness: lineWidth,
                                color: color,
                                lineCap: LineCapStyle.Round,
                            });
                        }
                    } else if (item.type === 'text') {
                        const fontSize = item.fontSize || 16;

                        // Draw background if enabled
                        if (item.bgEnabled && item.bgColor) {
                            const textBgColor = shouldInvertColors ? invertHexColor(item.bgColor) : item.bgColor;
                            const textWidth = font.widthOfTextAtSize(item.text, fontSize);
                            const textHeight = fontSize * 1.2;
                            page.drawRectangle({
                                x: item.x - 4,
                                y: flipY(item.y + 4),
                                width: textWidth + 8,
                                height: textHeight + 8,
                                color: hexToRgb(textBgColor),
                            });
                        }

                        // Draw text - sanitize and split by newlines to avoid WinAnsi encoding error
                        // WinAnsi cannot encode control characters like \n (0x000a), \r (0x000d), etc.
                        const rawText = item.text || '';
                        // Split by newlines first, then sanitize each line
                        const textLines = rawText.split(/\r?\n/);
                        textLines.forEach((line, lineIdx) => {
                            // Remove any remaining control characters (0x00-0x1F except space)
                            // eslint-disable-next-line no-control-regex
                            const sanitizedLine = line.replace(/[\u0000-\u001F\u007F]/g, '');
                            if (sanitizedLine.length > 0) {
                                page.drawText(sanitizedLine, {
                                    x: item.x,
                                    y: flipY(item.y + (lineIdx * fontSize * 1.2)),
                                    size: fontSize,
                                    font: font,
                                    color: color,
                                });
                            }
                        });
                    }
                }
            }

            // Save the PDF
            const pdfBytes = await pdfDoc.save();
            const exportFileName = `${book.title.replace(/[^a-z0-9]/gi, '_')}_annotated.pdf`;
            const exportPath = pathModule.join(folderPath, exportFileName);
            fs.writeFileSync(exportPath, pdfBytes);
            // No success message - user requested silent export
        } catch (error) {
            console.error('Error exporting PDF:', error);
            alert(`Failed to export PDF: ${error.message}`);
        }
    };

    const activeF = folders.find(f => f.id === activeFolder);

    // Combined selected items (from click + drag selection)
    const allSelectedItems = useMemo(() => {
        const combined = new Set(selectedItems);
        dragSelectedItems.forEach(id => combined.add(id));
        return combined;
    }, [selectedItems, dragSelectedItems]);

    return (
        <div ref={containerRef} className="p-8 max-w-7xl mx-auto relative">
            {/* Selection Overlay */}
            <SelectionOverlay
                containerRef={containerRef}
                selectableItemClass="selectable-book"
                onSelectionChange={handleDragSelectionChange}
                onSelectionEnd={handleDragSelectionEnd}
                enabled={true}
            />

            {/* Add Item Dropdown Menu */}
            {activeFolder !== null && (
                <div className="absolute top-8 right-8 z-30" ref={plusMenuRef}>
                    <button
                        onClick={() => setShowPlusMenu(prev => !prev)}
                        className="px-4 py-2 bg-primary hover:bg-primary/95 text-white rounded-lg text-sm font-semibold transition-all shadow-lg shadow-primary/25 flex items-center gap-2"
                        title="Add Item"
                    >
                        <Plus size={16} />
                        Add Item
                    </button>
                    {showPlusMenu && (
                        <div className="absolute right-0 mt-2 w-48 bg-zinc-900 border border-zinc-850 rounded-xl shadow-2xl z-40 overflow-hidden py-1">
                            <button
                                onClick={() => { setShowPlusMenu(false); setIsCreatingFolder(true); }}
                                className="w-full text-left px-4 py-2.5 hover:bg-zinc-800 text-sm text-zinc-200 flex items-center gap-2.5 transition-colors"
                            >
                                <FolderPlus size={16} className="text-blue-400" />
                                Folder
                            </button>
                            <button
                                onClick={() => { setShowPlusMenu(false); handleImportFile('html', 'HTML Files', 'Mind-map'); }}
                                className="w-full text-left px-4 py-2.5 hover:bg-zinc-800 text-sm text-zinc-200 flex items-center gap-2.5 transition-colors"
                            >
                                <Network size={16} className="text-emerald-400" />
                                Mind-map
                            </button>
                            <button
                                onClick={() => { setShowPlusMenu(false); handleImportFile('html', 'HTML Files', 'Test paper'); }}
                                className="w-full text-left px-4 py-2.5 hover:bg-zinc-800 text-sm text-zinc-200 flex items-center gap-2.5 transition-colors"
                            >
                                <FileQuestion size={16} className="text-amber-400" />
                                Test paper
                            </button>
                            <button
                                onClick={() => { setShowPlusMenu(false); handleImportFile('html', 'HTML Files', 'Flash cards'); }}
                                className="w-full text-left px-4 py-2.5 hover:bg-zinc-800 text-sm text-zinc-200 flex items-center gap-2.5 transition-colors"
                            >
                                <Layers size={16} className="text-purple-400" />
                                Flash cards
                            </button>
                            <button
                                onClick={() => { setShowPlusMenu(false); setYtPrompt({ isOpen: true, url: '', name: '' }); }}
                                className="w-full text-left px-4 py-2.5 hover:bg-zinc-800 text-sm text-zinc-200 flex items-center gap-2.5 transition-colors"
                            >
                                <Video size={16} className="text-red-500" />
                                YouTube link
                            </button>
                            {customFileTypesInDb.map((ext) => (
                                <button
                                    key={ext}
                                    onClick={() => { setShowPlusMenu(false); handleImportFile(ext, `${ext.toUpperCase()} Files`, ext); }}
                                    className="w-full text-left px-4 py-2.5 hover:bg-zinc-800 text-sm text-zinc-200 flex items-center gap-2.5 transition-colors border-t border-zinc-800/30"
                                >
                                    <File size={16} className="text-blue-400" />
                                    {ext.toUpperCase()}
                                </button>
                            ))}
                            <button
                                onClick={() => { setShowPlusMenu(false); setCustomTypePrompt({ isOpen: true, value: '' }); }}
                                className="w-full text-left px-4 py-2.5 hover:bg-zinc-800 text-sm text-zinc-200 flex items-center gap-2.5 transition-colors border-t border-zinc-800/50"
                            >
                                <FileEdit size={16} className="text-cyan-400" />
                                Custom
                            </button>
                        </div>
                    )}
                </div>
            )}

            <div className="mb-8">
                <h1 className="text-3xl font-bold mb-2 flex items-center gap-3">
                    <Book className="text-primary" />
                    PDF Library
                </h1>
                <p className="text-secondary">Your digital bookshelf</p>
            </div>

            {/* Breadcrumb Navigation */}
            {activeFolder && (
                <div className="mb-4 flex items-center gap-2 text-sm">
                    <button
                        onClick={() => setActiveFolder(null)}
                        className="flex items-center gap-1 text-primary hover:underline"
                    >
                        <Home size={14} />
                        Library
                    </button>
                    <ChevronRight size={14} className="text-secondary" />
                    <span className="text-white">{activeF?.name}</span>
                </div>
            )}

            {/* New Folder Input */}
            {isCreatingFolder && (
                <div className="mb-4 flex items-center gap-2">
                    <input
                        ref={newFolderInputRef}
                        type="text"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCreateFolder();
                            if (e.key === 'Escape') {
                                setIsCreatingFolder(false);
                                setNewFolderName('New Folder');
                            }
                        }}
                        className="px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-sm focus:outline-none focus:border-primary"
                        placeholder="Folder name..."
                    />
                    <button onClick={handleCreateFolder} className="p-2 bg-green-600 hover:bg-green-700 text-white rounded-lg">
                        <Check size={16} />
                    </button>
                    <button onClick={() => { setIsCreatingFolder(false); setNewFolderName('New Folder'); }} className="p-2 bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg">
                        <X size={16} />
                    </button>
                </div>
            )}


            {/* Folders Section */}
            <div className="mb-8">
                <h2 className="text-xl font-semibold mb-4 flex items-center gap-3">
                    Folders
                    <button
                        onClick={() => setIsCreatingFolder(true)}
                        className="p-1 bg-zinc-800/50 hover:bg-zinc-700 text-zinc-300 hover:text-white rounded-md transition-colors flex items-center justify-center border border-zinc-700/30"
                        title="Create Folder"
                    >
                        <Plus size={16} />
                    </button>
                </h2>
                {currentFolders.length > 0 && (
                    <div className="grid grid-cols-2 md:grid-cols-5 lg:grid-cols-6 gap-8">
                        {currentFolders.map((folder) => (
                            <FolderCard
                                key={folder.id}
                                folder={folder}
                                onClick={() => setActiveFolder(folder.id)}
                                onDelete={handleDeleteFolder}
                                onRename={handleRenameFolder}
                                onUpdateColor={handleUpdateFolderColor}
                                isDragOver={dragOverFolder === folder.id}
                                onDragOver={(e) => handleDragOver(e, folder.id)}
                                onDragLeave={handleDragLeave}
                                onDrop={(e) => handleDrop(e, folder.id)}
                            />
                        ))}
                    </div>
                )}
            </div>

            {/* Main Library */}
            {activeFolder !== null && (
                <>
                    <div className="mb-4 text-xl font-semibold">
                        Books
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-5 lg:grid-cols-6 gap-6">
                        {sortedBooks.map((book) => (
                            <BookCard
                                key={book.id}
                                book={book}
                                onOpen={handleOpenBook}
                                onDelete={handleDelete}
                                onRename={handleRename}
                                onTogglePin={handleTogglePin}
                                onUpdateTotalPages={handleUpdateTotalPages}
                                onExport={handleExport}
                                onDragStart={handleDragStart}
                                isSelected={allSelectedItems.has(book.id)}
                            />
                        ))}

                        {sortedBooks.length === 0 && (
                            <div className="col-span-full py-20 text-center text-secondary border-2 border-dashed border-zinc-800 rounded-xl">
                                <div className="text-4xl mb-4">📚</div>
                                <p className="text-lg mb-2">This folder is empty</p>
                                <p className="text-sm">Add a PDF to start reading</p>
                            </div>
                        )}
                    </div>
                </>
            )}

            {/* Context Menu for Bulk Actions */}
            {contextMenu && selectedItems.size > 0 && (
                <div
                    ref={contextMenuRef}
                    className="fixed bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl z-50 overflow-hidden"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                >
                    <div className="p-2 border-b border-zinc-700 text-sm text-secondary">
                        {selectedItems.size} item{selectedItems.size > 1 ? 's' : ''} selected
                    </div>
                    <div className="p-1">
                        <button
                            onClick={handleBulkPin}
                            className="w-full text-left px-3 py-2 rounded-md text-sm hover:bg-zinc-800 flex items-center gap-2"
                        >
                            <Pin size={14} />
                            Toggle Pin
                        </button>
                        {folders.length > 0 && (
                            <div className="relative group">
                                <button
                                    className="w-full text-left px-3 py-2 rounded-md text-sm hover:bg-zinc-800 flex items-center gap-2 justify-between"
                                >
                                    <span className="flex items-center gap-2"><Folder size={14} />Move to Folder</span>
                                    <ChevronRight size={14} />
                                </button>
                                <div className="absolute left-full top-0 ml-1 hidden group-hover:block bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl min-w-[150px]">
                                    <button
                                        onClick={() => handleBulkMoveToFolder(null)}
                                        className="w-full text-left px-3 py-2 text-sm hover:bg-zinc-800"
                                    >
                                        Root (No Folder)
                                    </button>
                                    {folders.map(f => (
                                        <button
                                            key={f.id}
                                            onClick={() => handleBulkMoveToFolder(f.id)}
                                            className="w-full text-left px-3 py-2 text-sm hover:bg-zinc-800"
                                        >
                                            {f.name}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        <button
                            onClick={handleBulkDelete}
                            className="w-full text-left px-3 py-2 rounded-md text-sm hover:bg-red-900/50 text-red-400 flex items-center gap-2"
                        >
                            <Trash2 size={14} />
                            Delete
                        </button>
                    </div>
                    <div className="p-2 border-t border-zinc-700">
                        <button
                            onClick={() => { setSelectedItems(new Set()); setContextMenu(null); }}
                            className="w-full text-center px-3 py-1 rounded-md text-xs text-secondary hover:bg-zinc-800"
                        >
                            Clear Selection
                        </button>
                    </div>
                </div>
            )}

            {/* Custom File Type Input Dialog */}
            {customTypePrompt.isOpen && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 animate-fade-in">
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-6 w-80 max-w-full shadow-2xl flex flex-col gap-4">
                        <div>
                            <h3 className="text-lg font-bold text-white mb-1">Define File Type</h3>
                            <p className="text-xs text-zinc-400">Enter the file extension to filter by (e.g. txt, pdf, docx)</p>
                        </div>
                        <input
                            type="text"
                            value={customTypePrompt.value}
                            onChange={(e) => setCustomTypePrompt(prev => ({ ...prev, value: e.target.value }))}
                            placeholder="e.g. txt"
                            className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-sm text-zinc-200 focus:outline-none focus:border-primary placeholder-zinc-600 transition-colors"
                            autoFocus
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleCustomTypeSubmit();
                                if (e.key === 'Escape') setCustomTypePrompt({ isOpen: false, value: '' });
                            }}
                        />
                        <div className="flex gap-2 justify-end">
                            <button
                                onClick={() => setCustomTypePrompt({ isOpen: false, value: '' })}
                                className="px-3 py-1.5 bg-zinc-805 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 rounded-lg text-xs font-medium transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleCustomTypeSubmit}
                                className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs font-medium transition-colors"
                            >
                                Next
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* YouTube Link Input Dialog */}
            {ytPrompt.isOpen && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 animate-fade-in">
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-6 w-96 max-w-full shadow-2xl flex flex-col gap-4">
                        <div>
                            <h3 className="text-lg font-bold text-white mb-1">Add YouTube Link</h3>
                            <p className="text-xs text-zinc-400">Paste the URL and give this video a name in your library</p>
                        </div>
                        <div className="flex flex-col gap-3">
                            <div>
                                <label className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider block mb-1">Video Name</label>
                                <input
                                    type="text"
                                    value={ytPrompt.name}
                                    onChange={(e) => setYtPrompt(prev => ({ ...prev, name: e.target.value }))}
                                    placeholder="e.g. React Tutorial"
                                    className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-sm text-zinc-200 focus:outline-none focus:border-primary placeholder-zinc-650 transition-colors"
                                    autoFocus
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleYtSubmit();
                                        if (e.key === 'Escape') setYtPrompt({ isOpen: false, url: '', name: '' });
                                    }}
                                />
                            </div>
                            <div>
                                <label className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider block mb-1">YouTube URL</label>
                                <input
                                    type="text"
                                    value={ytPrompt.url}
                                    onChange={(e) => setYtPrompt(prev => ({ ...prev, url: e.target.value }))}
                                    placeholder="https://www.youtube.com/watch?v=..."
                                    className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-sm text-zinc-200 focus:outline-none focus:border-primary placeholder-zinc-650 transition-colors"
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleYtSubmit();
                                        if (e.key === 'Escape') setYtPrompt({ isOpen: false, url: '', name: '' });
                                    }}
                                />
                            </div>
                        </div>
                        <div className="flex gap-2 justify-end mt-2">
                            <button
                                onClick={() => setYtPrompt({ isOpen: false, url: '', name: '' })}
                                className="px-3 py-1.5 bg-zinc-850 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 rounded-lg text-xs font-medium transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleYtSubmit}
                                className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs font-medium transition-colors"
                            >
                                Add Video
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
});

Library.displayName = 'Library';

// Folder Color Palette Definition
const FOLDER_PALETTE = [
    // 10 Vivid replacements for the dark muted ones
    { name: 'Bright Slate', base: '#4A7BFF', highlight: '#6B97FF' },
    { name: 'Vivid Navy', base: '#1A4FCC', highlight: '#2562FF' },
    { name: 'Bright Sage', base: '#2AAF5E', highlight: '#35D975' },
    { name: 'Vivid Plum', base: '#9B2FCC', highlight: '#BF3DFF' },
    { name: 'Neon Teal', base: '#0ABFBF', highlight: '#0DEDEC' },
    { name: 'Sky Blue', base: '#1A8FD4', highlight: '#22B4FF' },
    { name: 'Lime Green', base: '#5AAF0A', highlight: '#72D90D' },
    { name: 'Bright Indigo', base: '#4230CC', highlight: '#533DFF' },
    { name: 'Tangerine', base: '#E06A10', highlight: '#FF8520' },
    { name: 'Hot Pink', base: '#CC1A6F', highlight: '#FF2288' },
    // 10 Vivid ones we kept
    { name: 'Electric Blue', base: '#1A6FD4', highlight: '#2A8AFF' },
    { name: 'Vivid Teal', base: '#0E8A8A', highlight: '#12ADAD' },
    { name: 'Emerald Green', base: '#1A8A4A', highlight: '#22AD5E' },
    { name: 'Bright Cobalt', base: '#2247CC', highlight: '#2D5CFF' },
    { name: 'Royal Purple', base: '#6A2DC7', highlight: '#8438F5' },
    { name: 'Hot Coral', base: '#C43D2E', highlight: '#F04E3A' },
    { name: 'Vivid Magenta', base: '#A8266A', highlight: '#D42F85' },
    { name: 'Golden Amber', base: '#C47F0A', highlight: '#F5A012' },
    { name: 'Bright Crimson', base: '#B52233', highlight: '#E22A40' },
    { name: 'Cyan Frost', base: '#0A7A9A', highlight: '#0E9DC4' },
];

// Hex darkening utility for gradient depth
const darkenColor = (hex, percent) => {
    if (!hex) return '#000000';
    let cleanHex = hex.replace("#", "");
    if (cleanHex.length === 3) {
        cleanHex = cleanHex[0] + cleanHex[0] + cleanHex[1] + cleanHex[1] + cleanHex[2] + cleanHex[2];
    }
    let num = parseInt(cleanHex, 16),
        amt = Math.round(2.55 * percent),
        R = (num >> 16) - amt,
        G = (num >> 8 & 0x00FF) - amt,
        B = (num & 0x0000FF) - amt;
    return "#" + (
        0x1000000 +
        (R < 0 ? 0 : R > 255 ? 255 : R) * 0x10000 +
        (G < 0 ? 0 : G > 255 ? 255 : G) * 0x100 +
        (B < 0 ? 0 : B > 255 ? 255 : B)
    ).toString(16).slice(1);
};

// Custom Modern Minimal Folder Icon
const FolderIcon = ({ colorName }) => {
    const colorObj = FOLDER_PALETTE.find(c => c.name === colorName) || FOLDER_PALETTE[0];
    const baseColor = colorObj.base;
    const highlightColor = colorObj.highlight;

    const colorId = colorObj.name.replace(/\s+/g, '');
    const backGradId = `folderBackGrad-${colorId}`;
    const frontGradId = `folderFrontGrad-${colorId}`;
    const backBorderId = `folderBackBorder-${colorId}`;
    const frontBorderId = `folderFrontBorder-${colorId}`;

    return (
        <svg
            viewBox="0 0 100 75"
            className="w-[180px] h-[135px] transition-transform duration-300 select-none"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
        >
            <defs>
                {/* Back flap gradient: Highlight tone for upper face */}
                <linearGradient id={backGradId} x1="0" y1="14" x2="0" y2="70" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor={highlightColor} />
                    <stop offset="100%" stopColor={baseColor} />
                </linearGradient>

                {/* Front flap gradient: Base tone for folder body fading to deeper */}
                <linearGradient id={frontGradId} x1="0" y1="22" x2="0" y2="70" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor={baseColor} />
                    <stop offset="100%" stopColor={darkenColor(baseColor, 12)} />
                </linearGradient>

                {/* Back flap border */}
                <linearGradient id={backBorderId} x1="0" y1="14" x2="0" y2="70" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor={highlightColor} stopOpacity="0.4" />
                    <stop offset="100%" stopColor={baseColor} stopOpacity="0.6" />
                </linearGradient>

                {/* Front flap border */}
                <linearGradient id={frontBorderId} x1="0" y1="22" x2="0" y2="70" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor={highlightColor} stopOpacity="0.3" />
                    <stop offset="100%" stopColor={baseColor} stopOpacity="0.5" />
                </linearGradient>

                {/* Blur filter for back flap shadow */}
                <filter id="backShadowBlur" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="3.2" />
                </filter>

                {/* Blur filter for front flap shadow */}
                <filter id="frontShadowBlur" x="-10%" y="-10%" width="120%" height="120%">
                    <feGaussianBlur stdDeviation="1.8" />
                </filter>
            </defs>

            {/* Back Flap Shadow Layer (Offset down by 2px, blurred, no stroke) */}
            <path
                d="M 8,67 V 10 A 3.5,3.5 0 0 1 11.5,6.5 H 28 A 3.5,3.5 0 0 1 31.5,10 L 35,14 H 88.5 A 3.5,3.5 0 0 1 92,17.5 V 67 A 3.5,3.5 0 0 1 88.5,70.5 H 11.5 A 3.5,3.5 0 0 1 8,67 Z"
                fill="#000000"
                opacity="0.32"
                filter="url(#backShadowBlur)"
                transform="translate(0, 2)"
            />

            {/* Sharp Back Flap + Small Tab */}
            <path
                d="M 8,67 V 10 A 3.5,3.5 0 0 1 11.5,6.5 H 28 A 3.5,3.5 0 0 1 31.5,10 L 35,14 H 88.5 A 3.5,3.5 0 0 1 92,17.5 V 67 A 3.5,3.5 0 0 1 88.5,70.5 H 11.5 A 3.5,3.5 0 0 1 8,67 Z"
                fill={`url(#${backGradId})`}
                stroke={`url(#${backBorderId})`}
                strokeWidth="1"
            />

            {/* Front Flap Shadow Layer (Offset down by 1.5px, blurred, no stroke) */}
            <path
                d="M 8,67 V 17.5 A 3.5,3.5 0 0 1 11.5,14 H 88.5 A 3.5,3.5 0 0 1 92,17.5 V 67 A 3.5,3.5 0 0 1 88.5,70.5 H 11.5 A 3.5,3.5 0 0 1 8,67 Z"
                fill="#000000"
                opacity="0.25"
                filter="url(#frontShadowBlur)"
                transform="translate(0, 1.5)"
            />

            {/* Sharp Front Flap */}
            <path
                d="M 8,67 V 17.5 A 3.5,3.5 0 0 1 11.5,14 H 88.5 A 3.5,3.5 0 0 1 92,17.5 V 67 A 3.5,3.5 0 0 1 88.5,70.5 H 11.5 A 3.5,3.5 0 0 1 8,67 Z"
                fill={`url(#${frontGradId})`}
                stroke={`url(#${frontBorderId})`}
                strokeWidth="1"
            />

            {/* Subtle line highlight on the front flap's top edge */}
            <path
                d="M 12,15 H 88"
                stroke={highlightColor}
                strokeWidth="0.8"
                strokeLinecap="round"
                opacity="0.3"
            />
        </svg>
    );
};

// Folder Card Component
const FolderCard = memo(({ folder, onClick, onDelete, onRename, onUpdateColor, isDragOver, onDragOver, onDragLeave, onDrop }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [editedName, setEditedName] = useState(folder.name);
    const [previewColor, setPreviewColor] = useState(null);
    const inputRef = useRef(null);
    const cardRef = useRef(null);

    useEffect(() => {
        if (isEditing && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [isEditing]);

    const handleSaveName = useCallback(() => {
        if (editedName.trim()) {
            onRename(folder.id, editedName.trim());
        } else {
            setEditedName(folder.name);
        }
        setIsEditing(false);
    }, [editedName, folder.id, folder.name, onRename]);

    // Save and close on click outside the card ref
    useEffect(() => {
        if (!isEditing) return;
        const handleOutsideClick = (e) => {
            if (cardRef.current && !cardRef.current.contains(e.target)) {
                handleSaveName();
            }
        };
        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, [isEditing, editedName, handleSaveName]);

    return (
        <div
            ref={cardRef}
            onClick={() => !isEditing && onClick()}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            className={`group flex flex-col items-center justify-center p-2 rounded-xl transition-all cursor-pointer relative ${isDragOver ? 'bg-zinc-800/30 border border-zinc-700/30 scale-102' : ''}`}
        >
            <div className="relative group-hover:scale-102 transition-transform duration-300 flex items-center justify-center">
                <FolderIcon isDragOver={isDragOver} colorName={previewColor || folder.color} />

                {/* Overlay buttons */}
                <div className="absolute top-2 right-2 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            setEditedName(folder.name);
                            setIsEditing(true);
                        }}
                        className="p-1.5 bg-zinc-900/90 hover:bg-blue-600 text-zinc-400 hover:text-white rounded-full border border-zinc-700/80 shadow-xl backdrop-blur-md transition-colors"
                        title="Rename & Customize Color"
                    >
                        <Pencil size={11} />
                    </button>
                    <button
                        onClick={(e) => onDelete(e, folder.id)}
                        className="p-1.5 bg-zinc-900/90 hover:bg-red-600 text-zinc-400 hover:text-white rounded-full border border-zinc-700/80 shadow-xl backdrop-blur-md transition-colors"
                        title="Delete"
                    >
                        <Trash2 size={11} />
                    </button>
                </div>
            </div>

            <div className="w-full text-center z-10 mt-1 flex flex-col gap-2 items-center">
                {isEditing ? (
                    <div className="flex flex-col gap-2 items-center w-full" onClick={(e) => e.stopPropagation()}>
                        <input
                            ref={inputRef}
                            type="text"
                            value={editedName}
                            onChange={(e) => setEditedName(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveName();
                                if (e.key === 'Escape') {
                                    setEditedName(folder.name);
                                    setIsEditing(false);
                                }
                            }}
                            className="w-full max-w-[150px] px-2 py-0.5 bg-zinc-900 border border-zinc-700 rounded text-sm text-center focus:outline-none focus:border-zinc-500 text-zinc-300"
                        />
                        
                        {/* 20 aesthetic colors palette dot grid (5x4) */}
                        <div className="grid grid-cols-5 gap-1 p-1 bg-zinc-900 border border-zinc-700/50 rounded-lg max-w-[150px] w-fit">
                            {FOLDER_PALETTE.map((c) => (
                                <button
                                    key={c.name}
                                    type="button"
                                    title={c.name}
                                    onMouseEnter={() => setPreviewColor(c.name)}
                                    onMouseLeave={() => setPreviewColor(null)}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onUpdateColor(folder.id, c.name);
                                    }}
                                    className={`w-3.5 h-3.5 rounded-full border transition-all ${
                                        (folder.color || 'Bright Slate') === c.name 
                                            ? 'border-white scale-110 ring-1 ring-white/30' 
                                            : 'border-zinc-700/60 hover:border-zinc-400 hover:scale-105'
                                    }`}
                                    style={{
                                        background: `linear-gradient(135deg, ${c.highlight} 0%, ${c.base} 100%)`
                                    }}
                                />
                            ))}
                        </div>
                    </div>
                ) : (
                    <h3 className="font-normal truncate text-[15px] text-zinc-400 group-hover:text-zinc-300 transition-colors max-w-[154px] mx-auto" title={folder.name}>
                        {folder.name}
                    </h3>
                )}
            </div>
        </div>
    );
});

FolderCard.displayName = 'FolderCard';

const getYoutubeId = (url) => {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
};

// Simple Book Card - no PDF preview to avoid crashes
const BookCard = memo(({ book, onOpen, onDelete, onRename, onTogglePin, onExport, onDragStart, isSelected }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [editedTitle, setEditedTitle] = useState(book.title);
    const inputRef = useRef(null);

    const ytId = book.fileType === 'youtube' ? getYoutubeId(book.path) : null;
    const ytThumbnailUrl = ytId ? `https://img.youtube.com/vi/${ytId}/mqdefault.jpg` : null;

    useEffect(() => {
        if (isEditing && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [isEditing]);

    const handleSaveTitle = () => {
        if (editedTitle.trim()) {
            onRename(book.id, editedTitle.trim());
        } else {
            setEditedTitle(book.title);
        }
        setIsEditing(false);
    };

    return (
        <div
            data-id={book.id}
            draggable
            onDragStart={(e) => onDragStart(e, book.id)}
            onClick={() => !isEditing && onOpen(book)}
            className={`selectable-book group bg-surface border rounded-xl overflow-hidden hover:border-primary transition-all cursor-pointer relative ${isSelected ? 'border-primary ring-2 ring-primary/50' : 'border-zinc-800'}`}
        >
            {/* Book Cover */}
            <div className="aspect-[6/5] bg-gradient-to-br from-zinc-800 to-zinc-900 flex flex-col items-center justify-center relative overflow-hidden">
                {/* Large Document Icon */}
                {book.fileType === 'youtube' ? (
                    ytThumbnailUrl ? (
                        <div className="relative w-full h-full">
                            <img
                                src={ytThumbnailUrl}
                                alt={book.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute inset-0 bg-black/20 flex items-center justify-center pointer-events-none">
                                <div className="w-10 h-10 bg-red-600 rounded-full flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                                    <svg viewBox="0 0 24 24" className="w-5 h-5 text-white fill-current translate-x-0.5">
                                        <path d="M8 5v14l11-7z" />
                                    </svg>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <Video className="w-16 h-16 text-red-500 group-hover:scale-105 transition-transform" />
                    )
                ) : book.fileType === 'Mind-map' ? (
                    <Network className="w-16 h-16 text-emerald-400 group-hover:scale-105 transition-transform" />
                ) : book.fileType === 'Test paper' ? (
                    <FileQuestion className="w-16 h-16 text-amber-400 group-hover:scale-105 transition-transform" />
                ) : book.fileType === 'Flash cards' ? (
                    <Layers className="w-16 h-16 text-purple-400 group-hover:scale-105 transition-transform" />
                ) : book.fileType ? (
                    <div className="flex flex-col items-center gap-1 group-hover:scale-105 transition-transform">
                        <File className="w-16 h-16 text-blue-400" />
                        <span className="text-[10px] font-bold text-blue-300 bg-blue-950/80 px-2 py-0.5 rounded border border-blue-800/40 uppercase">
                            {book.fileType}
                        </span>
                    </div>
                ) : (
                    <svg
                        viewBox="0 0 24 24"
                        className="w-28 h-28 text-[#D1D1E0] group-hover:scale-105 transition-transform"
                        fill="currentColor"
                    >
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z" />
                        <path d="M14 2v6h6" fill="none" stroke="currentColor" strokeWidth="1" />
                        <line x1="8" y1="13" x2="16" y2="13" stroke="rgba(0,0,0,0.3)" strokeWidth="1" />
                        <line x1="8" y1="16" x2="16" y2="16" stroke="rgba(0,0,0,0.3)" strokeWidth="1" />
                        <line x1="8" y1="19" x2="12" y2="19" stroke="rgba(0,0,0,0.3)" strokeWidth="1" />
                    </svg>
                )}

                {/* Overlay buttons */}
                <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                        onClick={(e) => onTogglePin(e, book.id)}
                        className={`p-2 rounded-full backdrop-blur-sm transition-colors ${book.isPinned
                            ? 'bg-blue-500 text-white'
                            : 'bg-black/50 hover:bg-blue-500 text-white'
                            }`}
                        title={book.isPinned ? "Unpin" : "Pin to Top"}
                    >
                        <Pin size={14} fill={book.isPinned ? "currentColor" : "none"} />
                    </button>
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            setIsEditing(true);
                        }}
                        className="p-2 bg-black/50 hover:bg-blue-500 text-white rounded-full backdrop-blur-sm"
                        title="Rename"
                    >
                        <Pencil size={14} />
                    </button>
                    <button
                        onClick={(e) => onDelete(e, book.id)}
                        className="p-2 bg-black/50 hover:bg-red-500 text-white rounded-full backdrop-blur-sm"
                        title="Delete"
                    >
                        <Trash2 size={14} />
                    </button>
                    {!book.fileType && (
                        <button
                            onClick={(e) => onExport(e, book)}
                            className="p-2 bg-black/50 hover:bg-green-500 text-white rounded-full backdrop-blur-sm"
                            title="Export PDF with Annotations"
                        >
                            <Download size={14} />
                        </button>
                    )}
                </div>

                {/* Pin indicator */}
                {book.isPinned && (
                    <div className="absolute top-0 left-2">
                        <div className="w-6 h-8 bg-blue-500 rounded-b-sm shadow-md flex items-end justify-center pb-1">
                            <Pin size={12} className="text-white" fill="currentColor" />
                        </div>
                    </div>
                )}

                {/* Page bookmarks indicator */}
                {book.pageBookmarks && book.pageBookmarks.length > 0 && (
                    <div className="absolute bottom-2 left-2">
                        <div className="px-2 py-1 bg-yellow-500 rounded-full text-xs text-black flex items-center gap-1 shadow-md">
                            📑 {book.pageBookmarks.length}
                        </div>
                    </div>
                )}
            </div>

            {/* Info */}
            <div className="p-3 flex flex-col items-center justify-center">
                {isEditing ? (
                    <div className="flex gap-1 w-full" onClick={(e) => e.stopPropagation()}>
                        <input
                            ref={inputRef}
                            type="text"
                            value={editedTitle}
                            onChange={(e) => setEditedTitle(e.target.value)}
                            onBlur={handleSaveTitle}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveTitle();
                                if (e.key === 'Escape') {
                                    setEditedTitle(book.title);
                                    setIsEditing(false);
                                }
                            }}
                            className="flex-1 px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-sm text-center focus:outline-none focus:border-primary"
                        />
                    </div>
                ) : (
                    <h3
                        className="font-medium text-sm text-center leading-tight line-clamp-2 w-full"
                        title={book.title}
                    >
                        {book.title}
                    </h3>
                )}
                <div className="text-xs text-secondary text-center mt-1">
                    {book.fileType ? book.fileType.toUpperCase() : (book.totalPages ? `${book.totalPages} pages` : 'PDF')}
                </div>
            </div>
        </div>
    );
});

BookCard.displayName = 'BookCard';

export default Library;
