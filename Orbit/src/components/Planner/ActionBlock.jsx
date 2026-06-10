import React, { useRef, useState, useEffect, useCallback } from 'react';

const COLOR_THEMES = {
    'bg-red-600': {
        bg: 'bg-red-600/85 backdrop-blur-md',
        border: 'border-red-500/95',
        textMuted: 'text-red-100/90',
    },
    'bg-emerald-600': {
        bg: 'bg-emerald-500/40 backdrop-blur-md',
        border: 'border-emerald-500/50',
        textMuted: 'text-emerald-200/80',
    },
    'bg-amber-500': {
        bg: 'bg-amber-500/40 backdrop-blur-md',
        border: 'border-amber-500/50',
        textMuted: 'text-amber-200/80',
    },
    'bg-sky-600': {
        bg: 'bg-sky-500/40 backdrop-blur-md',
        border: 'border-sky-500/50',
        textMuted: 'text-sky-200/80',
    }
};

const ActionBlock = ({ block, scale, timelineStart, timelineEnd, trackWidth, onUpdate, onContextMenu, onInteract }) => {
    const blockRef = useRef(null);
    // Internal state for dragging
    const [isDragging, setIsDragging] = useState(false);
    const [dragType, setDragType] = useState(null); // 'body', 'left', 'right'
    const [dragStartMouseX, setDragStartMouseX] = useState(0);
    const [originalStartTime, setOriginalStartTime] = useState(null);
    const [originalEndTime, setOriginalEndTime] = useState(null);
    const [originalScrollLeft, setOriginalScrollLeft] = useState(0);
    const latestPointerXRef = useRef(0);

    // Position calculations directly from props
    const minutesFromStart = (block.startTime - timelineStart) / 60000;
    const durationMinutes = (block.endTime - block.startTime) / 60000;
    
    const leftPx = minutesFromStart * scale;
    const widthPx = durationMinutes * scale;

    const textWrapperRef = useRef(null);

    const updatePosition = useCallback(() => {
        const container = blockRef.current?.closest('.overflow-x-auto');
        const textWrapper = textWrapperRef.current;
        if (!container || !textWrapper || !blockRef.current) return;
        
        const scrollLeft = container.scrollLeft;
        const clientWidth = container.clientWidth;
        
        const trackOffset = 32; // px-8 padding in the parent scrollable container
        const blockLeft = trackOffset + leftPx;
        const blockWidth = widthPx;
        
        const visibleLeft = Math.max(blockLeft, scrollLeft);
        const visibleRight = Math.min(blockLeft + blockWidth, scrollLeft + clientWidth);
        
        if (visibleLeft < visibleRight) {
            const wrapperLeft = visibleLeft - blockLeft;
            const wrapperWidth = visibleRight - visibleLeft;
            
            if (wrapperWidth < 50) {
                textWrapper.style.display = 'none';
            } else {
                textWrapper.style.display = 'flex';
                textWrapper.style.position = 'absolute';
                textWrapper.style.left = `${wrapperLeft}px`;
                textWrapper.style.width = `${wrapperWidth}px`;
                textWrapper.style.boxSizing = 'border-box';
            }
        } else {
            textWrapper.style.display = 'none';
        }
    }, [leftPx, widthPx]);

    // Handle scroll listener to float text elements dynamically
    useEffect(() => {
        const container = blockRef.current?.closest('.overflow-x-auto');
        if (!container) return;
        
        const handleScroll = () => {
            requestAnimationFrame(updatePosition);
        };
        
        container.addEventListener('scroll', handleScroll);
        
        // Update position in next animation frame to ensure DOM layout is committed
        requestAnimationFrame(updatePosition);
        
        return () => {
            container.removeEventListener('scroll', handleScroll);
        };
    }, [leftPx, widthPx, isDragging, updatePosition]);

    const handlePointerDown = (e, type) => {
        e.stopPropagation();
        e.preventDefault(); // prevent text selection
        setIsDragging(true);
        setDragType(type);
        setDragStartMouseX(e.clientX);
        latestPointerXRef.current = e.clientX;
        setOriginalStartTime(block.startTime);
        setOriginalEndTime(block.endTime);
        
        const container = blockRef.current?.closest('.overflow-x-auto');
        const startScroll = container ? container.scrollLeft : 0;
        setOriginalScrollLeft(startScroll);
        
        onInteract();
    };

    useEffect(() => {
        if (!isDragging) return;

        let animationFrameId;

        // Auto-scroll loop
        const tick = () => {
            const scrollContainer = blockRef.current?.closest('.overflow-x-auto');
            if (scrollContainer) {
                const rect = scrollContainer.getBoundingClientRect();
                const mouseX = latestPointerXRef.current;
                
                let scrollSpeed = 0;
                const threshold = 60; // pixels proximity to trigger scroll
                
                if (mouseX < rect.left + threshold) {
                    const distance = rect.left + threshold - mouseX;
                    scrollSpeed = -Math.min(15, Math.max(2, (distance / threshold) * 12));
                } else if (mouseX > rect.right - threshold) {
                    const distance = mouseX - (rect.right - threshold);
                    scrollSpeed = Math.min(15, Math.max(2, (distance / threshold) * 12));
                }
                
                if (scrollSpeed !== 0) {
                    const prevScroll = scrollContainer.scrollLeft;
                    scrollContainer.scrollLeft += scrollSpeed;
                    const actualDiff = scrollContainer.scrollLeft - prevScroll;
                    
                    if (Math.abs(actualDiff) > 0.01) {
                        const currentScrollLeft = scrollContainer.scrollLeft;
                        const deltaX = (mouseX - dragStartMouseX) + (currentScrollLeft - originalScrollLeft);
                        const deltaMinutes = deltaX / scale;
                        const deltaMs = deltaMinutes * 60000;
                        
                        let newStart = originalStartTime;
                        let newEnd = originalEndTime;
                        
                        if (dragType === 'body') {
                            newStart = new Date(originalStartTime.getTime() + deltaMs);
                            newEnd = new Date(originalEndTime.getTime() + deltaMs);
                        } else if (dragType === 'left') {
                            newStart = new Date(originalStartTime.getTime() + deltaMs);
                            if (newEnd.getTime() - newStart.getTime() < 5 * 60000) {
                                newStart = new Date(newEnd.getTime() - 5 * 60000);
                            }
                        } else if (dragType === 'right') {
                            newEnd = new Date(originalEndTime.getTime() + deltaMs);
                            if (newEnd.getTime() - newStart.getTime() < 5 * 60000) {
                                newEnd = new Date(newStart.getTime() + 5 * 60000);
                            }
                        }
                        
                        onUpdate({
                            startTime: newStart,
                            endTime: newEnd
                        });
                    }
                }
            }
            animationFrameId = requestAnimationFrame(tick);
        };

        animationFrameId = requestAnimationFrame(tick);

        const handlePointerMove = (e) => {
            latestPointerXRef.current = e.clientX;
            
            const container = blockRef.current?.closest('.overflow-x-auto');
            const currentScroll = container ? container.scrollLeft : originalScrollLeft;
            
            const deltaX = (e.clientX - dragStartMouseX) + (currentScroll - originalScrollLeft);
            const deltaMinutes = deltaX / scale;
            const deltaMs = deltaMinutes * 60000;

            let newStart = originalStartTime;
            let newEnd = originalEndTime;

            if (dragType === 'body') {
                newStart = new Date(originalStartTime.getTime() + deltaMs);
                newEnd = new Date(originalEndTime.getTime() + deltaMs);
            } else if (dragType === 'left') {
                newStart = new Date(originalStartTime.getTime() + deltaMs);
                if (newEnd.getTime() - newStart.getTime() < 5 * 60000) {
                    newStart = new Date(newEnd.getTime() - 5 * 60000);
                }
            } else if (dragType === 'right') {
                newEnd = new Date(originalEndTime.getTime() + deltaMs);
                if (newEnd.getTime() - newStart.getTime() < 5 * 60000) {
                    newEnd = new Date(newStart.getTime() + 5 * 60000);
                }
            }

            onUpdate({
                startTime: newStart,
                endTime: newEnd
            });
        };

        const handlePointerUp = () => {
            setIsDragging(false);
            setDragType(null);
        };

        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);

        return () => {
            cancelAnimationFrame(animationFrameId);
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', handlePointerUp);
        };
    }, [isDragging, dragType, dragStartMouseX, scale, originalStartTime, originalEndTime, originalScrollLeft, onUpdate]);

    const formatTime = (date) => {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    const theme = COLOR_THEMES[block.color] || COLOR_THEMES['bg-sky-600'];

    return (
        <>
            <style dangerouslySetInnerHTML={{__html: `
                @keyframes blockZoomIn {
                    from { transform: scale(0.6); opacity: 0; }
                    to { transform: scale(1); opacity: 1; }
                }
                .animate-block-zoom {
                    animation: blockZoomIn 0.35s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
                }
            `}} />
            <div 
                ref={blockRef}
                className={`absolute rounded-xl shadow-lg border animate-block-zoom ${theme.bg} ${theme.border} ${
                    isDragging ? 'opacity-90 z-10 cursor-grabbing ring-2 ring-white/20' : 'opacity-100 hover:ring-1 hover:ring-white/10 cursor-grab hover:z-10'
                } transition-opacity`}
            style={{ 
                left: `${leftPx}px`, 
                width: `${Math.max(widthPx, 10)}px`,
                top: '48px',
                bottom: '12px'
            }}
            onPointerDown={(e) => handlePointerDown(e, 'body')}
            onContextMenu={(e) => {
                e.preventDefault();
                onContextMenu(e, block.id);
            }}
        >
            {/* Left Resize Handle */}
            <div 
                className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize group"
                onPointerDown={(e) => handlePointerDown(e, 'left')}
            >
                <div className="absolute left-1 top-1/2 -translate-y-1/2 w-1 h-6 bg-white/20 rounded-full group-hover:bg-white/50 transition-colors" />
            </div>

            {/* Content */}
            <div 
                ref={textWrapperRef}
                className="absolute top-0 bottom-0 px-6 py-2 overflow-hidden pointer-events-none flex flex-col justify-center items-center text-center select-none box-border w-full"
                style={{ display: widthPx < 50 ? 'none' : 'flex' }}
            >
                <div className="text-white font-semibold text-sm whitespace-nowrap truncate drop-shadow-md w-full max-w-full px-1">
                    {block.title}
                </div>
                <div className={`text-xs font-medium whitespace-nowrap truncate drop-shadow-md w-full max-w-full px-1 ${theme.textMuted}`}>
                    {formatTime(block.startTime)} - {formatTime(block.endTime)}
                </div>
            </div>

            {/* Right Resize Handle */}
            <div 
                className="absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize group"
                onPointerDown={(e) => handlePointerDown(e, 'right')}
            >
                <div className="absolute right-1 top-1/2 -translate-y-1/2 w-1 h-6 bg-white/20 rounded-full group-hover:bg-white/50 transition-colors" />
            </div>
        </div>
    </>
);
};

export default ActionBlock;
