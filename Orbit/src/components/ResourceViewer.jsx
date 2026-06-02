/**
 * ResourceViewer — full-screen glassmorphic overlay for viewing library resources.
 *
 * Strategy:
 *   - PDFs:   Always download first (auto-triggered), then render from local file://.
 *             orbit-stream:// is NOT used for PDFs (public download URL returns HTML
 *             interstitials that PDF.js cannot parse).
 *   - Videos: Use orbit-stream:// for streaming; fall back to downloaded file://.
 *   - Images: Same as video.
 *   - Other:  Prompt to download.
 *
 * Props:
 *   resource       object  — resource row from resourceCache (id, drive_id, title, …)
 *   onClose        func    — called when the user closes the viewer
 *   downloadRecord object  — existing download row from downloads table (or null)
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
    X, Download, CheckCircle, AlertCircle, ExternalLink,
    FileText, Film, Image, File, Loader2,
    ThumbsUp, ThumbsDown, UserPlus, UserMinus
} from 'lucide-react';
import ResourcePDFViewer from './ResourcePDFViewer';
import PublisherInfoPanel from './PublisherInfoPanel';
import { recordViewComplete } from '../utils/interestDelta';

const { ipcRenderer } = window.require('electron');

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getMimeCategory(mime) {
    if (!mime) return 'unknown';
    if (mime === 'application/pdf') return 'pdf';
    if (mime.startsWith('video/'))  return 'video';
    if (mime.startsWith('image/'))  return 'image';
    return 'other';
}

function resolveMimeType(resource) {
    if (resource?.mime_type) return resource.mime_type;
    if (resource?.mimeType)  return resource.mimeType;
    const cat = (resource?.category || '').toLowerCase();
    if (cat.includes('video'))                              return 'video/mp4';
    if (cat.includes('image') || cat.includes('photo'))     return 'image/jpeg';
    if (cat.includes('pdf') || cat.includes('document') || cat.includes('notes')) return 'application/pdf';
    return 'application/pdf'; // safe default for a study app
}

function MimeIcon({ mimeType, size = 40 }) {
    const cat = getMimeCategory(mimeType);
    const cls = 'opacity-60';
    if (cat === 'pdf')   return <FileText size={size} className={cls} />;
    if (cat === 'video') return <Film     size={size} className={cls} />;
    if (cat === 'image') return <Image    size={size} className={cls} />;
    return <File size={size} className={cls} />;
}

// Circular SVG progress ring
function ProgressRing({ pct, size = 52, stroke = 4 }) {
    const r    = (size - stroke) / 2;
    const circ = 2 * Math.PI * r;
    const dash = pct == null ? 0 : (pct / 100) * circ;
    return (
        <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
            <circle cx={size / 2} cy={size / 2} r={r}
                fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={stroke} />
            <circle cx={size / 2} cy={size / 2} r={r}
                fill="none" stroke="#6366f1" strokeWidth={stroke}
                strokeDasharray={`${dash} ${circ}`}
                strokeLinecap="round"
                style={{ transition: 'stroke-dasharray 0.25s ease' }} />
        </svg>
    );
}

// ─── Download engine (shared hook) ───────────────────────────────────────────

/**
 * useDownload — manages a download for a single resource.
 * Returns { state, progress, filePath, error, trigger, cancel }
 * state: 'idle' | 'downloading' | 'done' | 'error'
 */
