import { useState, useRef, useEffect, useCallback } from 'react';
import { X, Check, ZoomIn, ZoomOut, Upload } from 'lucide-react';

const ProfilePictureCropper = ({ isOpen, onClose, onSave, themeColor = '#000000', initialImage = null }) => {
    const [imageSrc, setImageSrc] = useState(initialImage);
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [lastMousePos, setLastMousePos] = useState({ x: 0, y: 0 });

    const canvasRef = useRef(null);
    const imageRef = useRef(null);

    // Load image from file selection
    // Keyboard Zoom Support
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e) => {
            if (e.ctrlKey) {
                if (e.key === '=' || e.key === '+') {
                    e.preventDefault();
                    setZoom(z => Math.min(3, z + 0.1));
                } else if (e.key === '-') {
                    e.preventDefault();
                    setZoom(z => Math.max(0.1, z - 0.1));
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen]);

    // Load image from file selection
    const handleSelectImage = async () => {
        try {
            const filePath = await window.electron.invoke('select-profile-picture');
            if (filePath) {
                // Load as file:// URL
                const url = `file://${filePath.replaceAll('\\', '/')}`;
                setImageSrc(url);
                setZoom(1);
                setPan({ x: 0, y: 0 });
            }
        } catch (e) {
            console.error("Selection failed", e);
        }
    };

    // Draw loop - Defined BEFORE usage
    const draw = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas || !imageRef.current) return;

        const ctx = canvas.getContext('2d');
        const size = 300; // Canvas size (internal resolution)

        // Clear
        ctx.fillStyle = themeColor;
        ctx.fillRect(0, 0, size, size);

        // Calculate dimensions
        const img = imageRef.current;
        const scale = zoom;
        const w = img.width * scale;
        const h = img.height * scale;

        // Center alignment + Pan
        const x = (size - w) / 2 + pan.x;
        const y = (size - h) / 2 + pan.y;

        ctx.drawImage(img, x, y, w, h);

    }, [zoom, pan, themeColor]);

    const [imgLoaded, setImgLoaded] = useState(false);

    // Initialize image object
    useEffect(() => {
        if (isOpen) {
            if (initialImage && imageSrc !== initialImage) {
                setImageSrc(initialImage);
            } else if (!initialImage && imageSrc !== null) {
                setImageSrc(null);
            }
        }
    }, [isOpen, initialImage]);

    useEffect(() => {
        if (imageSrc) {
            // Loading new image
            const img = new Image();
            img.src = imageSrc;
            img.onload = () => {
                imageRef.current = img;
                setImgLoaded(true);
            };
            return () => {
                setImgLoaded(false); // Reset on cleanup/change
            };
        }
    }, [imageSrc]);

    // Draw whenever state changes or image loads
    useEffect(() => {
        if (imgLoaded) {
            requestAnimationFrame(draw);
        }
    }, [draw, imgLoaded]);

    const handleMouseDown = (e) => {
        setIsDragging(true);
        setLastMousePos({ x: e.clientX, y: e.clientY });
    };

    const handleMouseMove = (e) => {
        if (!isDragging) return;
        const dx = e.clientX - lastMousePos.x;
        const dy = e.clientY - lastMousePos.y;
        setPan(p => ({ x: p.x + dx, y: p.y + dy }));
        setLastMousePos({ x: e.clientX, y: e.clientY });
    };

    const handleMouseUp = () => setIsDragging(false);

    const handleSave = () => {
        if (!canvasRef.current) return;
        const dataUrl = canvasRef.current.toDataURL('image/png');
        onSave(dataUrl);
        onClose();
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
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
                            className="relative w-[300px] h-[300px] overflow-hidden cursor-move rounded-lg border border-zinc-700 bg-black"
                            onMouseDown={handleMouseDown}
                            onMouseMove={handleMouseMove}
                            onMouseUp={handleMouseUp}
                            onMouseLeave={handleMouseUp}
                            onWheel={(e) => {
                                e.preventDefault();
                                const delta = -e.deltaY * 0.001;
                                setZoom(z => Math.min(Math.max(0.1, z + delta), 3));
                            }}
                        >
                            <canvas
                                ref={canvasRef}
                                width={300}
                                height={300}
                                className="w-full h-full object-cover"
                            />

                            {/* Circular Overlay Mask */}
                            <div
                                className="absolute inset-0 pointer-events-none"
                                style={{ background: 'radial-gradient(circle closest-side, transparent 100%, rgba(0,0,0,0.8) 100%)' }}
                            >
                            </div>

                            <div className="absolute inset-0 pointer-events-none rounded-full border-2 border-white/30"></div>
                        </div>

                        {/* Zoom */}
                        <div className="flex items-center gap-3 w-full px-4">
                            <ZoomOut size={16} className="text-zinc-400" />
                            <input
                                type="range"
                                min="0.1"
                                max="3"
                                step="0.1"
                                value={zoom}
                                onChange={(e) => setZoom(parseFloat(e.target.value))}
                                className="flex-1 h-1 bg-zinc-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:rounded-full"
                            />
                            <ZoomIn size={16} className="text-zinc-400" />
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
