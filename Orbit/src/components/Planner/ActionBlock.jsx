import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';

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

const ensureSubBlockTimes = (sBlocks, parentStart, parentEnd) => {
    const parentStartMs = typeof parentStart.getTime === 'function' ? parentStart.getTime() : new Date(parentStart).getTime();
    const parentEndMs = typeof parentEnd.getTime === 'function' ? parentEnd.getTime() : new Date(parentEnd).getTime();
    
    const hasMissingTimes = sBlocks.some(s => !s.startTime || !s.endTime);
    if (!hasMissingTimes) {
        let adjusted = sBlocks.map(s => ({
            ...s,
            startTime: new Date(s.startTime),
            endTime: new Date(s.endTime)
        }));
        
        // Adjust first block if it is before parentStart
        if (adjusted[0].startTime.getTime() < parentStartMs) {
            const duration = adjusted[0].endTime.getTime() - adjusted[0].startTime.getTime();
            adjusted[0].startTime = new Date(parentStartMs);
            adjusted[0].endTime = new Date(parentStartMs + duration);
        }
        // Ripple and clamp to parent bounds
        for (let i = 1; i < adjusted.length; i++) {
            if (adjusted[i].startTime.getTime() < adjusted[i - 1].endTime.getTime()) {
                const dur = adjusted[i].endTime.getTime() - adjusted[i].startTime.getTime();
                adjusted[i].startTime = new Date(adjusted[i - 1].endTime.getTime());
                adjusted[i].endTime = new Date(adjusted[i].startTime.getTime() + dur);
            }
        }
        if (adjusted[adjusted.length - 1].endTime.getTime() > parentEndMs) {
            const lastIdx = adjusted.length - 1;
            const duration = adjusted[lastIdx].endTime.getTime() - adjusted[lastIdx].startTime.getTime();
            adjusted[lastIdx].endTime = new Date(parentEndMs);
            adjusted[lastIdx].startTime = new Date(parentEndMs - duration);
            
            for (let i = lastIdx - 1; i >= 0; i--) {
                if (adjusted[i].endTime.getTime() > adjusted[i + 1].startTime.getTime()) {
                    const dur = adjusted[i].endTime.getTime() - adjusted[i].startTime.getTime();
                    adjusted[i].endTime = new Date(adjusted[i + 1].startTime.getTime());
                    adjusted[i].startTime = new Date(adjusted[i].endTime.getTime() - dur);
                }
            }
        }
        // Fallback: If even after that, first block goes before parentStart, scale them to fit
        if (adjusted[0].startTime.getTime() < parentStartMs) {
            const totalParentDuration = parentEndMs - parentStartMs;
            let totalSubDuration = 0;
            adjusted.forEach(s => { totalSubDuration += (s.endTime.getTime() - s.startTime.getTime()); });
            
            if (totalSubDuration > 0) {
                let currentStart = parentStartMs;
                adjusted = adjusted.map(s => {
                    const ratio = (s.endTime.getTime() - s.startTime.getTime()) / totalSubDuration;
                    const duration = Math.round(totalParentDuration * ratio);
                    const start = new Date(currentStart);
                    const end = new Date(currentStart + duration);
                    currentStart += duration;
                    return { ...s, startTime: start, endTime: end };
                });
            }
        }
        return adjusted;
    }

    // Initialize equally partitioned
    const totalDuration = parentEndMs - parentStartMs;
    const durationPerSub = Math.floor(totalDuration / sBlocks.length);
    return sBlocks.map((s, i) => {
        const start = new Date(parentStartMs + i * durationPerSub);
        const end = i === sBlocks.length - 1 
            ? new Date(parentEndMs) 
            : new Date(parentStartMs + (i + 1) * durationPerSub);
        return {
            ...s,
            startTime: start,
            endTime: end
        };
    });
};

