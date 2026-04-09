import React, { useEffect, useState, useRef, useCallback } from 'react';
import { LayoutTemplate, Loader2 } from 'lucide-react';
import { getTheme } from '../utils/store';
import PublishButton from './PublishButton';
import { getResolvedUserId, getSessionId } from '../utils/resourceLibrarySession';
import { getDriveUrl } from '../utils/driveUtils';
import { startTracking, stopTracking, recordView, recordDownload } from '../utils/interestDelta';
import { startSyncScheduler, stopSyncScheduler, flushSync } from '../utils/interestSyncScheduler';
import { loadScoredFeed, searchScoredFeed } from '../utils/feedLoader';
import { Search } from 'lucide-react';
import ProfileDebugPanel from './ProfileDebugPanel';

const viewedThisSession = new Set();
const memoryImageCache = new Map();

// =============================================================
// CDN CONSTANTS
// =============================================================
const CF_BASE         = 'https://orbit-thumbnails.mttd01081992.workers.dev/';
const CLOUDINARY_BASE = 'https://res.cloudinary.com/dapsqerov/image/upload/';
const IMAGEKIT_BASE   = 'https://ik.imagekit.io/xsp13lxb7/';

/**
 * Given the stored asset path (e.g. "v1775317084/orbit-thumbnails/uuid.webp")
 * and the resource UUID, builds three full CDN URLs in priority order
 * based on UUID sharding.
 *
 * Each CDN mounts the same asset at a different base:
 *   - Cloudflare:  https://orbit-thumbnails.mttd01081992.workers.dev/{assetPath}
 *   - ImageKit:    https://ik.imagekit.io/xsp13lxb7/{assetPath}
 *   - Cloudinary:  https://res.cloudinary.com/dapsqerov/image/upload/{assetPath}
 */
function buildCdnChain(thumbnailPath, uuid) {
    if (!thumbnailPath || !uuid) return [];

    // Normalise: strip any CDN prefix that may have been stored in older records
    let assetPath = thumbnailPath
        .replace(CF_BASE, '')
        .replace(CLOUDINARY_BASE, '')
        .replace(IMAGEKIT_BASE, '');

    const cdns = [
        `${CF_BASE}${assetPath}`,         // Cloudflare
        `${IMAGEKIT_BASE}${assetPath}`,   // ImageKit
        `${CLOUDINARY_BASE}${assetPath}`, // Cloudinary
    ];

    // Shard by first hex char of UUID (0-15) for weighted load distribution.
    // Free-tier limits research (as of 2025):
    //   Cloudflare Workers: 100,000 req/day → most generous, heaviest weight
    //   ImageKit:           20 GB/month hard cap → medium weight
    //   Cloudinary:         25 credits/month shared (bandwidth + storage + transforms) → lightest weight
    //
    // Target split: Cloudflare ~50% (0-7), ImageKit ~34% (8-12), Cloudinary ~16% (13-15)
    const shardValue = parseInt(uuid[0], 16);
    let startIndex = 0;            // Cloudflare primary  (hex 0-7,  8 values = 50%)
    if (shardValue >= 8 && shardValue <= 12) startIndex = 1;  // ImageKit primary (5 values = ~31%)
    else if (shardValue >= 13)               startIndex = 2;  // Cloudinary primary (3 values = ~19%)

    // Rotate so the sharded primary CDN is first
    return [...cdns.slice(startIndex), ...cdns.slice(0, startIndex)];
}

/**
 * Attempts to fetch the primary URL first. If it fails,
 * it tries each fallback in order, returning the first successful
 * object URL.
 */
async function fetchWithFallback(url, fallbackUrls) {
    const urlsToTry = [url, ...fallbackUrls];
    for (const u of urlsToTry) {
        try {
            const res = await fetch(u);
            if (res.ok) {
                const blob = await res.blob();
                return URL.createObjectURL(blob);
            }
        } catch (_) { /* network error — try next */ }
    }
    return null; // All CDNs failed
}

/**
 * Renders a thumbnail with CDN fallback chain.
 * Manages the blob object URL lifecycle internally.
 * @param {string} thumbnailPath - The raw asset path stored in the DB (CDN-agnostic)
 */