function useDownload(resource, existingRecord) {
    const [state,    setState]    = useState(existingRecord ? 'done' : 'idle');
    const [progress, setProgress] = useState(null);
    const [filePath, setFilePath] = useState(existingRecord?.file_path || null);
    const [error,    setError]    = useState(null);
    const listenerRef = useRef(null);

    useEffect(() => {
        if (existingRecord) {
            setState('done');
            setFilePath(existingRecord.file_path);
        }
    }, [existingRecord]);

    const cleanup = useCallback(() => {
        if (listenerRef.current) {
            ipcRenderer.removeListener('download-progress', listenerRef.current);
            listenerRef.current = null;
        }
    }, []);
    useEffect(() => cleanup, [cleanup]);

    const trigger = useCallback(async () => {
        if (state === 'downloading' || state === 'done') return;
        setState('downloading');
        setProgress(0);
        setError(null);

        listenerRef.current = (_e, data) => {
            if (data.resourceId !== resource.id) return;
            if (data.status === 'progress') {
                setProgress(data.progress ?? null);
            } else if (data.status === 'complete') {
                setProgress(100);
                setState('done');
                setFilePath(data.filePath);
                cleanup();
            } else if (data.status === 'error') {
                setState('error');
                setError(data.error || 'Download failed');
                cleanup();
            }
        };

        ipcRenderer.on('download-progress', listenerRef.current);

        await ipcRenderer.invoke('download-resource', {
            resourceId:  resource.id,
            driveFileId: resource.drive_id,
            title:       resource.title,
            mimeType:    resolveMimeType(resource),
            publisherId: resource.publisher_id,
        });
    }, [state, resource, cleanup]);

    return { state, progress, filePath, error, trigger };
}

// ─── Main Component ────────────────────────────────────────────────────────────

