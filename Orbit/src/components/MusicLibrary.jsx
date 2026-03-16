import { useState, useEffect, memo, useMemo, useRef, useCallback } from 'react';
import {
    Plus, Music, Trash2, Search, Grid, List, Play, Pause,
    MoreHorizontal, ListPlus, Clock, SortAsc, FolderPlus,
    TextCursor, Pencil, Check, X, Shuffle, ChevronRight, ChevronDown, ArrowLeft, MoreVertical, Volume2, Settings
} from 'lucide-react';
import SelectionOverlay from './SelectionOverlay';
import { Virtuoso } from 'react-virtuoso';
import { useMusic } from '../contexts/MusicContext';
import {
    getMusicLibrary,
    addMusic,
    removeMusic,
    removeMusicBulk,
    getPlaylists,
    createPlaylist,
    deletePlaylist,
    addToPlaylist,
    updatePlaylist,
    updateMusic,
    findTrackByHash,
    getNavbarMode
} from '../utils/store';

import { computeLufs, ensurePoolReady } from '../utils/lufs';

// Format duration in mm:ss
const formatDuration = (seconds) => {
    if (!seconds || isNaN(seconds)) return '--:--';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

// Default music icon (from public folder - bundled with app)
const DEFAULT_ALBUM_ART = '/Default Music Icon.png';

const MusicLibrary = memo(({ onBack }) => {
    // Initialize with data (lazy initialization avoids effect cascade warning)
    const [tracks, setTracks] = useState(() => getMusicLibrary());
    const [playlists, setPlaylists] = useState(() => getPlaylists());
    const [viewMode, setViewMode] = useState('grid'); // 'grid' or 'list'
    const [searchQuery, setSearchQuery] = useState('');
    const [sortBy, setSortBy] = useState('dateAdded'); // 'dateAdded' or 'title'
    const [selectedTracks, setSelectedTracks] = useState(new Set());
    const [dragSelectedTracks, setDragSelectedTracks] = useState(new Set()); // Temporary selection during drag
    const containerRef = useRef(null);
    const [isLoading, setIsLoading] = useState(false);
    const [gridCols, setGridCols] = useState(0);

    useEffect(() => {
        if (!containerRef.current) return;
        const observer = new ResizeObserver(entries => {
            for (let entry of entries) {
                const width = entry.contentRect.width;
                // Items are 120px, gap is 16px. cols * 120 + (cols - 1) * 16 <= width
                const cols = Math.floor((width + 16) / 136);
                setGridCols(cols);
            }
        });
        observer.observe(containerRef.current);
        return () => observer.disconnect();
    }, []);
    const [activePlaylist, setActivePlaylist] = useState(null); // null = all tracks
    const [showPlaylistMenu, setShowPlaylistMenu] = useState(null); // 'new', 'bulk', 'bulk-new'
    const [bulkMenuPosition, setBulkMenuPosition] = useState(null);
    const [newPlaylistName, setNewPlaylistName] = useState('');
    const [contextMenu, setContextMenu] = useState(null);
    const [editingItem, setEditingItem] = useState(null); // { type: 'track_description'|'track_title'|'playlist_name', id: string, value: string }
    const [expandedSections, setExpandedSections] = useState({ playlists: true, songs: true });
    const [showViewSettings, setShowViewSettings] = useState(false);
    const [validating, setValidating] = useState(null); // null | { fileName, progress }
    const [navbarMode] = useState(getNavbarMode);

    const toggleSection = (section) => {
        setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
    };

    // Handlers for edit modal (passed to external component)
    const handleEditSave = (type, id, value) => {
        const val = value.trim();
        if (type === 'track_description') {
            handleUpdateDescription(id, val);
            updateCurrentTrack(id); // Sync MiniPlayer if this track is playing
        } else if (type === 'track_title') {
            updateMusic(id, { title: val || 'Untitled' });
            setTracks(getMusicLibrary());
            updateCurrentTrack(id); // Sync MiniPlayer if this track is playing
        } else if (type === 'playlist_name') {
            if (val) {
                updatePlaylist(id, { name: val });
                setPlaylists(getPlaylists());
            }
        }
        setEditingItem(null);
    };

    const { playTrack, currentTrack, isPlaying, togglePlayPause, stop, updateCurrentTrack } = useMusic();

    // Sidebar Resizing
    const [sidebarWidth, setSidebarWidth] = useState(256); // Default w-64 (16rem = 256px)
    const [isResizing, setIsResizing] = useState(false);

    useEffect(() => {
        const handleMouseMove = (e) => {
            if (!isResizing) return;
            // Sidebar starts at left edge (0). New width is just mouse X position.
            // Min width 200px, Max width 600px
            if (e.clientX > 200 && e.clientX < 600) {
                setSidebarWidth(e.clientX);
            }
        };

        const handleMouseUp = () => {
            setIsResizing(false);
            document.body.style.cursor = 'default';
        };

        if (isResizing) {
            window.addEventListener('mousemove', handleMouseMove);
            window.addEventListener('mouseup', handleMouseUp);
            document.body.style.cursor = 'col-resize';
        }

        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isResizing]);

    // Filter and sort tracks
    // Migration: Hide default tracks if they aren't already hidden
    // Also update playlist names and track descriptions
    useEffect(() => {
        const defaultsToHide = ['Rain', 'River', 'Green Noise', 'Brown Noise', 'Binaural Beats', 'Forest', 'Space'];
        const descMap = {
            'Rain': 'Sleep, Soothing, Cozy',
            'River': 'Flow, Momentum, Clarity',
            'Green Noise': 'Balanced, Natural, Clear',
            'Brown Noise': 'Dense, Warm',
            'Binaural Beats': 'Brain Sync, Intensity'
        };

        const library = getMusicLibrary();
        let changed = false;

        library.forEach(track => {
            let updates = {};
            if (defaultsToHide.includes(track.title) && !track.isHidden) {
                updates.isHidden = true;
            }
            if (descMap[track.title] && track.description !== descMap[track.title]) {
                updates.description = descMap[track.title];
            }
            if (Object.keys(updates).length > 0) {
                updateMusic(track.id, updates);
                changed = true;
            }
        });

        if (changed) {
            setTracks(getMusicLibrary());
            console.log('[MusicLibrary] Migrated default tracks (hidden/descriptions).');
        }

        const currentPlaylists = getPlaylists();
        let playlistsChanged = false;
        currentPlaylists.forEach(p => {
            if (p.name === 'Water') { updatePlaylist(p.id, { name: 'Nature' }); playlistsChanged = true; }
            if (p.name === 'Neural Noise') { updatePlaylist(p.id, { name: 'Neural Flow' }); playlistsChanged = true; }
        });
        if (playlistsChanged) setPlaylists(getPlaylists());
    }, []);

    const displayedTracks = useMemo(() => {
        let result = [...tracks];

        // Filter by playlist
        if (activePlaylist) {
            const playlist = playlists.find(p => p.id === activePlaylist);
            if (playlist) {
                // Playlist tracks are hydrated objects, create a Set of IDs for efficient filtering
                const playlistTrackIds = new Set(playlist.tracks.map(t => t.id));
                result = result.filter(t => playlistTrackIds.has(t.id));
            }
        }

        // Search - only match song title
        if (searchQuery.trim()) {
            const queryWords = searchQuery.toLowerCase().split(/\s+/).filter(w => w.length > 0);
            result = result.filter(t => {
                const title = (t.title || '').toLowerCase();
                // All query words must be found in the title
                return queryWords.every(word => title.includes(word));
            });
        }

        // Sort
        if (sortBy === 'title') {
            result.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        } else if (sortBy === 'artist') {
            result.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
        } else if (sortBy === 'duration') {
            result.sort((a, b) => (b.duration || 0) - (a.duration || 0));
        } else {
            result.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded));
        }

        if (!activePlaylist) {
            result = result.filter(t => !t.isHidden);
        }

        return result;
    }, [tracks, playlists, activePlaylist, searchQuery, sortBy]);

    const sidebarTracks = useMemo(() => {
        let result = [...tracks].filter(t => !t.isHidden);
        // Always sort A-Z top to bottom for the sidebar
        result.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        return result;
    }, [tracks]);

    // Add music files (with SHA-256 content-based duplicate detection)
    const handleAddMusic = async () => {
        if (!window.require) return;

        setIsLoading(true);
        try {
            const { ipcRenderer } = window.require('electron');
            const pathModule = window.require('path');

            // Pre-warm the LUFS worker pool while the user is browsing their OS file dialog.
            // By the time they click "Open", the workers have completely initialized WASM.
            ensurePoolReady();

            // Open file dialog
            const filePaths = await ipcRenderer.invoke('select-music-files');
            if (!filePaths || filePaths.length === 0) {
                setIsLoading(false);
                return;
            }

            const totalFiles = filePaths.length;
            let completedPhase1Files = 0;
            let currentFileName = '';

            // Listen for per-chunk progress events from hashing stream
            // Hashing represents 40% of the work for a single file.
            // LUFS (Phase 2) represents 60%.
            const progressListener = (event, { progress }) => {
                const baseProgress = (completedPhase1Files / totalFiles) * 40;
                const currentFilePhase1Progress = (progress / 100) * (40 / totalFiles);

                setValidating({
                    fileName: `Validating: ${currentFileName}`,
                    progress: Math.min(99, Math.round(baseProgress + currentFilePhase1Progress))
                });
            };
            ipcRenderer.on('hash-progress', progressListener);

            // ─────────────────────────────────────────────────
            // PHASE 1: Sequential file ops (hash → copy → meta → addMusic without LUFS)
            // Tracks are added to the library immediately; LUFS is filled in Phase 2.
            // ─────────────────────────────────────────────────
            const pendingLufs = []; // [{ trackId, filePath }]

            for (const sourcePath of filePaths) {
                const fileName = pathModule.basename(sourcePath);
                currentFileName = fileName;

                // Show validation overlay
                const baseProgress = (completedPhase1Files / totalFiles) * 40;
                setValidating({ fileName: `Validating: ${currentFileName}`, progress: Math.min(99, Math.round(baseProgress)) });

                // --- SHA-256 content hash (stream-based) ---
                const hashResult = await ipcRenderer.invoke('hash-music-file', sourcePath);
                const contentHash = hashResult?.success ? hashResult.hash : null;

                // --- Content-based duplicate check ---
                const existingByHash = contentHash ? findTrackByHash(contentHash) : null;

                if (existingByHash) {
                    // Exact content duplicate found
                    if (activePlaylist) {
                        addToPlaylist(activePlaylist, [existingByHash.id]);
                    } else if (existingByHash.isHidden) {
                        updateMusic(existingByHash.id, { isHidden: false });
                    }
                    continue; // Skip — no new copy needed
                }

                // --- Fallback: filename-suffix check (fast path for same-session re-imports) ---
                const safeFileName = fileName.replace(/[^a-z0-9._-]/gi, '_');
                const suffix = `_${safeFileName}`;
                const existingByName = tracks.find(t => t.path && t.path.endsWith(suffix));

                if (existingByName) {
                    if (activePlaylist) {
                        addToPlaylist(activePlaylist, [existingByName.id]);
                    } else if (existingByName.isHidden) {
                        updateMusic(existingByName.id, { isHidden: false });
                    }
                    continue;
                }

                // --- New track: copy file and add to library (without LUFS yet) ---
                const copyResult = await ipcRenderer.invoke('copy-music-file', sourcePath);
                if (!copyResult.success) continue;

                const metaResult = await ipcRenderer.invoke('read-music-metadata', copyResult.path);

                const trackData = {
                    path: copyResult.path,
                    thumbnailPath: copyResult.thumbnailPath,
                    title: copyResult.originalFileName,
                    artist: metaResult.metadata.artist,
                    album: metaResult.metadata.album,
                    duration: metaResult.metadata.duration,
                    albumArt: null,
                    description: '',
                    isHidden: !!activePlaylist,
                    contentHash,
                };

                // Queue for Phase 2 (LUFS analysis) BEFORE adding to library
                pendingLufs.push({ trackData, filePath: copyResult.path, fileName });

                completedPhase1Files++;
                // Update progress after completing Phase 1 for this file
                setValidating({
                    fileName: `Validating: ${currentFileName}`,
                    progress: Math.min(99, Math.round((completedPhase1Files / totalFiles) * 40))
                });
            }

            // ─────────────────────────────────────────────────
            // PHASE 2: Parallel LUFS analysis for ALL new tracks simultaneously
            // Each track dispatches to its own pool worker — on an 8-core CPU,
            // 8 tracks analyze at the same time instead of sequentially.
            // ─────────────────────────────────────────────────
            if (pendingLufs.length > 0) {
                console.log(`[LUFS-Import] Analyzing ${pendingLufs.length} track(s) in parallel...`);

                const displayFileName = pendingLufs.length === 1
                    ? `Validating: ${pendingLufs[0].fileName}`
                    : `Validating: ${pendingLufs[0].fileName} (+${pendingLufs.length - 1} more)`;

                // Phase 2 spans from 40% to 100%.
                const totalLufs = pendingLufs.length;
                let completedLufs = 0;

                // Process tracks with limited concurrency to prevent memory overloads
                // and crash-inducing WASM spikes on massive batch imports.
                const maxConcurrent = Math.max(1, Math.min(((navigator.hardwareConcurrency) || 4) - 1, 6));
                let currentIndex = 0;

                const workerPromises = [];
                for (let i = 0; i < Math.min(maxConcurrent, pendingLufs.length); i++) {
                    workerPromises.push((async () => {
                        while (true) {
                            const idx = currentIndex++;
                            if (idx >= pendingLufs.length) break;

                            const { trackData, filePath, fileName } = pendingLufs[idx];

                            // Update UI to show exact file being processed
                            setValidating(prev => ({
                                ...prev,
                                fileName: fileName,
                                progress: Math.max(prev?.progress || 0, Math.round((completedLufs / totalLufs) * 100))
                            }));

                            const lufs = await computeLufs(filePath);
                            if (lufs !== null) {
                                console.log(`[LUFS-Import] ${fileName}: ${lufs} LUFS`);
                                trackData.integrated_lufs = lufs;
                            } else {
                                console.warn(`[LUFS-Import] ${fileName}: analysis failed, track will use runtime fallback`);
                            }

                            const result = addMusic(trackData);
                            if (activePlaylist && result?.success) {
                                addToPlaylist(activePlaylist, [result.track.id]);
                            }

                            completedLufs++;
                            setValidating(prev => ({
                                ...prev,
                                fileName: fileName,
                                progress: Math.round((completedLufs / totalLufs) * 100)
                            }));
                        }
                    })());
                }
                await Promise.all(workerPromises);

                // Snap to 100% when everything is truly done
                setValidating({ fileName: displayFileName, progress: 100 });
            }

            // Cleanup
            ipcRenderer.removeListener('hash-progress', progressListener);

            setTracks(getMusicLibrary());
            if (activePlaylist) {
                setPlaylists(getPlaylists());
            }
        } catch (error) {
            console.error('Error adding music:', error);
        }
        setValidating(null);
        setIsLoading(false);
    };

    // Delete track
    const handleDeleteTrack = async (trackId) => {
        const { ipcRenderer } = window.require('electron');
        const confirmed = await ipcRenderer.invoke('show-confirm-dialog', 'Are you sure you want to remove this track?', 'delete-track');
        if (confirmed) {
            const track = tracks.find(t => t.id === trackId);
            if (!track) return;

            // Safe Delete: Only delete file from disk if NO OTHER track uses it
            const usageCount = tracks.filter(t => t.path === track.path).length;

            removeMusic(trackId);

            if (usageCount <= 1) {
                // Last reference, delete file
                await ipcRenderer.invoke('delete-music-file', track.path, track.thumbnailPath);
            }

            setTracks(getMusicLibrary());
            setSelectedTracks(prev => {
                const next = new Set(prev);
                next.delete(trackId);
                return next;
            });
            if (currentTrack?.id === trackId) {
                stop();
            }
            setContextMenu(null);
        }
    };

    // Bulk delete
    const handleBulkDelete = async () => {
        if (selectedTracks.size === 0) return;

        const { ipcRenderer } = window.require('electron');
        const confirmed = await ipcRenderer.invoke('show-confirm-dialog', `Are you sure you want to remove ${selectedTracks.size} selected tracks?`, 'delete-tracks-bulk');
        if (confirmed) {
            // Snapshot current tracks for reference counting
            const currentTracks = [...tracks];
            const tracksToDelete = [];

            for (const trackId of selectedTracks) {
                const track = currentTracks.find(t => t.id === trackId);
                if (track) {
                    tracksToDelete.push(track);
                }
            }

            // Remove from store first (so we don't accidentally count them?)
            // No, we need to check if *remaining* tracks use them.
            // Better strategy: For each track to delete, check if any track *NOT in selection* uses the path.
            // Also check if any *other track in selection* uses the path (if so, only delete file once).

            const pathsProcessed = new Set();

            for (const track of tracksToDelete) {
                if (pathsProcessed.has(track.path)) continue; // Already handled this file

                const isUsedByOthers = currentTracks.some(t => t.path === track.path && !selectedTracks.has(t.id));

                if (!isUsedByOthers) {
                    // Safe to delete file
                    await ipcRenderer.invoke('delete-music-file', track.path, track.thumbnailPath);
                }
                pathsProcessed.add(track.path);
            }

            removeMusicBulk([...selectedTracks]);
            setTracks(getMusicLibrary());
            setSelectedTracks(new Set());
        }
    };

    // Update Description
    const handleUpdateDescription = (id, description) => {
        updateMusic(id, { description });
        setTracks(getMusicLibrary());
    };

    // Play track
    const handlePlayTrack = (track) => {
        if (currentTrack?.id === track.id) {
            togglePlayPause();
        } else {
            // Play with context (all visible tracks as queue)
            const trackIndex = displayedTracks.findIndex(t => t.id === track.id);
            playTrack(track, displayedTracks, trackIndex);
        }
    };

    // Toggle selection
    const handleToggleSelect = (trackId, e) => {
        e.stopPropagation();
        setSelectedTracks(prev => {
            const next = new Set(prev);
            if (next.has(trackId)) {
                next.delete(trackId);
            } else {
                next.add(trackId);
            }
            return next;
        });
    };

    // Select all or Deselect all if any are selected
    const handleSelectAll = () => {
        if (selectedTracks.size > 0) {
            setSelectedTracks(new Set());
        } else {
            setSelectedTracks(new Set(displayedTracks.map(t => t.id)));
        }
    };

    // --- Data Loading ---

    // ... (skipping context menu logic updates as they are far below)

    // ... (in render)

    <button
        onClick={handleSelectAll}
        className="px-3 py-1.5 text-sm border border-zinc-700 rounded-lg hover:bg-zinc-800 transition-colors"
    >
        {selectedTracks.size > 0 ? 'Deselect All' : 'Select All'}
    </button>

    // Drag Selection Handlers
    const handleDragSelectionChange = useCallback((ids) => {
        setDragSelectedTracks(new Set(ids));
    }, []);

    const handleDragSelectionEnd = useCallback(() => {
        if (dragSelectedTracks.size > 0) {
            setSelectedTracks(prev => {
                const next = new Set(prev);
                dragSelectedTracks.forEach(id => next.add(id));
                return next;
            });

            // Show context menu in center of window
            setContextMenu({
                x: window.innerWidth / 2 - 110, // Center X (menu width 220)
                y: window.innerHeight / 2 - 125, // Center Y (approx menu height)
                track: null, // Indicates bulk action
                isBulk: true
            });

            setDragSelectedTracks(new Set());
        }
    }, [dragSelectedTracks]);

    // Context menu (now triggered by 3-dots button)
    const handleMenuClick = (e, track) => {
        e.preventDefault();
        e.stopPropagation();

        // Calculate position to keep within viewport
        // Menu is 200px wide, ~220px tall (with all buttons)
        const menuWidth = 220;
        const menuHeight = 250;
        const x = Math.min(e.clientX, window.innerWidth - menuWidth);
        const y = Math.min(e.clientY, window.innerHeight - menuHeight);

        setContextMenu({
            x,
            y,
            track,
            isBulk: false
        });
    };

    // Close menus on click outside
    useEffect(() => {
        const handleClick = () => {
            setContextMenu(null);
            setShowPlaylistMenu(null);
        };
        window.addEventListener('click', handleClick);
        return () => window.removeEventListener('click', handleClick);
    }, []);

    // Create playlist
    const handleCreatePlaylist = () => {
        if (!newPlaylistName.trim()) return;
        const playlist = createPlaylist(newPlaylistName.trim());

        // If we are in a bulk-create mode (accessed via bulk menu), add selected tracks immediately
        if (showPlaylistMenu === 'bulk-new') {
            // Determine tracks to add: context menu tracks or selected tracks
            let trackIds = [];
            if (contextMenu && contextMenu.isBulk) {
                trackIds = [...selectedTracks];
            } else if (contextMenu && contextMenu.track) {
                trackIds = [contextMenu.track.id];
            } else {
                trackIds = [...selectedTracks];
            }

            if (trackIds.length > 0) {
                addToPlaylist(playlist.id, trackIds);
            }

            // Clear selection/context
            setSelectedTracks(new Set());
            setContextMenu(null);
        }

        setPlaylists(getPlaylists());
        setNewPlaylistName('');
        setShowPlaylistMenu(null); // Close the new playlist input
        setActivePlaylist(playlist.id); // Automatically select the new playlist
    };

    // Delete playlist
    const handleDeletePlaylist = (playlistId) => {
        deletePlaylist(playlistId);
        setPlaylists(getPlaylists());
        if (activePlaylist === playlistId) {
            setActivePlaylist(null);
        }
    };

    // Add selected to playlist
    const handleAddToPlaylist = (playlistId) => {
        // If contextMenu is active (bulk or single), use its logic, otherwise fallback to selectedTracks
        let trackIds = [];
        if (contextMenu) {
            if (contextMenu.isBulk) {
                trackIds = [...selectedTracks];
            } else if (contextMenu.track) {
                trackIds = [contextMenu.track.id];
            }
        } else {
            trackIds = [...selectedTracks];
        }

        const result = addToPlaylist(playlistId, trackIds);

        if (!result.success) {
            if (result.reason === 'no_new_tracks') {
                alert('All selected tracks are already in this playlist!');
            }
        } else {
            // Optional: Toast "Added X tracks"
        }

        setPlaylists(getPlaylists());
        setShowPlaylistMenu(null);
        setContextMenu(null);
        setSelectedTracks(new Set()); // Clear selection after adding to playlist
    };


    // --- View Components ---

    // Grid item component




    return (
        <div className="flex h-full bg-background text-foreground">
            {/* Validation overlay: shown while computing SHA-256 hash */}
            {validating && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm">
                    <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-8 flex flex-col items-center gap-4 min-w-[320px] shadow-2xl">
                        {/* Rotating spinner */}
                        <div className="w-10 h-10 rounded-full border-4 border-zinc-700 border-t-primary animate-spin" />
                        <div className="text-sm text-white font-semibold tracking-wide">Validating file…</div>
                        <div className="text-xs text-zinc-400 truncate max-w-[280px] text-center">{validating.fileName}</div>
                        {/* Live progress bar */}
                        <div className="w-full bg-zinc-800 rounded-full h-1.5 overflow-hidden">
                            <div
                                className="h-full bg-primary rounded-full transition-all duration-100"
                                style={{ width: `${validating.progress}%` }}
                            />
                        </div>
                        <div className="flex flex-col items-center gap-1 w-full">
                            <div className="text-xs text-zinc-500 font-medium">{validating.progress}%</div>
                            <div className="text-[10px] text-zinc-600 italic">Duration depends on number and size of files</div>
                        </div>
                    </div>
                </div>
            )}
            {editingItem && (
                <EditModal
                    editingItem={editingItem}
                    onSave={handleEditSave}
                    onClose={() => setEditingItem(null)}
                />
            )}

            {/* Sidebar (Playlists & Tracks) - Moved to Left Column */}
            <div
                className={`relative border-r border-zinc-800 flex flex-col bg-zinc-900/30 overflow-hidden select-none ${navbarMode === 'fixed' ? 'pl-11' : 'pl-4'}`}
                style={{ width: sidebarWidth, flexShrink: 0 }}
            >
                {/* Drag Handle */}
                <div
                    className="absolute right-0 top-0 w-1.5 h-full cursor-col-resize hover:bg-blue-500/50 active:bg-blue-500 transition-colors z-50 opacity-0 hover:opacity-100 active:opacity-100"
                    onMouseDown={(e) => {
                        e.preventDefault();
                        setIsResizing(true);
                    }}
                />

                {/* Spacer for navbar */}
                <div className="h-20 flex-shrink-0" />
                <div className="flex flex-col flex-shrink-0 max-h-[40%] overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-800">
                    <div
                        className="flex items-center justify-between px-3 py-2 hover:bg-zinc-800/50 group"
                    >
                        <div
                            className="flex items-center gap-2 text-zinc-400 group-hover:text-white transition-colors cursor-pointer"
                            onClick={() => toggleSection('playlists')}
                        >
                            {expandedSections.playlists ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            <span className="text-xs font-bold uppercase tracking-wider cursor-default" onClick={(e) => e.stopPropagation()}>Playlists</span>
                        </div>
                        <button
                            onClick={(e) => { e.stopPropagation(); setShowPlaylistMenu('new'); }}
                            className="p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white rounded transition-opacity"
                            title="New Playlist"
                        >
                            <Plus size={14} />
                        </button>
                    </div>

                    {expandedSections.playlists && (
                        <div className="pb-2">
                            {showPlaylistMenu === 'new' && (
                                <div className="px-3 py-2">
                                    <div className="p-2 bg-zinc-800/50 rounded-lg border border-zinc-700">
                                        <input
                                            type="text"
                                            placeholder="Name"
                                            value={newPlaylistName}
                                            onChange={(e) => setNewPlaylistName(e.target.value)}
                                            className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs mb-2 focus:border-primary outline-none text-white"
                                            autoFocus
                                            onKeyDown={(e) => e.key === 'Enter' && handleCreatePlaylist()}
                                        />
                                        <div className="flex justify-end gap-2">
                                            <button onClick={() => setShowPlaylistMenu(null)} className="text-[10px] text-zinc-500 hover:text-white uppercase font-bold">Cancel</button>
                                            <button onClick={handleCreatePlaylist} className="text-[10px] text-primary hover:text-blue-400 uppercase font-bold">Create</button>
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div>
                                {playlists.map(playlist => (
                                    <div key={playlist.id} className="group/item relative px-3 py-0">
                                        <button
                                            onClick={() => setActivePlaylist(playlist.id)}
                                            className={`w-full flex items-center gap-2 px-3 py-1 rounded-md text-sm transition-colors ${activePlaylist === playlist.id ? 'bg-primary/20 text-primary' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-white'}`}
                                        >
                                            <ListPlus size={16} />
                                            <span className="truncate flex-1 text-left text-sm pr-6">{playlist.name}</span>
                                            <span className="text-[10px] opacity-50">{playlist.tracks.length}</span>
                                        </button>
                                        <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-1 opacity-0 group-hover/item:opacity-100 transition-opacity">
                                            <button
                                                onClick={(e) => { e.stopPropagation(); setEditingItem({ type: 'playlist_name', id: playlist.id, value: playlist.name }); }}
                                                className="p-1 text-zinc-500 hover:text-white"
                                            >
                                                <Pencil size={12} />
                                            </button>
                                            <button
                                                onClick={(e) => { e.stopPropagation(); handleDeletePlaylist(playlist.id); }}
                                                className="p-1 text-zinc-500 hover:text-red-400"
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                                {playlists.length === 0 && !showPlaylistMenu && (
                                    <p className="px-6 py-2 text-xs text-zinc-600 italic">No playlists</p>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Tracks Section in Sidebar */}
                <div className="flex flex-col mt-2 flex-1 min-h-0">
                    <div
                        className="flex items-center justify-between px-3 py-2 hover:bg-zinc-800/50 group flex-shrink-0"
                    >
                        <div className="flex items-center gap-2 text-zinc-400 group-hover:text-white transition-colors cursor-pointer w-full">
                            <div
                                onClick={(e) => { e.stopPropagation(); toggleSection('songs'); }}
                                className="p-1 -ml-1 hover:bg-zinc-700/50 rounded transition-colors"
                            >
                                {expandedSections.songs ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </div>
                            <div
                                className="flex-1 flex items-center h-full py-1"
                                onClick={() => {
                                    setActivePlaylist(null);
                                    setSearchQuery('');
                                    setSelectedTracks(new Set());
                                }}
                            >
                                <span className="text-xs font-bold uppercase tracking-wider">TRACKS</span>
                            </div>
                        </div>
                        <span className="text-[10px] text-zinc-500 font-bold pr-1 group-hover:text-zinc-300">{tracks.length}</span>
                    </div>

                    {expandedSections.songs && (
                        <div className="flex-1 min-h-0">
                            <Virtuoso
                                data={sidebarTracks}
                                style={{ height: '100%' }}
                                className="scrollbar-thin scrollbar-thumb-zinc-800"
                                itemContent={(index, track) => (
                                    <div className="px-3 py-0.5">
                                        <button
                                            key={track.id}
                                            onClick={() => handlePlayTrack(track)}
                                            className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition-colors ${currentTrack?.id === track.id ? 'bg-primary/20 text-primary' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-white'}`}
                                            title={track.title}
                                        >
                                            <img
                                                src={getAlbumArtSrc(track)}
                                                alt=""
                                                className="w-5 h-5 rounded object-cover shrink-0"
                                                onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
                                            />
                                            <span className="truncate flex-1 text-left text-sm">{track.title}</span>
                                        </button>
                                    </div>
                                )}
                            />
                        </div>
                    )}
                </div>
            </div>

            {/* Right Column: Header & Content */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
                {/* Header */}
                <div className="p-4 pt-10 border-b border-zinc-800 flex items-center gap-3">
                    {onBack && (
                        <button
                            onClick={onBack}
                            className="p-1 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors"
                        >
                            <ArrowLeft size={20} />
                        </button>
                    )}
                    {/* Title Removed */}

                    <div className="flex-1" />

                    {/* Selection / Sorting Controls */}
                    {selectedTracks.size > 0 ? (
                        <>
                            <span className="text-sm text-zinc-400 hidden lg:inline">{selectedTracks.size} selected</span>
                            <button
                                onClick={handleSelectAll}
                                className="px-3 py-1.5 text-sm border border-zinc-700 rounded-lg hover:bg-zinc-800 transition-colors"
                            >
                                {selectedTracks.size > 0 ? 'Deselect All' : 'Select All'}
                            </button>
                            {/* Bulk Add to Playlist */}
                            <div className="relative">
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        // Set position for fixed menu (below the button, right-aligned)
                                        setBulkMenuPosition({
                                            top: rect.bottom + 5,
                                            right: window.innerWidth - rect.right
                                        });
                                        setShowPlaylistMenu(showPlaylistMenu === 'bulk' ? null : 'bulk');
                                        setNewPlaylistName('');
                                    }}
                                    className="px-3 py-1.5 text-sm border border-zinc-700 rounded-lg hover:bg-zinc-800 flex items-center gap-2 transition-colors"
                                >
                                    <FolderPlus size={16} />
                                    <span className="hidden sm:inline">Add to Playlist</span>
                                </button>

                                {/* Fixed Position Menu Implementation */}
                                {showPlaylistMenu && showPlaylistMenu.includes('bulk') && bulkMenuPosition && (
                                    <div
                                        className="fixed bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl z-[9999] min-w-[200px]"
                                        style={{ top: bulkMenuPosition.top, right: bulkMenuPosition.right }}
                                        onClick={e => e.stopPropagation()}
                                    >
                                        {/* Create New Option */}
                                        {showPlaylistMenu === 'bulk-new' ? (
                                            <div className="p-2 border-b border-zinc-800">
                                                <input
                                                    type="text"
                                                    placeholder="Name"
                                                    value={newPlaylistName}
                                                    onChange={(e) => setNewPlaylistName(e.target.value)}
                                                    className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs mb-2 focus:border-primary outline-none text-white"
                                                    autoFocus
                                                    onKeyDown={(e) => e.key === 'Enter' && handleCreatePlaylist()}
                                                    onClick={(e) => e.stopPropagation()}
                                                />
                                                <div className="flex justify-end gap-2">
                                                    <button onClick={(e) => { e.stopPropagation(); setShowPlaylistMenu('bulk'); }} className="text-[10px] text-zinc-500 hover:text-white uppercase font-bold">Cancel</button>
                                                    <button onClick={(e) => { e.stopPropagation(); handleCreatePlaylist(); }} className="text-[10px] text-primary hover:text-blue-400 uppercase font-bold">Create</button>
                                                </div>
                                            </div>
                                        ) : (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); setShowPlaylistMenu('bulk-new'); }}
                                                className="w-full px-4 py-2 text-left hover:bg-zinc-800 text-sm flex items-center gap-2 text-primary first:rounded-t-lg font-medium"
                                            >
                                                <Plus size={14} />
                                                Create New Playlist
                                            </button>
                                        )}

                                        <div className="max-h-[200px] overflow-y-auto">
                                            {playlists.map(p => (
                                                <button
                                                    key={p.id}
                                                    onClick={() => handleAddToPlaylist(p.id)}
                                                    className="w-full px-4 py-2 text-left hover:bg-zinc-800 text-sm last:rounded-b-lg"
                                                >
                                                    {p.name}
                                                </button>
                                            ))}
                                            {playlists.length === 0 && (
                                                <div className="px-4 py-2 text-zinc-500 text-xs italic">No playlists</div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Add to Tracks (Bulk) */}
                            {Array.from(selectedTracks).some(id => tracks.find(t => t.id === id)?.isHidden) && (
                                <button
                                    onClick={() => {
                                        Array.from(selectedTracks).forEach(id => {
                                            updateMusic(id, { isHidden: false });
                                        });
                                        setTracks(getMusicLibrary());
                                        setSelectedTracks(new Set());
                                    }}
                                    className="px-3 py-1.5 text-sm border border-zinc-700 rounded-lg hover:bg-zinc-800 flex items-center gap-2 transition-colors"
                                >
                                    <ListPlus size={16} />
                                    <span className="hidden sm:inline">Add to Tracks</span>
                                </button>
                            )}

                            <button
                                onClick={handleBulkDelete}
                                className="px-3 py-1.5 text-sm bg-red-500/10 text-red-500 hover:bg-red-500/20 border border-red-500/20 rounded-lg flex items-center gap-2 transition-colors"
                            >
                                <Trash2 size={16} />
                                <span className="hidden sm:inline">Delete</span>
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                onClick={handleSelectAll}
                                className="px-3 py-1.5 text-sm border border-zinc-700 rounded-lg hover:bg-zinc-800 transition-colors whitespace-nowrap"
                            >
                                Select All
                            </button>

                            {/* Settings Menu (Sort & View) */}
                            <div className="relative">
                                <button
                                    onClick={() => setShowViewSettings(!showViewSettings)}
                                    className={`p-2 rounded-lg transition-colors ${showViewSettings ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                                    title="View Settings"
                                >
                                    <Settings size={20} />
                                </button>

                                {showViewSettings && (
                                    <div className="absolute right-0 top-full mt-2 w-48 bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-1 px-1 py-1">
                                        <div className="px-3 py-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Sort By</div>
                                        <button
                                            onClick={() => { setSortBy('dateAdded'); setShowViewSettings(false); }}
                                            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded hover:bg-zinc-800 ${sortBy === 'dateAdded' ? 'text-primary' : 'text-zinc-300'}`}
                                        >
                                            Recently Added
                                            {sortBy === 'dateAdded' && <Check size={14} />}
                                        </button>
                                        <button
                                            onClick={() => { setSortBy('title'); setShowViewSettings(false); }}
                                            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded hover:bg-zinc-800 ${sortBy === 'title' ? 'text-primary' : 'text-zinc-300'}`}
                                        >
                                            Alphabetical
                                            {sortBy === 'title' && <Check size={14} />}
                                        </button>

                                        <div className="my-1 border-t border-zinc-800" />

                                        <div className="px-3 py-2 text-[10px] font-bold text-zinc-500 uppercase tracking-wider">View Mode</div>
                                        <button
                                            onClick={() => { setViewMode('grid'); setShowViewSettings(false); }}
                                            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded hover:bg-zinc-800 ${viewMode === 'grid' ? 'text-primary' : 'text-zinc-300'}`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <Grid size={16} />
                                                <span>Grid</span>
                                            </div>
                                            {viewMode === 'grid' && <Check size={14} />}
                                        </button>
                                        <button
                                            onClick={() => { setViewMode('list'); setShowViewSettings(false); }}
                                            className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded hover:bg-zinc-800 ${viewMode === 'list' ? 'text-primary' : 'text-zinc-300'}`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <List size={16} />
                                                <span>List</span>
                                            </div>
                                            {viewMode === 'list' && <Check size={14} />}
                                        </button>
                                    </div>
                                )}
                            </div>
                        </>
                    )}

                    <div className="h-6 w-px bg-zinc-800 mx-1" />

                    {/* Search */}
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" size={16} />
                        <input
                            type="text"
                            placeholder="Search..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="pl-9 pr-4 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-white focus:outline-none focus:border-primary w-32 focus:w-48 transition-all"
                        />
                    </div>


                    <button
                        onClick={handleAddMusic}
                        disabled={isLoading}
                        className="flex items-center gap-2 px-3 py-1.5 bg-primary hover:bg-blue-600 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                        {isLoading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Plus size={18} />}
                        <span className="hidden sm:inline">Add Music</span>
                    </button>
                </div>

                {/* Main Content Area (Track List) */}
                <div className="flex-1 overflow-hidden pl-4 pt-4 pb-4 relative" ref={containerRef}>
                    <SelectionOverlay
                        containerRef={containerRef}
                        onSelectionChange={handleDragSelectionChange}
                        onSelectionEnd={handleDragSelectionEnd}
                        enabled={!isLoading}
                    />

                    {isLoading ? (
                        <div className="flex items-center justify-center h-full">
                            <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                        </div>
                    ) : displayedTracks.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-zinc-500">
                            <Music size={48} className="mb-4 opacity-50" />
                            <p className="text-lg mb-2">
                                {searchQuery ? 'No tracks found' : 'No music yet'}
                            </p>
                            {!searchQuery && (
                                <p className="text-sm">Click "Add Music" to get started</p>
                            )}
                        </div>
                    ) : viewMode === 'grid' ? (
                        <div
                            className="overflow-y-auto h-full pr-2 content-start pb-20"
                            style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fill, 120px)',
                                justifyContent: displayedTracks.length < gridCols ? 'start' : 'space-evenly',
                                gap: '16px',
                                alignContent: 'start'
                            }}
                        >
                            {displayedTracks.map(track => (
                                <div key={track.id} className="selectable-item" data-id={track.id}>
                                    <TrackGridItem
                                        track={track}
                                        isPlaying={currentTrack?.id === track.id && isPlaying}
                                        isSelected={selectedTracks.has(track.id) || dragSelectedTracks.has(track.id)}
                                        onPlay={() => handlePlayTrack(track)}
                                        onSelect={(e) => handleToggleSelect(track.id, e)}
                                        onMenuClick={(e) => handleMenuClick(e, track)}
                                    />
                                </div>
                            ))}
                        </div>
                    ) : (
                        <Virtuoso
                            data={displayedTracks}
                            itemContent={(index, track) => (
                                <div className="selectable-item" data-id={track.id}>
                                    <TrackListItem
                                        track={track}
                                        isPlaying={currentTrack?.id === track.id && isPlaying}
                                        isCurrentTrack={currentTrack?.id === track.id}
                                        isSelected={selectedTracks.has(track.id) || dragSelectedTracks.has(track.id)}
                                        onPlay={() => handlePlayTrack(track)}
                                        onSelect={(e) => handleToggleSelect(track.id, e)}
                                        onMenuClick={(e) => handleMenuClick(e, track)}
                                    />
                                </div>
                            )}
                            className="h-full"
                        />
                    )}
                </div>
            </div>

            {/* Context Menu */}
            {/* Context Menu */}
            {contextMenu && (
                <div
                    className="fixed bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl z-50 py-1 w-[220px]"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    onClick={e => e.stopPropagation()}
                >
                    {!contextMenu.isBulk && contextMenu.track && (
                        <>
                            <div className="px-3 py-2 border-b border-zinc-800 mb-1">
                                <p className="font-medium text-sm truncate text-white" title={contextMenu.track.title}>{contextMenu.track.title}</p>
                            </div>

                            <button
                                onClick={() => {
                                    setEditingItem({ type: 'track_title', id: contextMenu.track.id, value: contextMenu.track.title });
                                    setContextMenu(null);
                                }}
                                className="w-full px-4 py-2 text-left hover:bg-zinc-800 text-sm flex items-center gap-2"
                            >
                                <Pencil size={14} className="text-zinc-400" />
                                Rename
                            </button>

                            {contextMenu.track.isHidden && (
                                <button
                                    onClick={() => {
                                        updateMusic(contextMenu.track.id, { isHidden: false });
                                        setTracks(getMusicLibrary());
                                        setContextMenu(null);
                                    }}
                                    className="w-full px-4 py-2 text-left hover:bg-zinc-800 text-sm flex items-center gap-2"
                                >
                                    <ListPlus size={14} className="text-zinc-400" />
                                    Add to Tracks
                                </button>
                            )}


                            <button
                                onClick={() => {
                                    setEditingItem({ type: 'track_description', id: contextMenu.track.id, value: contextMenu.track.description });
                                    setContextMenu(null);
                                }}
                                className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 flex items-center gap-2"
                            >
                                <Pencil size={14} />
                                Edit Description
                            </button>

                            <div className="border-t border-zinc-700 my-1" />
                        </>
                    )}

                    {contextMenu.isBulk && (
                        <div className="px-3 py-2 border-b border-zinc-800 mb-1">
                            <p className="font-medium text-sm truncate text-white">{selectedTracks.size} items selected</p>
                        </div>
                    )}

                    {contextMenu.isBulk && Array.from(selectedTracks).some(id => tracks.find(t => t.id === id)?.isHidden) && (
                        <button
                            onClick={() => {
                                Array.from(selectedTracks).forEach(id => {
                                    updateMusic(id, { isHidden: false });
                                });
                                setTracks(getMusicLibrary());
                                setContextMenu(null);
                            }}
                            className="w-full px-4 py-2 text-left hover:bg-zinc-800 text-sm flex items-center gap-2"
                        >
                            <ListPlus size={14} className="text-zinc-400" />
                            Add to Tracks
                        </button>
                    )}

                    {/* Add to Playlist - Submenu Logic needed or just direct button? 
                        The existing 'Add to playlist' is outside. Let's add a simple 'Delete' here for bulk. 
                        Ideally we replicate the top bar actions if meaningful.
                    */}

                    <button
                        onClick={contextMenu.isBulk ? handleBulkDelete : () => handleDeleteTrack(contextMenu.track.id)}
                        className="w-full px-4 py-2 text-left hover:bg-zinc-800 flex items-center gap-2 text-red-400"
                    >
                        <Trash2 size={14} />
                        Delete
                    </button>

                    {contextMenu.isBulk && (
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                setShowPlaylistMenu('bulk'); // Reuse existing logic which might need tweak relative to menu
                                setContextMenu(null); // Close context menu to show playlist menu? 
                                // Actually the playlist menu in top bar is absolute. 
                                // For now, let's keep bulk actions simple or suggest using top bar.
                                // But user asked for "context menu". 
                            }}
                            className="w-full px-4 py-2 text-left hover:bg-zinc-800 flex items-center gap-2 text-zinc-300"
                        >
                            <FolderPlus size={14} />
                            Add to Playlist
                        </button>
                    )}
                </div>
            )
            }
        </div >
    );
});

MusicLibrary.displayName = 'MusicLibrary';

// Helper to get displayable album art URL
const getAlbumArtSrc = (track) => {
    if (track.thumbnailPath) {
        // Convert file path to file:// URL for Electron
        return `file://${track.thumbnailPath.replace(/\\/g, '/')}`;
    }
    // Fallback to base64 (legacy) or default
    return track.albumArt || DEFAULT_ALBUM_ART;
};

export default MusicLibrary;

// Grid item component
const TrackGridItem = memo(({ track, isPlaying, isSelected, onPlay, onSelect, onMenuClick }) => {
    const description = track.description || "No description";
    const isLongDesc = description.length > 20;

    return (
        <div
            onClick={onPlay}
            onContextMenu={(e) => e.preventDefault()}
            className={`group bg-surface border rounded-xl overflow-hidden cursor-pointer transition-all hover:border-primary shrink-0 w-[120px] ${isSelected ? 'border-primary ring-2 ring-primary/30' : 'border-zinc-800'
                }`}
        >
            <div className="aspect-square relative overflow-hidden bg-zinc-800 h-[120px]">
                <img
                    src={getAlbumArtSrc(track)}
                    alt={track.title}
                    className="w-full h-full object-cover"
                    loading="lazy"
                    onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
                />
                <div className={`absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity pointer-events-none ${isPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}>
                    <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center shadow-lg pointer-events-auto">
                        {isPlaying ? <Pause size={20} className="text-white" /> : <Play size={20} className="text-white ml-0.5" />}
                    </div>
                </div>

                {/* Selection checkbox */}
                <button
                    onClick={(e) => { e.stopPropagation(); onSelect(e); }}
                    className={`absolute top-2 left-2 w-6 h-6 rounded border-2 flex items-center justify-center transition-all bg-black/30 hover:bg-black/50 ${isSelected
                        ? 'bg-primary border-primary opacity-100'
                        : 'border-white/50 opacity-0 group-hover:opacity-100'
                        }`}
                >
                    {isSelected && <Check size={14} />}
                </button>

                {/* 3-Dots Menu Button */}
                <button
                    onClick={(e) => onMenuClick(e, track)}
                    className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/50 hover:bg-black/80 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity"
                >
                    <MoreHorizontal size={16} />
                </button>
            </div>

            <div className="px-2.5 pt-1 pb-2">
                <h3 className="font-medium truncate text-xs leading-tight mb-0.5 text-center" title={track.title}>{track.title}</h3>
                <div className="w-full h-px bg-zinc-800 my-0.5" />
                <div className="h-[20px] flex items-center justify-center">
                    <p className={`text-[10px] text-zinc-400 leading-none text-center ${isLongDesc ? 'line-clamp-2' : 'truncate'
                        }`}>
                        {description}
                    </p>
                </div>
            </div>
        </div>
    );
});

TrackGridItem.displayName = 'TrackGridItem';

// List item component
const TrackListItem = memo(({ track, isPlaying, isCurrentTrack, isSelected, onPlay, onSelect, onMenuClick }) => (
    <div
        onClick={onPlay}
        className={`group flex items-center gap-4 p-3 rounded-lg cursor-pointer transition-all mb-1 ${isCurrentTrack ? 'bg-primary/20' : 'hover:bg-zinc-800/50'
            } ${isSelected ? 'ring-2 ring-primary/30' : ''}`}
    >
        {/* Selection checkbox */}
        <button
            onClick={onSelect}
            className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-all ${isSelected
                ? 'bg-primary border-primary'
                : 'border-zinc-600 opacity-0 group-hover:opacity-100'
                }`}
        >
            {isSelected && <Check size={12} />}
        </button>

        {/* Album art */}
        <div className="w-12 h-12 rounded overflow-hidden flex-shrink-0 relative bg-zinc-800">
            <img
                src={getAlbumArtSrc(track)}
                alt={track.title}
                className="w-full h-full object-cover"
                loading="lazy"
                onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
            />
            {isPlaying && (
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                    <div className="w-3 h-3 bg-primary rounded-full animate-pulse" />
                </div>
            )}
        </div>

        {/* Track info */}
        <div className="flex-1 min-w-0">
            <h3 className={`font-medium truncate ${isCurrentTrack ? 'text-primary' : ''}`}>
                {track.title}
            </h3>
            <p className="text-sm text-zinc-400 truncate">{track.description || ''}</p>
        </div>

        {/* Duration */}
        <div className="text-sm text-zinc-500 flex-shrink-0">
            {formatDuration(track.duration)}
        </div>

        {/* Play indicator */}
        <div className={`w-8 flex-shrink-0 flex justify-center ${isPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
            {isPlaying ? (
                <Pause size={18} className="text-primary" />
            ) : (
                <Play size={18} className="text-zinc-400" />
            )}
        </div>

        {/* 3-Dots Menu Button */}
        <button
            onClick={(e) => onMenuClick(e, track)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-700 opacity-0 group-hover:opacity-100 transition-opacity"
        >
            <MoreHorizontal size={16} />
        </button>
    </div>
));

TrackListItem.displayName = 'TrackListItem';

// External Edit Modal Component (prevents state reset on parent re-render)
const EditModal = memo(({ editingItem, onSave, onClose }) => {
    const [text, setText] = useState(editingItem?.value || '');
    const inputRef = useRef(null);

    useEffect(() => {
        if (inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, []);

    const handleSave = () => {
        if (!editingItem) return;
        onSave(editingItem.type, editingItem.id, text);
    };

    const title = editingItem.type === 'track_description' ? 'Edit Description'
        : editingItem.type === 'track_title' ? 'Rename Track'
            : 'Rename Playlist';

    const maxLength = editingItem.type === 'track_description' ? 30 : 100;

    return (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center" onClick={onClose}>
            <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 w-[400px] shadow-2xl" onClick={e => e.stopPropagation()}>
                <h3 className="text-lg font-semibold mb-4">{title}</h3>
                <input
                    ref={inputRef}
                    type="text"
                    value={text}
                    onChange={(e) => setText(e.target.value.slice(0, maxLength))}
                    maxLength={maxLength}
                    placeholder={`Enter ${title.toLowerCase()}...`}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-primary mb-2"
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSave();
                        if (e.key === 'Escape') onClose();
                    }}
                />
                <div className="flex justify-end gap-2 mt-4">
                    <span className="text-xs text-zinc-500 flex-1 py-2">{text.length}/{maxLength}</span>
                    <button
                        onClick={onClose}
                        className="px-4 py-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSave}
                        className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-blue-600 transition-colors"
                    >
                        Save
                    </button>
                </div>
            </div>
        </div>
    );
});

EditModal.displayName = 'EditModal';
