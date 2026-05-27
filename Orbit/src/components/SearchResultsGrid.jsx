import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Loader2, LayoutTemplate } from 'lucide-react';
import ResourceViewer from './ResourceViewer';
import {
    RESOURCE_CARD_MAX_WIDTH,
    RESOURCE_CARD_MIN_WIDTH,
    RESOURCE_GRID_MIN_GAP,
    RESOURCE_GRID_MAX_GAP,
    THUMBNAIL_MAX_WIDTH,
    THUMBNAIL_MAX_HEIGHT,
} from '../utils/values.js';
import {
    recordView,
    recordDownload,
    recordLike,
    recordDislike,
    recordFollow,
    recordUnfollow,
    revertLike,
    revertDislike,
} from '../utils/interestDelta';
import { getResolvedUserId } from '../utils/resourceLibrarySession';

const { ipcRenderer } = window.require('electron');

// ─────────────────────────────────────────────────────────────────────────────
// Shared helpers — identical to ResourceLibrary
// ─────────────────────────────────────────────────────────────────────────────

function useGridLayout(containerRef) {
    const [layout, setLayout] = useState({
        cols: 4,
        thumbW: THUMBNAIL_MAX_WIDTH,
        thumbH: THUMBNAIL_MAX_HEIGHT,
        gap: (RESOURCE_GRID_MIN_GAP + RESOURCE_GRID_MAX_GAP) / 2,
    });

    useEffect(() => {
        if (!containerRef.current) return;

        const THUMB_MAX = RESOURCE_CARD_MAX_WIDTH, THUMB_MIN = RESOURCE_CARD_MIN_WIDTH;
        const GAP_MIN   = RESOURCE_GRID_MIN_GAP,  GAP_MAX   = RESOURCE_GRID_MAX_GAP;
        const ASPECT    = THUMBNAIL_MAX_HEIGHT / THUMBNAIL_MAX_WIDTH;

        function compute(totalWidth) {
            if (!totalWidth) return { cols: 4, thumbW: THUMBNAIL_MAX_WIDTH, thumbH: THUMBNAIL_MAX_HEIGHT, gap: (GAP_MIN + GAP_MAX) / 2 };
            let cols = 1;
            for (let c = 8; c >= 1; c--) {
                const minW = c * THUMB_MIN + (c + 1) * GAP_MIN;
                const fullW = c * THUMB_MAX + (c + 1) * GAP_MAX;
                const snapThreshold = c === 1 ? minW : minW + 0.35 * (fullW - minW);
                if (totalWidth >= snapThreshold) { cols = c; break; }
            }
            const fullW  = cols * THUMB_MAX + (cols + 1) * GAP_MAX;
            const minW   = cols * THUMB_MIN + (cols + 1) * GAP_MIN;
            const t      = fullW === minW ? 1 : Math.max(0, (totalWidth - minW) / (fullW - minW));
            const thumbW = THUMB_MIN + t * (THUMB_MAX - THUMB_MIN);
            const gap    = GAP_MIN   + t * (GAP_MAX   - GAP_MIN);
            return { cols, thumbW, thumbH: thumbW * ASPECT, gap };
        }

        const ro = new ResizeObserver(entries => setLayout(compute(entries[0].contentRect.width)));
        ro.observe(containerRef.current);
        setLayout(compute(containerRef.current.offsetWidth));
        return () => ro.disconnect();
    }, []);

    return layout;
}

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
    } catch { return null; }
}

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
    const initial = (name || '?')[0].toUpperCase();
    const hue = name ? [...name].reduce((acc, c) => acc + c.charCodeAt(0), 0) % 360 : 200;
    return (
        <div
            style={{ width: size, height: size, background: `hsl(${hue} 55% 45%)`, fontSize: size * 0.42, lineHeight: `${size}px` }}
            className="rounded-full flex-shrink-0 flex items-center justify-center font-semibold text-white select-none"
        >
            {initial}
        </div>
    );
}