const ActionBlock = ({ block, scale, timelineStart, onUpdate, onContextMenu, onInteract }) => {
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

    const paddingX = 4; // p-1 horizontal padding inside the container
    const containerWidth = Math.max(widthPx - 16, 10);
    const parentDurationMinutes = (block.endTime - block.startTime) / 60000;
    const usableWidth = Math.max(containerWidth - 2 * paddingX, 10);
    const containerScale = usableWidth / (parentDurationMinutes || 1);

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
    const isStudy = block.color === 'bg-red-600';
    
    const rawSubBlocks = block.subBlocks || (isStudy ? [
        {
            id: `sub-default-${block.id}`,
            type: 'study',
            subject: 'Permutations & Combinations (Class 11 Math)'
        }
    ] : []);

    const subBlocks = useMemo(() => {
        if (!isStudy) return [];
        return ensureSubBlockTimes(rawSubBlocks, block.startTime, block.endTime);
    }, [rawSubBlocks, block.startTime, block.endTime, isStudy]);

    // Sub-block dragging/resizing states
    const [activeSubDragId, setActiveSubDragId] = useState(null);
    const [subDragType, setSubDragType] = useState(null); // 'body', 'left', 'right'
    const [subDragStartMouseX, setSubDragStartMouseX] = useState(0);
    const [originalSubStartTime, setOriginalSubStartTime] = useState(null);
    const [originalSubEndTime, setOriginalSubEndTime] = useState(null);
    const [originalSubBlocks, setOriginalSubBlocks] = useState([]);

    const handleSubPointerDown = (e, subId, type) => {
        e.stopPropagation();
        e.preventDefault();
        setActiveSubDragId(subId);
        setSubDragType(type);
        setSubDragStartMouseX(e.clientX);
        
        const sub = subBlocks.find(s => s.id === subId);
        if (sub) {
            setOriginalSubStartTime(sub.startTime);
            setOriginalSubEndTime(sub.endTime);
            setOriginalSubBlocks(JSON.parse(JSON.stringify(subBlocks)));
        }
        onInteract();
    };

    const handleSubPointerMove = useCallback((e) => {
        if (!activeSubDragId) return;
        const deltaX = e.clientX - subDragStartMouseX;
        const deltaMinutes = deltaX / containerScale;
        const deltaMs = deltaMinutes * 60000;
        
        let targetSub = originalSubBlocks.find(s => s.id === activeSubDragId);
        if (!targetSub) return;
        
        let newStart = new Date(originalSubStartTime);
        let newEnd = new Date(originalSubEndTime);
        
        const origStartMs = new Date(originalSubStartTime).getTime();
        const origEndMs = new Date(originalSubEndTime).getTime();
        
        if (subDragType === 'body') {
            newStart = new Date(origStartMs + deltaMs);
            newEnd = new Date(origEndMs + deltaMs);
        } else if (subDragType === 'left') {
            newStart = new Date(origStartMs + deltaMs);
            if (newEnd.getTime() - newStart.getTime() < 5 * 60000) {
                newStart = new Date(newEnd.getTime() - 5 * 60000);
            }
        } else if (subDragType === 'right') {
            newEnd = new Date(origEndMs + deltaMs);
            if (newEnd.getTime() - newStart.getTime() < 5 * 60000) {
                newEnd = new Date(newStart.getTime() + 5 * 60000);
            }
        }
        
        let updated = originalSubBlocks.map(s => {
            if (s.id === activeSubDragId) {
                return { ...s, startTime: newStart, endTime: newEnd };
            }
            return { ...s, startTime: new Date(s.startTime), endTime: new Date(s.endTime) };
        });
        
        updated.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
        
        const idx = updated.findIndex(s => s.id === activeSubDragId);
        if (idx === -1) return;
        
        // Ripple forward
        for (let i = idx + 1; i < updated.length; i++) {
            if (updated[i].startTime.getTime() < updated[i - 1].endTime.getTime()) {
                const duration = updated[i].endTime.getTime() - updated[i].startTime.getTime();
                updated[i].startTime = new Date(updated[i - 1].endTime.getTime());
                updated[i].endTime = new Date(updated[i].startTime.getTime() + duration);
            }
        }
        
        // Ripple backward
        for (let i = idx - 1; i >= 0; i--) {
            if (updated[i].endTime.getTime() > updated[i + 1].startTime.getTime()) {
                const duration = updated[i].endTime.getTime() - updated[i].startTime.getTime();
                updated[i].endTime = new Date(updated[i + 1].startTime.getTime());
                updated[i].startTime = new Date(updated[i].endTime.getTime() - duration);
            }
        }
        
        const parentStartMs = new Date(block.startTime).getTime();
        const parentEndMs = new Date(block.endTime).getTime();
        
        // Cap to parent bounds
        if (updated.length > 0 && updated[0].startTime.getTime() < parentStartMs) {
            const duration = updated[0].endTime.getTime() - updated[0].startTime.getTime();
            updated[0].startTime = new Date(parentStartMs);
            updated[0].endTime = new Date(parentStartMs + duration);
            
            for (let i = 1; i < updated.length; i++) {
                if (updated[i].startTime.getTime() < updated[i - 1].endTime.getTime()) {
                    const dur = updated[i].endTime.getTime() - updated[i].startTime.getTime();
                    updated[i].startTime = new Date(updated[i - 1].endTime.getTime());
                    updated[i].endTime = new Date(updated[i].startTime.getTime() + dur);
                }
            }
        }
        
        if (updated.length > 0 && updated[updated.length - 1].endTime.getTime() > parentEndMs) {
            const lastIdx = updated.length - 1;
            const duration = updated[lastIdx].endTime.getTime() - updated[lastIdx].startTime.getTime();
            updated[lastIdx].endTime = new Date(parentEndMs);
            updated[lastIdx].startTime = new Date(parentEndMs - duration);
            
            for (let i = lastIdx - 1; i >= 0; i--) {
                if (updated[i].endTime.getTime() > updated[i + 1].startTime.getTime()) {
                    const dur = updated[i].endTime.getTime() - updated[i].startTime.getTime();
                    updated[i].endTime = new Date(updated[i + 1].startTime.getTime());
                    updated[i].startTime = new Date(updated[i].endTime.getTime() - dur);
                }
            }
        }
        
        if (updated[0].startTime.getTime() < parentStartMs) {
            return;
        }
        
        onUpdate({ subBlocks: updated });
    }, [activeSubDragId, subDragStartMouseX, containerScale, originalSubStartTime, originalSubEndTime, originalSubBlocks, block.startTime, block.endTime, onUpdate]);

    const handleSubPointerUp = useCallback(() => {
        setActiveSubDragId(null);
        setSubDragType(null);
    }, []);

    useEffect(() => {
        if (!activeSubDragId) return;
        
        window.addEventListener('pointermove', handleSubPointerMove);
        window.addEventListener('pointerup', handleSubPointerUp);
        
        return () => {
            window.removeEventListener('pointermove', handleSubPointerMove);
            window.removeEventListener('pointerup', handleSubPointerUp);
        };
    }, [activeSubDragId, handleSubPointerMove, handleSubPointerUp]);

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
            {(() => {
                if (widthPx < 50) return null;
                if (isStudy) {
                    return (
                        <>
                            {/* Floating Header Wrapper */}
                            <div 
                                ref={textWrapperRef}
                                className="absolute top-0 h-7 px-3 py-0 flex flex-col justify-center select-none box-border w-full pointer-events-none"
                            >
                                {/* Header: Title and Time */}
                                <div className="flex justify-between items-center w-full px-1 pointer-events-none pt-0.5">
                                    <span className="text-white font-bold text-xs truncate drop-shadow">
                                        {block.title}
                                    </span>
                                    <span className={`text-[10px] font-semibold truncate ${theme.textMuted} drop-shadow`}>
                                        {formatTime(block.startTime)} - {formatTime(block.endTime)}
                                    </span>
                                </div>
                            </div>

                            {/* Fixed Sub-blocks Container (Blank Space) */}
                            <div 
                                className="absolute bottom-1.5 left-2 right-2 top-7 bg-zinc-950/50 border border-dashed border-red-500/30 hover:border-red-500/45 rounded-xl p-1 pointer-events-auto transition-colors"
                                onPointerDown={(e) => e.stopPropagation()}
                                onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onContextMenu(e, block.id);
                                }}
                            >
                                {subBlocks.map((sub) => {
                                    const isSubStudy = sub.type === 'study';
                                    let subLeftPx = ((sub.startTime - block.startTime) / 60000) * containerScale + paddingX;
                                    let subWidthPx = ((sub.endTime - sub.startTime) / 60000) * containerScale;
                                    const durMin = Math.round((sub.endTime - sub.startTime) / 60000);
                                    
                                    subWidthPx = Math.max(subWidthPx, 12);
                                    if (subLeftPx + subWidthPx > containerWidth - paddingX) {
                                        subLeftPx = containerWidth - paddingX - subWidthPx;
                                        if (subLeftPx < paddingX) {
                                            subLeftPx = paddingX;
                                            subWidthPx = Math.max(containerWidth - 2 * paddingX, 10);
                                        }
                                    }
                                    
                                    return (
                                        <div
                                            key={sub.id}
                                            className={`absolute top-1 bottom-1 rounded-lg flex flex-col justify-center items-center overflow-hidden text-center cursor-grab active:cursor-grabbing transition-opacity duration-200 select-none border group/sub ${
                                                isSubStudy 
                                                    ? 'bg-gradient-to-r from-red-600/40 to-rose-600/40 hover:from-red-600/50 hover:to-rose-600/50 border-red-500/40 hover:border-red-500/60 shadow-inner' 
                                                    : 'bg-zinc-900/60 hover:bg-zinc-900/80 border-zinc-800/80 hover:border-zinc-700'
                                            }`}
                                            style={{
                                                left: `${subLeftPx}px`,
                                                width: `${subWidthPx}px`
                                            }}
                                            onPointerDown={(e) => handleSubPointerDown(e, sub.id, 'body')}
                                            onContextMenu={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                onContextMenu(e, block.id, sub.id);
                                            }}
                                        >
                                            {/* Sub-block Left Resize Handle */}
                                            <div 
                                                className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize group/handle z-10"
                                                onPointerDown={(e) => handleSubPointerDown(e, sub.id, 'left')}
                                            >
                                                <div className="absolute left-0.5 top-1/2 -translate-y-1/2 w-0.5 h-4 bg-white/20 rounded-full group-hover/handle:bg-white/50 transition-colors" />
                                            </div>

                                            {/* Sub-block Right Resize Handle */}
                                            <div 
                                                className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize group/handle z-10"
                                                onPointerDown={(e) => handleSubPointerDown(e, sub.id, 'right')}
                                            >
                                                <div className="absolute right-0.5 top-1/2 -translate-y-1/2 w-0.5 h-4 bg-white/20 rounded-full group-hover/handle:bg-white/50 transition-colors" />
                                            </div>

                                            <span className="text-[11px] font-bold truncate w-full px-2.5 text-white pointer-events-none select-none">
                                                {isSubStudy ? sub.subject.split('(')[0].trim() : '☕ Break'}
                                            </span>
                                            <span className="text-[9px] text-white/60 truncate w-full px-2.5 font-semibold leading-none mt-0.5 pointer-events-none select-none">
                                                {isSubStudy ? (
                                                    `${durMin}m • ${sub.subject.includes('(') ? sub.subject.slice(sub.subject.indexOf('(') + 1, sub.subject.indexOf(')')) : 'Math'}`
                                                ) : (
                                                    `${durMin}m`
                                                )}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    );
                }

                // Default layout for other action blocks
                return (
                    <div 
                        ref={textWrapperRef}
                        className="absolute top-0 bottom-0 px-6 py-1.5 overflow-hidden pointer-events-none flex flex-col justify-between items-center text-center select-none box-border w-full"
                    >
                        <div className="text-white font-semibold text-sm whitespace-nowrap truncate drop-shadow-md w-full max-w-full px-1">
                            {block.title}
                        </div>
                        <div className={`text-xs font-medium whitespace-nowrap truncate drop-shadow-md w-full max-w-full px-1 ${theme.textMuted}`}>
                            {formatTime(block.startTime)} - {formatTime(block.endTime)}
                        </div>
                    </div>
                );
            })()}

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
