import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { LayoutTemplate, Loader2, Download, FolderOpen, Trash2, Film, FileText, Image, File, X, Users } from 'lucide-react';
import { getTheme } from '../utils/store';
import PublishButton from './PublishButton';
import { getResolvedUserId } from '../utils/resourceLibrarySession';
import { getOrbitStreamUrl } from '../utils/driveUtils';
import { startTracking, stopTracking, recordView, recordFastScroll, recordDownload, recordLike, recordDislike, recordFollow, recordUnfollow, revertLike, revertDislike, peekDelta } from '../utils/interestDelta';
import { startSyncScheduler, stopSyncScheduler, flushSync } from '../utils/interestSyncScheduler';
import { reScoreWithQuery } from '../utils/feedScorer';
import { resourceSearchCache } from '../utils/resourceSearchCache';
import { Search } from 'lucide-react';
import ProfileDebugPanel from './ProfileDebugPanel';
import ResourceViewer from './ResourceViewer';
import SearchResultsGrid from './SearchResultsGrid';
import PublisherFinder from './PublisherFinder';
import {
    RESOURCE_LIBRARY_PAGE_SIZE,
    RESOURCE_CARD_MAX_WIDTH,
    RESOURCE_CARD_MIN_WIDTH,
    RESOURCE_GRID_MIN_GAP,
    RESOURCE_GRID_MAX_GAP,
    THUMBNAIL_MAX_WIDTH,
    THUMBNAIL_MAX_HEIGHT
} from '../utils/values.js';

const { ipcRenderer } = window.require('electron');

// ─────────────────────────────────────────────────────────────────────────────
// Loading States
// ─────────────────────────────────────────────────────────────────────────────
const STATES = {
    IDLE:               'idle',
    FETCHING_FEED:      'fetching_feed',
    FETCHING_THUMBNAILS:'fetching_thumbnails',
    READY:              'ready',
    ERROR:              'error',
};

// ─────────────────────────────────────────────────────────────────────────────
// Grid Layout Hook
// ─────────────────────────────────────────────────────────────────────────────
function useGridLayout(containerRef) {
    const [layout, setLayout] = useState({ cols: 4, thumbW: THUMBNAIL_MAX_WIDTH, thumbH: THUMBNAIL_MAX_HEIGHT, gap: (RESOURCE_GRID_MIN_GAP + RESOURCE_GRID_MAX_GAP) / 2 });

    useEffect(() => {
        if (!containerRef.current) return;

        const THUMB_MAX = RESOURCE_CARD_MAX_WIDTH, THUMB_MIN = RESOURCE_CARD_MIN_WIDTH;
        const GAP_MIN = RESOURCE_GRID_MIN_GAP, GAP_MAX = RESOURCE_GRID_MAX_GAP;
        const ASPECT = THUMBNAIL_MAX_HEIGHT / THUMBNAIL_MAX_WIDTH;

        function compute(totalWidth) {
            if (!totalWidth) return { cols: 4, thumbW: THUMBNAIL_MAX_WIDTH, thumbH: THUMBNAIL_MAX_HEIGHT, gap: (RESOURCE_GRID_MIN_GAP + RESOURCE_GRID_MAX_GAP) / 2 };

            let cols = 1;
            for (let c = 8; c >= 1; c--) {
                const minW = c * THUMB_MIN + (c + 1) * GAP_MIN;
                const fullW = c * THUMB_MAX + (c + 1) * GAP_MAX;
                const snapThreshold = c === 1 ? minW : minW + 0.35 * (fullW - minW);
                if (totalWidth >= snapThreshold) { cols = c; break; }
            }

            const fullW = cols * THUMB_MAX + (cols + 1) * GAP_MAX;
            const minW  = cols * THUMB_MIN + (cols + 1) * GAP_MIN;
            const t     = fullW === minW ? 1 : Math.max(0, (totalWidth - minW) / (fullW - minW));
            const thumbW = THUMB_MIN + t * (THUMB_MAX - THUMB_MIN);
            const gap    = GAP_MIN   + t * (GAP_MAX   - GAP_MIN);

            return { cols, thumbW, thumbH: thumbW * ASPECT, gap };
        }

        const ro = new ResizeObserver(entries => {
            setLayout(compute(entries[0].contentRect.width));
        });
        ro.observe(containerRef.current);
        setLayout(compute(containerRef.current.offsetWidth));
        return () => ro.disconnect();
    }, []);

    return layout;
}

