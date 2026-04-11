import React, { useEffect, useState, useRef, useCallback } from 'react';
import { LayoutTemplate, Loader2 } from 'lucide-react';
import { getTheme } from '../utils/store';
import PublishButton from './PublishButton';
import { getResolvedUserId } from '../utils/resourceLibrarySession';
import { getDriveUrl } from '../utils/driveUtils';
import { startTracking, stopTracking, recordView, recordDownload } from '../utils/interestDelta';
import { startSyncScheduler, stopSyncScheduler, flushSync } from '../utils/interestSyncScheduler';
import { reScoreWithQuery } from '../utils/feedScorer';
import { Search } from 'lucide-react';
import ProfileDebugPanel from './ProfileDebugPanel';

// ─────────────────────────────────────────────────────────────────────────────
// Loading States
// ─────────────────────────────────────────────────────────────────────────────
const STATES = {
    IDLE:               'idle',
    FETCHING_FEED:      'fetching_feed',       // Step 1+2+3: blob → diff → metadata batch
    FETCHING_THUMBNAILS:'fetching_thumbnails', // Step 4: binary-train thumbnail batch
    READY:              'ready',               // All data available, full render
    ERROR:              'error',
};

// ─────────────────────────────────────────────────────────────────────────────
// Grid Layout Hook (unchanged from previous implementation)
// ─────────────────────────────────────────────────────────────────────────────
function useGridLayout(containerRef) {
    const [layout, setLayout] = useState({ cols: 4, thumbW: 267, thumbH: 160, gap: 24 });

    useEffect(() => {
        if (!containerRef.current) return;

        const THUMB_MAX = 285, THUMB_MIN = 240;
        const GAP_MIN = 16, GAP_MAX = 64;
        const ASPECT = 160 / 267;

        function compute(totalWidth) {
            if (!totalWidth) return { cols: 4, thumbW: 267, thumbH: 160, gap: 24 };
            const avail = totalWidth;

            let cols = 1;
            for (let c = 8; c >= 1; c--) {
                const minW = c * THUMB_MIN + (c + 1) * GAP_MIN;
                const fullW = c * THUMB_MAX + (c + 1) * GAP_MAX;
                const snapThreshold = c === 1 ? minW : minW + 0.35 * (fullW - minW);
                if (avail >= snapThreshold) { cols = c; break; }
            }

            const fullW = cols * THUMB_MAX + (cols + 1) * GAP_MAX;
            const minW  = cols * THUMB_MIN + (cols + 1) * GAP_MIN;
            const t     = fullW === minW ? 1 : Math.max(0, (avail - minW) / (fullW - minW));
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
// ResourceCard — renders a single resource card.
// thumbnailDataUrl is a pre-loaded base64 data URL or null (shows shimmer).
// ─────────────────────────────────────────────────────────────────────────────
function ResourceCard({ resource, thumbW, thumbH, thumbnailDataUrl, isThumbnailReady, viewObserverRef }) {
    const cardRef = useRef(null);

    // Register with the view tracking observer
    useEffect(() => {
        const el = cardRef.current;
        if (!el || !viewObserverRef?.current) return;
        viewObserverRef.current.observe(el);
        return () => viewObserverRef.current?.unobserve(el);
    }, [viewObserverRef]);

    return (
        <div
            ref={cardRef}
            data-resource-id={resource.id}
            className="flex flex-col gap-2"
            style={{ width: thumbW }}
        >
            <div
                style={{ width: thumbW, height: thumbH }}
                className="bg-black rounded-lg overflow-hidden cursor-pointer relative group"
            >
                {/* Thumbnail area */}
                {isThumbnailReady && thumbnailDataUrl ? (
                    <img
                        src={thumbnailDataUrl}
                        alt={resource.title}
                        className="w-full h-full object-contain"
                    />
                ) : (
                    /* Shimmer skeleton while thumbnails are loading */
                    <div className="w-full h-full bg-zinc-900 relative overflow-hidden">
                        <div
                            className="absolute inset-0"
                            style={{
                                background: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.05) 50%, transparent 100%)',
                                animation: 'shimmer 1.5s infinite',
                            }}
                        />
                    </div>
                )}

                {/* Hover overlay — only show when thumbnail is ready */}
                {isThumbnailReady && (
                    <div
                        onClick={() => {
                            window.open(getDriveUrl(resource.drive_id), '_blank');
                            recordDownload(resource);
                        }}
                        className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                    >
                        <span className="text-white text-sm font-medium">View Resource</span>
                    </div>
                )}
            </div>

            <div style={{ width: thumbW }}>
                <h4 className="font-medium text-[13px] text-zinc-200 truncate">{resource.title}</h4>
                <p className="text-xs text-zinc-500 truncate">{resource.category || 'Uncategorized'}</p>
            </div>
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

    // Core state
    const [loadState, setLoadState] = useState(STATES.IDLE);
    const [errorMsg, setErrorMsg]   = useState(null);

    // Feed data
    const [resources, setResources]         = useState([]); // Full list (from local cache)
    const [displayResources, setDisplayResources] = useState([]); // May be filtered by search
    const [thumbnails, setThumbnails]       = useState({}); // { [uuid]: base64DataUrl }
    const [thumbnailsReady, setThumbnailsReady] = useState(false);

    // Search
    const [searchQuery, setSearchQuery]   = useState('');
    const searchTimeoutRef                = useRef(null);

    // View tracking
    const resolvedUidRef  = useRef(null);
    const viewObserverRef = useRef(null);
    const viewedThisSession = useRef(new Set());

    // ── Behavioral tracking lifecycle ──────────────────────────────────────────
    useEffect(() => {
        startTracking();
        startSyncScheduler();
        return () => {
            flushSync();
            stopTracking();
            stopSyncScheduler();
        };
    }, []);

    // ── View tracking observer ─────────────────────────────────────────────────
    useEffect(() => {
        getResolvedUserId()
            .then(id => { resolvedUidRef.current = id; })
            .catch(console.error);

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                const resourceId = entry.target.dataset.resourceId;
                const userId = resolvedUidRef.current;
                if (!resourceId || !userId || viewedThisSession.current.has(resourceId)) return;

                viewedThisSession.current.add(resourceId);
                const resource = resources.find(r => r.id === resourceId);
                if (resource) recordView(resource);

                window.electron.invoke('log-resource-event', { userId, resourceId, eventType: 'view' })
                    .catch(console.error);
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.5 });

        viewObserverRef.current = observer;
        return () => observer.disconnect();
    }, [resources]);

    // ── Core load function ─────────────────────────────────────────────────────
    const loadFeed = useCallback(async () => {
        try {
            setLoadState(STATES.FETCHING_FEED);
            setErrorMsg(null);
            setThumbnailsReady(false);

            const uid = await getResolvedUserId();
            if (!uid) throw new Error('Not authenticated');

            // ── Phase 1-3: Sovereign metadata pipeline (single IPC call) ───────
            const feedResult = await window.electron.invoke('get-home-feed', { userId: uid });

            if (!feedResult.success) throw new Error(feedResult.error || 'Feed fetch failed');

            const loadedResources = feedResult.resources || [];
            setResources(loadedResources);
            setDisplayResources(loadedResources);

            // Metadata is ready — move to thumbnail fetching phase
            setLoadState(STATES.FETCHING_THUMBNAILS);

            // ── Phase 4: Batch thumbnail fetch ──────────────────────────────────
            // One IPC call with ALL UUIDs. The handler:
            //   - Serves locally-cached thumbnails instantly from SQLite (no network)
            //   - For any uncached UUIDs, fires ONE batch HTTPS request to the
            //     thumbnails worker and persists results to SQLite before returning.
            const allUuids = loadedResources.map(r => r.id);

            if (allUuids.length > 0) {
                const thumbResult = await window.electron.invoke('get-resource-thumbnails', {
                    uuids: allUuids
                });
                setThumbnails(thumbResult.thumbnails || {});
            }

            setThumbnailsReady(true);
            setLoadState(STATES.READY);

        } catch (err) {
            console.error('[ResourceLibrary] Load error:', err);
            setErrorMsg(err.message);
            setLoadState(STATES.ERROR);
        }
    }, []);

    // Load on mount
    useEffect(() => {
        loadFeed();
    }, [loadFeed]);

    // ── Search ─────────────────────────────────────────────────────────────────
    const handleSearchChange = (e) => {
        const query = e.target.value;
        setSearchQuery(query);

        if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

        searchTimeoutRef.current = setTimeout(() => {
            if (!query.trim()) {
                setDisplayResources(resources);
            } else {
                // Client-side rescore against search query (no cloud call needed)
                const scored = reScoreWithQuery(resources, {}, query);
                setDisplayResources(scored);
            }
        }, 200);
    };

    // ── Derived state ──────────────────────────────────────────────────────────
    const isFetchingFeed       = loadState === STATES.FETCHING_FEED;
    const isFetchingThumbnails = loadState === STATES.FETCHING_THUMBNAILS;
    const isLoading            = isFetchingFeed || isFetchingThumbnails;
    const libBg                = theme.libBg || '#1e1e1e';

    // ── Render ─────────────────────────────────────────────────────────────────
    return (
        <>
            {/* Shimmer animation keyframes */}
            <style>{`
                @keyframes shimmer {
                    0%   { transform: translateX(-100%); }
                    100% { transform: translateX(100%); }
                }
            `}</style>

            <div className="resource-library-container flex flex-col h-full text-white" style={{ backgroundColor: libBg }}>
                {/* Header */}
                <div className="h-14 px-6 border-b border-zinc-800 flex items-center justify-between">
                    <div className="w-20" />
                    <span className="font-semibold text-lg">Resource Library</span>
                </div>

                <div ref={scrollContainerRef} className="flex-1 overflow-y-auto py-6 px-0 w-full">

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

                    {/* Loading state — feed metadata not yet available */}
                    {isFetchingFeed && (
                        <div className="flex flex-col items-center justify-center py-20 text-zinc-500 gap-3">
                            <Loader2 className="animate-spin text-zinc-500" size={32} />
                            <span className="text-sm">Loading your feed…</span>
                        </div>
                    )}

                    {/* Error state */}
                    {loadState === STATES.ERROR && (
                        <div className="px-6">
                            <div className="flex flex-col items-center justify-center py-16 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-3xl gap-3">
                                <p className="text-sm text-zinc-400">Failed to load: {errorMsg}</p>
                                <button
                                    onClick={loadFeed}
                                    className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-sm text-zinc-200 transition-colors"
                                >
                                    Retry
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Empty state */}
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

                    {/* Resource Grid
                        Rendered as soon as metadata is available (FETCHING_THUMBNAILS or READY).
                        Cards show shimmer skeletons until thumbnailsReady = true.
                    */}
                    {(isFetchingThumbnails || loadState === STATES.READY) && displayResources.length > 0 && (
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: `repeat(${cols}, 1fr)`,
                                gap: `${gap}px`,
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
                                    viewObserverRef={viewObserverRef}
                                />
                            ))}
                        </div>
                    )}

                    {/* Subtle spinner while thumbnails are being fetched (grid already visible) */}
                    {isFetchingThumbnails && displayResources.length > 0 && (
                        <div className="flex justify-center py-6">
                            <div className="flex items-center gap-2 text-zinc-600 text-xs">
                                <Loader2 className="animate-spin" size={14} />
                                <span>Loading thumbnails…</span>
                            </div>
                        </div>
                    )}
                </div>

                <ProfileDebugPanel />
            </div>
        </>
    );
}
