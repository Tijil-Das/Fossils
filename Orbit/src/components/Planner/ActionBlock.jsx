import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { Wifi, WifiOff } from 'lucide-react';

export const CUSTOM_COLOR_PRESETS = [
    { id: 'cobalt',     name: 'Cobalt',        hex: '#1D4ED8' },
    { id: 'sky',        name: 'Ocean Blue',    hex: '#0369A1' },
    { id: 'cyan',       name: 'Deep Cyan',     hex: '#0E7490' },
    { id: 'seafoam',    name: 'Deep Teal',     hex: '#0F766E' },
    { id: 'mint',       name: 'Forest Green',  hex: '#15803D' },
    { id: 'acidlime',   name: 'Dark Lime',     hex: '#3F6212' },
    { id: 'peach',      name: 'Burnt Orange',  hex: '#C2410C' },
    { id: 'coral',      name: 'Deep Rose',     hex: '#BE123C' },
    { id: 'magenta',    name: 'Dark Magenta',  hex: '#A21CAF' },
    { id: 'deeppink',   name: 'Dark Pink',     hex: '#9D174D' },
    { id: 'salmon',     name: 'Rust',          hex: '#EA580C' },
    { id: 'gold',       name: 'Dark Amber',    hex: '#B45309' },
    { id: 'periwinkle', name: 'Deep Indigo',   hex: '#4338CA' },
    { id: 'violet',     name: 'Deep Violet',   hex: '#6D28D9' },
    { id: 'lavender',   name: 'Dark Purple',   hex: '#7E22CE' },
    { id: 'chartreuse', name: 'Olive',         hex: '#4D7C0F' },
];

const COLOR_THEMES = {
    'bg-red-600': {
        bg: 'bg-red-600/85 backdrop-blur-md',
        border: 'border-red-500/95',
        textMuted: 'text-red-50/95',
    },
    'bg-emerald-600': {
        bg: 'bg-emerald-500/40 backdrop-blur-md',
        border: 'border-emerald-500/50',
        textMuted: 'text-emerald-50/95',
    },
    'bg-amber-500': {
        bg: 'bg-yellow-500/50 backdrop-blur-md',
        border: 'border-yellow-500/60',
        textMuted: 'text-yellow-100/90',
    },
    'bg-yellow-500': {
        bg: 'bg-yellow-500/50 backdrop-blur-md',
        border: 'border-yellow-500/60',
        textMuted: 'text-yellow-100/90',
    },
    'bg-sky-600': {
        bg: 'bg-sky-500/40 backdrop-blur-md',
        border: 'border-sky-500/50',
        textMuted: 'text-sky-50/95',
    }
};

const getDurationText = (start, end) => {
    const startMs = typeof start.getTime === 'function' ? start.getTime() : new Date(start).getTime();
    const endMs = typeof end.getTime === 'function' ? end.getTime() : new Date(end).getTime();
    const diffMins = Math.round((endMs - startMs) / 60000);
    
    if (diffMins < 60) {
        return `${diffMins}m`;
    }
    const hrs = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
};

const ensureSubBlockTimes = (sBlocks, parentStart, parentEnd) => {
    const parentStartMs = typeof parentStart.getTime === 'function' ? parentStart.getTime() : new Date(parentStart).getTime();
    const parentEndMs = typeof parentEnd.getTime === 'function' ? parentEnd.getTime() : new Date(parentEnd).getTime();
    
    if (sBlocks.length === 0) return [];
    
    const hasMissingTimes = sBlocks.some(s => !s.startTime || !s.endTime);
    let isContiguous = true;
    if (!hasMissingTimes) {
        const firstStart = new Date(sBlocks[0].startTime).getTime();
        const lastEnd = new Date(sBlocks[sBlocks.length - 1].endTime).getTime();
        if (Math.abs(firstStart - parentStartMs) > 1000 || Math.abs(lastEnd - parentEndMs) > 1000) {
            isContiguous = false;
        }
        for (let i = 1; i < sBlocks.length; i++) {
            const prevEnd = new Date(sBlocks[i - 1].endTime).getTime();
            const currStart = new Date(sBlocks[i].startTime).getTime();
            if (Math.abs(currStart - prevEnd) > 1000) {
                isContiguous = false;
            }
        }
    }
    
    if (!hasMissingTimes && isContiguous) {
        return sBlocks.map(s => ({
            ...s,
            startTime: new Date(s.startTime),
            endTime: new Date(s.endTime)
        }));
    }
    
    if (hasMissingTimes) {
        // Fallback or initialization: Equal partition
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
    }

    // Scale existing durations proportionally to fit the new parent bounds
    const parentDuration = parentEndMs - parentStartMs;
    const oldDurations = sBlocks.map(s => {
        const start = new Date(s.startTime).getTime();
        const end = new Date(s.endTime).getTime();
        return Math.max(0, end - start);
    });
    const oldTotalDuration = oldDurations.reduce((sum, d) => sum + d, 0) || 1;
    
    let currentStart = parentStartMs;
    return sBlocks.map((s, i) => {
        const ratio = oldDurations[i] / oldTotalDuration;
        const newDur = Math.round(parentDuration * ratio);
        const start = new Date(currentStart);
        const end = i === sBlocks.length - 1 
            ? new Date(parentEndMs) 
            : new Date(currentStart + newDur);
        currentStart = end.getTime();
        return {
            ...s,
            startTime: start,
            endTime: end
        };
    });
};