function ResourceCard({ resource, thumbW, thumbH, thumbnailDataUrl, isThumbnailReady, publisherInfo, viewObserverRef, onOpen }) {
    const cardRef = useRef(null);

    useEffect(() => {
        const el = cardRef.current;
        if (!el || !viewObserverRef?.current) return;
        viewObserverRef.current.observe(el);
        return () => viewObserverRef.current?.unobserve(el);
    }, [viewObserverRef]);

    const publisherName   = publisherInfo?.name    || null;
    const publisherDataUrl = publisherInfo?.dataUrl || null;
    const dateStr         = formatPublishDate(resource.created_at);

    return (
        <div
            ref={cardRef}
            data-resource-id={resource.id}
            className="flex flex-col gap-0"
            style={{ width: thumbW }}
        >
            {/* Thumbnail */}
            <div
                style={{ width: thumbW, height: thumbH }}
                className="bg-zinc-900 rounded-xl overflow-hidden cursor-pointer relative group mb-[10px]"
            >
                {isThumbnailReady && thumbnailDataUrl ? (
                    <img src={thumbnailDataUrl} alt={resource.title} className="w-full h-full object-cover" />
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
                        onClick={() => { if (onOpen) onOpen(resource); recordDownload(resource); }}
                        className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                    >
                        <span className="text-white text-sm font-medium tracking-wide">View Resource</span>
                    </div>
                )}
            </div>

            {/* Info row */}
            <div className="flex gap-[10px] items-start">
                <div className="pt-[2px]">
                    <PublisherAvatar dataUrl={publisherDataUrl} name={publisherName} size={36} />
                </div>
                <div className="flex flex-col gap-0 min-w-0 flex-1">
                    <p
                        className="text-[13px] font-semibold text-zinc-100 leading-[1.35] mb-[3px]"
                        style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                    >
                        {resource.title || 'Untitled'}
                    </p>
                    <p className="text-[12px] text-zinc-400 truncate leading-snug">
                        {publisherName || (
                            <span className="inline-block w-20 h-2 bg-zinc-700/60 rounded animate-pulse" />
                        )}
                    </p>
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
// SearchResultsGrid
//
// Props:
//   resourceIds  string[] | number[]  — ordered list of resource IDs to display
//                                       (pass [] to show the empty state)
//   isSearching  bool                 — show a loading spinner while the parent
//                                       is still fetching IDs
// ─────────────────────────────────────────────────────────────────────────────
export default function SearchResultsGrid({ resourceIds = [], isSearching = false }) {
    const containerRef = useRef(null);
    const { cols, thumbW, thumbH, gap } = useGridLayout(containerRef);

    const [resources,       setResources]       = useState([]);
    const [thumbnails,      setThumbnails]       = useState({});
    const [thumbnailsReady, setThumbnailsReady] = useState(false);
    const [publisherPhotos, setPublisherPhotos] = useState({});
    const [loading,         setLoading]         = useState(false);
    const [error,           setError]           = useState(null);

    const [activeResource,  setActiveResource]  = useState(null);
    const [downloadRecords, setDownloadRecords] = useState([]);

    const [optimisticStats,   setOptimisticStats]   = useState({});
    const [optimisticFollows, setOptimisticFollows] = useState({});
    const [userReactions,     setUserReactions]     = useState({});
    const userReactionsRef = useRef({});

    const resolvedUidRef    = useRef(null);
    const viewObserverRef   = useRef(null);
    const viewedThisSession = useRef(new Set());

    // ── Load persisted optimistic state ──────────────────────────────────────
    useEffect(() => {
        try {
            setOptimisticStats(JSON.parse(localStorage.getItem('orbit_optimistic_stats'))   || {});
            setOptimisticFollows(JSON.parse(localStorage.getItem('orbit_optimistic_follows')) || {});
            const reactions = JSON.parse(localStorage.getItem('orbit_user_reactions')) || {};
            setUserReactions(reactions);
            userReactionsRef.current = reactions;
        } catch (_) {}
    }, []);

    // ── View tracking observer ────────────────────────────────────────────────
    useEffect(() => {
        getResolvedUserId().then(id => { resolvedUidRef.current = id; }).catch(console.error);

        const observer = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                const resourceId = entry.target.dataset.resourceId;
                const userId = resolvedUidRef.current;
                if (!resourceId || !userId || viewedThisSession.current.has(resourceId)) return;
                viewedThisSession.current.add(resourceId);
                const resource = resources.find(r => String(r.id) === resourceId);
                if (resource) recordView(resource);
                window.electron.invoke('log-resource-event', { userId, resourceId, eventType: 'view' }).catch(console.error);
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.5 });

        viewObserverRef.current = observer;
        return () => observer.disconnect();
    }, [resources]);

    // ── Fetch full resource rows whenever IDs change ──────────────────────────
    useEffect(() => {
        if (!resourceIds || resourceIds.length === 0) {
            setResources([]);
            setThumbnails({});
            setPublisherPhotos({});
            setThumbnailsReady(false);
            return;
        }

        let cancelled = false;

        async function fetchAll() {
            setLoading(true);
            setError(null);
            setThumbnailsReady(false);

            try {
                // 1. Fetch full resource rows by ID
                const res = await window.electron.invoke('resources:fetch-by-ids', { ids: resourceIds });
                if (cancelled) return;
                if (!res.success) throw new Error(res.error || 'Failed to fetch resources');

                const items = res.items || [];
                setResources(items);

                // 2. Thumbnails
                const uuids = items.map(r => r.id);
                if (uuids.length > 0) {
                    const thumbRes = await window.electron.invoke('get-resource-thumbnails', { uuids });
                    if (!cancelled && thumbRes.success && thumbRes.thumbnails) {
                        setThumbnails(thumbRes.thumbnails);
                    }
                }
                if (!cancelled) setThumbnailsReady(true);

                // 3. Publisher photos (non-blocking)
                const publisherIds = [...new Set(items.map(r => r.publisher_id).filter(Boolean))];
                if (publisherIds.length > 0) {
                    window.electron.invoke('get-publisher-photos', { publisherIds })
                        .then(pr => {
                            if (!cancelled && pr?.success && pr.photos) {
                                setPublisherPhotos(pr.photos);
                            }
                        })
                        .catch(err => console.warn('[SearchResultsGrid] Publisher photos failed:', err.message));
                }

            } catch (err) {
                if (!cancelled) setError(err.message);
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        fetchAll();
        return () => { cancelled = true; };
    }, [resourceIds]);

    // ── Downloads helper ──────────────────────────────────────────────────────
    const refreshDownloads = useCallback(async () => {
        try {
            const res = await ipcRenderer.invoke('get-downloads');
            if (res.success) setDownloadRecords(res.downloads || []);
        } catch (err) {
            console.warn('[SearchResultsGrid] Failed to load downloads:', err.message);
        }
    }, []);

    // ── Reaction handlers (identical to ResourceLibrary) ─────────────────────
    const handleLike = useCallback((resource) => {
        const currentState = userReactionsRef.current[resource.id];
        let likeInc = 0, dislikeInc = 0, nextReaction = null;
        if (currentState === 'like') { revertLike(resource); likeInc = -1; }
        else {
            recordLike(resource); nextReaction = 'like'; likeInc = 1;
            if (currentState === 'dislike') { revertDislike(resource); dislikeInc = -1; }
        }
        const nextState = { ...userReactionsRef.current, [resource.id]: nextReaction };
        userReactionsRef.current = nextState;
        setUserReactions(nextState);
        localStorage.setItem('orbit_user_reactions', JSON.stringify(nextState));
        setOptimisticStats(old => {
            const next = { ...old, [resource.id]: { ...old[resource.id], likes: (old[resource.id]?.likes || 0) + likeInc, dislikes: (old[resource.id]?.dislikes || 0) + dislikeInc, timestamp: Date.now() } };
            localStorage.setItem('orbit_optimistic_stats', JSON.stringify(next));
            return next;
        });
    }, []);

    const handleDislike = useCallback((resource) => {
        const currentState = userReactionsRef.current[resource.id];
        let likeInc = 0, dislikeInc = 0, nextReaction = null;
        if (currentState === 'dislike') { revertDislike(resource); dislikeInc = -1; }
        else {
            recordDislike(resource); nextReaction = 'dislike'; dislikeInc = 1;
            if (currentState === 'like') { revertLike(resource); likeInc = -1; }
        }
        const nextState = { ...userReactionsRef.current, [resource.id]: nextReaction };
        userReactionsRef.current = nextState;
        setUserReactions(nextState);
        localStorage.setItem('orbit_user_reactions', JSON.stringify(nextState));
        setOptimisticStats(old => {
            const next = { ...old, [resource.id]: { ...old[resource.id], likes: (old[resource.id]?.likes || 0) + likeInc, dislikes: (old[resource.id]?.dislikes || 0) + dislikeInc, timestamp: Date.now() } };
            localStorage.setItem('orbit_optimistic_stats', JSON.stringify(next));
            return next;
        });
    }, []);

    const handleFollow = useCallback((publisherId) => {
        recordFollow(publisherId);
        setOptimisticFollows(prev => {
            const next = { ...prev, [publisherId]: { isFollowing: true, timestamp: Date.now() } };
            localStorage.setItem('orbit_optimistic_follows', JSON.stringify(next));
            return next;
        });
    }, []);

    const handleUnfollow = useCallback((publisherId) => {
        recordUnfollow(publisherId);
        setOptimisticFollows(prev => {
            const next = { ...prev, [publisherId]: { isFollowing: false, timestamp: Date.now() } };
            localStorage.setItem('orbit_optimistic_follows', JSON.stringify(next));
            return next;
        });
    }, []);

    // ─────────────────────────────────────────────────────────────────────────
    // Render
    // ─────────────────────────────────────────────────────────────────────────
    const showSpinner = isSearching || loading;
    const showEmpty   = !showSpinner && !error && resources.length === 0 && resourceIds.length > 0;
    const showGrid    = !showSpinner && !error && resources.length > 0;

    return (
        <>
            <style>{`
                @keyframes shimmer {
                    0%   { transform: translateX(-100%); }
                    100% { transform: translateX(100%); }
                }
            `}</style>

            {/* Resource Viewer Overlay */}
            {activeResource && (() => {
                const optStat = optimisticStats[activeResource.id] || {};
                const displayStats = {
                    views:    (activeResource.views    || 0) + (optStat.views    || 0),
                    likes:    (activeResource.likes    || 0) + (optStat.likes    || 0),
                    dislikes: (activeResource.dislikes || 0) + (optStat.dislikes || 0),
                };
                const optFol    = optimisticFollows[activeResource.publisher_id];
                const isFol     = optFol ? optFol.isFollowing : false;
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

            <div ref={containerRef} className="w-full">

                {/* Loading */}
                {showSpinner && (
                    <div className="flex flex-col items-center justify-center py-20 text-zinc-500 gap-3">
                        <Loader2 className="animate-spin text-zinc-500" size={32} />
                        <span className="text-sm">Loading results…</span>
                    </div>
                )}

                {/* Error */}
                {error && (
                    <div className="flex flex-col items-center justify-center py-16 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-3xl gap-3">
                        <p className="text-sm text-zinc-400">Failed to load results: {error}</p>
                    </div>
                )}

                {/* Empty */}
                {showEmpty && (
                    <div className="flex flex-col items-center justify-center py-20 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-3xl">
                        <div className="p-4 bg-zinc-900/50 rounded-full mb-4">
                            <LayoutTemplate size={48} className="text-zinc-600" />
                        </div>
                        <h3 className="text-lg font-semibold text-zinc-300 mb-1">No Results Found</h3>
                        <p className="text-sm max-w-xs text-center">Try a different search term.</p>
                    </div>
                )}

                {/* Resource Grid — identical layout to home feed */}
                {showGrid && (
                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: `repeat(${cols}, 1fr)`,
                            gap: `${gap + 12}px ${gap}px`,
                            padding: `0 ${gap}px`,
                            width: '100%',
                        }}
                    >
                        {resources.map(res => (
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

                {/* Thumbnail skeleton overlay while thumbnails load */}
                {!showSpinner && !error && resources.length > 0 && !thumbnailsReady && (
                    <div className="flex justify-center py-6">
                        <div className="flex items-center gap-2 text-zinc-600 text-xs">
                            <Loader2 className="animate-spin" size={14} />
                            <span>Loading thumbnails…</span>
                        </div>
                    </div>
                )}
            </div>
        </>
    );
}
