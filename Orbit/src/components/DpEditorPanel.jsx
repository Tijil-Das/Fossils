import { useState, useRef, useEffect, useCallback } from 'react';
import { X, Image as ImageIcon, AlertTriangle, Loader2, WifiOff } from 'lucide-react';
import { generateAvatarSVG } from '../utils/avatarUtils';

// ── Constants ────────────────────────────────────────────────────────────────
const CIRCLE_SIZE = 300;       // px — actual canvas resolution (2× for crispness)
const DISPLAY_SIZE = 200;      // px — displayed size on screen
const CENTER      = CIRCLE_SIZE / 2;
const DEFAULT_BG  = '#000000';

// ─────────────────────────────────────────────────────────────────────────────
// DpEditorPanel — fully ref-driven canvas editor (zero React renders during drag/zoom)
// ─────────────────────────────────────────────────────────────────────────────
export default function DpEditorPanel({
    isOpen,
    onClose,
    authSession,
    accountName,
    currentDpState,
    onDpChanged,
}) {
    const userId = authSession?.user?.id ?? null;

    // ── Phase / UI state (React renders only on phase changes) ────────────────
    const [phase, setPhase] = useState('view');
    const [errorMsg, setErrorMsg] = useState('');
    const [bgColor, setBgColor] = useState(DEFAULT_BG);
    // isDragging is NOT React state — keeping it as a ref prevents re-renders
    // that would remount the canvas and erase it. Cursor is set via DOM directly.

    // ── Refs — all hot-path state lives here to avoid re-renders ──────────────
    const canvasRef        = useRef(null);
    const imgElRef         = useRef(null);
    const overlayRef       = useRef(null);
    const pendingUploadRef = useRef(null);
    const rafRef           = useRef(null);

    // Transform state stored as refs for perf
    const offsetRef   = useRef({ x: 0, y: 0 });     // current image x/y
    const scaleRef    = useRef(1);                    // current scale
    const minScaleRef = useRef(1);                    // minimum scale (image covers circle)
    const bgColorRef  = useRef(DEFAULT_BG);

    // Drag and Pinch tracking refs
    const dragRef = useRef({ active: false, startX: 0, startY: 0, startOX: 0, startOY: 0 });
    const pinchRef = useRef({ active: false, startDist: 0, startScale: 1, startOX: 0, startOY: 0, localMidX: CENTER, localMidY: CENTER });

    // ── Sync bgColor ref with React state ─────────────────────────────────────
    useEffect(() => { bgColorRef.current = bgColor; }, [bgColor]);

    // ── Reset on open ─────────────────────────────────────────────────────────
    useEffect(() => {
        if (isOpen) {
            setPhase('view');
            setErrorMsg('');
            setBgColor(DEFAULT_BG);
            bgColorRef.current = DEFAULT_BG;
            offsetRef.current  = { x: 0, y: 0 };
            scaleRef.current   = 1;
            minScaleRef.current = 1;
            imgElRef.current   = null;
            pendingUploadRef.current = null;
        }
    }, [isOpen]);

    // ── Core canvas draw (called from rAF — never from React render cycle) ────
    const drawCanvas = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        ctx.clearRect(0, 0, CIRCLE_SIZE, CIRCLE_SIZE);
        ctx.save();
        ctx.beginPath();
        ctx.arc(CENTER, CENTER, CENTER, 0, Math.PI * 2);
        ctx.clip();

        // Background
        ctx.fillStyle = bgColorRef.current;
        ctx.fillRect(0, 0, CIRCLE_SIZE, CIRCLE_SIZE);

        // Image
        const img = imgElRef.current;
        if (img) {
            const { x, y } = offsetRef.current;
            const s = scaleRef.current;
            ctx.drawImage(
                img,
                0, 0, img.naturalWidth, img.naturalHeight,
                x, y, img.naturalWidth * s, img.naturalHeight * s
            );
        }

        ctx.restore();
        rafRef.current = null;
    }, []);

    // ── Schedule a rAF draw (debounces multiple rapid calls into one frame) ───
    const scheduleDraw = useCallback(() => {
        if (rafRef.current) return;  // already queued
        rafRef.current = requestAnimationFrame(drawCanvas);
    }, [drawCanvas]);

    // Redraw when bgColor changes (triggered from React state change)
    useEffect(() => {
        if (phase === 'edit') scheduleDraw();
    }, [bgColor, phase, scheduleDraw]);

    // Initial draw when entering edit phase
    useEffect(() => {
        if (phase === 'edit') scheduleDraw();
    }, [phase, scheduleDraw]);

    // ── Pick file ─────────────────────────────────────────────────────────────
    const handlePickFile = useCallback(async () => {
        const result = await window.orbit.dp.pickFile();
        if (result.canceled) return;

        if (result.error) {
            setErrorMsg('Could not read the file. Please try another image.');
            setPhase('error');
            return;
        }

        const img = new Image();
        img.onload = () => {
            imgElRef.current = img;

            // Scale so image covers the full circle
            const initialScale = Math.max(CIRCLE_SIZE / img.naturalWidth, CIRCLE_SIZE / img.naturalHeight);
            scaleRef.current   = initialScale;
            minScaleRef.current = initialScale;

            // Centre
            offsetRef.current = {
                x: CENTER - (img.naturalWidth  * initialScale) / 2,
                y: CENTER - (img.naturalHeight * initialScale) / 2,
            };

            setPhase('edit');
        };
        img.onerror = () => {
            setErrorMsg('Failed to decode the selected image. Please try another.');
            setPhase('error');
        };
        img.src = result.base64Preview;
    }, []);

    // ── Mouse drag (all hot path, ref-only, no setState) ─────────────────────
    const handleMouseDown = useCallback((e) => {
        e.preventDefault();
        dragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            startOX: offsetRef.current.x,
            startOY: offsetRef.current.y,
        };
        if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing';
    }, []);

    const handleMouseMove = useCallback((e) => {
        const drag = dragRef.current;
        if (!drag.active) return;
        offsetRef.current = {
            x: drag.startOX + (e.clientX - drag.startX),
            y: drag.startOY + (e.clientY - drag.startY),
        };
        scheduleDraw();
    }, [scheduleDraw]);

    const stopDrag = useCallback(() => {
        dragRef.current.active = false;
        if (canvasRef.current) canvasRef.current.style.cursor = 'grab';
    }, []);

    // ── Touch drag and pinch-to-zoom (touchscreen support) ────────────────────
    const handleTouchStart = useCallback((e) => {
        if (e.touches.length === 1) {
            const t = e.touches[0];
            dragRef.current = {
                active: true,
                startX: t.clientX,
                startY: t.clientY,
                startOX: offsetRef.current.x,
                startOY: offsetRef.current.y,
            };
            if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing';
            pinchRef.current.active = false;
        } else if (e.touches.length === 2) {
            dragRef.current.active = false; // suspend dragging
            const t1 = e.touches[0];
            const t2 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
            
            // Calculate midpoint of touches
            const midX = (t1.clientX + t2.clientX) / 2;
            const midY = (t1.clientY + t2.clientY) / 2;
            
            // Convert client midpoint to local canvas space
            const rect = canvasRef.current.getBoundingClientRect();
            const localMidX = (midX - rect.left) * (CIRCLE_SIZE / rect.width);
            const localMidY = (midY - rect.top) * (CIRCLE_SIZE / rect.height);
            
            pinchRef.current = {
                active: true,
                startDist: dist,
                startScale: scaleRef.current,
                startOX: offsetRef.current.x,
                startOY: offsetRef.current.y,
                localMidX,
                localMidY
            };
        }
    }, []);

    const handleTouchMove = useCallback((e) => {
        e.preventDefault();
        
        if (e.touches.length === 1 && dragRef.current.active) {
            const t = e.touches[0];
            const drag = dragRef.current;
            offsetRef.current = {
                x: drag.startOX + (t.clientX - drag.startX),
                y: drag.startOY + (t.clientY - drag.startY),
            };
            scheduleDraw();
        } else if (e.touches.length === 2 && pinchRef.current.active) {
            const t1 = e.touches[0];
            const t2 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
            
            const MIN = minScaleRef.current;
            const MAX = MIN * 8;
            
            const startDist = pinchRef.current.startDist;
            if (startDist <= 0) return;
            
            const prevScale = scaleRef.current;
            const factor = dist / startDist;
            const nextScale = Math.min(MAX, Math.max(MIN, pinchRef.current.startScale * factor));
            const ratio = nextScale / prevScale;
            
            const ox = offsetRef.current.x;
            const oy = offsetRef.current.y;
            const midX = pinchRef.current.localMidX;
            const midY = pinchRef.current.localMidY;
            
            scaleRef.current = nextScale;
            offsetRef.current = {
                x: midX - ratio * (midX - ox),
                y: midY - ratio * (midY - oy),
            };
            
            scheduleDraw();
        }
    }, [scheduleDraw]);

    // ── Mouse Scroll / Trackpad Pinch-to-zoom (centered on mouse pointer) ─────
    const handleWheel = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();

        const MIN  = minScaleRef.current;
        const MAX  = MIN * 8;
        const SENS = 0.0015; // premium responsive zoom sensitivity

        const prevScale = scaleRef.current;
        const delta     = -e.deltaY * SENS;
        const nextScale = Math.min(MAX, Math.max(MIN, prevScale + prevScale * delta));
        const ratio     = nextScale / prevScale;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const rect = canvas.getBoundingClientRect();
        const ox = offsetRef.current.x;
        const oy = offsetRef.current.y;

        // Map mouse client coordinates to canvas coordinate space (300x300)
        const localX = (e.clientX - rect.left) * (CIRCLE_SIZE / rect.width);
        const localY = (e.clientY - rect.top) * (CIRCLE_SIZE / rect.height);

        scaleRef.current  = nextScale;
        offsetRef.current = {
            x: localX - ratio * (localX - ox),
            y: localY - ratio * (localY - oy),
        };

        scheduleDraw();
    }, [scheduleDraw]);

    // ── Trackpad macOS Native Gestures ────────────────────────────────────────
    const handleGestureStart = useCallback((e) => {
        e.preventDefault();
        const canvas = canvasRef.current;
        if (!canvas) return;
        
        const rect = canvas.getBoundingClientRect();
        const ox = offsetRef.current.x;
        const oy = offsetRef.current.y;
        
        // Center zoom on mouse position at start of gesture if inside canvas, or canvas center
        const localX = (e.clientX - rect.left) * (CIRCLE_SIZE / rect.width);
        const localY = (e.clientY - rect.top) * (CIRCLE_SIZE / rect.height);
        
        const isInside = localX >= 0 && localX <= CIRCLE_SIZE && localY >= 0 && localY <= CIRCLE_SIZE;
        
        pinchRef.current = {
            active: true,
            startScale: scaleRef.current,
            startOX: ox,
            startOY: oy,
            localMidX: isInside ? localX : CENTER,
            localMidY: isInside ? localY : CENTER
        };
    }, []);

    const handleGestureChange = useCallback((e) => {
        e.preventDefault();
        if (!pinchRef.current.active) return;
        
        const MIN = minScaleRef.current;
        const MAX = MIN * 8;
        
        const prevScale = scaleRef.current;
        const nextScale = Math.min(MAX, Math.max(MIN, pinchRef.current.startScale * e.scale));
        const ratio = nextScale / prevScale;
        
        const ox = offsetRef.current.x;
        const oy = offsetRef.current.y;
        const midX = pinchRef.current.localMidX;
        const midY = pinchRef.current.localMidY;
        
        scaleRef.current = nextScale;
        offsetRef.current = {
            x: midX - ratio * (midX - ox),
            y: midY - ratio * (midY - oy),
        };
        
        scheduleDraw();
    }, [scheduleDraw]);

    const handleGestureEnd = useCallback(() => {
        pinchRef.current.active = false;
    }, []);

    // Attach wheel and macOS gesture listeners
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || phase !== 'edit') return;
        
        canvas.addEventListener('wheel', handleWheel, { passive: false });
        canvas.addEventListener('gesturestart', handleGestureStart, { passive: false });
        canvas.addEventListener('gesturechange', handleGestureChange, { passive: false });
        canvas.addEventListener('gestureend', handleGestureEnd, { passive: false });
        
        return () => {
            canvas.removeEventListener('wheel', handleWheel);
            canvas.removeEventListener('gesturestart', handleGestureStart);
            canvas.removeEventListener('gesturechange', handleGestureChange);
            canvas.removeEventListener('gestureend', handleGestureEnd);
        };
    }, [phase, handleWheel, handleGestureStart, handleGestureChange, handleGestureEnd]);

    // ── Upload ────────────────────────────────────────────────────────────────
    const _doUpload = useCallback(async (imageBase64) => {
        setPhase('uploading');
        const result = await window.orbit.dp.upload(userId, imageBase64, accountName);
        if (result.success) {
            window.dispatchEvent(new CustomEvent('dp-updated', { detail: { userId, accountName } }));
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
        if (!canvas) { setErrorMsg('Editor not ready.'); setPhase('upload-error'); return; }
        if (!userId)  { setErrorMsg('Not signed in.');   setPhase('upload-error'); return; }
        const imageBase64 = canvas.toDataURL('image/png');
        pendingUploadRef.current = imageBase64;
        await _doUpload(imageBase64);
    }, [userId, _doUpload]);

    const handleRetryUpload = useCallback(async () => {
        const saved = pendingUploadRef.current;
        if (!saved) { onClose(); return; }
        await _doUpload(saved);
    }, [_doUpload, onClose]);

    // ── Current DP display ────────────────────────────────────────────────────
    const CurrentDp = ({ size = 150 }) => (
        <div
            className="rounded-full overflow-hidden border-2 border-zinc-600 bg-zinc-800 flex items-center justify-center flex-shrink-0"
            style={{ width: size, height: size }}
        >
            {currentDpState?.type === 'image' ? (
                <img src={currentDpState.src} alt="Current profile picture" className="w-full h-full object-cover" />
            ) : currentDpState?.svg ? (
                <div
                    dangerouslySetInnerHTML={{ __html: currentDpState.svg }}
                    className="w-full h-full flex items-center justify-center [&>svg]:w-full [&>svg]:h-full [&>svg]:block pointer-events-none"
                />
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
                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity rounded-full pointer-events-none overflow-hidden">
                    <div
                        className="absolute top-0 left-0 w-[200%] h-[12px] bg-gradient-to-r from-transparent via-indigo-400/90 to-transparent blur-[1px] animate-scan-line"
                        style={{ transformOrigin: 'top left' }}
                    />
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
                    className="flex-1 py-2 rounded-xl text-white transition-colors text-sm font-semibold"
                    style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
                >
                    Change Image
                </button>
            </div>
        </div>
    );

    // ═════════════════════════════════════════════════════════════════════════
    // PHASE: ERROR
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
    // PHASE: EDIT
    // ═════════════════════════════════════════════════════════════════════════
    const PhaseEdit = () => (
        <div className="flex flex-col items-center gap-5 px-2">
            <div className="text-center">
                <p className="text-white font-semibold text-base">Crop your picture</p>
                <p className="text-zinc-400 text-xs mt-1">Drag to reposition · Scroll to zoom</p>
            </div>

            {/* Canvas — 300×300 internal, displayed at 200px via CSS */}
            <div
                className="relative select-none"
                style={{ width: DISPLAY_SIZE, height: DISPLAY_SIZE }}
            >
                {/* Ring border overlay */}
                <svg
                    className="absolute inset-0 pointer-events-none z-10"
                    width={DISPLAY_SIZE}
                    height={DISPLAY_SIZE}
                    viewBox={`0 0 ${DISPLAY_SIZE} ${DISPLAY_SIZE}`}
                >
                    <circle
                        cx={DISPLAY_SIZE / 2} cy={DISPLAY_SIZE / 2} r={DISPLAY_SIZE / 2 - 1}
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
                        width:  DISPLAY_SIZE,
                        height: DISPLAY_SIZE,
                        borderRadius: '50%',
                        cursor: 'grab',
                        display: 'block',
                        boxShadow: '0 0 0 2px rgba(99,102,241,0.25)',
                        imageRendering: 'crisp-edges',
                    }}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={stopDrag}
                    onMouseLeave={stopDrag}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={stopDrag}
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
                    Finish &amp; Upload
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
    // RENDER
    // ═════════════════════════════════════════════════════════════════════════
    return (
        <div
            ref={overlayRef}
            className={`fixed inset-0 z-[9999] flex items-center justify-center transition-all duration-200 ease-out ${
                isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
            style={{
                background: 'rgba(0, 0, 0, 0.45)',
                backdropFilter: isOpen ? 'blur(10px)' : 'blur(0px)',
                WebkitBackdropFilter: isOpen ? 'blur(10px)' : 'blur(0px)',
            }}
            onClick={e => { if (e.target === overlayRef.current) onClose(); }}
        >
            <div
                className={`relative w-[320px] rounded-2xl border border-zinc-700/60 shadow-2xl overflow-hidden transition-all duration-150 ease-out ${
                    isOpen ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
                }`}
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
