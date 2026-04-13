import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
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
    FETCHING_FEED:      'fetching_feed',
    FETCHING_THUMBNAILS:'fetching_thumbnails',
    READY:              'ready',
    ERROR:              'error',
};

// ─────────────────────────────────────────────────────────────────────────────
// Grid Layout Hook
// ─────────────────────────────────────────────────────────────────────────────
function useGridLayout(containerRef) {
    const [layout, setLayout] = useState({ cols: 4, thumbW: 267, thumbH: 160, gap: 24 });

    useEffect(() => {
        if (!containerRef.current) return;

        const THUMB_MAX = 285, THUMB_MIN = 220;
        const GAP_MIN = 16, GAP_MAX = 48;
        const ASPECT = 160 / 267;

        function compute(totalWidth) {
            if (!totalWidth) return { cols: 4, thumbW: 267, thumbH: 160, gap: 24 };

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
// Date Formatter: "26th Apr, '25"
// ─────────────────────────────────────────────────────────────────────────────
function formatPublishDate(dateStr) {
    if (!dateStr) return null;
    try {
        const d = new Date(dateStr);
        if (isNaN(d)) return null;
        const day = d.getDate();
        const suffix = ['th','st','nd','rd'][
            (day % 100 > 10 && day % 100 < 20) ? 0 : Math.min(day % 10, 3)
        ] || 'th';
        const month = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
        const year  = String(d.getFullYear()).slice(-2);
        return `${day}${suffix} ${month}, '${year}`;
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
function ResourceCard({ resource, thumbW, thumbH, thumbnailDataUrl, isThumbnailReady, publisherInfo, viewObserverRef }) {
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
                            window.open(getDriveUrl(resource.drive_id), '_blank');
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
// Main Component
// ─────────────────────────────────────────────────────────────────────────────
export default function ResourceLibrary() {
    const theme = getTheme();
    const scrollContainerRef = useRef(null);
    const { cols, thumbW, thumbH, gap } = useGridLayout(scrollContainerRef);

    const [loadState, setLoadState] = useState(STATES.IDLE);
    const [errorMsg, setErrorMsg]   = useState(null);

    const [resources, setResources]               = useState([]);
    const [displayResources, setDisplayResources] = useState([]);
    const [thumbnails, setThumbnails]             = useState({});
    const [thumbnailsReady, setThumbnailsReady]   = useState(false);
    const [publisherPhotos, setPublisherPhotos]   = useState({}); // { [publisher_id]: { name, dataUrl } }

    const [searchQuery, setSearchQuery] = useState('');
    const searchTimeoutRef              = useRef(null);

    const resolvedUidRef    = useRef(null);
    const viewObserverRef   = useRef(null);
    const viewedThisSession = useRef(new Set());

    // ── Behavioral tracking ────────────────────────────────────────────────────
    useEffect(() => {
        startTracking();
        startSyncScheduler();
        return () => { flushSync(); stopTracking(); stopSyncScheduler(); };
    }, []);

    // ── View tracking observer ─────────────────────────────────────────────────
    useEffect(() => {
        getResolvedUserId().then(id => { resolvedUidRef.current = id; }).catch(console.error);

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                const resourceId = entry.target.dataset.resourceId;
                const userId = resolvedUidRef.current;
                if (!resourceId || !userId || viewedThisSession.current.has(resourceId)) return;

                viewedThisSession.current.add(resourceId);
                const resource = resources.find(r => r.id === resourceId);
                if (resource) recordView(resource);

                window.electron.invoke('log-resource-event', { userId, resourceId, eventType: 'view' }).catch(console.error);
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.5 });

        viewObserverRef.current = observer;
        return () => observer.disconnect();
    }, [resources]);

    // ── Core load ──────────────────────────────────────────────────────────────
    const loadFeed = useCallback(async () => {
        try {
            setLoadState(STATES.FETCHING_FEED);
            setErrorMsg(null);
            setThumbnailsReady(false);
            setPublisherPhotos({});

            const uid = await getResolvedUserId();
            if (!uid) throw new Error('Not authenticated');

            // Phase 1–3: Sovereign metadata pipeline
            const feedResult = await window.electron.invoke('get-home-feed', { userId: uid });
            if (!feedResult.success) throw new Error(feedResult.error || 'Feed fetch failed');

            const loadedResources = feedResult.resources || [];
            setResources(loadedResources);
            setDisplayResources(loadedResources);
            setLoadState(STATES.FETCHING_THUMBNAILS);

            // Phase 4: Batch thumbnail fetch
            const allUuids = loadedResources.map(r => r.id);
            if (allUuids.length > 0) {
                const thumbResult = await window.electron.invoke('get-resource-thumbnails', { uuids: allUuids });
                setThumbnails(thumbResult.thumbnails || {});
            }
            setThumbnailsReady(true);
            setLoadState(STATES.READY);

            // Phase 5: Publisher photos (non-blocking — grid is already full visible)
            const uniquePublisherIds = [...new Set(
                loadedResources.map(r => r.publisher_id).filter(Boolean)
            )];
            if (uniquePublisherIds.length > 0) {
                window.electron.invoke('get-publisher-photos', { publisherIds: uniquePublisherIds })
                    .then(res => {
                        if (res?.success) setPublisherPhotos(res.photos || {});
                    })
                    .catch(err => console.warn('[ResourceLibrary] Publisher photos failed:', err.message));
            }

        } catch (err) {
            console.error('[ResourceLibrary] Load error:', err);
            setErrorMsg(err.message);
            setLoadState(STATES.ERROR);
        }
    }, []);

    useEffect(() => { loadFeed(); }, [loadFeed]);

    // ── Search ─────────────────────────────────────────────────────────────────
    const handleSearchChange = (e) => {
        const query = e.target.value;
        setSearchQuery(query);
        if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = setTimeout(() => {
            if (!query.trim()) {
                setDisplayResources(resources);
            } else {
                setDisplayResources(reScoreWithQuery(resources, {}, query));
            }
        }, 200);
    };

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
                                    onClick={loadFeed}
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

                    {/* Resource Grid */}
                    {(isFetchingThumbnails || loadState === STATES.READY) && displayResources.length > 0 && (
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: `repeat(${cols}, 1fr)`,
                                gap: `${gap + 12}px ${gap}px`,  // extra vertical gap for the info row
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
                </div>

                <ProfileDebugPanel />
            </div>
        </>
    );
}