export default function ResourceViewer({ 
    resource, 
    onClose, 
    downloadRecord,
    onLike,
    onDislike,
    onFollow,
    onUnfollow,
    displayStats = { views: 0, likes: 0, dislikes: 0 },
    isFollowing = false,
    userReactions = {},
    publisherName = ''
}) {
    const mimeType = resolveMimeType(resource);
    const cat      = getMimeCategory(mimeType);

    const dl = useDownload(resource, downloadRecord);
    const [showPublisherPanel, setShowPublisherPanel] = useState(false);
    const mountTimeRef = useRef(Date.now());

    const userReaction = userReactions[resource?.id] || null;

    // Report time spent when closed
    useEffect(() => {
        const start = mountTimeRef.current;
        return () => {
            const duration = Date.now() - start;
            if (resource) {
                recordViewComplete(resource, duration, 0); // 0 maxScrollDepth as it's hard to track in native embed
            }
        };
    }, [resource]);

    // For PDFs: auto-trigger download when viewer opens (if not already downloaded)
    useEffect(() => {
        if (cat === 'pdf' && dl.state === 'idle') {
            dl.trigger();
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // only on mount

    // Close on Escape
    useEffect(() => {
        const h = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', h);
        return () => window.removeEventListener('keydown', h);
    }, [onClose]);

    if (!resource) return null;

    // ── Content renderers ─────────────────────────────────────────────────────

    const renderPDF = () => {
        // Downloading
        if (dl.state === 'idle' || dl.state === 'downloading') {
            return (
                <div className="flex-1 flex flex-col items-center justify-center gap-6">
                    <div className="relative flex items-center justify-center">
                        <ProgressRing pct={dl.progress} size={80} stroke={5} />
                        <span className="absolute text-sm font-semibold text-white">
                            {dl.progress != null ? `${dl.progress}%` : '…'}
                        </span>
                    </div>
                    <div className="text-center">
                        <p className="text-sm font-medium text-zinc-200">Preparing PDF…</p>
                        <p className="text-xs text-zinc-500 mt-1">Downloading to your device for secure rendering</p>
                    </div>
                </div>
            );
        }

        // Error
        if (dl.state === 'error') {
            return (
                <div className="flex-1 flex flex-col items-center justify-center gap-4 text-red-400">
                    <AlertCircle size={48} />
                    <p className="text-sm">{dl.error}</p>
                    <button
                        onClick={dl.trigger}
                        className="px-4 py-2 rounded-lg text-xs bg-red-500/20 border border-red-500/30 hover:bg-red-500/30 transition-all"
                    >
                        Retry
                    </button>
                </div>
            );
        }

        // Done — render from local file
        const localSrc = `file://${dl.filePath.replace(/\\/g, '/')}`;
        return (
            <div className="flex-1 overflow-hidden flex flex-col">
                <ResourcePDFViewer src={localSrc} onClose={onClose} />
            </div>
        );
    };

    const renderVideo = () => {
        const src = dl.filePath
            ? `file://${dl.filePath.replace(/\\/g, '/')}`
            : `orbit-stream://${resource.drive_id}`;
        return (
            <div className="flex-1 flex items-center justify-center bg-black">
                <video
                    src={src}
                    controls
                    autoPlay={false}
                    className="max-w-full max-h-full rounded-lg shadow-2xl"
                    style={{ maxHeight: 'calc(100vh - 120px)' }}
                />
            </div>
        );
    };

    const renderImage = () => {
        const src = dl.filePath
            ? `file://${dl.filePath.replace(/\\/g, '/')}`
            : `orbit-stream://${resource.drive_id}`;
        return (
            <div className="flex-1 flex items-center justify-center bg-black/60 p-8">
                <img
                    src={src}
                    alt={resource.title}
                    className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                    style={{ maxHeight: 'calc(100vh - 120px)' }}
                />
            </div>
        );
    };

    const renderOther = () => (
        <div className="flex-1 flex flex-col items-center justify-center gap-6 text-zinc-300">
            <MimeIcon mimeType={mimeType} size={80} />
            <p className="text-sm text-zinc-400">Download this file to open it with your system application.</p>
            {dl.state === 'done' && (
                <button
                    onClick={() => ipcRenderer.invoke('open-downloaded-file', { filePath: dl.filePath })}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold
                               bg-indigo-500/20 text-indigo-300 border border-indigo-500/30
                               hover:bg-indigo-500/30 transition-all"
                >
                    <CheckCircle size={15} />
                    Open with system app
                </button>
            )}
        </div>
    );

    const renderContent = () => {
        if (!resource.drive_id) {
            return (
                <div className="flex-1 flex items-center justify-center text-zinc-500">
                    <p>No Drive file ID for this resource.</p>
                </div>
            );
        }
        if (cat === 'pdf')   return renderPDF();
        if (cat === 'video') return renderVideo();
        if (cat === 'image') return renderImage();
        return renderOther();
    };

    // ── Top bar download button ───────────────────────────────────────────────

    const renderDownloadBtn = () => {
        if (dl.state === 'done') {
            return (
                <button
                    onClick={() => ipcRenderer.invoke('open-downloaded-file', { filePath: dl.filePath })}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold
                               bg-emerald-500/20 text-emerald-400 border border-emerald-500/30
                               hover:bg-emerald-500/30 transition-all"
                    title="Open file with system app"
                >
                    <CheckCircle size={13} />
                    Saved
                </button>
            );
        }
        if (dl.state === 'downloading') {
            return (
                <div className="flex items-center gap-2 px-3 py-1.5">
                    <ProgressRing pct={dl.progress} size={22} stroke={2.5} />
                    <span className="text-xs text-zinc-400">
                        {dl.progress != null ? `${dl.progress}%` : 'Downloading…'}
                    </span>
                </div>
            );
        }
        if (dl.state === 'error') {
            return (
                <button
                    onClick={dl.trigger}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold
                               bg-red-500/20 text-red-400 border border-red-500/30
                               hover:bg-red-500/30 transition-all"
                >
                    <AlertCircle size={13} />
                    Retry
                </button>
            );
        }
        // idle (non-PDF; PDFs auto-download)
        return (
            <button
                onClick={dl.trigger}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold
                           bg-white/10 text-white border border-white/20
                           hover:bg-white/20 transition-all"
            >
                <Download size={13} />
                Download
            </button>
        );
    };

    return (
        <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-8"
            style={{
                background: 'rgba(0,0,0,0.6)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
            }}
            onClick={onClose}
        >
            <div 
                className="flex flex-col bg-[#0c0c12] rounded-xl overflow-hidden shadow-2xl border border-white/10"
                style={{ width: '100%', maxWidth: '1000px', height: '100%', maxHeight: '85vh' }}
                onClick={e => e.stopPropagation()}
            >
            {/* ── Top bar ── */}
            <div
                className="flex items-center gap-3 px-5 py-2.5 border-b border-white/8 flex-shrink-0"
                style={{ background: 'rgba(12, 12, 18, 0.98)' }}
            >
                <MimeIcon mimeType={mimeType} size={18} />

                <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-semibold text-white truncate leading-tight">
                        {resource.title || 'Untitled Resource'}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                        {resource.publisher_id && (
                            <button 
                                onClick={() => setShowPublisherPanel(true)}
                                className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300 hover:underline truncate"
                            >
                                {publisherName || 'Unknown Publisher'}
                            </button>
                        )}
                        {resource.publisher_id && <span className="text-[10px] text-zinc-600">·</span>}
                        <p className="text-[11px] text-zinc-500 leading-tight">{mimeType}</p>
                        <span className="text-[10px] text-zinc-600">·</span>
                        <p className="text-[11px] text-zinc-400">
                            {displayStats.views} views • {displayStats.likes} likes • {displayStats.dislikes} dislikes
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                    
                    {/* Social Actions */}
                    <div className="flex items-center gap-1 mr-2 border-r border-white/10 pr-3">
                        <button
                            onClick={() => onLike(resource)}
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs transition-all ${
                                userReaction === 'like' 
                                ? 'bg-indigo-500/30 text-indigo-300 border border-indigo-500/50' 
                                : 'text-zinc-400 hover:bg-indigo-500/20 hover:text-indigo-400 border border-transparent'
                            }`}
                            title="Like"
                        >
                            <ThumbsUp size={14} />
                        </button>
                        <button
                            onClick={() => onDislike(resource)}
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs transition-all ${
                                userReaction === 'dislike' 
                                ? 'bg-red-500/30 text-red-300 border border-red-500/50' 
                                : 'text-zinc-400 hover:bg-red-500/20 hover:text-red-400 border border-transparent'
                            }`}
                            title="Dislike"
                        >
                            <ThumbsDown size={14} />
                        </button>

                        {resource.publisher_id && (
                            <button
                                onClick={() => isFollowing ? onUnfollow(resource.publisher_id) : onFollow(resource.publisher_id)}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all ml-1 border ${
                                    isFollowing 
                                        ? 'bg-zinc-800/80 text-zinc-300 border-zinc-700 hover:bg-red-500/20 hover:text-red-400 hover:border-red-500/30'
                                        : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20'
                                }`}
                            >
                                {isFollowing ? <UserMinus size={13} /> : <UserPlus size={13} />}
                                {isFollowing ? 'Following' : 'Follow'}
                            </button>
                        )}
                    </div>

                    {renderDownloadBtn()}

                    <button
                        onClick={() => {
                            const { shell } = window.require('electron');
                            shell.openExternal(`https://drive.google.com/file/d/${resource.drive_id}/view`);
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-zinc-400
                                   border border-white/10 hover:bg-white/10 hover:text-white transition-all"
                        title="Open in browser"
                    >
                        <ExternalLink size={12} />
                        Browser
                    </button>

                    <button
                        onClick={onClose}
                        className="flex items-center justify-center w-7 h-7 rounded-lg
                                   text-zinc-400 hover:text-white hover:bg-white/10 transition-all"
                    >
                        <X size={16} />
                    </button>
                </div>
            </div>

            {/* ── Content ── */}
            <div className="flex-1 overflow-hidden flex flex-col relative">
                {renderContent()}
                
                {/* Publisher Info Panel Overlay */}
                {showPublisherPanel && resource.publisher_id && (
                    <PublisherInfoPanel 
                        publisherId={resource.publisher_id} 
                        publisherName={publisherName}
                        onClose={() => setShowPublisherPanel(false)} 
                    />
                )}
            </div>
        </div>
        </div>
    );
}
