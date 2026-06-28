import { useState, useRef, useEffect, useCallback } from 'react';
import { X, Check, ZoomIn, ZoomOut, Upload } from 'lucide-react';

const ProfilePictureCropper = ({ isOpen, onClose, onSave, themeColor = '#000000', initialImage = null }) => {
    const [imageSrc, setImageSrc] = useState(initialImage);
    const [zoom, setZoom] = useState(1);
    const [zoomMinMax, setZoomMinMax] = useState({ min: 0.1, max: 3 });
    const [imgLoaded, setImgLoaded] = useState(false);

    const canvasRef = useRef(null);
    const imageRef = useRef(null);
    const containerRef = useRef(null);
    
    // Transform state stored as refs for peak 60fps performance (no React state renders during dragging/zooming)
    const offsetRef = useRef({ x: 0, y: 0 });
    const scaleRef = useRef(1);
    const minScaleRef = useRef(0.1);
    const rafRef = useRef(null);

    // Interaction tracking refs
    const dragRef = useRef({ active: false, startX: 0, startY: 0, startOX: 0, startOY: 0 });
    const pinchRef = useRef({ active: false, startDist: 0, startScale: 1, startOX: 0, startOY: 0, localMidX: 150, localMidY: 150 });

    // Core canvas draw (debounced via requestAnimationFrame)
    const drawCanvas = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas || !imageRef.current) return;
        const ctx = canvas.getContext('2d');
        const size = 300; // Fixed canvas size

        ctx.clearRect(0, 0, size, size);
        
        // Background color
        ctx.fillStyle = themeColor;
        ctx.fillRect(0, 0, size, size);

        // Draw image with active transform
        const img = imageRef.current;
        const { x, y } = offsetRef.current;
        const s = scaleRef.current;
        
        ctx.drawImage(
            img,
            0, 0, img.width, img.height,
            x, y, img.width * s, img.height * s
        );
        
        rafRef.current = null;
    }, [themeColor]);

    const scheduleDraw = useCallback(() => {
        if (rafRef.current) return; // already queued in next frame
        rafRef.current = requestAnimationFrame(drawCanvas);
    }, [drawCanvas]);

    // Slider or button driven zoom change (centered on the canvas middle)
    const handleSliderChange = useCallback((newScale) => {
        const prevScale = scaleRef.current;
        if (prevScale <= 0) return;
        const ratio = newScale / prevScale;
        
        const cx = 150; // center X
        const cy = 150; // center Y
        
        offsetRef.current = {
            x: cx - ratio * (cx - offsetRef.current.x),
            y: cy - ratio * (cy - offsetRef.current.y),
        };
        scaleRef.current = newScale;
        setZoom(newScale);
        scheduleDraw();
    }, [scheduleDraw]);

    // Click zoom utility
    const handleZoomButton = (delta) => {
        const MIN = minScaleRef.current;
        const MAX = MIN * 8;
        const prevScale = scaleRef.current;
        const nextScale = Math.min(MAX, Math.max(MIN, prevScale + delta));
        handleSliderChange(nextScale);
    };

    // Load initial image on open
    useEffect(() => {
        if (isOpen) {
            if (initialImage && imageSrc !== initialImage) {
                setImageSrc(initialImage);
            } else if (!initialImage && imageSrc !== null) {
                setImageSrc(null);
            }
        }
    }, [isOpen, initialImage]);

    // Load image elements and set up initial fitting transforms
    useEffect(() => {
        if (imageSrc) {
            const img = new Image();
            img.src = imageSrc;
            img.onload = () => {
                imageRef.current = img;
                
                // Cover behavior: ensure image covers the full 300x300 canvas
                const initialScale = Math.max(300 / img.width, 300 / img.height);
                scaleRef.current = initialScale;
                minScaleRef.current = initialScale;
                
                offsetRef.current = {
                    x: 150 - (img.width * initialScale) / 2,
                    y: 150 - (img.height * initialScale) / 2,
                };
                
                setZoomMinMax({ min: initialScale, max: initialScale * 8 });
                setZoom(initialScale);
                setImgLoaded(true);
            };
            img.onerror = () => {
                setImgLoaded(false);
            };
            return () => {
                setImgLoaded(false);
            };
        }
    }, [imageSrc]);

    // Redraw whenever canvas size or variables update
    useEffect(() => {
        if (imgLoaded) {
            scheduleDraw();
        }
    }, [scheduleDraw, imgLoaded]);

    // Mouse and Touch Drag handlers (ref-only to preserve peak dragging performance)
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

    // Touch handlers for touchscreen drag + 2-finger pinch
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
            
            // Midpoint of multi-touch
            const midX = (t1.clientX + t2.clientX) / 2;
            const midY = (t1.clientY + t2.clientY) / 2;
            
            // Map midpoint client position to canvas coords
            const rect = canvasRef.current.getBoundingClientRect();
            const localMidX = (midX - rect.left) * (300 / rect.width);
            const localMidY = (midY - rect.top) * (300 / rect.height);
            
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
        if (e.touches.length === 1 && dragRef.current.active) {
            const t = e.touches[0];
            const drag = dragRef.current;
            offsetRef.current = {
                x: drag.startOX + (t.clientX - drag.startX),
                y: drag.startOY + (t.clientY - drag.startY),
            };
            scheduleDraw();
        } else if (e.touches.length === 2 && pinchRef.current.active) {
            e.preventDefault();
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
            
            setZoom(nextScale);
            scheduleDraw();
        }
    }, [scheduleDraw]);

    // Non-passive wheel and native gesture handlers (centered exactly on mouse pointer)
    const handleWheel = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();

        const MIN = minScaleRef.current;
        const MAX = MIN * 8;
        const SENS = 0.0015; // Premium dynamic sensitivity

        const prevScale = scaleRef.current;
        const delta = -e.deltaY * SENS;
        const nextScale = Math.min(MAX, Math.max(MIN, prevScale + prevScale * delta));
        const ratio = nextScale / prevScale;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const rect = canvas.getBoundingClientRect();
        const ox = offsetRef.current.x;
        const oy = offsetRef.current.y;

        const localX = (e.clientX - rect.left) * (300 / rect.width);
        const localY = (e.clientY - rect.top) * (300 / rect.height);

        scaleRef.current = nextScale;
        offsetRef.current = {
            x: localX - ratio * (localX - ox),
            y: localY - ratio * (localY - oy),
        };

        setZoom(nextScale);
        scheduleDraw();
    }, [scheduleDraw]);

    // macOS native gesture tracking
    const handleGestureStart = useCallback((e) => {
        e.preventDefault();
        const canvas = canvasRef.current;
        if (!canvas) return;
        
        const rect = canvas.getBoundingClientRect();
        const ox = offsetRef.current.x;
        const oy = offsetRef.current.y;
        
        const localX = (e.clientX - rect.left) * (300 / rect.width);
        const localY = (e.clientY - rect.top) * (300 / rect.height);
        
        const isInside = localX >= 0 && localX <= 300 && localY >= 0 && localY <= 300;
        
        pinchRef.current = {
            active: true,
            startScale: scaleRef.current,
            startOX: ox,
            startOY: oy,
            localMidX: isInside ? localX : 150,
            localMidY: isInside ? localY : 150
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
        
        setZoom(nextScale);
        scheduleDraw();
    }, [scheduleDraw]);

    const handleGestureEnd = useCallback(() => {
        pinchRef.current.active = false;
    }, []);

    // Active event listener registration for non-passive capabilities
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !imgLoaded) return;
        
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
    }, [imgLoaded, handleWheel, handleGestureStart, handleGestureChange, handleGestureEnd]);

    // Keyboard support: Ctrl + scroll or Ctrl + (+/-)
    useEffect(() => {
        if (!isOpen || !imgLoaded) return;
        const handleKeyDown = (e) => {
            if (e.ctrlKey) {
                if (e.key === '=' || e.key === '+') {
                    e.preventDefault();
                    const MIN = minScaleRef.current;
                    const next = Math.min(MIN * 8, scaleRef.current + MIN * 0.2);
                    handleSliderChange(next);
                } else if (e.key === '-') {
                    e.preventDefault();
                    const MIN = minScaleRef.current;
                    const next = Math.max(MIN, scaleRef.current - MIN * 0.2);
                    handleSliderChange(next);
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, imgLoaded, handleSliderChange]);

    // Select file handler
    const handleSelectImage = async () => {
        try {
            const filePath = await window.electron.invoke('select-profile-picture');
            if (filePath) {
                const url = `file://${filePath.replaceAll('\\', '/')}`;
                setImageSrc(url);
            }
        } catch (e) {
            console.error("Selection failed", e);
        }
    };

    const handleSave = () => {
        if (!canvasRef.current) return;
        const dataUrl = canvasRef.current.toDataURL('image/png');
        onSave(dataUrl);
        onClose();
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 backdrop-blur-sm">
            <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 w-[400px] shadow-2xl">
                <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-semibold text-white">Profile Picture</h3>
                    <button onClick={onClose} className="p-1 hover:bg-zinc-800 rounded text-zinc-400 hover:text-white">
                        <X size={20} />
                    </button>
                </div>

                {!imageSrc ? (
                    <div
                        onClick={handleSelectImage}
                        className="h-[300px] border-2 border-dashed border-zinc-700 rounded-lg flex flex-col items-center justify-center cursor-pointer hover:border-primary hover:bg-zinc-800/50 transition-all"
                    >
                        <Upload size={48} className="text-zinc-500 mb-2" />
                        <span className="text-zinc-400">Click to upload image</span>
                    </div>
                ) : (
                    <div className="flex flex-col items-center gap-4">
                        <div
                            ref={containerRef}
                            className="relative w-[300px] h-[300px] overflow-hidden rounded-lg border border-zinc-700 bg-black select-none"
                            onMouseDown={handleMouseDown}
                            onMouseMove={handleMouseMove}
                            onMouseUp={stopDrag}
                            onMouseLeave={stopDrag}
                            onTouchStart={handleTouchStart}
                            onTouchMove={handleTouchMove}
                            onTouchEnd={stopDrag}
                            onTouchCancel={stopDrag}
                        >
                            <canvas
                                ref={canvasRef}
                                width={300}
                                height={300}
                                className="w-full h-full object-cover"
                                style={{ cursor: 'grab', display: 'block' }}
                            />

                            {/* Circular Overlay Mask */}
                            <div
                                className="absolute inset-0 pointer-events-none"
                                style={{ background: 'radial-gradient(circle closest-side, transparent 100%, rgba(0,0,0,0.8) 100%)' }}
                            >
                            </div>

                            <div className="absolute inset-0 pointer-events-none rounded-full border-2 border-white/30"></div>
                        </div>

                        {/* Zoom Slider and Controls */}
                        <div className="flex items-center gap-3 w-full px-4">
                            <ZoomOut 
                                size={16} 
                                className="text-zinc-400 hover:text-white cursor-pointer transition-colors" 
                                onClick={() => handleZoomButton(-minScaleRef.current * 0.4)}
                            />
                            <input
                                type="range"
                                min={zoomMinMax.min}
                                max={zoomMinMax.max}
                                step={(zoomMinMax.max - zoomMinMax.min) / 100}
                                value={zoom}
                                onChange={(e) => handleSliderChange(parseFloat(e.target.value))}
                                className="flex-1 h-1 bg-zinc-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:rounded-full"
                            />
                            <ZoomIn 
                                size={16} 
                                className="text-zinc-400 hover:text-white cursor-pointer transition-colors" 
                                onClick={() => handleZoomButton(minScaleRef.current * 0.4)}
                            />
                        </div>

                        <div className="flex w-full gap-3 mt-2">
                            <button
                                onClick={handleSelectImage}
                                className="flex-1 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-medium transition-colors"
                            >
                                Change Image
                            </button>
                            <button
                                onClick={handleSave}
                                className="flex-1 py-2 rounded-lg bg-primary hover:bg-primary/90 text-white font-medium transition-colors flex items-center justify-center gap-2"
                            >
                                <Check size={18} />
                                Save
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ProfilePictureCropper;