function ThumbnailImage({ thumbnailPath, alt, uuid }) {
    const [src, setSrc] = useState(null);
    const objectUrlRef = useRef(null);

    useEffect(() => {
        if (!thumbnailPath || !uuid) return;
        let cancelled = false;

        // 1. Check Memory Cache
        if (memoryImageCache.has(uuid)) {
            setSrc(memoryImageCache.get(uuid));
            return;
        }

        const fetchThumbnail = async () => {
            // 2. Check Disk Cache via IPC
            try {
                const diskCacheRes = await window.electron.invoke('get-cached-thumbnail', { uuid });
                if (diskCacheRes.found && diskCacheRes.dataUrl) {
                    if (cancelled) return;
                    memoryImageCache.set(uuid, diskCacheRes.dataUrl);
                    setSrc(diskCacheRes.dataUrl);
                    return;
                }
            } catch (err) {
                console.error('[Disk Cache] Read error:', err);
            }

            // 3. Build CDN chain from the stored asset path and try each in order
            const chain = buildCdnChain(thumbnailPath, uuid);
            const primaryUrl = chain[0];
            const fallbackUrls = chain.slice(1);

            const objectUrl = await fetchWithFallback(primaryUrl, fallbackUrls);
            if (cancelled) {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                return;
            }
            if (!objectUrl) return;

            // Store in memory cache
            memoryImageCache.set(uuid, objectUrl);
            objectUrlRef.current = objectUrl;
            setSrc(objectUrl);

            // Convert blob to base64 and save to disk
            try {
                const blobRes = await fetch(objectUrl);
                const blob = await blobRes.blob();

                const reader = new FileReader();
                reader.onloadend = () => {
                    const base64data = reader.result.split(',')[1];
                    window.electron.invoke('save-thumbnail-to-cache', { uuid, base64: base64data }).catch(console.error);
                };
                reader.readAsDataURL(blob);
            } catch (err) {
                console.error('[Disk Cache] Write setup error:', err);
            }
        };

        fetchThumbnail();

        return () => {
            cancelled = true;
            if (objectUrlRef.current) {
                objectUrlRef.current = null;
            }
        };
    }, [thumbnailPath, uuid]);

    if (!src) return <div className="w-full h-full flex items-center justify-center text-zinc-700 bg-zinc-900">No Image</div>;
    return <img src={src} alt={alt} className="w-full h-full object-contain" />;
}

const THUMB_MAX  = 267;
const THUMB_MIN  = 240;
const ASPECT     = 160 / 267;
const GAP_MIN    = 8;
const GAP_MAX    = 32;
// We set PADDING=0 here because the ResizeObserver will be placed directly
// on an inner wrapper whose bounding rect perfectly reflects usable space.
const PADDING    = 0; 
const MAX_COLS   = 8;
const MIN_COLS   = 1;

function computeGrid(containerWidth) {
    const avail = containerWidth - PADDING;
    if (avail <= 0) return { cols: 1, thumbWidth: THUMB_MAX, thumbHeight: Math.floor(THUMB_MAX * ASPECT), gap: GAP_MAX, isCentered: false };

    // Find the highest column count where thumbs still fit at minimum size
    let cols = Math.floor((avail + GAP_MIN) / (THUMB_MIN + GAP_MIN));
    cols = Math.max(MIN_COLS, Math.min(MAX_COLS, cols));

    // Phase 1: try to keep thumbs at MAX, let gap shrink
    let thumbW = THUMB_MAX;
    let gap    = (cols === 1)
        ? avail - thumbW
        : (avail - cols * thumbW) / (cols - 1);

    // If gap went below minimum, lock gap and shrink thumbs slightly
    if (gap < GAP_MIN) {
        gap    = GAP_MIN;
        thumbW = (avail - (cols - 1) * GAP_MIN) / cols;
    }

    // If gap ballooned above maximum, try adding a column
    if (gap > GAP_MAX && cols < MAX_COLS) {
        const tryCols  = cols + 1;
        const tryThumb = (avail - (tryCols - 1) * GAP_MIN) / tryCols;
        if (tryThumb >= THUMB_MIN) {
            cols   = tryCols;
            thumbW = tryThumb;
            gap    = (avail - cols * thumbW) / (cols - 1);
            if (gap < GAP_MIN) { gap = GAP_MIN; thumbW = (avail - (cols-1)*GAP_MIN)/cols; }
        }
    }

    // Clamp thumb to allowed range (but recognize this introduces deadspace if we don't recalculate gap)
    thumbW = Math.max(THUMB_MIN, Math.min(THUMB_MAX, thumbW));
    
    // We floor the thumb width to absolutely prevent browser subpixel wrapping on widths
    const finalThumbW = Math.floor(thumbW);
    
    // EXACT GAP EQUATION RE-DERIVATION
    // Force the gap to be exactly whatever remainder exists, allowing browser grid subpixel interpolation 
    // to fill 100% without overflowing or leaving gap-deadspace.
    let finalGap = (cols === 1) ? GAP_MIN : (avail - cols * finalThumbW) / (cols - 1);
    
    let isCentered = false;
    // Edge case for ultra-wide screens where max cols and max thumbs are reached
    // We must center the grip to prevent an infinitely stretched gap
    if (cols === MAX_COLS && finalGap > GAP_MAX) {
        finalGap = GAP_MAX;
        isCentered = true;
    }

    return {
        cols,
        thumbWidth:  finalThumbW,
        thumbHeight: Math.floor(finalThumbW * ASPECT),
        gap:         finalGap, // Passed as float precisely to CSS Grid
        isCentered:  isCentered
    };
}