const ActionBlock = ({ block, scale, timelineStart, hasMusicTrack, onUpdate, onContextMenu, onInteract, onMusicClick, readOnly = false, onBlockHover, onBlockHoverEnd }) => {
    const blockRef = useRef(null);
    const musicScrollContainerRef = useRef(null);

    const theme = COLOR_THEMES[block.color] || COLOR_THEMES['bg-sky-600'];
    const isStudy = block.color === 'bg-red-600';
    const isMusic = block.color === 'bg-emerald-600';
    const isGame = block.color === 'bg-yellow-500' || block.color === 'bg-amber-500';
    const isCustom = !isStudy && !isMusic && !isGame;
    const customColorHex = isCustom
        ? (CUSTOM_COLOR_PRESETS.find(p => p.id === block.color.replace('custom-', '')) || CUSTOM_COLOR_PRESETS[0]).hex
        : null;
    
    const rawSubBlocks = block.subBlocks || (isStudy ? [
        {
            id: `sub-default-${block.id}`,
            type: 'study',
            subject: 'Permutations & Combinations (Class 11 Math)'
        }
    ] : (isGame ? [
        {
            id: `sub-default-${block.id}`,
            type: 'game',
            subject: 'Flappy bird'
        }
    ] : []));

    const subBlocks = useMemo(() => {
        if (!isStudy && !isGame) return [];
        return ensureSubBlockTimes(rawSubBlocks, block.startTime, block.endTime);
    }, [rawSubBlocks, block.startTime, block.endTime, isStudy, isGame]);

    const minParentDuration = (isStudy || isGame) ? Math.max(1, rawSubBlocks.length) * 5 * 60000 : 5 * 60000;

    // Internal state for dragging
    const [isDragging, setIsDragging] = useState(false);
    const [dragType, setDragType] = useState(null); // 'body', 'left', 'right'
    const [dragStartMouseX, setDragStartMouseX] = useState(0);
    const [originalStartTime, setOriginalStartTime] = useState(null);
    const [originalEndTime, setOriginalEndTime] = useState(null);
    const [originalScrollLeft, setOriginalScrollLeft] = useState(0);
    const latestPointerXRef = useRef(0);
    const latestPointerYRef = useRef(0);

    // Task description inline editing (custom blocks only)
    const [isEditingTask, setIsEditingTask] = useState(false);
    const [editedTask, setEditedTask] = useState('');
    const [isHoveringTask, setIsHoveringTask] = useState(false);
    const taskScrollContainerRef = useRef(null);
    const lastUserInteractionTimeRef = useRef(0);

    // Position calculations directly from props
    const minutesFromStart = (block.startTime - timelineStart) / 60000;
    const durationMinutes = (block.endTime - block.startTime) / 60000;
    
    const leftPx = minutesFromStart * scale;
    const widthPx = durationMinutes * scale;

    const blockStyle = useMemo(() => {
        let top = readOnly ? '17px' : '33px';
        if (hasMusicTrack) {
            top = block.track === 'music' 
                ? (readOnly ? '142px' : '175px') 
                : (readOnly ? '17px' : '33px');
        }
        const height = readOnly ? '100px' : '120px';
        return {
            left: `${leftPx}px`,
            width: `${Math.max(widthPx, 10)}px`,
            top,
            height
        };
    }, [leftPx, widthPx, hasMusicTrack, block.track, readOnly]);

    const paddingX = 4; // Horizontal padding inside the container
    const containerWidth = Math.max(widthPx - 30, 10); // left-[14px] and right-[14px] = 28px offset, plus 2px for parent's 1px left/right borders = 30px
    const parentDurationMinutes = (block.endTime - block.startTime) / 60000;
    const usableWidth = Math.max(containerWidth - 2 * paddingX - 2, 10); // account for 1px left/right borders of the dashed container and paddingX
    const containerScale = usableWidth / (parentDurationMinutes || 1);


    const handlePointerDown = (e, type) => {
        if (readOnly) return;
        e.stopPropagation();
        e.preventDefault(); // prevent text selection
        setIsDragging(true);
        setDragType(type);
        setDragStartMouseX(e.clientX);
        latestPointerXRef.current = e.clientX;
        latestPointerYRef.current = e.clientY;
        setOriginalStartTime(block.startTime);
        setOriginalEndTime(block.endTime);
        
        const container = blockRef.current?.closest('.overflow-x-auto');
        const startScroll = container ? container.scrollLeft : 0;
        setOriginalScrollLeft(startScroll);
        
        onInteract();
    };

    useEffect(() => {
        if (!isDragging || readOnly) return;

        let animationFrameId;

        const getTrackUpdate = (pointerY) => {
            let trackUpdate = {};
            if (block.color === 'bg-emerald-600' && dragType === 'body') {
                const trackElement = blockRef.current?.parentElement;
                if (trackElement) {
                    const trackRect = trackElement.getBoundingClientRect();
                    const relativeY = pointerY - trackRect.top;
                    
                    let targetTrack = block.track || 'primary';
                    if (hasMusicTrack) {
                        if (block.track === 'music') {
                            if (relativeY < 121) {
                                targetTrack = 'primary';
                            }
                        } else {
                            if (relativeY > 174) {
                                targetTrack = 'music';
                            }
                        }
                    } else {
                        targetTrack = relativeY > 121 ? 'music' : 'primary';
                    }
                    if (targetTrack !== block.track) {
                        trackUpdate.track = targetTrack;
                    }
                }
            }
            return trackUpdate;
        };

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
                            if (newEnd.getTime() - newStart.getTime() < minParentDuration) {
                                newStart = new Date(newEnd.getTime() - minParentDuration);
                            }
                        } else if (dragType === 'right') {
                            newEnd = new Date(originalEndTime.getTime() + deltaMs);
                            if (newEnd.getTime() - newStart.getTime() < minParentDuration) {
                                newEnd = new Date(newStart.getTime() + minParentDuration);
                            }
                        }
                        
                        onUpdate({
                            startTime: newStart,
                            endTime: newEnd,
                            dragType,
                            ...getTrackUpdate(latestPointerYRef.current)
                        });
                    }
                }
            }
            animationFrameId = requestAnimationFrame(tick);
        };

        animationFrameId = requestAnimationFrame(tick);

        const handlePointerMove = (e) => {
            latestPointerXRef.current = e.clientX;
            latestPointerYRef.current = e.clientY;
            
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
                if (newEnd.getTime() - newStart.getTime() < minParentDuration) {
                    newStart = new Date(newEnd.getTime() - minParentDuration);
                }
            } else if (dragType === 'right') {
                newEnd = new Date(originalEndTime.getTime() + deltaMs);
                if (newEnd.getTime() - newStart.getTime() < minParentDuration) {
                    newEnd = new Date(newStart.getTime() + minParentDuration);
                }
            }

            onUpdate({
                startTime: newStart,
                endTime: newEnd,
                dragType,
                ...getTrackUpdate(e.clientY)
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
    }, [isDragging, dragType, dragStartMouseX, scale, originalStartTime, originalEndTime, originalScrollLeft, onUpdate, minParentDuration, block.color, block.track, hasMusicTrack, readOnly]);

    const formatTime = (date) => {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    // Sub-block dragging/resizing states
    const [activeSubDragId, setActiveSubDragId] = useState(null);
    const [subDragType, setSubDragType] = useState(null); // 'body', 'left', 'right'
    const [subDragStartMouseX, setSubDragStartMouseX] = useState(0);
    const [originalSubStartTime, setOriginalSubStartTime] = useState(null);
    const [originalSubEndTime, setOriginalSubEndTime] = useState(null);
    const [originalSubBlocks, setOriginalSubBlocks] = useState([]);
    const [subDragOffsetPx, setSubDragOffsetPx] = useState(0);

    const handleSubPointerDown = (e, subId, type) => {
        if (readOnly) return;
        e.stopPropagation();
        e.preventDefault();
        setActiveSubDragId(subId);
        setSubDragType(type);
        setSubDragStartMouseX(e.clientX);
        setSubDragOffsetPx(0);
        
        const sub = subBlocks.find(s => s.id === subId);
        if (sub) {
            setOriginalSubStartTime(sub.startTime);
            setOriginalSubEndTime(sub.endTime);
            setOriginalSubBlocks(JSON.parse(JSON.stringify(subBlocks)));
        }
        onInteract();
    };

    const handleSubPointerMove = useCallback((e) => {
        if (!activeSubDragId || readOnly) return;
        const deltaX = e.clientX - subDragStartMouseX;
        const deltaMinutes = deltaX / containerScale;
        const deltaMs = deltaMinutes * 60000;
        
        const parentStartMs = new Date(block.startTime).getTime();
        const parentEndMs = new Date(block.endTime).getTime();
        const N = originalSubBlocks.length;
        const idx = originalSubBlocks.findIndex(s => s.id === activeSubDragId);
        if (idx === -1) return;
        
        let updated = originalSubBlocks.map(s => ({
            ...s,
            startTime: new Date(s.startTime),
            endTime: new Date(s.endTime)
        }));
        
        const origDurs = originalSubBlocks.map(s => 
            new Date(s.endTime).getTime() - new Date(s.startTime).getTime()
        );
        
        if (subDragType === 'left' || subDragType === 'right') {
            const b = subDragType === 'left' ? idx : idx + 1;
            const originalBoundaryTime = subDragType === 'left'
                ? new Date(originalSubStartTime).getTime()
                : new Date(originalSubEndTime).getTime();
            let newBoundary = originalBoundaryTime + deltaMs;
            
            // Hard limits for boundary b:
            // At least b * 5 minutes from parentStart
            const minBoundaryTime = parentStartMs + b * 5 * 60000;
            // At least (N - b) * 5 minutes from parentEnd
            const maxBoundaryTime = parentEndMs - (N - b) * 5 * 60000;
            
            newBoundary = Math.max(minBoundaryTime, Math.min(newBoundary, maxBoundaryTime));
            
            // Build current boundaries from originalSubBlocks
            const B = [];
            B.push(parentStartMs);
            for (let i = 0; i < N - 1; i++) {
                B.push(new Date(originalSubBlocks[i].endTime).getTime());
            }
            B.push(parentEndMs);
            
            // Update the dragged boundary
            B[b] = newBoundary;
            
            // Push/pull preceding boundaries:
            for (let i = b - 1; i >= 1; i--) {
                if (B[i] > B[i + 1] - 5 * 60000) {
                    B[i] = B[i + 1] - 5 * 60000;
                }
            }
            
            // Push/pull succeeding boundaries:
            for (let i = b + 1; i <= N - 1; i++) {
                if (B[i] < B[i - 1] + 5 * 60000) {
                    B[i] = B[i - 1] + 5 * 60000;
                }
            }
            
            // Apply boundaries back to updated sub-blocks
            for (let i = 0; i < N; i++) {
                updated[i].startTime = new Date(B[i]);
                updated[i].endTime = new Date(B[i + 1]);
            }
            onUpdate({ subBlocks: updated });
        }
        else if (subDragType === 'body') {
            const dragSub = originalSubBlocks[idx];
            const dragDur = origDurs[idx];
            
            // Calculate current visual center of the dragged subblock
            const dragSubLeft = ((new Date(dragSub.startTime).getTime() - parentStartMs) / 60000) * containerScale + paddingX;
            const dragSubWidth = (dragDur / 60000) * containerScale;
            const dragSubCenter = dragSubLeft + dragSubWidth / 2 + deltaX;
            
            setSubDragOffsetPx(deltaX);
            
            // Find which slot newIdx the dragged block should occupy by finding the closest center among all slots
            let newIdx = idx;
            let closestDist = Infinity;
            for (let k = 0; k < N; k++) {
                const sub_k = originalSubBlocks[k];
                const left_k = ((new Date(sub_k.startTime).getTime() - parentStartMs) / 60000) * containerScale + paddingX;
                const width_k = (origDurs[k] / 60000) * containerScale;
                const center_k = left_k + width_k / 2;
                
                const dist = Math.abs(dragSubCenter - center_k);
                if (dist < closestDist) {
                    closestDist = dist;
                    newIdx = k;
                }
            }
            
            if (newIdx !== idx) {
                const reordered = [...originalSubBlocks];
                const [draggedItem] = reordered.splice(idx, 1);
                reordered.splice(newIdx, 0, draggedItem);
                
                const newDurs = reordered.map(s => {
                    const start = new Date(s.startTime).getTime();
                    const end = new Date(s.endTime).getTime();
                    return end - start;
                });
                
                let currentStart = parentStartMs;
                const updatedList = reordered.map((s, i) => {
                    const start = new Date(currentStart);
                    const end = i === N - 1 ? new Date(parentEndMs) : new Date(currentStart + newDurs[i]);
                    currentStart = end.getTime();
                    return {
                        ...s,
                        startTime: start,
                        endTime: end
                    };
                });
                
                onUpdate({ subBlocks: updatedList });
                setOriginalSubBlocks(updatedList);
                
                const oldLeft = ((new Date(dragSub.startTime).getTime() - parentStartMs) / 60000) * containerScale;
                const newLeft = ((updatedList[newIdx].startTime.getTime() - parentStartMs) / 60000) * containerScale;
                const shiftPx = newLeft - oldLeft;
                
                setSubDragStartMouseX(prev => prev + shiftPx);
                setSubDragOffsetPx(deltaX - shiftPx);
                
                setOriginalSubStartTime(updatedList[newIdx].startTime);
                setOriginalSubEndTime(updatedList[newIdx].endTime);
            }
        }
    }, [activeSubDragId, subDragStartMouseX, containerScale, originalSubStartTime, originalSubEndTime, originalSubBlocks, block.startTime, block.endTime, subDragType, onUpdate, readOnly]);

    const handleSubPointerUp = useCallback(() => {
        setActiveSubDragId(null);
        setSubDragType(null);
        setSubDragOffsetPx(0);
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

    useEffect(() => {
        const el = musicScrollContainerRef.current;
        if (!el) return;
        
        const songs = block.subBlocks || [];
        if (songs.length <= 3) {
            el.scrollTop = 0;
            return;
        }
        
        let animationFrameId;
        let lastTime = performance.now();
        let scrollPos = el.scrollTop;
        const speed = 22; // pixels per second
        let isHovered = false;
        
        const update = (now) => {
            if (isHovered) {
                lastTime = now;
                animationFrameId = requestAnimationFrame(update);
                return;
            }
            
            const delta = (now - lastTime) / 1000;
            lastTime = now;
            
            scrollPos += speed * delta;
            
            const wrapBoundary = songs.length * 24;
            if (scrollPos >= wrapBoundary) {
                scrollPos = scrollPos - wrapBoundary;
            }
            
            el.scrollTop = scrollPos;
            animationFrameId = requestAnimationFrame(update);
        };
        
        const handleMouseEnter = () => {
            isHovered = true;
            scrollPos = el.scrollTop;
        };
        
        const handleMouseLeave = () => {
            isHovered = false;
            scrollPos = el.scrollTop;
            lastTime = performance.now();
        };
        
        const handleWheel = (e) => {
            e.stopPropagation();
        };
        
        el.addEventListener('mouseenter', handleMouseEnter);
        el.addEventListener('mouseleave', handleMouseLeave);
        el.addEventListener('wheel', handleWheel, { passive: false });
        
        animationFrameId = requestAnimationFrame(update);
        
        return () => {
            cancelAnimationFrame(animationFrameId);
            el.removeEventListener('mouseenter', handleMouseEnter);
            el.removeEventListener('mouseleave', handleMouseLeave);
            el.removeEventListener('wheel', handleWheel);
        };
    }, [block.subBlocks]);

    useEffect(() => {
        const el = taskScrollContainerRef.current;
        if (!el || !isHoveringTask) {
            if (el) el.scrollTop = 0;
            return;
        }

        const scrollHeight = el.scrollHeight;
        const clientHeight = el.clientHeight;
        if (scrollHeight <= clientHeight) return;

        let animationFrameId;
        let lastTime = performance.now();
        let scrollPos = el.scrollTop;
        const speed = 8; // pixels per second
        let direction = 1; // 1 = down, -1 = up
        let pauseTimer = 0.5; // initial pause

        const update = (now) => {
            const delta = (now - lastTime) / 1000;
            lastTime = now;

            // If user scrolled manually in the last 2 seconds, pause auto-scroll
            if (now - lastUserInteractionTimeRef.current < 2000) {
                scrollPos = el.scrollTop; // track current scroll position
                animationFrameId = requestAnimationFrame(update);
                return;
            }

            if (pauseTimer > 0) {
                pauseTimer -= delta;
                animationFrameId = requestAnimationFrame(update);
                return;
            }

            scrollPos += speed * delta * direction;

            if (direction === 1 && scrollPos >= scrollHeight - clientHeight) {
                scrollPos = scrollHeight - clientHeight;
                direction = -1;
                pauseTimer = 1.0;
            } else if (direction === -1 && scrollPos <= 0) {
                scrollPos = 0;
                direction = 1;
                pauseTimer = 1.0;
            }

            el.scrollTop = scrollPos;
            animationFrameId = requestAnimationFrame(update);
        };

        animationFrameId = requestAnimationFrame(update);

        return () => {
            cancelAnimationFrame(animationFrameId);
            if (el) el.scrollTop = 0;
        };
    }, [isHoveringTask, block.taskDescription]);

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
                @keyframes marquee_horizontal {
                    0% { transform: translateX(0); }
                    100% { transform: translateX(-50%); }
                }
                .marquee-inner {
                    display: flex;
                    white-space: nowrap;
                }
                .group-song:hover .marquee-inner {
                    animation: marquee_horizontal 8s linear infinite;
                }
                .music-scroll-container::-webkit-scrollbar {
                    width: 3px;
                }
                .music-scroll-container::-webkit-scrollbar-track {
                    background: transparent;
                }
                .music-scroll-container::-webkit-scrollbar-thumb {
                    background: transparent;
                    border-radius: 9999px;
                    transition: background-color 0.2s;
                }
                .music-scroll-container:hover::-webkit-scrollbar-thumb {
                    background: rgba(16, 185, 129, 0.3);
                }
                .music-scroll-container::-webkit-scrollbar-thumb:hover {
                    background: rgba(16, 185, 129, 0.55);
                }
                .scrollbar-none::-webkit-scrollbar {
                    display: none;
                }
                .scrollbar-none {
                    -ms-overflow-style: none;
                    scrollbar-width: none;
                }
                .wifi-slide-label {
                    opacity: 0;
                    transform: translateX(-8px);
                    pointer-events: none;
                    transition: opacity 0.2s ease-out, transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
                }
                .wifi-btn:hover + .wifi-slide-label {
                    opacity: 1;
                    transform: translateX(0);
                }
            `} } />
             <div 
                ref={blockRef}
                className={`absolute rounded-xl shadow-lg border animate-block-zoom ${
                    isCustom ? 'backdrop-blur-md' : `${theme.bg} ${theme.border}`
                } ${
                    isDragging ? 'opacity-90 z-10 cursor-grabbing ring-2 ring-white/20' : readOnly ? 'opacity-100 hover:z-10' : 'opacity-100 hover:ring-1 hover:ring-white/10 cursor-grab hover:z-10'
                } transition-opacity`}
                style={{
                    ...blockStyle,
                    ...(isCustom && customColorHex ? {
                        backgroundColor: customColorHex,
                        borderColor: customColorHex,
                    } : {}),
                }}
                onPointerDown={(e) => !readOnly && handlePointerDown(e, 'body')}
                onContextMenu={(e) => {
                    e.preventDefault();
                    if (!readOnly) onContextMenu(e, block.id);
                }}
                onMouseEnter={(e) => {
                    if (!readOnly || !onBlockHover) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    onBlockHover(block, null, rect);
                }}
                onMouseLeave={(e) => {
                    if (!readOnly || !onBlockHoverEnd) return;
                    onBlockHoverEnd();
                }}
            >
            {/* Left Resize Handle */}
            {!readOnly && (
                <div 
                    className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize group"
                    onPointerDown={(e) => handlePointerDown(e, 'left')}
                >
                    <div className="absolute left-1 top-1/2 -translate-y-1/2 w-1 h-6 bg-white/20 rounded-full group-hover:bg-white/50 transition-colors" />
                </div>
            )}

            {/* Content */}
            {(() => {
                if (widthPx < 50) return null;
                if (isStudy || isMusic || isGame) {
                    return (
                        <>
                             {/* Wifi Toggle Button (Study Blocks Only) */}
                             {isStudy && (
                                 <div 
                                     className="absolute left-[12px] top-[1.5px] z-20 flex items-center pointer-events-none"
                                 >
                                     {readOnly ? (
                                         <div 
                                             title={block.wifiDisabled ? 'Offline Study Session' : 'Live Study Room'}
                                             className={`flex items-center justify-center p-1 pointer-events-auto ${
                                                 block.wifiDisabled 
                                                     ? 'text-white/40 hover:text-white/60' 
                                                     : 'text-white/80 hover:text-white'
                                             }`}
                                         >
                                             {block.wifiDisabled ? (
                                                 <WifiOff size={14} className="stroke-[2.5]" />
                                             ) : (
                                                 <Wifi size={14} className="stroke-[2.5]" />
                                             )}
                                         </div>
                                     ) : (
                                         <div className="flex items-center wifi-container">
                                             <button
                                                 type="button"
                                                 onPointerDown={(e) => e.stopPropagation()}
                                                 onClick={(e) => {
                                                     e.stopPropagation();
                                                     onUpdate({ wifiDisabled: !block.wifiDisabled });
                                                 }}
                                                 className={`flex items-center justify-center transition-all duration-200 pointer-events-auto wifi-btn ${
                                                     block.wifiDisabled 
                                                         ? 'text-white/50 hover:text-white/80' 
                                                         : 'text-white hover:text-white/80'
                                                 }`}
                                             >
                                                 {block.wifiDisabled ? (
                                                     <WifiOff size={16} className="stroke-[2.5]" />
                                                 ) : (
                                                     <Wifi size={16} className="stroke-[2.5]" />
                                                 )}
                                             </button>
                                             <span className="ml-1.5 px-2 py-0.5 rounded bg-zinc-900/95 text-white border border-zinc-700/50 text-[9px] font-bold tracking-wide uppercase select-none pointer-events-none whitespace-nowrap wifi-slide-label shadow-lg flex flex-col items-center text-center leading-[1.2]">
                                                 <span>{block.wifiDisabled ? 'Offline Study Session' : 'Live Study Room'}</span>
                                                 <span className="text-[7.5px] text-zinc-400 font-medium normal-case tracking-normal">click to switch</span>
                                             </span>
                                         </div>
                                     )}
                                 </div>
                             )}

                             {/* Header & Footer Wrapper */}
                             <div 
                                 className={`absolute top-0 bottom-0 overflow-hidden flex flex-col justify-between items-center text-center select-none box-border w-full pointer-events-none ${
                                     readOnly ? 'py-0.5' : 'py-1'
                                 } ${
                                     isStudy ? 'px-8' : 'px-6'
                                 }`}
                             >
                                 <div 
                                     title={block.title}
                                     className="text-white font-semibold text-xs whitespace-nowrap truncate drop-shadow-md w-full max-w-full px-1 pointer-events-auto"
                                 >
                                     {block.title}
                                 </div>
                                 <div 
                                     title={`${formatTime(block.startTime)} - ${formatTime(block.endTime)} | ${getDurationText(block.startTime, block.endTime)}`}
                                     className={`text-[10px] font-medium whitespace-nowrap truncate drop-shadow-md w-full max-w-full px-1 pointer-events-auto ${theme.textMuted}`}
                                 >
                                     {formatTime(block.startTime)} - {formatTime(block.endTime)} | {getDurationText(block.startTime, block.endTime)}
                                 </div>
                             </div>

                             {/* Fixed Sub-blocks Container */}
                             {(isStudy || isGame) ? (
                                 <div 
                                     className={`absolute left-[14px] right-[14px] bg-zinc-950/50 border border-dashed rounded-xl pointer-events-auto transition-colors ${
                                         readOnly ? 'top-[20px] bottom-[18px]' : 'top-[26px] bottom-[22px]'
                                     } ${
                                         isStudy ? 'border-red-500/30 hover:border-red-500/45' : 'border-yellow-500/30 hover:border-yellow-500/45'
                                     }`}
                                     onPointerDown={(e) => e.stopPropagation()}
                                     onContextMenu={(e) => {
                                         e.preventDefault();
                                         e.stopPropagation();
                                         if (!readOnly) onContextMenu(e, block.id);
                                     }}
                                 >
                                     {subBlocks.map((sub, idx) => {
                                     const isSubStudy = sub.type === 'study';
                                     let subLeftPx = ((sub.startTime - block.startTime) / 60000) * containerScale + paddingX;
                                     let subWidthPx = ((sub.endTime - sub.startTime) / 60000) * containerScale;
                                     const durMin = Math.round((sub.endTime - sub.startTime) / 60000);
                                     
                                     subWidthPx = Math.max(subWidthPx, 12);
                                     if (subLeftPx + subWidthPx > containerWidth - paddingX - 2) {
                                         subLeftPx = containerWidth - paddingX - 2 - subWidthPx;
                                         if (subLeftPx < paddingX) {
                                             subLeftPx = paddingX;
                                             subWidthPx = Math.max(containerWidth - 2 * paddingX - 2, 10);
                                         }
                                     }
                                     
                                     const isDraggedBody = sub.id === activeSubDragId && subDragType === 'body';
                                     return (
                                         <div
                                             key={sub.id}
                                             title={isSubStudy ? sub.subject : (sub.type === 'game' ? sub.subject : '☕ Break')}
                                             className={`absolute top-1 bottom-1 rounded-lg flex flex-col justify-center items-center overflow-hidden text-center ${readOnly ? '' : 'cursor-grab active:cursor-grabbing'} transition-opacity duration-200 select-none border group/sub ${
                                                 isSubStudy 
                                                     ? 'bg-gradient-to-r from-red-600/40 to-rose-600/40 hover:from-red-600/50 hover:to-rose-600/50 border-red-500/40 hover:border-red-500/60 shadow-inner' 
                                                     : (sub.type === 'game'
                                                         ? 'bg-gradient-to-r from-yellow-600/40 to-amber-600/40 hover:from-yellow-600/50 hover:to-amber-600/50 border-yellow-500/40 hover:border-yellow-500/60 shadow-inner'
                                                         : 'bg-zinc-900/60 hover:bg-zinc-900/80 border-zinc-800/80 hover:border-zinc-700')
                                             } ${isDraggedBody ? 'z-20 opacity-90 shadow-2xl ring-2 ring-white/10' : ''}`}
                                             style={{
                                                 left: `${subLeftPx}px`,
                                                 width: `${subWidthPx}px`,
                                                 transform: isDraggedBody ? `translateX(${subDragOffsetPx}px)` : 'none'
                                             }}
                                             onPointerDown={(e) => !readOnly && handleSubPointerDown(e, sub.id, 'body')}
                                             onContextMenu={(e) => {
                                                 e.preventDefault();
                                                 e.stopPropagation();
                                                 if (!readOnly) onContextMenu(e, block.id, sub.id);
                                             }}
                                             onMouseEnter={(e) => {
                                                 if (!readOnly || !onBlockHover) return;
                                                 e.stopPropagation();
                                                 const rect = e.currentTarget.getBoundingClientRect();
                                                 onBlockHover(block, sub, rect);
                                             }}
                                             onMouseLeave={(e) => {
                                                 if (!readOnly || !onBlockHover) return;
                                                 e.stopPropagation();
                                                 if (blockRef.current) {
                                                     const parentRect = blockRef.current.getBoundingClientRect();
                                                     onBlockHover(block, null, parentRect);
                                                 } else {
                                                     onBlockHoverEnd();
                                                 }
                                             }}
                                         >
                                             {/* Sub-block Left Resize Handle */}
                                             {!readOnly && idx > 0 && (
                                                 <div 
                                                     className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize group/handle z-10"
                                                     onPointerDown={(e) => handleSubPointerDown(e, sub.id, 'left')}
                                                 >
                                                     <div className="absolute left-0.5 top-1/2 -translate-y-1/2 w-0.5 h-4 bg-white/20 rounded-full group-hover/handle:bg-white/50 transition-colors" />
                                                 </div>
                                             )}
 
                                             {/* Sub-block Right Resize Handle */}
                                             {!readOnly && idx < subBlocks.length - 1 && (
                                                 <div 
                                                     className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize group/handle z-10"
                                                     onPointerDown={(e) => handleSubPointerDown(e, sub.id, 'right')}
                                                 >
                                                     <div className="absolute right-0.5 top-1/2 -translate-y-1/2 w-0.5 h-4 bg-white/20 rounded-full group-hover/handle:bg-white/50 transition-colors" />
                                                 </div>
                                             )}

                                             <span className={`font-bold truncate w-full px-2.5 text-white pointer-events-none select-none ${
                                                 readOnly ? 'text-[9.5px]' : 'text-[11px]'
                                             }`}>
                                                 {isSubStudy 
                                                     ? sub.subject.split('(')[0].trim() 
                                                     : (sub.type === 'game' 
                                                         ? sub.subject 
                                                         : '☕ Break')}
                                             </span>
                                             <span className={`truncate w-full px-2.5 font-semibold leading-none mt-0.5 pointer-events-none select-none ${
                                                 readOnly ? 'text-[8px] text-white/50' : 'text-[9px] text-white/60'
                                             }`}>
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
                            ) : (
                                <div 
                                    className={`absolute left-[14px] right-[14px] bg-zinc-950/40 border border-dashed border-emerald-500/30 hover:border-emerald-500/50 hover:bg-zinc-950/60 rounded-xl pointer-events-auto cursor-pointer transition-colors overflow-hidden flex flex-col justify-center items-center ${
                                        readOnly ? 'top-[20px] bottom-[18px]' : 'top-[26px] bottom-[22px]'
                                    }`}
                                    onPointerDown={(e) => {
                                        // Stop propagation to prevent dragging the block when clicking here
                                        e.stopPropagation();
                                    }}
                                    onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (!readOnly) onContextMenu(e, block.id);
                                    }}
                                    onPointerUp={(e) => {
                                        e.stopPropagation();
                                        if (!readOnly && onMusicClick && !isDragging) {
                                            onMusicClick(block.subBlocks || []);
                                        }
                                    }}
                                >
                                    {(() => {
                                        const songs = block.subBlocks || [];
                                        if (songs.length === 0) {
                                            return (
                                                <div className="w-full text-center text-[10px] font-bold text-emerald-500/50 uppercase tracking-widest pointer-events-none">Select Music</div>
                                            );
                                        }

                                        const needsScroll = songs.length > 3;
                                        const centerSongs = songs.length < 3;

                                        return (
                                            <div 
                                                ref={musicScrollContainerRef}
                                                className={`music-scroll-container w-full h-full overflow-y-auto flex flex-col relative ${
                                                    centerSongs ? 'justify-center items-center' : ''
                                                }`}
                                                style={{
                                                    maskImage: needsScroll ? 'linear-gradient(to bottom, transparent, black 8px, black calc(100% - 8px), transparent)' : undefined,
                                                    WebkitMaskImage: needsScroll ? 'linear-gradient(to bottom, transparent, black 8px, black calc(100% - 8px), transparent)' : undefined
                                                }}
                                            >
                                                <div className={`flex flex-col w-full ${centerSongs ? 'items-center justify-center' : ''}`}>
                                                    {songs.map((song, idx) => {
                                                        const displayIdx = idx + 1;
                                                        return (
                                                            <div 
                                                                key={`${song.instanceId || idx}-${idx}`}
                                                                title={`${song.track?.title} (${1 + (song.loops || 0)}x plays)`}
                                                                className={`group-song flex items-center text-emerald-300 font-semibold hover:bg-emerald-500/10 border-b border-emerald-500/10 last:border-b-0 transition-colors w-full min-w-0 ${
                                                                    readOnly ? 'h-[18px] text-[9px]' : 'h-[24px] text-[10.5px]'
                                                                } ${
                                                                    centerSongs ? 'justify-center gap-1.5' : 'px-3 justify-start'
                                                                }`}
                                                            >
                                                                <span className="text-emerald-500/40 font-bold shrink-0">{displayIdx}.</span>
                                                                <div className={`overflow-hidden relative flex items-center h-full ${centerSongs ? 'flex-initial' : 'flex-1'}`}>
                                                                    <div className="flex whitespace-nowrap marquee-inner">
                                                                        <span className={`${needsScroll ? 'pr-8' : ''} shrink-0`}>{song.track?.title}</span>
                                                                        {needsScroll && <span className="pr-8 shrink-0">{song.track?.title}</span>}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            )}
                        </>
                    );
                }

                // Custom block layout with task description sub-block
                return (
                    <>
                        {/* Title (top) + Time (bottom) — always visible */}
                        <div className="absolute top-0 bottom-0 px-6 py-1 overflow-hidden flex flex-col justify-between items-center text-center select-none box-border w-full pointer-events-none">
                            <div
                                title={block.title}
                                className="text-white font-semibold text-xs whitespace-nowrap truncate drop-shadow-md w-full max-w-full px-1 pointer-events-auto"
                            >
                                {block.title}
                            </div>
                            <div
                                title={`${formatTime(block.startTime)} - ${formatTime(block.endTime)} | ${getDurationText(block.startTime, block.endTime)}`}
                                className="text-[10px] font-medium whitespace-nowrap truncate drop-shadow-md w-full max-w-full px-1 pointer-events-auto text-white/70"
                            >
                                {formatTime(block.startTime)} - {formatTime(block.endTime)} | {getDurationText(block.startTime, block.endTime)}
                            </div>
                        </div>

                        {/* Task Description Sub-block — click to inline-edit */}
                        <div
                            className={`absolute left-[14px] right-[14px] border border-dashed rounded-xl pointer-events-auto transition-colors overflow-hidden flex flex-col justify-center items-center ${
                                readOnly ? 'top-[20px] bottom-[18px]' : 'top-[26px] bottom-[22px]'
                            }`}
                            style={{
                                backgroundColor: 'rgba(0, 0, 0, 0.25)',
                                borderColor: 'rgba(255, 255, 255, 0.2)',
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (!readOnly) onContextMenu(e, block.id);
                            }}
                            onClick={() => {
                                if (readOnly) return;
                                setIsEditingTask(true);
                                setEditedTask(block.taskDescription || '');
                                setIsHoveringTask(false);
                            }}
                            onMouseEnter={() => setIsHoveringTask(true)}
                            onMouseLeave={() => setIsHoveringTask(false)}
                        >
                            {isEditingTask ? (
                                <div className="w-full h-full flex flex-col justify-between items-center py-1">
                                    <textarea
                                        className="flex-1 w-full bg-transparent text-white resize-none outline-none text-center leading-tight px-2 py-0.5"
                                        style={{
                                            fontSize: (() => {
                                                const len = editedTask?.length || 0;
                                                if (len === 0) return '11px';
                                                if (len <= 50) return '13px';
                                                if (len <= 150) return '12px';
                                                return '11px';
                                            })()
                                        }}
                                        value={editedTask}
                                        onChange={(e) => setEditedTask(e.target.value)}
                                        onBlur={() => {
                                            const finalVal = editedTask.length > 450 ? editedTask.slice(0, 450) : editedTask;
                                            onUpdate({ taskDescription: finalVal });
                                            setIsEditingTask(false);
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Escape') {
                                                setIsEditingTask(false);
                                                setEditedTask(block.taskDescription || '');
                                            }
                                            e.stopPropagation();
                                        }}
                                        autoFocus
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                    {editedTask.length > 450 ? (
                                        <div className="text-[9px] text-red-400 font-semibold px-2 pb-0.5 text-center select-none animate-pulse shrink-0">
                                            ⚠️ Max 450 characters ({editedTask.length}/450)
                                        </div>
                                    ) : (
                                        editedTask.length > 400 && (
                                            <div className="text-[8px] text-white/50 px-2 pb-0.5 text-center select-none shrink-0">
                                                {editedTask.length}/450
                                            </div>
                                        )
                                    )}
                                </div>
                            ) : (
                                <div
                                    ref={taskScrollContainerRef}
                                    className="w-full h-full overflow-y-auto scrollbar-none flex flex-col"
                                    style={{ justifyContent: 'safe center' }}
                                    onWheel={(e) => {
                                        lastUserInteractionTimeRef.current = performance.now();
                                        e.stopPropagation();
                                    }}
                                    onTouchMove={(e) => {
                                        lastUserInteractionTimeRef.current = performance.now();
                                        e.stopPropagation();
                                    }}
                                >
                                    <p
                                        className={`w-full px-2 text-center leading-tight select-none font-medium whitespace-pre-wrap break-words ${
                                            block.taskDescription ? 'text-white/95' : 'text-white/50 italic'
                                        }`}
                                        style={{
                                            fontSize: (() => {
                                                const len = block.taskDescription?.length || 0;
                                                if (readOnly) {
                                                    if (len === 0) return '9px';
                                                    if (len <= 50) return '11px';
                                                    if (len <= 150) return '10px';
                                                    return '9px';
                                                } else {
                                                    if (len === 0) return '11px';
                                                    if (len <= 50) return '13px';
                                                    if (len <= 150) return '12px';
                                                    return '11px';
                                                }
                                            })()
                                        }}
                                    >
                                        {block.taskDescription || 'Write down Task'}
                                    </p>
                                </div>
                            )}
                        </div>
                    </>
                );
            })()}

            {/* Right Resize Handle */}
            {!readOnly && (
                <div 
                    className="absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize group"
                    onPointerDown={(e) => handlePointerDown(e, 'right')}
                >
                    <div className="absolute right-1 top-1/2 -translate-y-1/2 w-1 h-6 bg-white/20 rounded-full group-hover:bg-white/50 transition-colors" />
                </div>
            )}
        </div>
    </>
);
};

export default ActionBlock;
