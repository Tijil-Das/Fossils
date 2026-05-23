import { useState, useRef, useEffect, useCallback } from 'react';
import { X, Image as ImageIcon, Upload, AlertTriangle, Loader2, WifiOff } from 'lucide-react';
import { generateAvatarSVG } from '../utils/avatarUtils';

// ── Constants ────────────────────────────────────────────────────────────────
const CIRCLE_SIZE   = 150;        // px — the circle the user edits in
const MAX_DIM       = 150;        // px — max allowed image dimension
const MAX_BYTES     = 4608;       // 4.5 KB
const CENTER        = CIRCLE_SIZE / 2;
const DEFAULT_BG    = '#000000';

// ─────────────────────────────────────────────────────────────────────────────
// DpEditorPanel
//
// Phases:
//   'view'         — shows current DP + "Change Image" button
//   'error'        — validation error (dimension or size)
//   'edit'         — canvas circle editor
//   'uploading'    — spinner during processing + upload
//   'offline'      — no internet when trying to upload
//   'upload-error' — Turso / processing failure
// ─────────────────────────────────────────────────────────────────────────────
export default function DpEditorPanel({
    isOpen,
    onClose,
    authSession,
    accountName,      // local Orbit account name — for per-account cache isolation
    currentDpState,   // { type, src, svg } from useOwnAccountDp
    onDpChanged,      // (newDataUrl: string) => void — called after successful upload
}) {
    const userId = authSession?.user?.id ?? null;

    // ── State ─────────────────────────────────────────────────────────────────
    const [phase, setPhase] = useState('view');
    const [errorMsg, setErrorMsg] = useState('');
    const [bgColor, setBgColor] = useState(DEFAULT_BG);

    // Drag state for canvas editor
    const [imgOffset, setImgOffset]   = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const dragStartRef = useRef({ mx: 0, my: 0, ox: 0, oy: 0 });

    // Refs
    const canvasRef        = useRef(null);
    const imgElRef         = useRef(null);        // HTMLImageElement loaded for the canvas
    const overlayRef       = useRef(null);
    const pendingUploadRef = useRef(null);         // stores imageBase64 for offline retry

    // ── Reset on open ─────────────────────────────────────────────────────────
    useEffect(() => {
        if (isOpen) {
            setPhase('view');
            setErrorMsg('');
            setBgColor(DEFAULT_BG);
            setImgOffset({ x: 0, y: 0 });
            imgElRef.current = null;
            pendingUploadRef.current = null;
        }
    }, [isOpen]);

    // ── Canvas draw ───────────────────────────────────────────────────────────
    const drawCanvas = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        ctx.clearRect(0, 0, CIRCLE_SIZE, CIRCLE_SIZE);

        // Clip everything to the 150 px circle
        ctx.save();
        ctx.beginPath();
        ctx.arc(CENTER, CENTER, CENTER, 0, Math.PI * 2);
        ctx.clip();

        // Background fill
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, CIRCLE_SIZE, CIRCLE_SIZE);

        // Image (if loaded)
        if (imgElRef.current) {
            ctx.drawImage(imgElRef.current, imgOffset.x, imgOffset.y);
        }

        ctx.restore();
    }, [bgColor, imgOffset]);

    useEffect(() => { if (phase === 'edit') drawCanvas(); }, [phase, drawCanvas]);

    // ── Pick & validate file ──────────────────────────────────────────────────
    const handlePickFile = useCallback(async () => {
        const result = await window.orbit.dp.pickFile();
        if (result.canceled) return;

        if (result.error) {
            setErrorMsg('Could not read the file. Please try another image.');
            setPhase('error');
            return;
        }

        // Dimension check
        if (result.width > MAX_DIM || result.height > MAX_DIM) {
            setErrorMsg(
                `Image dimensions ${result.width}×${result.height} px exceed 150×150 px.\n` +
                'Please choose an image with both width and height ≤ 150 px.'
            );
            setPhase('error');
            return;
        }

        // Size check
        if (result.sizeBytes > MAX_BYTES) {
            const kb = (result.sizeBytes / 1024).toFixed(1);
            setErrorMsg(
                `Image file size (${kb} KB) exceeds 4.5 KB.\n` +
                'Please choose a smaller image.'
            );
            setPhase('error');
            return;
        }

        // Valid — load into an HTMLImageElement for the canvas
        const img = new Image();
        img.onload = () => {
            imgElRef.current = img;
            // Centre the image in the 150 px canvas initially
            setImgOffset({
                x: CENTER - img.naturalWidth  / 2,
                y: CENTER - img.naturalHeight / 2,
            });
            setPhase('edit');
        };
        img.onerror = () => {
            setErrorMsg('Failed to decode the selected image. Please try another.');
            setPhase('error');
        };
        img.src = result.base64Preview;
    }, []);

    // ── Canvas drag ───────────────────────────────────────────────────────────
    const handleMouseDown = useCallback((e) => {
        e.preventDefault();
        setIsDragging(true);
        dragStartRef.current = {
            mx: e.clientX, my: e.clientY,
            ox: imgOffset.x, oy: imgOffset.y,
        };
    }, [imgOffset]);

    const handleMouseMove = useCallback((e) => {
        if (!isDragging) return;
        const { mx, my, ox, oy } = dragStartRef.current;
        setImgOffset({ x: ox + (e.clientX - mx), y: oy + (e.clientY - my) });
    }, [isDragging]);

    const handleMouseUp = useCallback(() => setIsDragging(false), []);

    // Touch equivalents
    const handleTouchStart = useCallback((e) => {
        const t = e.touches[0];
        setIsDragging(true);
        dragStartRef.current = {
            mx: t.clientX, my: t.clientY,
            ox: imgOffset.x, oy: imgOffset.y,
        };
    }, [imgOffset]);

    const handleTouchMove = useCallback((e) => {
        if (!isDragging) return;
        const t = e.touches[0];
        const { mx, my, ox, oy } = dragStartRef.current;
        setImgOffset({ x: ox + (t.clientX - mx), y: oy + (t.clientY - my) });
    }, [isDragging]);

    // ── Finish & Upload ───────────────────────────────────────────────────────
    const _doUpload = useCallback(async (imageBase64) => {
        setPhase('uploading');
        const result = await window.orbit.dp.upload(userId, imageBase64, accountName);
        if (result.success) {
            onDpChanged?.(result.dataUrl);
            pendingUploadRef.current = null;
            onClose();
        } else if (result.reason === 'NO_INTERNET') {
            setPhase('offline');
        } else {
            setErrorMsg(result.error || 'Upload failed. Please try again.');
            setPhase('upload-error');
        }
    }, [userId, accountName, onDpChanged, onClose]);

    const handleFinishAndUpload = useCallback(async () => {
        const canvas = canvasRef.current;
        if (!canvas) {
            setErrorMsg('Editor not ready. Please close and reopen the editor.');
            setPhase('upload-error');
            return;
        }
        if (!userId) {
            setErrorMsg('Not signed in. Please sign in and try again.');
            setPhase('upload-error');
            return;
        }
        const imageBase64 = canvas.toDataURL('image/png');
        pendingUploadRef.current = imageBase64; // save for offline retry
        await _doUpload(imageBase64);
    }, [userId, _doUpload]);

    const handleRetryUpload = useCallback(async () => {
        const saved = pendingUploadRef.current;
        if (!saved) { onClose(); return; }
        await _doUpload(saved);
    }, [_doUpload, onClose]);

    if (!isOpen) return null;

    // ── Shared close button ───────────────────────────────────────────────────
    const CloseBtn = ({ className = '' }) => (
        <button
            onClick={onClose}
            className={`absolute top-4 right-4 p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-700/60 transition-all ${className}`}
            aria-label="Close"
        >
            <X size={18} />
        </button>
    );

    // ── Current DP display (150 px, used in view & editor) ───────────────────
    const CurrentDp = ({ size = 150 }) => (
        <div
            className="rounded-full overflow-hidden border-2 border-zinc-600 bg-zinc-800 flex items-center justify-center flex-shrink-0"
            style={{ width: size, height: size }}
        >
            {currentDpState?.type === 'image' ? (
                <img src={currentDpState.src} alt="Current profile picture" className="w-full h-full object-cover" />
            ) : currentDpState?.svg ? (
                <div dangerouslySetInnerHTML={{ __html: currentDpState.svg }} className="w-full h-full" />
            ) : (
                <ImageIcon size={32} className="text-zinc-500" />
            )}
        </div>
    );

    // ═════════════════════════════════════════════════════════════════════════
    // PHASE: VIEW
    // ═════════════════════════════════════════════════════════════════════════
    const PhaseView = () => (
        <div className="flex flex-col items-center gap-6 px-2">
            <div className="relative group cursor-pointer" onClick={handlePickFile} title="Change profile picture">
                <CurrentDp size={120} />
                <div className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <ImageIcon size={24} className="text-white" />
                </div>
            </div>
            <p className="text-zinc-400 text-sm text-center leading-relaxed max-w-[220px]">
                Your current Orbit profile picture.<br />
                Click to change it.
            </p>
            <div className="flex gap-3 w-full">
                <button
                    onClick={onClose}
                    className="flex-1 py-2 rounded-xl border border-zinc-700 text-zinc-300 hover:bg-zinc-800 transition-colors text-sm font-medium"
                >
                    Close
                </button>
                <button
                    onClick={handlePickFile}
                    className="flex-1 py-2 rounded-xl bg-primary/90 hover:bg-primary text-white transition-colors text-sm font-semibold"
                    style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
                >
                    Change Image
                </button>
            </div>
        </div>
    );

    // ═════════════════════════════════════════════════════════════════════════
    // PHASE: ERROR (validation or upload-error)
    // ═════════════════════════════════════════════════════════════════════════
    const PhaseError = ({ isUploadError = false }) => (
        <div className="flex flex-col items-center gap-5 px-2">
            <div className="w-14 h-14 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center">
                <AlertTriangle size={24} className="text-red-400" />
            </div>
            <div className="text-center">
                <p className="text-white font-semibold mb-1">
                    {isUploadError ? 'Upload Failed' : 'Invalid Image'}
                </p>
                {errorMsg.split('\n').map((line, i) => (
                    <p key={i} className="text-zinc-400 text-sm leading-relaxed">{line}</p>
                ))}
            </div>
            <div className="flex gap-3 w-full">
                <button
                    onClick={onClose}
                    className="flex-1 py-2 rounded-xl border border-zinc-700 text-zinc-300 hover:bg-zinc-800 transition-colors text-sm font-medium"
                >
                    Close
                </button>
                {!isUploadError && (
                    <button
                        onClick={handlePickFile}
                        className="flex-1 py-2 rounded-xl text-white text-sm font-semibold transition-colors"
                        style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
                    >
                        Choose Another
                    </button>
                )}
            </div>
        </div>
    );

    // ═════════════════════════════════════════════════════════════════════════
    // PHASE: EDIT (canvas circle editor)
    // ═════════════════════════════════════════════════════════════════════════
    const PhaseEdit = () => (
        <div className="flex flex-col items-center gap-5 px-2">
            <div className="text-center">
                <p className="text-white font-semibold text-base">Position your picture</p>
                <p className="text-zinc-400 text-xs mt-1">Drag to reposition · Choose a background colour</p>
            </div>

            {/* Canvas — the 150×150 circle editor */}
            <div
                className="relative select-none"
                style={{ width: CIRCLE_SIZE, height: CIRCLE_SIZE }}
            >
                {/* Ring border rendered as an SVG overlay */}
                <svg
                    className="absolute inset-0 pointer-events-none z-10"
                    width={CIRCLE_SIZE}
                    height={CIRCLE_SIZE}
                >
                    <circle
                        cx={CENTER} cy={CENTER} r={CENTER - 1}
                        fill="none"
                        stroke="rgba(161,161,170,0.5)"
                        strokeWidth="2"
                    />
                </svg>

                <canvas
                    ref={canvasRef}
                    width={CIRCLE_SIZE}
                    height={CIRCLE_SIZE}
                    style={{
                        borderRadius: '50%',
                        cursor: isDragging ? 'grabbing' : 'grab',
                        display: 'block',
                        boxShadow: '0 0 0 2px rgba(99,102,241,0.25)',
                    }}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseUp}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleMouseUp}
                />
            </div>

            {/* Background colour picker */}
            <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-zinc-800/60 border border-zinc-700/50 w-full">
                <span className="text-zinc-400 text-sm flex-1">Background</span>
                <label className="relative cursor-pointer flex items-center gap-2">
                    <div
                        className="w-7 h-7 rounded-full border-2 border-zinc-500 transition-shadow hover:shadow-[0_0_0_2px_rgba(99,102,241,0.5)]"
                        style={{ background: bgColor }}
                    />
                    <input
                        type="color"
                        value={bgColor}
                        onChange={e => setBgColor(e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer w-7 h-7"
                    />
                    <span className="text-zinc-300 text-sm font-mono">{bgColor}</span>
                </label>
            </div>

            <div className="flex gap-3 w-full">
                <button
                    onClick={onClose}
                    className="flex-1 py-2 rounded-xl border border-zinc-700 text-zinc-300 hover:bg-zinc-800 transition-colors text-sm font-medium"
                >
                    Close
                </button>
                <button
                    onClick={handleFinishAndUpload}
                    className="flex-1 py-2 rounded-xl text-white text-sm font-semibold transition-all active:scale-[0.97]"
                    style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
                >
                    Finish & Upload
                </button>
            </div>
        </div>
    );

    // ═════════════════════════════════════════════════════════════════════════
    // PHASE: UPLOADING
    // ═════════════════════════════════════════════════════════════════════════
    const PhaseUploading = () => (
        <div className="flex flex-col items-center gap-5 py-4">
            <div className="relative">
                <div className="w-16 h-16 rounded-full border-2 border-zinc-700 flex items-center justify-center">
                    <Loader2 size={28} className="text-indigo-400 animate-spin" />
                </div>
            </div>
            <div className="text-center">
                <p className="text-white font-semibold">Uploading…</p>
                <p className="text-zinc-400 text-xs mt-1">Processing and saving your picture</p>
            </div>
        </div>
    );

    // ═════════════════════════════════════════════════════════════════════════
    // PHASE: OFFLINE
    // ═════════════════════════════════════════════════════════════════════════
    const PhaseOffline = () => (
        <div className="flex flex-col items-center gap-5 px-2">
            <div className="w-14 h-14 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                <WifiOff size={24} className="text-amber-400" />
            </div>
            <div className="text-center">
                <p className="text-white font-semibold mb-1">Failed to Update Image</p>
                <p className="text-zinc-400 text-sm">Please turn on your internet connection and try again.</p>
            </div>
            <div className="flex gap-3 w-full">
                <button
                    onClick={onClose}
                    className="flex-1 py-2 rounded-xl border border-zinc-700 text-zinc-300 hover:bg-zinc-800 transition-colors text-sm font-medium"
                >
                    Close
                </button>
                <button
                    onClick={handleRetryUpload}
                    className="flex-1 py-2 rounded-xl text-white text-sm font-semibold transition-all active:scale-[0.97]"
                    style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
                >
                    Retry Upload
                </button>
            </div>
        </div>
    );

    // ═════════════════════════════════════════════════════════════════════════
    // RENDER — Modal overlay
    // ═════════════════════════════════════════════════════════════════════════
    return (
        <div
            ref={overlayRef}
            className="fixed inset-0 z-[9999] flex items-center justify-center"
            style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }}
            onClick={e => { if (e.target === overlayRef.current) onClose(); }}
        >
            <div
                className="relative w-[320px] rounded-2xl border border-zinc-700/60 shadow-2xl overflow-hidden"
                style={{
                    background: 'linear-gradient(160deg, #18181b 0%, #111114 100%)',
                    boxShadow: '0 32px 80px rgba(0,0,0,0.7), 0 0 0 1px rgba(99,102,241,0.08)',
                }}
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-5 pt-5 pb-3">
                    <h3 className="text-white font-semibold text-base tracking-tight">
                        {phase === 'view'         && 'Profile Picture'}
                        {phase === 'edit'         && 'Edit Picture'}
                        {phase === 'error'        && 'Invalid Image'}
                        {phase === 'uploading'    && 'Uploading'}
                        {phase === 'offline'      && 'No Internet'}
                        {phase === 'upload-error' && 'Upload Failed'}
                    </h3>
                    {phase !== 'uploading' && (
                        <button
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-700/50 transition-all"
                            aria-label="Close"
                        >
                            <X size={16} />
                        </button>
                    )}
                </div>

                {/* Divider */}
                <div className="h-px bg-zinc-800/80 mx-5 mb-5" />

                {/* Phase content */}
                <div className="px-5 pb-5">
                    {phase === 'view'         && <PhaseView />}
                    {phase === 'error'        && <PhaseError isUploadError={false} />}
                    {phase === 'upload-error' && <PhaseError isUploadError={true} />}
                    {phase === 'edit'         && <PhaseEdit />}
                    {phase === 'uploading'    && <PhaseUploading />}
                    {phase === 'offline'      && <PhaseOffline />}
                </div>
            </div>
        </div>
    );
}