export default function ResourceLibrary() {
    const theme = getTheme();
    const [resources, setResources] = useState([]);
    
    // Grid algorithm state
    const gridContainerRef = useRef(null);
    const [grid, setGrid] = useState({ cols: 4, thumbWidth: 267, thumbHeight: 160, gap: 20 });

    useEffect(() => {
        if (!gridContainerRef.current) return;
        const ro = new ResizeObserver(entries => {
            if (entries[0]) {
                setGrid(computeGrid(entries[0].contentRect.width));
            }
        });
        ro.observe(gridContainerRef.current);
        return () => ro.disconnect();
    }, []);

    // Initialize behavioral tracking and sync scheduler for the library session
    useEffect(() => {
        startTracking();
        startSyncScheduler();
        return () => {
            flushSync();
            stopTracking();
            stopSyncScheduler();
        };
    }, []);
    const [feedCursor, setFeedCursor] = useState(0);
    const [triggerFetch, setTriggerFetch] = useState(0); // Used to trigger fetch since feedCursor is updated by the fetch itself
    const [loading, setLoading] = useState(false);
    const [hasMore, setHasMore] = useState(true);

    const resourcesRef = useRef(resources);
    useEffect(() => {
        resourcesRef.current = resources;
    }, [resources]);

    const [searchQuery, setSearchQuery] = useState('');
    const searchTimeoutRef = useRef(null);

    const observerRef = useRef();
    const lastResourceElementRef = useCallback(node => {
        if (loading) return;
        if (observerRef.current) observerRef.current.disconnect();
        observerRef.current = new IntersectionObserver(entries => {
            if (entries[0].isIntersecting && hasMore) {
                setTriggerFetch(prev => prev + 1);
            }
        });
        if (node) observerRef.current.observe(node);
    }, [loading, hasMore]);

    const fetchResources = useCallback(async () => {
        const uid = await getResolvedUserId();
        if (!uid) return resourcesRef.current;
        const sessionId = getSessionId();

        const res = await window.electron.invoke('get-home-feed', { 
            feedCursor, 
            userId: uid,
            sessionId
        });
        console.log('[ResourceLibrary] get-home-feed result:', res);
        
        if (res.success && res.resources) {
            setHasMore(res.resources.length === 200);
            if (res.nextCursor !== undefined) {
                setFeedCursor(res.nextCursor);
            }
            
            // Merge with existing
            const existingIds = new Set(resourcesRef.current.map(r => r.id));
            const newResources = res.resources.filter(r => !existingIds.has(r.id));
            return [...resourcesRef.current, ...newResources];
        }
        
        return resourcesRef.current;
    }, [triggerFetch, feedCursor]); // Re-run when triggerFetch is updated by observer

    useEffect(() => {
        const loadContent = async () => {
            if (searchQuery) return; // Prevent initial loadScoredFeed overriding searchScoredFeed if query is present
            setLoading(true);
            try {
                const scored = await loadScoredFeed(fetchResources);
                setResources(scored);
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        
        loadContent();
    }, [fetchResources, searchQuery]); // Note: In a real app we might decouple offset from search, but following constraints

    const handleSearchChange = (e) => {
        const query = e.target.value;
        setSearchQuery(query);
        
        if (searchTimeoutRef.current) {
            clearTimeout(searchTimeoutRef.current);
        }
        
        searchTimeoutRef.current = setTimeout(async () => {
            setLoading(true);
            try {
                const scored = await searchScoredFeed(fetchResources, query);
                setResources(scored);
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        }, 300);
    };

    useEffect(() => {
        let resolvedUid = null;
        getResolvedUserId().then(id => {
            resolvedUid = id;
        }).catch(console.error);

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    const resourceId = entry.target.dataset.resourceId;
                    const userId = resolvedUid;
                    if (resourceId && userId && !viewedThisSession.has(resourceId)) {
                        viewedThisSession.add(resourceId);
                        
                        const resource = resourcesRef.current.find(r => r.id === resourceId);
                        if (resource) {
                            recordView(resource);
                        }

                        window.electron.invoke('log-resource-event', {
                            userId,
                            resourceId,
                            eventType: 'view'
                        }).catch(console.error);
                        observer.unobserve(entry.target);
                    }
                }
            });
        }, { threshold: 0.5 });

        // Set up a MutationObserver to observe thumbnail cards as they are added to the DOM dynamically
        const gridObserver = new MutationObserver(() => {
            const cards = document.querySelectorAll('[data-resource-id]');
            cards.forEach(card => observer.observe(card));
        });

        // Assuming the grid will be rendered inside the main container
        const container = document.querySelector('.resource-library-container');
        if (container) {
            gridObserver.observe(container, { childList: true, subtree: true });
        } else {
            // Fallback to body if container isn't found
            gridObserver.observe(document.body, { childList: true, subtree: true });
        }

        // Attach to any existing ones at mount
        document.querySelectorAll('[data-resource-id]').forEach(card => observer.observe(card));

        return () => {
            observer.disconnect();
            gridObserver.disconnect();
        };
    }, []);

    useEffect(() => {
        startTracking();
        startSyncScheduler();
        
        return () => {
            flushSync();
            stopSyncScheduler();
            stopTracking();
        };
    }, []);

    // Theme Variables
    const libBg = theme.libBg || '#1e1e1e';

    return (
        <div className="resource-library-container flex flex-col h-full text-white" style={{ backgroundColor: libBg }}>
            {/* Header */}
            <div className="h-14 px-6 border-b border-zinc-800 flex items-center justify-between">
                <div className="w-20" /> {/* Left Spacer */}
                <span className="font-semibold text-lg">Resource Library</span>
            </div>

            <div className="flex-1 overflow-y-auto p-6 max-w-6xl mx-auto w-full">
                {/* Action Bar / Publish Row */}
                <div className="flex items-center justify-between mb-8 pb-6 border-b border-zinc-800/50">
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" size={18} />
                        <input 
                            type="text" 
                            placeholder="Search library..." 
                            value={searchQuery}
                            onChange={handleSearchChange}
                            className="w-80 pl-10 pr-4 py-2 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-zinc-100 focus:outline-none focus:border-zinc-700 transition-colors"
                        />
                    </div>
                    <PublishButton />
                </div>

                {/* Content Section */}
                {resources.length === 0 && !loading ? (
                    <div className="flex flex-col items-center justify-center py-20 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-3xl">
                        <div className="p-4 bg-zinc-900/50 rounded-full mb-4">
                            <LayoutTemplate size={48} className="text-zinc-600" />
                        </div>
                        <h3 className="text-lg font-semibold text-zinc-300 mb-1">No Resources Found</h3>
                        <p className="text-sm max-w-xs text-center">Your library is currently empty. Click Publish to add your first resource.</p>
                    </div>
                ) : (
                    <div className="w-full" ref={gridContainerRef}>
                        <div 
                            style={{
                                display: 'grid',
                                gridTemplateColumns: `repeat(${grid.cols}, ${grid.thumbWidth}px)`,
                                gap: `${grid.gap}px`,
                                justifyContent: grid.isCentered ? 'center' : 'start'
                            }}
                        >
                            {resources.map((res, index) => (
                                <div 
                                    key={res.id} 
                                    data-resource-id={res.id} 
                                    ref={index === resources.length - 1 ? lastResourceElementRef : null}
                                    className="flex flex-col gap-3"
                                >
                                    <div 
                                        style={{ width: grid.thumbWidth, height: grid.thumbHeight }}
                                        className="bg-black rounded-lg overflow-hidden flex-shrink-0 cursor-pointer relative group transition-none"
                                    >
                                        {res.thumbnail_url ? (
                                            <ThumbnailImage thumbnailPath={res.thumbnail_url} alt={res.title} uuid={res.id} />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center text-zinc-700 bg-zinc-900">No Image</div>
                                        )}
                                        <div 
                                            onClick={() => {
                                                window.open(getDriveUrl(res.drive_id), '_blank');
                                                recordDownload(res);
                                            }}
                                            className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                                        >
                                            <span className="text-white text-sm font-medium">View Resource</span>
                                        </div>
                                    </div>
                                    <div style={{ width: grid.thumbWidth }}>
                                        <h4 className="font-medium text-[13px] text-zinc-200 truncate">{res.title}</h4>
                                        <p className="text-xs text-zinc-500 truncate">{res.category || 'Uncategorized'}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
                
                {loading && (
                    <div className="flex justify-center py-8">
                        <Loader2 className="animate-spin text-zinc-500" />
                    </div>
                )}
            </div>
            <ProfileDebugPanel />
        </div>
    );
}