// ─────────────────────────────────────────────────────────────────────────────
// Date Formatter: Relative time (e.g., "3 hours ago")
// ─────────────────────────────────────────────────────────────────────────────
function formatPublishDate(dateStr) {
    if (!dateStr) return null;
    try {
        const publishDate = new Date(dateStr);
        if (isNaN(publishDate)) return null;

        const now = new Date();
        const diffMs = now - publishDate;
        
        if (diffMs < 60000) return 'Just now';

        const diffMinutes = Math.floor(diffMs / 60000);
        if (diffMinutes < 60) return `${diffMinutes} min${diffMinutes === 1 ? '' : 's'} ago`;

        const diffHours = Math.floor(diffMinutes / 60);
        if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;

        const diffDays = Math.floor(diffHours / 24);
        if (diffDays < 7) return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;

        const diffWeeks = Math.floor(diffDays / 7);
        if (diffWeeks < 4) return `${diffWeeks} week${diffWeeks === 1 ? '' : 's'} ago`;

        const diffMonths = Math.floor(diffDays / 30.44);
        if (diffMonths < 12) return `${diffMonths || 1} month${(diffMonths || 1) === 1 ? '' : 's'} ago`;

        const diffYears = Math.floor(diffDays / 365.25);
        return `${diffYears || 1} year${(diffYears || 1) === 1 ? '' : 's'} ago`;
    } catch {
        return null;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Publisher Avatar
// ─────────────────────────────────────────────────────────────────────────────
function PublisherAvatar({ dataUrl, name, size = 32 }) {
    if (dataUrl) {
        return (
            <img
                src={dataUrl}
                alt={name || 'Publisher'}
                style={{ width: size, height: size }}
                className="rounded-full object-cover flex-shrink-0 ring-1 ring-white/10"
            />
        );
    }
    // Fallback: initials circle
    const initial = (name || '?')[0].toUpperCase();
    const hue = name
        ? [...name].reduce((acc, c) => acc + c.charCodeAt(0), 0) % 360
        : 200;
    return (
        <div
            style={{
                width: size, height: size,
                background: `hsl(${hue} 55% 45%)`,
                fontSize: size * 0.42,
                lineHeight: `${size}px`,
            }}
            className="rounded-full flex-shrink-0 flex items-center justify-center font-semibold text-white select-none"
        >
            {initial}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// ResourceCard — YouTube-style layout
// ─────────────────────────────────────────────────────────────────────────────
function ResourceCard({ resource, thumbW, thumbH, thumbnailDataUrl, isThumbnailReady, publisherInfo, viewObserverRef, onOpen }) {
    const cardRef = useRef(null);

    useEffect(() => {
        const el = cardRef.current;
        if (!el || !viewObserverRef?.current) return;
        viewObserverRef.current.observe(el);
        return () => viewObserverRef.current?.unobserve(el);
    }, [viewObserverRef]);

    const publisherName = publisherInfo?.name || null;
    const publisherDataUrl = publisherInfo?.dataUrl || null;
    const dateStr = formatPublishDate(resource.created_at);

    return (
        <div
            ref={cardRef}
            data-resource-id={resource.id}
            className="flex flex-col gap-0"
            style={{ width: thumbW }}
        >
            {/* ── Thumbnail ── */}
            <div
                style={{ width: thumbW, height: thumbH }}
                className="bg-zinc-900 rounded-xl overflow-hidden cursor-pointer relative group mb-[10px]"
            >
                {isThumbnailReady && thumbnailDataUrl ? (
                    <img
                        src={thumbnailDataUrl}
                        alt={resource.title}
                        className="w-full h-full object-cover"
                    />
                ) : (
                    <div className="w-full h-full bg-zinc-900 relative overflow-hidden">
                        <div
                            className="absolute inset-0"
                            style={{
                                background: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.04) 50%, transparent 100%)',
                                animation: 'shimmer 1.6s infinite',
                            }}
                        />
                    </div>
                )}

                {isThumbnailReady && (
                    <div
                        onClick={() => {
                            if (onOpen) onOpen(resource);
                            recordDownload(resource);
                        }}
                        className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                    >
                        <span className="text-white text-sm font-medium tracking-wide">View Resource</span>
                    </div>
                )}
            </div>

            {/* ── Info row (avatar + text) ── */}
            <div className="flex gap-[10px] items-start">
                {/* Publisher avatar */}
                <div className="pt-[2px]">
                    <PublisherAvatar dataUrl={publisherDataUrl} name={publisherName} size={36} />
                </div>

                {/* Text block */}
                <div className="flex flex-col gap-0 min-w-0 flex-1">
                    {/* Line 1+2: Title — max 2 lines */}
                    <p
                        className="text-[13px] font-semibold text-zinc-100 leading-[1.35] mb-[3px]"
                        style={{
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                        }}
                    >
                        {resource.title || 'Untitled'}
                    </p>

                    {/* Line 3: Publisher name */}
                    <p className="text-[12px] text-zinc-400 truncate leading-snug">
                        {publisherName || (
                            <span className="inline-block w-20 h-2 bg-zinc-700/60 rounded animate-pulse" />
                        )}
                    </p>

                    {/* Line 4: date · views · rating */}
                    <p className="text-[11px] text-zinc-600 leading-snug mt-[1px] flex items-center gap-[5px]">
                        {dateStr && <span>{dateStr}</span>}
                        {dateStr && <span className="opacity-40">·</span>}
                        <span className="text-zinc-700">— views</span>
                        <span className="opacity-40">·</span>
                        <span className="text-zinc-700">— rating</span>
                    </p>
                </div>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Downloads Panel
// ─────────────────────────────────────────────────────────────────────────────
function MimeIcon({ mimeType, size = 18 }) {
    if (!mimeType) return <File size={size} className="text-zinc-500" />;
    if (mimeType === 'application/pdf') return <FileText size={size} className="text-red-400" />;
    if (mimeType.startsWith('video/'))  return <Film     size={size} className="text-blue-400" />;
    if (mimeType.startsWith('image/'))  return <Image    size={size} className="text-emerald-400" />;
    return <File size={size} className="text-zinc-500" />;
}

function formatBytes(b) {
    if (!b) return '';
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

function DownloadsPanel({ records, onOpen, onRemove }) {
    if (records.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-3xl mx-6">
                <div className="p-4 bg-zinc-900/50 rounded-full mb-4">
                    <Download size={48} className="text-zinc-600" />
                </div>
                <h3 className="text-lg font-semibold text-zinc-300 mb-1">No Downloads Yet</h3>
                <p className="text-sm text-center text-zinc-500 max-w-xs">
                    When you download a resource, it will appear here for quick offline access.
                </p>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-2 px-6">
            {records.map(rec => (
                <div
                    key={rec.id}
                    className="flex items-center gap-3 px-4 py-3 rounded-xl bg-zinc-900/60 border border-zinc-800/50 hover:bg-zinc-800/60 transition-all group"
                >
                    <MimeIcon mimeType={rec.mime_type} size={20} />

                    <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-zinc-100 truncate">{rec.title || 'Untitled'}</p>
                        <p className="text-[11px] text-zinc-500 truncate">
                            {formatBytes(rec.file_size)}{rec.file_size ? ' · ' : ''}{rec.file_path?.split(/[\\/]/).pop()}
                        </p>
                    </div>

                    <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                        <button
                            onClick={() => onOpen(rec)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
                                       bg-indigo-500/20 text-indigo-300 border border-indigo-500/30
                                       hover:bg-indigo-500/30 transition-all"
                        >
                            <FolderOpen size={13} />
                            Open
                        </button>
                        <button
                            onClick={() => onRemove(rec.id)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
                                       bg-red-500/20 text-red-400 border border-red-500/30
                                       hover:bg-red-500/30 transition-all"
                        >
                            <Trash2 size={13} />
                            Remove
                        </button>
                    </div>
                </div>
            ))}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────────────────
export default function ResourceLibrary() {
    const theme = getTheme();
    const scrollContainerRef = useRef(null);
    const { cols, thumbW, thumbH, gap } = useGridLayout(scrollContainerRef);

    const [loadState, setLoadState] = useState(STATES.IDLE);
    const [errorMsg, setErrorMsg]   = useState(null);

    // ── Network monitor gate ───────────────────────────────────────────────────
    // 'checking' → waiting for first net:online/offline
    // 'online'   → normal operation
    // 'offline'  → initial gate: no internet
    // 'lost'     → dropped mid-session
    const NET_SESSION = 'resource-library';
    const [netState, setNetState] = useState('checking');

    const [resources, setResources]               = useState([]);
    const [displayResources, setDisplayResources] = useState([]);
    const [thumbnails, setThumbnails]             = useState({});
    const [thumbnailsReady, setThumbnailsReady]   = useState(false);
    const [publisherPhotos, setPublisherPhotos]   = useState({});

    const [searchQuery, setSearchQuery]       = useState('');
    const [searchResultIds, setSearchResultIds] = useState(null); // null = no active FTS search
    const [isSearching, setIsSearching]         = useState(false);
    const searchTimeoutRef                      = useRef(null);

    // ── Viewer + Downloads state ───────────────────────────────────────────────
    const [activeResource, setActiveResource]   = useState(null);   // resource being viewed
    const [downloadRecords, setDownloadRecords] = useState([]);     // rows from downloads table
    const [activeTab, setActiveTab]             = useState('feed'); // 'feed' | 'downloads'
    const [showPublisherFinder, setShowPublisherFinder] = useState(false);

    const [optimisticStats, setOptimisticStats]     = useState({});
    const [optimisticFollows, setOptimisticFollows] = useState({});
    const [userReactions, setUserReactions]         = useState({});
    const userReactionsRef = useRef({});

    useEffect(() => {
        try {
            const stats = JSON.parse(localStorage.getItem('orbit_optimistic_stats')) || {};
            const follows = JSON.parse(localStorage.getItem('orbit_optimistic_follows')) || {};
            const reactions = JSON.parse(localStorage.getItem('orbit_user_reactions')) || {};
            setOptimisticStats(stats);
            setOptimisticFollows(follows);
            setUserReactions(reactions);
            userReactionsRef.current = reactions;
        } catch(e) {}
    }, []);

    const resolvedUidRef    = useRef(null);
    const viewObserverRef   = useRef(null);
    const viewedThisSession = useRef(new Set());
    
    // Pagination refs
    const nextCursorRef = useRef(null);
    const isLoadingNextPageRef = useRef(false);


    // Load downloads on mount and when tab changes to downloads
    const refreshDownloads = useCallback(async () => {
        try {
            const res = await ipcRenderer.invoke('get-downloads');
            if (res.success) setDownloadRecords(res.downloads || []);
        } catch (err) {
            console.warn('[ResourceLibrary] Failed to load downloads:', err.message);
        }
    }, []);

    useEffect(() => { refreshDownloads(); }, [refreshDownloads]);
    useEffect(() => { if (activeTab === 'downloads') refreshDownloads(); }, [activeTab, refreshDownloads]);

    // ── Behavioral tracking ────────────────────────────────────────────────────
    useEffect(() => {
        startTracking();
        startSyncScheduler();
        return () => { flushSync(); stopTracking(); stopSyncScheduler(); };
    }, []);

    // ── Network monitor: start on mount, stop on unmount ──────────────────────
    useEffect(() => {
        if (!window.networkMonitor) return;

        const cleanups = [
            window.networkMonitor.on('net:online',  ({ sessionId }) => {
                if (sessionId !== NET_SESSION) return;
                setNetState('online');
            }),
            window.networkMonitor.on('net:offline', ({ sessionId }) => {
                if (sessionId !== NET_SESSION) return;
                setNetState('offline');
            }),
            window.networkMonitor.on('net:lost',    ({ sessionId }) => {
                if (sessionId !== NET_SESSION) return;
                setNetState('lost');
            }),
        ];

        window.networkMonitor.start(NET_SESSION);

        return () => {
            window.networkMonitor.stop(NET_SESSION);
            cleanups.forEach(fn => fn());
        };
    }, []);

    // ── View tracking observer ─────────────────────────────────────────────────
    useEffect(() => {
        getResolvedUserId().then(id => { resolvedUidRef.current = id; }).catch(console.error);

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                const resourceId = entry.target.dataset.resourceId;
                const userId = resolvedUidRef.current;
                if (!resourceId || !userId || viewedThisSession.current.has(resourceId)) return;

                if (entry.isIntersecting) {
                    entry.target.dataset.enterTime = Date.now();
                } else {
                    const enterTime = entry.target.dataset.enterTime;
                    if (enterTime) {
                        const duration = Date.now() - parseInt(enterTime, 10);
                        const resource = resources.find(r => r.id === resourceId);
                        
                        viewedThisSession.current.add(resourceId);
                        observer.unobserve(entry.target);

                        if (duration < 800) {
                            if (resource) recordFastScroll(resource);
                        } else {
                            if (resource) recordView(resource);
                            window.electron.invoke('log-resource-event', { userId, resourceId, eventType: 'view' }).catch(console.error);
                        }
                    }
                }
            });
        }, { threshold: 0.5 });

        viewObserverRef.current = observer;
        return () => observer.disconnect();
    }, [resources]);

    // ── Core load ──────────────────────────────────────────────────────────────
    const loadFeed = useCallback(async (page = 1) => {
        try {
            if (page === 1) {
                setLoadState(STATES.FETCHING_FEED);
                setErrorMsg(null);
                nextCursorRef.current = null;
                // Pre-fetch delta before ranking first page
                await window.electron.invoke('feed:fetch-delta');
            } else {
                isLoadingNextPageRef.current = true;
            }

            const uid = await getResolvedUserId();
            if (!uid) throw new Error('Not authenticated');

            // Pass local interests for personalization
            const localDelta = peekDelta();
            
            const localResult = await window.electron.invoke('feed:get-ranked-page', {
                limit:  RESOURCE_LIBRARY_PAGE_SIZE,
                offset: (page - 1) * RESOURCE_LIBRARY_PAGE_SIZE,
                tagWeights: localDelta.tag_weights || {},
                pubAffinity: localDelta.pub_affinity || {},
                categoryWeights: localDelta.category_weights || {}
            });
            
            if (!localResult.success) throw new Error(localResult.error || 'Local DB read failed');

            const loadedResources = localResult.items || [];
            
            // Wipe stale optimistics based on Turso's updated_at
            setOptimisticStats(prev => {
                let next = { ...prev };
                let changed = false;
                loadedResources.forEach(r => {
                    const rTime = new Date(r.updated_at || r.created_at).getTime();
                    if (next[r.id] && rTime > next[r.id].timestamp) {
                        delete next[r.id];
                        changed = true;
                    }
                });
                if (changed) {
                    localStorage.setItem('orbit_optimistic_stats', JSON.stringify(next));
                    return next;
                }
                return prev;
            });

            setResources(prev => page === 1 ? loadedResources : [...prev, ...loadedResources]);
            setDisplayResources(prev => page === 1 ? loadedResources : [...prev, ...loadedResources]);
            
            if (page === 1) {
                setLoadState(STATES.FETCHING_THUMBNAILS);
                setThumbnailsReady(false);
                setPublisherPhotos({});
            }

            // Phase 4: Batch thumbnail fetch
            const newUuids = loadedResources.map(r => r.id);
            if (newUuids.length > 0) {
                const thumbResult = await window.electron.invoke('get-resource-thumbnails', { uuids: newUuids });
                if (thumbResult.success && thumbResult.thumbnails) {
                    setThumbnails(prev => ({...prev, ...thumbResult.thumbnails}));
                }
            }
            
            if (page === 1) {
                setThumbnailsReady(true);
                setLoadState(STATES.READY);
            }
            
            // Check if there are more resources available locally
            if (localResult.total && ((page - 1) * RESOURCE_LIBRARY_PAGE_SIZE + loadedResources.length) < localResult.total) {
                nextCursorRef.current = 'has_more';
            } else {
                nextCursorRef.current = null;
            }
            isLoadingNextPageRef.current = false;

            // Phase 5: Publisher photos (non-blocking)
            const uniquePublisherIds = [...new Set(
                loadedResources.map(r => r.publisher_id).filter(Boolean)
            )];
            if (uniquePublisherIds.length > 0) {
                window.electron.invoke('get-publisher-photos', { publisherIds: uniquePublisherIds })
                    .then(res => {
                        if (res?.success && res.photos) {
                            setPublisherPhotos(prev => ({...prev, ...res.photos}));
                        }
                    })
                    .catch(err => console.warn('[ResourceLibrary] Publisher photos failed:', err.message));
            }

        } catch (err) {
            console.error('[ResourceLibrary] Load error:', err);
            if (page === 1) {
                setErrorMsg(err.message);
                setLoadState(STATES.ERROR);
            }
            isLoadingNextPageRef.current = false;
        }
    }, []);

    // Only kick off the feed once internet is confirmed available
    useEffect(() => { if (netState === 'online') loadFeed(1); }, [netState, loadFeed]);

    // ── Infinite Scroll ────────────────────────────────────────────────────────
    const handleScroll = useCallback((e) => {
        const { scrollTop, clientHeight, scrollHeight } = e.target;
        
        // Pagination trigger
        if (scrollHeight - scrollTop - clientHeight < scrollHeight * 0.3) {
            if (!isLoadingNextPageRef.current && nextCursorRef.current === 'has_more' && activeTab === 'feed') {
                const nextPage = Math.floor(resources.length / RESOURCE_LIBRARY_PAGE_SIZE) + 1;
                loadFeed(nextPage);
            }
        }
        
        // 80% Prefetch trigger
        if (scrollHeight - scrollTop - clientHeight < scrollHeight * 0.2) {
            if (activeTab === 'feed') {
                window.electron.invoke('feed:maybe-prefetch').catch(() => {});
            }
        }
    }, [loadFeed, activeTab, resources.length]);

    // ── Search — FTS via Supabase (resources:search IPC) ──────────────────────
    const handleSearchChange = (e) => {
        const query = e.target.value;
        setSearchQuery(query);
        if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

        // Empty query — restore the feed immediately
        if (!query.trim()) {
            setSearchResultIds(null);
            setIsSearching(false);
            return;
        }

        // ── Tier 1: Instant cache hit — zero latency, no spinner, no debounce ──
        const cached = resourceSearchCache.get(query);
        if (cached !== null) {
            setSearchResultIds(cached);
            setIsSearching(false);
            return;
        }

        // ── Tier 2: In-flight dedup — same query already fetching; share the promise ──
        const inFlight = resourceSearchCache.getInFlight(query);
        if (inFlight) {
            setIsSearching(true);
            inFlight
                .then(ids => setSearchResultIds(ids))
                .catch(() => setSearchResultIds([]))
                .finally(() => setIsSearching(false));
            return;
        }

        // ── Tier 3: Debounced cloud call (400 ms) ─────────────────────────────
        setIsSearching(true);
        searchTimeoutRef.current = setTimeout(() => {
            const fetchPromise = window.electron
                .resourceSearch(query.trim())
                .then(res => {
                    const ids = res?.success ? (res.ids || []) : [];
                    resourceSearchCache.set(query, ids); // populate cache on success
                    return ids;
                })
                .catch(() => {
                    return []; // network / IPC error — don’t cache, will retry next time
                });

            // Register as in-flight so simultaneous identical queries share it
            resourceSearchCache.trackInFlight(query, fetchPromise);

            fetchPromise
                .then(ids => setSearchResultIds(ids))
                .finally(() => setIsSearching(false));
        }, 400);
    };

    // ── Handlers ───────────────────────────────────────────────────────────────
    const handleLike = useCallback((resource) => {
        const currentState = userReactionsRef.current[resource.id];
        let likeInc = 0;
        let dislikeInc = 0;
        let nextReaction = null;

        if (currentState === 'like') {
            // Undo like
            revertLike(resource);
            likeInc = -1;
        } else {
            // Apply like
            recordLike(resource);
            nextReaction = 'like';
            likeInc = 1;
            if (currentState === 'dislike') {
                // Revert dislike first
                revertDislike(resource);
                dislikeInc = -1;
            }
        }

        const nextState = { ...userReactionsRef.current, [resource.id]: nextReaction };
        userReactionsRef.current = nextState;
        setUserReactions(nextState);
        localStorage.setItem('orbit_user_reactions', JSON.stringify(nextState));

        setOptimisticStats(oldStats => {
            const nextStats = { ...oldStats, [resource.id]: { 
                ...oldStats[resource.id], 
                likes: (oldStats[resource.id]?.likes || 0) + likeInc,
                dislikes: (oldStats[resource.id]?.dislikes || 0) + dislikeInc,
                timestamp: Date.now() 
            }};
            localStorage.setItem('orbit_optimistic_stats', JSON.stringify(nextStats));
            return nextStats;
        });
    }, []);

    const handleDislike = useCallback((resource) => {
        const currentState = userReactionsRef.current[resource.id];
        let likeInc = 0;
        let dislikeInc = 0;
        let nextReaction = null;

        if (currentState === 'dislike') {
            // Undo dislike
            revertDislike(resource);
            dislikeInc = -1;
        } else {
            // Apply dislike
            recordDislike(resource);
            nextReaction = 'dislike';
            dislikeInc = 1;
            if (currentState === 'like') {
                // Revert like first
                revertLike(resource);
                likeInc = -1;
            }
        }

        const nextState = { ...userReactionsRef.current, [resource.id]: nextReaction };
        userReactionsRef.current = nextState;
        setUserReactions(nextState);
        localStorage.setItem('orbit_user_reactions', JSON.stringify(nextState));

        setOptimisticStats(oldStats => {
            const nextStats = { ...oldStats, [resource.id]: { 
                ...oldStats[resource.id], 
                likes: (oldStats[resource.id]?.likes || 0) + likeInc,
                dislikes: (oldStats[resource.id]?.dislikes || 0) + dislikeInc,
                timestamp: Date.now() 
            }};
            localStorage.setItem('orbit_optimistic_stats', JSON.stringify(nextStats));
            return nextStats;
        });
    }, []);

    const handleFollow = useCallback(async (publisherId) => {
        recordFollow(publisherId);
        setOptimisticFollows(prev => {
            const next = { ...prev, [publisherId]: { isFollowing: true, timestamp: Date.now() } };
            localStorage.setItem('orbit_optimistic_follows', JSON.stringify(next));
            return next;
        });
    }, []);

    const handleUnfollow = useCallback(async (publisherId) => {
        recordUnfollow(publisherId);
        setOptimisticFollows(prev => {
            const next = { ...prev, [publisherId]: { isFollowing: false, timestamp: Date.now() } };
            localStorage.setItem('orbit_optimistic_follows', JSON.stringify(next));
            return next;
        });
    }, []);

    const isFetchingFeed       = loadState === STATES.FETCHING_FEED;
    const isFetchingThumbnails = loadState === STATES.FETCHING_THUMBNAILS;
    const isLoading            = isFetchingFeed || isFetchingThumbnails;
    const libBg                = theme.libBg || '#1e1e1e';

    return (
        <>
            <style>{`
                @keyframes shimmer {
                    0%   { transform: translateX(-100%); }
                    100% { transform: translateX(100%); }
                }
            `}</style>

            {/* ── Network Gate Overlay ── */}
            {(netState === 'checking' || netState === 'offline' || netState === 'lost') && (
                <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-5"
                    style={{ backgroundColor: 'rgba(10,10,10,0.97)', backdropFilter: 'blur(16px)' }}
                >
                    {netState === 'checking' && (
                        <>
                            <Loader2 size={36} className="animate-spin text-zinc-400" />
                            <p className="text-zinc-300 text-sm font-medium">Checking connection…</p>
                        </>
                    )}
                    {(netState === 'offline' || netState === 'lost') && (
                        <>
                            <div className="flex flex-col items-center gap-2 text-center">
                                <span className="text-4xl">📡</span>
                                <p className="text-white font-semibold text-base">
                                    {netState === 'lost' ? 'Connection lost' : 'No internet connection'}
                                </p>
                                <p className="text-zinc-500 text-xs max-w-xs">
                                    {netState === 'lost'
                                        ? 'Your internet dropped. Enable it to continue browsing the Resource Library.'
                                        : 'The Resource Library requires an internet connection to sync the latest resources.'}
                                </p>
                            </div>
                            <div className="flex flex-col gap-2 w-56">
                                <button
                                    onClick={() => window.networkMonitor?.openSettings()}
                                    className="w-full py-2.5 rounded-xl bg-white text-black text-sm font-semibold hover:bg-zinc-200 transition-all"
                                >
                                    Open Network Settings
                                </button>
                                <button
                                    onClick={() => window.networkMonitor?.retry(NET_SESSION)}
                                    className="w-full py-2.5 rounded-xl bg-zinc-800 border border-zinc-700 text-zinc-300 text-sm font-medium hover:bg-zinc-700 transition-all"
                                >
                                    Retry Connection
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* ── Resource Viewer Overlay ── */}
            {activeResource && (() => {
                const optStat = optimisticStats[activeResource.id] || {};
                const displayStats = {
                    views: (activeResource.views || 0) + (optStat.views || 0),
                    likes: (activeResource.likes || 0) + (optStat.likes || 0),
                    dislikes: (activeResource.dislikes || 0) + (optStat.dislikes || 0),
                };
                const optFol = optimisticFollows[activeResource.publisher_id];
                const isFol = optFol ? optFol.isFollowing : false; // Base state is unknown without fetching from Turso, optimistic local assumes false unless interacted.

                return (
                    <ResourceViewer
                        resource={activeResource}
                        downloadRecord={downloadRecords.find(d => d.id === activeResource.id) || null}
                        onClose={() => { setActiveResource(null); refreshDownloads(); }}
                        onLike={handleLike}
                        onDislike={handleDislike}
                        onFollow={handleFollow}
                        onUnfollow={handleUnfollow}
                        displayStats={displayStats}
                        isFollowing={isFol}
                        userReactions={userReactions}
                        publisherName={publisherPhotos[activeResource.publisher_id]?.name || ''}
                    />
                );
            })()}

            <div className="resource-library-container flex flex-col h-full text-white" style={{ backgroundColor: libBg }}>
                {/* Header */}
                <div className="h-14 px-6 border-b border-zinc-800 flex items-center justify-between">
                    <div className="w-20" />
                    <span className="font-semibold text-lg">Resource Library</span>
                    {/* Tab switcher */}
                    <div className="flex items-center gap-1 bg-zinc-900 rounded-lg p-0.5 border border-zinc-800">
                        <button
                            onClick={() => setActiveTab('feed')}
                            className={`px-3 py-1 rounded-md text-xs font-medium transition-all ${
                                activeTab === 'feed'
                                    ? 'bg-zinc-700 text-white'
                                    : 'text-zinc-500 hover:text-zinc-300'
                            }`}
                        >
                            Feed
                        </button>
                        <button
                            onClick={() => setActiveTab('downloads')}
                            className={`px-3 py-1 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 ${
                                activeTab === 'downloads'
                                    ? 'bg-zinc-700 text-white'
                                    : 'text-zinc-500 hover:text-zinc-300'
                            }`}
                        >
                            <Download size={11} />
                            Downloads
                            {downloadRecords.length > 0 && (
                                <span className="bg-indigo-500/30 text-indigo-300 text-[9px] font-bold px-1.5 py-0.5 rounded-full">
                                    {downloadRecords.length}
                                </span>
                            )}
                        </button>
                        <button
                            onClick={() => setShowPublisherFinder(true)}
                            className={`px-3 py-1 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 text-zinc-500 hover:text-zinc-300`}
                        >
                            <Users size={11} />
                            Publisher Finder
                        </button>
                    </div>
                </div>

                <div ref={scrollContainerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto py-6 px-0 w-full">

                    {/* Publisher Finder Modal */}
                    {showPublisherFinder && (
                        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
                            <div className="relative w-full max-w-sm">
                                <button
                                    onClick={() => setShowPublisherFinder(false)}
                                    className="absolute -top-12 right-0 p-2 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition-all"
                                >
                                    <X size={20} />
                                </button>
                                <PublisherFinder />
                            </div>
                        </div>
                    )}

                    {/* ── Downloads Tab ── */}
                    {activeTab === 'downloads' && (
                        <DownloadsPanel
                            records={downloadRecords}
                            onOpen={async (rec) => {
                                const res = await ipcRenderer.invoke('open-downloaded-file', { filePath: rec.file_path });
                                if (!res.success) console.warn('[Downloads] Open failed:', res.error);
                            }}
                            onRemove={async (id) => {
                                await ipcRenderer.invoke('remove-download', { resourceId: id });
                                refreshDownloads();
                            }}
                        />
                    )}

                    {/* ── Feed Tab ── */}
                    {activeTab === 'feed' && (
                        <>
                    {/* Action Bar */}
                    <div className="px-6">
                        <div className="flex items-center justify-between mb-8 pb-6 border-b border-zinc-800/50">
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" size={18} />
                                <input
                                    type="text"
                                    placeholder="Search library..."
                                    value={searchQuery}
                                    onChange={handleSearchChange}
                                    disabled={isLoading && resources.length === 0}
                                    className="w-80 pl-10 pr-4 py-2 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-zinc-100 focus:outline-none focus:border-zinc-700 transition-colors disabled:opacity-50"
                                />
                            </div>
                            <PublishButton />
                        </div>
                    </div>

                    {/* Loading — feed not yet available */}
                    {isFetchingFeed && (
                        <div className="flex flex-col items-center justify-center py-20 text-zinc-500 gap-3">
                            <Loader2 className="animate-spin text-zinc-500" size={32} />
                            <span className="text-sm">Loading your feed…</span>
                        </div>
                    )}

                    {/* Error */}
                    {loadState === STATES.ERROR && (
                        <div className="px-6">
                            <div className="flex flex-col items-center justify-center py-16 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-3xl gap-3">
                                <p className="text-sm text-zinc-400">Failed to load: {errorMsg}</p>
                                <button
                                    onClick={() => {
                                        loadFeed(1);
                                        if (window.updater?.checkInternetAndUpdate) {
                                            window.updater.checkInternetAndUpdate();
                                        }
                                    }}
                                    className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-sm text-zinc-200 transition-colors"
                                >
                                    Retry
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Empty */}
                    {!isLoading && loadState !== STATES.ERROR && displayResources.length === 0 && (
                        <div className="px-6">
                            <div className="flex flex-col items-center justify-center py-20 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-3xl">
                                <div className="p-4 bg-zinc-900/50 rounded-full mb-4">
                                    <LayoutTemplate size={48} className="text-zinc-600" />
                                </div>
                                <h3 className="text-lg font-semibold text-zinc-300 mb-1">No Resources Found</h3>
                                <p className="text-sm max-w-xs text-center">Your library is empty. Click Publish to add your first resource.</p>
                            </div>
                        </div>
                    )}

                    {/* ── FTS Search Results (active query) ── */}
                    {searchResultIds !== null && (
                        <SearchResultsGrid
                            resourceIds={searchResultIds}
                            isSearching={isSearching}
                        />
                    )}

                    {/* ── Feed Grid (no active query) ── */}
                    {searchResultIds === null && (isFetchingThumbnails || loadState === STATES.READY) && displayResources.length > 0 && (
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: `repeat(${cols}, 1fr)`,
                                gap: `${gap + 12}px ${gap}px`,
                                padding: `0 ${gap}px`,
                                width: '100%',
                            }}
                        >
                            {displayResources.map(res => (
                                <ResourceCard
                                    key={res.id}
                                    resource={res}
                                    thumbW={thumbW}
                                    thumbH={thumbH}
                                    thumbnailDataUrl={thumbnails[res.id] || null}
                                    isThumbnailReady={thumbnailsReady}
                                    publisherInfo={publisherPhotos[res.publisher_id] || null}
                                    viewObserverRef={viewObserverRef}
                                    onOpen={setActiveResource}
                                />
                            ))}
                        </div>
                    )}

                    {/* Thumbnail loading spinner */}
                    {isFetchingThumbnails && displayResources.length > 0 && (
                        <div className="flex justify-center py-6">
                            <div className="flex items-center gap-2 text-zinc-600 text-xs">
                                <Loader2 className="animate-spin" size={14} />
                                <span>Loading thumbnails…</span>
                            </div>
                        </div>
                    )}
                        </>
                    )}
                </div>

                <ProfileDebugPanel />
            </div>
        </>
    );
}
