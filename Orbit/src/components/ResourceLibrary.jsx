import React, { useEffect, useState, useRef, useCallback } from 'react';
import { LayoutTemplate, Loader2 } from 'lucide-react';
import { getTheme } from '../utils/store';
import PublishButton from './PublishButton';
import { supabase } from '../supabaseClient';
import { getDriveUrl } from '../utils/driveUtils';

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

export default function ResourceLibrary() {
    const theme = getTheme();
    const [resources, setResources] = useState([]);
    const [offset, setOffset] = useState(0);
    const [loading, setLoading] = useState(false);
    const [hasMore, setHasMore] = useState(true);

    const observerRef = useRef();
    const lastResourceElementRef = useCallback(node => {
        if (loading) return;
        if (observerRef.current) observerRef.current.disconnect();
        observerRef.current = new IntersectionObserver(entries => {
            if (entries[0].isIntersecting && hasMore) {
                setOffset(prev => prev + 20);
            }
        });
        if (node) observerRef.current.observe(node);
    }, [loading, hasMore]);

    useEffect(() => {
        const fetchResources = async () => {
            setLoading(true);
            try {
                const { data: { user } } = await supabase.auth.getUser();
                if (!user) return; // Prevent fetch if no user is found

                const res = await window.electron.invoke('get-home-feed', { 
                    offset, 
                    userId: user.id 
                });
                console.log('[ResourceLibrary] get-home-feed result:', res);
                if (res.success && res.resources) {
                    setResources(prev => {
                        // Prevent duplicates from React strict mode
                        const existingIds = new Set(prev.map(r => r.id));
                        const newResources = res.resources.filter(r => !existingIds.has(r.id));
                        return [...prev, ...newResources];
                    });
                    setHasMore(res.resources.length === 20);
                }
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        fetchResources();
    }, [offset]);

    useEffect(() => {
        let authSession = null;
        supabase.auth.getSession().then(({ data: { session } }) => {
            authSession = session;
        });

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    const resourceId = entry.target.dataset.resourceId;
                    const userId = authSession?.user?.id;
                    if (resourceId && userId && !viewedThisSession.has(resourceId)) {
                        viewedThisSession.add(resourceId);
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
                <div className="flex items-center justify-end mb-8 pb-6 border-b border-zinc-800/50">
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
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-6">
                        {resources.map((res, index) => (
                            <div 
                                key={res.id} 
                                data-resource-id={res.id} 
                                ref={index === resources.length - 1 ? lastResourceElementRef : null}
                                className="flex flex-col gap-2"
                            >
                                <div className="w-[230px] h-[138px] bg-black rounded-lg overflow-hidden flex-shrink-0 cursor-pointer relative group">
                                    {res.thumbnail_url ? (
                                        <ThumbnailImage thumbnailPath={res.thumbnail_url} alt={res.title} uuid={res.id} />
                                    ) : (
                                        <div className="w-full h-full flex items-center justify-center text-zinc-700 bg-zinc-900">No Image</div>
                                    )}
                                    <div 
                                        onClick={() => window.open(getDriveUrl(res.drive_id), '_blank')}
                                        className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                                    >
                                        <span className="text-white text-sm font-medium">View Resource</span>
                                    </div>
                                </div>
                                <div className="w-[230px]">
                                    <h4 className="font-medium text-zinc-200 truncate">{res.title}</h4>
                                    <p className="text-xs text-zinc-500 truncate">{res.category || 'Uncategorized'}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
                
                {loading && (
                    <div className="flex justify-center py-8">
                        <Loader2 className="animate-spin text-zinc-500" />
                    </div>
                )}
            </div>
        </div>
    );
}
