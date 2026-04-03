import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Upload, X, ImageIcon, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { connectGoogleDrive } from '../utils/driveAuth';

const THUMBNAIL_MAX_WIDTH  = 230;
const THUMBNAIL_MAX_HEIGHT = 138;

// ── Inline spinner (no extra dep) ───────────────────────────────────────────
function Spinner({ size = 18, className = '' }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            className={`animate-spin ${className}`}
            style={{ flexShrink: 0 }}
        >
            <circle
                cx="12" cy="12" r="10"
                stroke="currentColor" strokeWidth="3" strokeOpacity="0.25"
            />
            <path
                d="M12 2a10 10 0 0 1 10 10"
                stroke="currentColor" strokeWidth="3" strokeLinecap="round"
            />
        </svg>
    );
}

export default function PublishModal({ isOpen, onClose }) {

    // ── form ────────────────────────────────────────────────────────────────
    const [publishTitle,    setPublishTitle]    = useState('');
    const [publishDesc,     setPublishDesc]     = useState('');
    const [publishFilePath, setPublishFilePath] = useState('');
    const [thumbnailPath,   setThumbnailPath]   = useState('');
    const [thumbnailPreview,setThumbnailPreview]= useState('');
    const [thumbnailError,  setThumbnailError]  = useState('');
    const [category,        setCategory]        = useState('');
    const [tags,            setTags]            = useState([]);
    const [tagInput,        setTagInput]        = useState('');

    // ── auth / preflight ────────────────────────────────────────────────────
    const [authSession,     setAuthSession]     = useState(null);
    const [publisherTokens, setPublisherTokens] = useState(null);
    const [isChecking,      setIsChecking]      = useState(true);
    const [globalMsg,       setGlobalMsg]       = useState('');

    // ── publish progress ────────────────────────────────────────────────────
    // progressSteps: { [stepNum]: { message, status: 'active'|'done'|'error' } }
    const [isPublishing,        setIsPublishing]        = useState(false);
    const [progressSteps,       setProgressSteps]       = useState({});
    const [progressTotal,       setProgressTotal]       = useState(5);
    const [progressCurrentStep, setProgressCurrentStep] = useState(0);

    const stepsEndRef = useRef(null);

    // ── helpers ─────────────────────────────────────────────────────────────
    const showMsg = (msg) => {
        setGlobalMsg(msg);
        setTimeout(() => setGlobalMsg(''), 4000);
    };

    const resetProgress = useCallback(() => {
        setIsPublishing(false);
        setProgressSteps({});
        setProgressCurrentStep(0);
    }, []);

    const resetForm = useCallback(() => {
        setPublishTitle('');
        setPublishDesc('');
        setPublishFilePath('');
        setThumbnailPath('');
        setThumbnailPreview('');
        setThumbnailError('');
        setCategory('');
        setTags([]);
        setTagInput('');
        setIsChecking(true);
        resetProgress();
    }, [resetProgress]);

    // ── preflight ────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!isOpen) { resetForm(); return; }

        let mounted = true;

        async function performPreFlight() {
            try {
                const { data: { session } } = await supabase.auth.getSession();
                if (!mounted) return;

                if (!session?.user?.id) {
                    showMsg('Please sign in to Orbit to publish resources.');
                    setIsChecking(false);
                    return;
                }

                setAuthSession(session);

                const { data: tokenData } = await supabase
                    .from('publisher_tokens')
                    .select('drive_access_token, drive_refresh_token, token_expiry')
                    .eq('user_id', session.user.id)
                    .maybeSingle();

                if (!mounted) return;

                if (tokenData) {
                    setPublisherTokens({
                        access_token:  tokenData.drive_access_token,
                        refresh_token: tokenData.drive_refresh_token,
                        token_expiry:  tokenData.token_expiry,
                    });
                    setIsChecking(false);
                } else {
                    showMsg('Please authorise Google Drive to publish.');
                    setIsChecking(false);
                    onClose();
                    connectGoogleDrive();
                }
            } catch {
                if (mounted) { showMsg('Error checking credentials.'); setIsChecking(false); }
            }
        }

        performPreFlight();
        return () => { mounted = false; };
    }, [isOpen, onClose, resetForm]);

    // ── publish-progress IPC listener ────────────────────────────────────────
    useEffect(() => {
        if (!isOpen) return;

        const unsub = window.electron.on('publish-progress', (data) => {
            const { step, total, message, status } = data;

            setProgressTotal(total);
            setProgressCurrentStep(step);
            setProgressSteps(prev => ({ ...prev, [step]: { message, status } }));

            // Scroll step list into view
            setTimeout(() => stepsEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);

            if (status === 'done' && step === total) {
                // Success — auto-close after 2 s
                setTimeout(() => { resetForm(); onClose(); }, 2000);
            }

            if (status === 'error') {
                // Reset progress and return to form after 2 s
                setTimeout(() => resetProgress(), 2000);
            }
        });

        return () => { if (typeof unsub === 'function') unsub(); };
    }, [isOpen, onClose, resetForm, resetProgress]);

    // ── thumbnail helpers ────────────────────────────────────────────────────
    const handleThumbnailSelect = async (filePath) => {
        if (!filePath) return;
        setThumbnailError('');
        setThumbnailPath(filePath);
        setThumbnailPreview('');
        const previewRes = await window.electron.invoke('read-file-as-base64', { filePath });
        if (previewRes.success) {
            setThumbnailPreview(previewRes.dataUrl);
        } else {
            setThumbnailError('Could not load preview: ' + previewRes.error);
        }
    };

    const clearThumbnail = () => {
        setThumbnailPath('');
        setThumbnailPreview('');
        setThumbnailError('');
    };

    // ── publish ──────────────────────────────────────────────────────────────
    const handlePublish = async () => {
        setIsPublishing(true);
        setProgressSteps({});
        setProgressCurrentStep(0);

        try {
            const result = await window.electron.invoke('publish-resource', {
                filePath:       publishFilePath,
                thumbnailPath:  thumbnailPath || null,
                title:          publishTitle.trim(),
                description:    publishDesc.trim() || null,
                category,
                tags,
                publisherTokens,
                publisherId:    authSession.user.id,
                accessToken:    authSession.access_token,
            });

            // If the IPC returned an error before any progress events were sent,
            // surface it directly (e.g. bad credentials check at the start of handler).
            if (!result.success) {
                throw new Error(result.error || 'Publish failed');
            }
            // Happy path: the final 'done' progress event triggers auto-close.
        } catch (err) {
            console.error('[Publish]', err);

            if (err.message.includes('invalid_grant') || err.message.includes('No access, refresh token')) {
                showMsg('Google Drive reconnect required. Initialising...');
                onClose();
                connectGoogleDrive();
                return;
            }

            // If progress already started, inject an error step.
            setProgressSteps(prev => {
                const keys = Object.keys(prev).map(Number);
                const lastStep = keys.length > 0 ? Math.max(...keys) : 1;
                return { ...prev, [lastStep]: { message: err.message, status: 'error' } };
            });

            // Return to form after 2 s
            setTimeout(() => resetProgress(), 2000);
        }
    };

    // ── guards ───────────────────────────────────────────────────────────────
    if (!isOpen) return null;

    if (isChecking) {
        return (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 flex flex-col items-center gap-3">
                    <Spinner size={24} className="text-blue-500" />
                    <p className="text-zinc-400 font-medium">Checking Credentials...</p>
                </div>
            </div>
        );
    }

    if (!authSession?.user?.id) {
        return (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 text-center shadow-xl">
                    <h3 className="text-xl font-bold mb-3 text-white">Sign In Required</h3>
                    <p className="text-zinc-400 mb-6 mx-auto max-w-sm">
                        You need to sign into your Orbit account to publish resources.
                    </p>
                    <button
                        onClick={onClose}
                        className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors font-medium"
                    >
                        Close
                    </button>
                    {globalMsg && <div className="mt-4 text-amber-500 text-sm">{globalMsg}</div>}
                </div>
            </div>
        );
    }

    // ── derived progress values ───────────────────────────────────────────────
    const sortedSteps = Object.entries(progressSteps)
        .map(([k, v]) => ({ step: Number(k), ...v }))
        .sort((a, b) => a.step - b.step);

    const progressPercent = progressTotal > 0
        ? Math.min(100, Math.round((progressCurrentStep / progressTotal) * 100))
        : 0;

    const lastStatus  = sortedSteps.length > 0 ? sortedSteps[sortedSteps.length - 1].status : null;
    const isSuccess   = lastStatus === 'done'  && progressCurrentStep === progressTotal;
    const isError     = lastStatus === 'error';

    const canSubmit = !isPublishing && 
        publishTitle.trim() && 
        publishFilePath && 
        !thumbnailError &&
        category &&
        tags.length >= 3;

    const CATEGORIES = [
        'UI Kit', 'Icon Set', 'Font', 'Illustration', 'Photo', 'Video',
        'Code', 'Template', '3D Asset', 'Audio', 'Document', 'Other'
    ];

    const handleAddTag = (e) => {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            const val = tagInput.trim().toLowerCase();
            if (val && !tags.includes(val) && tags.length < 10) {
                setTags([...tags, val]);
                setTagInput('');
            }
        }
    };

    const removeTag = (index) => {
        setTags(tags.filter((_, i) => i !== index));
    };

    return (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-[#18181b] border border-zinc-800 rounded-2xl w-full max-w-lg p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">

                {/* ═══════════════════════════════════════════════
                    PROGRESS PANEL — shown while publishing
                ═══════════════════════════════════════════════ */}
                {isPublishing && (
                    <div className="flex flex-col gap-5">

                        {/* Header */}
                        <div>
                            <h3 className={`text-2xl font-bold ${
                                isSuccess ? 'text-emerald-400' :
                                isError   ? 'text-red-400'     : 'text-white'
                            }`}>
                                {isSuccess ? 'Published!' : isError ? 'Publish Failed' : 'Publishing…'}
                            </h3>
                            <p className="text-zinc-500 text-sm mt-1">
                                {isSuccess
                                    ? 'Your resource is now live in the Orbit library.'
                                    : isError
                                        ? 'Something went wrong. Returning to form…'
                                        : 'Please keep this window open.'}
                            </p>
                        </div>

                        {/* Fill bar */}
                        <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                            <div
                                className={`h-full rounded-full transition-all duration-500 ease-out ${
                                    isError   ? 'bg-red-500'     :
                                    isSuccess ? 'bg-emerald-500' : 'bg-blue-500'
                                }`}
                                style={{ width: `${progressPercent}%` }}
                            />
                        </div>

                        {/* Step list */}
                        <div className="flex flex-col gap-2.5 min-h-[80px]">
                            {sortedSteps.length === 0 && (
                                <div className="flex items-center gap-3 text-zinc-500">
                                    <Spinner size={16} className="text-blue-400" />
                                    <span className="text-sm">Starting…</span>
                                </div>
                            )}

                            {sortedSteps.map(({ step, message, status }) => (
                                <div key={step} className="flex items-start gap-3">
                                    <span className="mt-0.5" style={{ flexShrink: 0 }}>
                                        {status === 'done'  && <CheckCircle2 size={16} className="text-emerald-400" />}
                                        {status === 'active' && <Spinner     size={16} className="text-blue-400" />}
                                        {status === 'error'  && <AlertCircle size={16} className="text-red-400"  />}
                                    </span>
                                    <span className={`text-sm leading-snug ${
                                        status === 'active' ? 'text-white font-medium' :
                                        status === 'error'  ? 'text-red-400'           : 'text-zinc-400'
                                    }`}>
                                        {message}
                                    </span>
                                </div>
                            ))}

                            <div ref={stepsEndRef} />
                        </div>

                        {/* Step counter */}
                        <p className="text-xs text-zinc-600 text-right tabular-nums">
                            {progressCurrentStep} / {progressTotal}
                        </p>
                    </div>
                )}

                {/* ═══════════════════════════════════════════════
                    FORM — shown when not publishing
                ═══════════════════════════════════════════════ */}
                {!isPublishing && (
                    <>
                        <h3 className="text-2xl font-bold mb-1 text-white">Publish Resource</h3>
                        <p className="text-zinc-500 text-sm mb-6 pb-4 border-b border-zinc-800/50">
                            Share your resource with the global Orbit library.
                        </p>

                        <div className="space-y-5">

                            {/* Title */}
                            <div>
                                <label className="block text-sm font-medium text-zinc-300 mb-1">
                                    Title <span className="text-red-400">*</span>
                                </label>
                                <input
                                    type="text"
                                    value={publishTitle}
                                    onChange={(e) => setPublishTitle(e.target.value)}
                                    placeholder="e.g. Physics Formula Sheet"
                                    className="w-full bg-black border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-600 focus:outline-none focus:border-blue-500/60 transition-colors"
                                    autoFocus
                                />
                            </div>

                            {/* Description */}
                            <div>
                                <label className="block text-sm font-medium text-zinc-300 mb-1">
                                    Description{' '}
                                    <span className="text-zinc-600 text-xs font-normal">(optional)</span>
                                </label>
                                <textarea
                                    value={publishDesc}
                                    onChange={(e) => setPublishDesc(e.target.value)}
                                    placeholder="Briefly describe what this resource contains..."
                                    className="w-full bg-black border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-600 min-h-[90px] resize-none focus:outline-none focus:border-blue-500/60 transition-colors"
                                />
                            </div>

                            {/* Category */}
                            <div>
                                <label className="block text-sm font-medium text-zinc-300 mb-1">
                                    Category <span className="text-red-400">*</span>
                                </label>
                                <select
                                    value={category}
                                    onChange={(e) => setCategory(e.target.value)}
                                    className="w-full bg-black border border-zinc-800 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-blue-500/60 transition-colors appearance-none"
                                >
                                    <option value="" disabled className="text-zinc-600">Select a category...</option>
                                    {CATEGORIES.map(cat => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                </select>
                            </div>

                            {/* Tags */}
                            <div>
                                <label className="block text-sm font-medium text-zinc-300 mb-1">
                                    Tags <span className="text-red-400">*</span>
                                    <span className="text-zinc-600 text-xs font-normal ml-2">
                                        (min 3, max 10. Press Enter or comma to add)
                                    </span>
                                </label>
                                <div className="min-h-[46px] w-full bg-black border border-zinc-800 rounded-lg p-2 focus-within:border-blue-500/60 transition-colors flex flex-wrap gap-2 items-center">
                                    {tags.map((tag, idx) => (
                                        <span key={`${tag}-${idx}`} className="bg-zinc-800 text-zinc-100 px-2 py-1 rounded-md text-xs flex items-center gap-1.5 border border-zinc-700">
                                            {tag}
                                            <button
                                                type="button"
                                                onClick={() => removeTag(idx)}
                                                className="hover:text-red-400 transition-colors"
                                            >
                                                <X size={12} />
                                            </button>
                                        </span>
                                    ))}
                                    {tags.length < 10 && (
                                        <input
                                            type="text"
                                            value={tagInput}
                                            onChange={(e) => setTagInput(e.target.value)}
                                            onKeyDown={handleAddTag}
                                            placeholder={tags.length < 3 ? `Enter at least ${3 - tags.length} more...` : "Add tags..."}
                                            className="flex-1 bg-transparent border-none outline-none text-sm text-white placeholder-zinc-600 min-w-[120px]"
                                        />
                                    )}
                                </div>
                                {tags.length < 3 && tags.length > 0 && (
                                    <p className="mt-1.5 text-[10px] text-amber-500/80 uppercase tracking-wider font-semibold">
                                        Fewer than 3 tags
                                    </p>
                                )}
                            </div>

                            {/* Content File */}
                            <div>
                                <label className="block text-sm font-medium text-zinc-300 mb-1">
                                    Content File <span className="text-red-400">*</span>
                                </label>
                                <div className="flex items-center gap-3">
                                    <button
                                        onClick={async () => {
                                            const p = await window.electron.invoke('dialog:openFile');
                                            if (p) setPublishFilePath(p);
                                        }}
                                        className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg text-sm font-medium transition-colors"
                                    >
                                        Select File
                                    </button>
                                    <span className="text-xs text-zinc-500 truncate flex-1">
                                        {publishFilePath
                                            ? publishFilePath.split(/[/\\]/).pop()
                                            : 'No file selected'}
                                    </span>
                                </div>
                            </div>

                            {/* Thumbnail */}
                            <div>
                                <label className="block text-sm font-medium text-zinc-300 mb-1">
                                    Thumbnail{' '}
                                    <span className="text-zinc-600 text-xs font-normal">
                                        (optional — max {THUMBNAIL_MAX_WIDTH}×{THUMBNAIL_MAX_HEIGHT}px, PNG/JPG/WebP)
                                    </span>
                                </label>

                                {thumbnailPreview ? (
                                    <div className="relative inline-block">
                                        <img
                                            src={thumbnailPreview}
                                            alt="Thumbnail preview"
                                            className="rounded-lg border border-zinc-700 object-cover"
                                            style={{ width: THUMBNAIL_MAX_WIDTH, height: THUMBNAIL_MAX_HEIGHT }}
                                        />
                                        <button
                                            onClick={clearThumbnail}
                                            className="absolute -top-2 -right-2 bg-zinc-800 hover:bg-red-600 border border-zinc-600 rounded-full p-1 transition-colors"
                                            title="Remove thumbnail"
                                        >
                                            <X size={12} className="text-white" />
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        onClick={async () => {
                                            const p = await window.electron.invoke('dialog:openImageFile');
                                            if (p) await handleThumbnailSelect(p);
                                        }}
                                        className="flex items-center gap-3 w-full border border-dashed border-zinc-700 hover:border-zinc-500 rounded-lg px-4 py-5 text-zinc-500 hover:text-zinc-300 transition-colors"
                                    >
                                        <ImageIcon size={20} />
                                        <span className="text-sm">Click to select thumbnail image</span>
                                    </button>
                                )}

                                {thumbnailError && (
                                    <p className="mt-2 text-sm text-red-400">{thumbnailError}</p>
                                )}
                            </div>
                        </div>

                        {globalMsg && (
                            <div className="mt-4 p-3 bg-red-500/10 text-red-400 rounded-lg text-sm text-center">
                                {globalMsg}
                            </div>
                        )}

                        <div className="mt-8 flex gap-3">
                            <button
                                onClick={onClose}
                                className="flex-1 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg font-medium transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                disabled={!canSubmit}
                                onClick={handlePublish}
                                className="flex-1 py-2.5 bg-blue-600 border border-blue-500/50 hover:bg-blue-500 text-white rounded-lg font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                            >
                                <Upload size={16} />
                                Publish
                            </button>
                        </div>
                    </>
                )}

            </div>
        </div>
    );
}
