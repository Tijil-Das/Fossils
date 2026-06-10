import React, { useState, useRef, useEffect, useCallback } from 'react';
import ActionBlock from './ActionBlock';
import { Plus, AlertCircle } from 'lucide-react';

// Default scaling: 3 pixels per minute
const DEFAULT_PIXELS_PER_MINUTE = 3;
const MIN_SCALE = 1;
const MAX_SCALE = 50;
const TRACK_HEIGHT = 180;

const TimelineCanvas = ({ startTime, endTime }) => {
    const containerRef = useRef(null);
    const outerRef = useRef(null);
    const [scale, setScale] = useState(DEFAULT_PIXELS_PER_MINUTE);
    const [blocks, setBlocks] = useState([]);
    const [contextMenu, setContextMenu] = useState(null); // { x: number, y: number, blockId: string }
    const [lastInteractedBlockId, setLastInteractedBlockId] = useState(null); // ID of recently clicked/dragged/edited block
    const [warningMessage, setWarningMessage] = useState(null);

    // Automatically clear warning message after 4 seconds
    useEffect(() => {
        if (!warningMessage) return;
        const timer = setTimeout(() => {
            setWarningMessage(null);
        }, 4000);
        return () => clearTimeout(timer);
    }, [warningMessage]);

    // Dismiss context menu on click-away
    useEffect(() => {
        const handleDismiss = () => setContextMenu(null);
        window.addEventListener('click', handleDismiss);
        return () => window.removeEventListener('click', handleDismiss);
    }, []);
    
    // Total duration in minutes
    const totalMinutes = Math.floor((endTime - startTime) / 60000);
    const timelineWidth = totalMinutes * scale;

    // Handle Zoom (Ctrl + Scroll) and Horizontal Scroll (Normal Scroll)
    const handleWheel = useCallback((e) => {
        if (e.ctrlKey) {
            e.preventDefault(); // Prevent browser zoom
            
            // Calculate zoom direction based on scroll delta
            const zoomDelta = e.deltaY > 0 ? -0.1 : 0.1;
            const newScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale * (1 + zoomDelta)));
            
            // Maintain scroll position relative to mouse cursor
            if (containerRef.current && newScale !== scale) {
                const container = containerRef.current;
                const rect = container.getBoundingClientRect();
                const mouseX = e.clientX - rect.left; // Mouse position relative to container
                
                const scrollX = container.scrollLeft;
                const absoluteMouseX = scrollX + mouseX; // Mouse position on the actual timeline
                
                const scaleRatio = newScale / scale;
                const newAbsoluteMouseX = absoluteMouseX * scaleRatio;
                const newScrollX = newAbsoluteMouseX - mouseX;

                setScale(newScale);
                
                // Use requestAnimationFrame to set scroll after React re-renders the width
                requestAnimationFrame(() => {
                    if (containerRef.current) {
                        containerRef.current.scrollLeft = newScrollX;
                    }
                });
            }
        } else {
            // Trackpad horizontal scroll OR normal mouse scroll wheel
            if (containerRef.current) {
                e.preventDefault();
                if (Math.abs(e.deltaX) > 0) {
                    // Trackpad horizontal swipe
                    containerRef.current.scrollLeft += e.deltaX;
                } else {
                    // Normal vertical scroll wheel
                    containerRef.current.scrollLeft += e.deltaY;
                }
            }
        }
    }, [scale]);

    // Handle Zoom with Ctrl + / - keys
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.ctrlKey) {
                if (e.key === '=' || e.key === '+') {
                    e.preventDefault();
                    setScale(s => Math.min(MAX_SCALE, s * 1.2));
                } else if (e.key === '-') {
                    e.preventDefault();
                    setScale(s => Math.max(MIN_SCALE, s / 1.2));
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown, { passive: false });
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    // Attach non-passive wheel listener for Ctrl+Scroll
    useEffect(() => {
        const container = containerRef.current;
        if (container) {
            container.addEventListener('wheel', handleWheel, { passive: false });
            return () => container.removeEventListener('wheel', handleWheel);
        }
    }, [handleWheel]);

    const handleAddBlock = (overrideTitle = 'New Action', overrideColor = 'bg-sky-600') => {
        const title = typeof overrideTitle === 'string' ? overrideTitle : 'New Action';
        const color = typeof overrideColor === 'string' ? overrideColor : 'bg-sky-600';
        
        const sorted = [...blocks].sort((a, b) => a.startTime - b.startTime);
        const maxDuration = 90 * 60000; // 90 mins (1.5 hours)
        const minDuration = 5 * 60000;  // 5 mins minimum threshold for squeezed block
        
        let foundStartTime = null;
        let foundDuration = maxDuration;

        if (sorted.length === 0) {
            const totalAvail = endTime.getTime() - startTime.getTime();
            if (totalAvail >= minDuration) {
                foundStartTime = new Date(startTime);
                foundDuration = Math.min(maxDuration, totalAvail);
            }
        } else {
            const targetBlock = lastInteractedBlockId ? sorted.find(b => b.id === lastInteractedBlockId) : null;
            
            // --- SEARCH 1: Search for gaps of size >= maxDuration in priority order ---
            
            // 1. Right of target block
            if (targetBlock) {
                const idx = sorted.findIndex(b => b.id === targetBlock.id);
                const currentEnd = targetBlock.endTime;
                const nextStart = (idx === sorted.length - 1) ? endTime : sorted[idx + 1].startTime;
                const gap = nextStart.getTime() - currentEnd.getTime();
                if (gap >= maxDuration) {
                    foundStartTime = new Date(currentEnd);
                    foundDuration = maxDuration;
                }
            }

            // 2. Before first block
            if (!foundStartTime) {
                const gap = sorted[0].startTime.getTime() - startTime.getTime();
                if (gap >= maxDuration) {
                    foundStartTime = new Date(startTime);
                    foundDuration = maxDuration;
                }
            }

            // 3. Gaps after each block chronologically
            if (!foundStartTime) {
                for (let i = 0; i < sorted.length; i++) {
                    if (targetBlock && sorted[i].id === targetBlock.id) continue;
                    const currentEnd = sorted[i].endTime;
                    const nextStart = (i === sorted.length - 1) ? endTime : sorted[i + 1].startTime;
                    const gap = nextStart.getTime() - currentEnd.getTime();
                    if (gap >= maxDuration) {
                        foundStartTime = new Date(currentEnd);
                        foundDuration = maxDuration;
                        break;
                    }
                }
            }

            // --- SEARCH 2: Squeezing fallback: search for first priority gap >= minDuration ---
            if (!foundStartTime) {
                // 1. Right of target block
                if (targetBlock) {
                    const idx = sorted.findIndex(b => b.id === targetBlock.id);
                    const currentEnd = targetBlock.endTime;
                    const nextStart = (idx === sorted.length - 1) ? endTime : sorted[idx + 1].startTime;
                    const gap = nextStart.getTime() - currentEnd.getTime();
                    if (gap >= minDuration) {
                        foundStartTime = new Date(currentEnd);
                        foundDuration = gap;
                    }
                }

                // 2. Before first block
                if (!foundStartTime) {
                    const gap = sorted[0].startTime.getTime() - startTime.getTime();
                    if (gap >= minDuration) {
                        foundStartTime = new Date(startTime);
                        foundDuration = gap;
                    }
                }

                // 3. Gaps after each block chronologically
                if (!foundStartTime) {
                    for (let i = 0; i < sorted.length; i++) {
                        if (targetBlock && sorted[i].id === targetBlock.id) continue;
                        const currentEnd = sorted[i].endTime;
                        const nextStart = (i === sorted.length - 1) ? endTime : sorted[i + 1].startTime;
                        const gap = nextStart.getTime() - currentEnd.getTime();
                        if (gap >= minDuration) {
                            foundStartTime = new Date(currentEnd);
                            foundDuration = gap;
                            break;
                        }
                    }
                }
            }
        }

        if (!foundStartTime) {
            setWarningMessage("Please make some free space for a new action block insertion");
            return;
        }

        const newStartTime = foundStartTime;
        const newEndTime = new Date(newStartTime.getTime() + foundDuration);

        // Auto-scroll to center the new block inside the viewport
        const minutesFromStart = (newStartTime.getTime() - startTime.getTime()) / 60000;
        const targetX = minutesFromStart * scale;
        
        if (containerRef.current) {
            const viewportWidth = containerRef.current.clientWidth;
            const blockWidthPx = (foundDuration / 60000) * scale;
            const scrollLeftTarget = targetX + (blockWidthPx / 2) - viewportWidth / 2;
            
            containerRef.current.scrollTo({
                left: Math.max(0, scrollLeftTarget),
                behavior: 'smooth'
            });
        }

        // Delay adding the block to the state to allow the smooth scroll to finish first, then trigger zoom-in animation
        setTimeout(() => {
            const newBlock = {
                id: `block-${Date.now()}`,
                title: title,
                startTime: newStartTime,
                endTime: newEndTime,
                color: color
            };
            setBlocks(prev => {
                const newList = [...prev, newBlock];
                newList.sort((a, b) => a.startTime - b.startTime);
                return newList;
            });
            // Mark the new block as the most recently interacted with one!
            setLastInteractedBlockId(newBlock.id);
        }, 500);
    };

    const updateBlock = (id, updates) => {
        let updatedBlocks = blocks.map(b => b.id === id ? { ...b, ...updates } : b);
        setLastInteractedBlockId(id); // note recently interacted block!
        
        // Sort chronologically
        updatedBlocks.sort((a, b) => a.startTime - b.startTime);
        
        const idx = updatedBlocks.findIndex(b => b.id === id);
        if (idx === -1) return;

        // Ripple forward (to the right)
        for (let i = idx + 1; i < updatedBlocks.length; i++) {
            if (updatedBlocks[i].startTime < updatedBlocks[i - 1].endTime) {
                const duration = updatedBlocks[i].endTime - updatedBlocks[i].startTime;
                updatedBlocks[i].startTime = new Date(updatedBlocks[i - 1].endTime);
                updatedBlocks[i].endTime = new Date(updatedBlocks[i].startTime.getTime() + duration);
            }
        }

        // Ripple backward (to the left)
        for (let i = idx - 1; i >= 0; i--) {
            if (updatedBlocks[i].endTime > updatedBlocks[i + 1].startTime) {
                const duration = updatedBlocks[i].endTime - updatedBlocks[i].startTime;
                updatedBlocks[i].endTime = new Date(updatedBlocks[i + 1].startTime);
                updatedBlocks[i].startTime = new Date(updatedBlocks[i].endTime.getTime() - duration);
            }
        }

        // Capping limits:
        // Bound 1: If first block goes before timelineStart, cap and ripple forward
        if (updatedBlocks.length > 0 && updatedBlocks[0].startTime < startTime) {
            const duration = updatedBlocks[0].endTime - updatedBlocks[0].startTime;
            updatedBlocks[0].startTime = new Date(startTime);
            updatedBlocks[0].endTime = new Date(updatedBlocks[0].startTime.getTime() + duration);
            
            for (let i = 1; i < updatedBlocks.length; i++) {
                if (updatedBlocks[i].startTime < updatedBlocks[i - 1].endTime) {
                    const dur = updatedBlocks[i].endTime - updatedBlocks[i].startTime;
                    updatedBlocks[i].startTime = new Date(updatedBlocks[i - 1].endTime);
                    updatedBlocks[i].endTime = new Date(updatedBlocks[i].startTime.getTime() + dur);
                }
            }
        }

        // Bound 2: If last block goes past timelineEnd, cap and ripple backward
        if (updatedBlocks.length > 0 && updatedBlocks[updatedBlocks.length - 1].endTime > endTime) {
            const lastIdx = updatedBlocks.length - 1;
            const duration = updatedBlocks[lastIdx].endTime - updatedBlocks[lastIdx].startTime;
            updatedBlocks[lastIdx].endTime = new Date(endTime);
            updatedBlocks[lastIdx].startTime = new Date(updatedBlocks[lastIdx].endTime.getTime() - duration);
            
            for (let i = lastIdx - 1; i >= 0; i--) {
                if (updatedBlocks[i].endTime > updatedBlocks[i + 1].startTime) {
                    const dur = updatedBlocks[i].endTime - updatedBlocks[i].startTime;
                    updatedBlocks[i].endTime = new Date(updatedBlocks[i + 1].startTime);
                    updatedBlocks[i].startTime = new Date(updatedBlocks[i].endTime.getTime() - dur);
                }
            }
        }

        setBlocks(updatedBlocks);
    };

    const handleBlockContextMenu = (e, blockId) => {
        const outer = outerRef.current;
        if (!outer) return;
        const rect = outer.getBoundingClientRect();
        let x = e.clientX - rect.left;
        let y = e.clientY - rect.top;
        
        // Clamp coordinates so context menu doesn't overflow container bounds
        const menuWidth = 256;  // w-64 is 256px
        const menuHeight = 260; // Estimated height including custom duplicate options
        
        if (x + menuWidth > rect.width) {
            x = rect.width - menuWidth - 16;
        }
        if (y + menuHeight > rect.height) {
            y = rect.height - menuHeight - 16;
        }
        
        x = Math.max(16, x);
        y = Math.max(16, y);
        
        setContextMenu({ x, y, blockId });
        setLastInteractedBlockId(blockId); // note recently interacted block!
    };

    const handleDeleteBlock = (blockId) => {
        setBlocks(blocks.filter(b => b.id !== blockId));
        if (lastInteractedBlockId === blockId) {
            setLastInteractedBlockId(null);
        }
    };

    const dateToTimeString24 = (date) => {
        if (!date) return '';
        const h = String(date.getHours()).padStart(2, '0');
        const m = String(date.getMinutes()).padStart(2, '0');
        return `${h}:${m}`;
    };

    const timeString24ToDate = (timeStr, baseDate) => {
        const [h, m] = timeStr.split(':').map(Number);
        const d = new Date(baseDate);
        d.setHours(h, m, 0, 0);
        return d;
    };

    // Helper: format time for the ruler
    const formatRulerTime = (date) => {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    // Generate Ruler Marks (every 30 mins or 15 mins depending on zoom)
    // Aligning consequent marks to standard absolute times (e.g. 1:00 AM, 1:30 AM, 2:00 AM)
    const intervalMinutes = scale > 15 ? 15 : (scale < 3 ? 60 : 30);
    const rulerMarks = [startTime]; // always include the exact starting time first

    const tempDate = new Date(startTime);
    tempDate.setMinutes(0, 0, 0); // start at the beginning of the current hour
    while (tempDate < endTime) {
        if (tempDate > startTime) {
            const diffMinutes = (tempDate.getTime() - startTime.getTime()) / 60000;
            // Skip if too close to the start time (less than 12 minutes)
            if (diffMinutes >= 12) {
                // Skip if too close to the end of the day (less than 12 minutes)
                const diffEndMinutes = (endTime.getTime() - tempDate.getTime()) / 60000;
                if (diffEndMinutes >= 12) {
                    rulerMarks.push(new Date(tempDate));
                }
            }
        }
        tempDate.setMinutes(tempDate.getMinutes() + intervalMinutes);
    }
    
    // Always include the exact ending time at the very end
    rulerMarks.push(endTime);

    return (
        <div ref={outerRef} className="h-full flex flex-col bg-zinc-950 overflow-hidden relative">
            <style dangerouslySetInnerHTML={{__html: `
                @keyframes slideInDown {
                    from { transform: translate(-50%, -20px); opacity: 0; }
                    to { transform: translate(-50%, 0); opacity: 1; }
                }
                .animate-toast-in {
                    animation: slideInDown 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
                }
            `}} />

            {warningMessage && (
                <div className="absolute top-6 left-1/2 -translate-x-1/2 z-50 bg-red-950/90 backdrop-blur-md border border-red-500/30 text-red-200 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 animate-toast-in text-sm font-semibold tracking-wide select-none">
                    <AlertCircle size={16} className="text-red-400 shrink-0 animate-bounce" />
                    <span>{warningMessage}</span>
                </div>
            )}

            {/* Header / Tools */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/60 bg-zinc-950/80 backdrop-blur-md z-20">
                <div>
                    <h2 className="text-xl font-bold text-white tracking-tight">Today's Timeline</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">Scroll to navigate • Ctrl + Scroll to zoom</p>
                </div>
                <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold text-zinc-300">Action Blocks</span>
                    <div className="flex items-center gap-2 bg-zinc-900/50 p-1.5 rounded-xl border border-zinc-800">
                        <button onClick={() => handleAddBlock('Study', 'bg-red-600')} className="px-3 py-1.5 bg-red-600/35 hover:bg-red-600/55 text-red-100 rounded-lg text-sm font-medium transition-all">Study</button>
                        <button onClick={() => handleAddBlock('Music', 'bg-emerald-600')} className="px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 rounded-lg text-sm font-medium transition-all">Music</button>
                        <button onClick={() => handleAddBlock('Game', 'bg-amber-500')} className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/40 text-amber-300 rounded-lg text-sm font-medium transition-all">Game</button>
                        <button onClick={() => handleAddBlock('Custom', 'bg-sky-600')} className="px-3 py-1.5 bg-sky-600/20 hover:bg-sky-600/40 text-sky-300 rounded-lg text-sm font-medium transition-all">Custom</button>
                    </div>
                </div>
            </div>

            {/* Main Viewport Container (Fits exactly on screen) */}
            <div className="flex-1 flex flex-col justify-center items-center p-8 overflow-hidden bg-zinc-950">
                
                {/* Fixed Canvas Card */}
                <div className="w-full max-w-7xl bg-zinc-900/20 border border-zinc-800/60 rounded-2xl p-8 flex flex-col shadow-2xl relative overflow-hidden backdrop-blur-sm">
                    
                    {/* Free Time Label centered in visible area */}
                    <div className="absolute top-[64px] left-1/2 -translate-x-1/2 pointer-events-none select-none z-20 bg-zinc-950 px-4 py-0.5">
                        <span className="text-sm font-semibold text-zinc-500/70">
                            Free Time
                        </span>
                    </div>

                    {/* Scrollable Timeline Viewport */}
                    <div 
                        ref={containerRef}
                        className="w-full overflow-x-auto overflow-y-hidden custom-scrollbar pb-2"
                    >
                        {/* Scrollable Track Content (Scales with zoom) */}
                        <div 
                            className="relative flex flex-col py-4 px-8"
                            style={{ width: `${timelineWidth + 64}px`, minWidth: '100%' }}
                        >
                            {/* The Track */}
                            <div 
                                className="relative rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden"
                                style={{ 
                                    height: `${TRACK_HEIGHT}px`, 
                                    width: '100%',
                                    backgroundImage: 'radial-gradient(circle, #ffffff25 1px, transparent 1px)',
                                    backgroundSize: '20px 20px',
                                    backgroundPosition: '0 0'
                                }}
                            >

                                {blocks.map(block => (
                                    <ActionBlock
                                        key={block.id}
                                        block={block}
                                        scale={scale}
                                        timelineStart={startTime}
                                        timelineEnd={endTime}
                                        trackWidth={timelineWidth}
                                        onUpdate={(updates) => updateBlock(block.id, updates)}
                                        onContextMenu={handleBlockContextMenu}
                                        onInteract={() => setLastInteractedBlockId(block.id)}
                                    />
                                ))}
                            </div>

                            {/* Time Ruler Axis (below the track) */}
                            <div className="relative h-8 mt-4 border-t border-zinc-800/60 w-full select-none pointer-events-none">
                                {rulerMarks.map(date => {
                                    const minutesFromStart = (date.getTime() - startTime.getTime()) / 60000;
                                    const x = minutesFromStart * scale;
                                    return (
                                        <div 
                                            key={date.getTime()} 
                                            className="absolute top-0 flex flex-col items-center"
                                            style={{ left: `${x}px`, transform: 'translateX(-50%)' }}
                                        >
                                            <div className="w-px h-2 bg-zinc-800" />
                                            <div className="text-[10px] text-zinc-500 font-medium mt-1 select-none whitespace-nowrap">
                                                {formatRulerTime(date)}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Absolute Context Menu (hoisted to the root container level to prevent overflow clipping) */}
            {contextMenu && (() => {
                const block = blocks.find(b => b.id === contextMenu.blockId);
                if (!block) return null;
                return (
                    <div 
                        className="absolute bg-zinc-950/95 border border-zinc-800/90 text-white rounded-2xl shadow-2xl p-4 w-64 z-50 flex flex-col gap-3.5 animate-in fade-in zoom-in-95 duration-150 backdrop-blur-xl"
                        style={{ 
                            left: `${contextMenu.x}px`, 
                            top: `${contextMenu.y}px` 
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex flex-col gap-1.5">
                            <span className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">Action Name</span>
                            <input 
                                type="text"
                                defaultValue={block.title}
                                className="w-full bg-zinc-900 border border-zinc-800/80 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all font-medium"
                                onChange={(e) => {
                                    updateBlock(block.id, { title: e.target.value });
                                }}
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                            <div className="flex flex-col gap-1.5">
                                <span className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">Start Time</span>
                                <input 
                                    type="time" 
                                    defaultValue={dateToTimeString24(block.startTime)}
                                    className="w-full bg-zinc-900 border border-zinc-800/80 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all [color-scheme:dark] font-medium"
                                    onChange={(e) => {
                                        const newStart = timeString24ToDate(e.target.value, block.startTime);
                                        if (block.endTime > newStart) {
                                            updateBlock(block.id, { startTime: newStart });
                                        }
                                    }}
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <span className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">End Time</span>
                                <input 
                                    type="time" 
                                    defaultValue={dateToTimeString24(block.endTime)}
                                    className="w-full bg-zinc-900 border border-zinc-800/80 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all [color-scheme:dark] font-medium"
                                    onChange={(e) => {
                                        const newEnd = timeString24ToDate(e.target.value, block.endTime);
                                        if (newEnd > block.startTime) {
                                            updateBlock(block.id, { endTime: newEnd });
                                        }
                                    }}
                                />
                            </div>
                        </div>
                        
                        <div className="h-px bg-zinc-800/60 my-1" />
                        
                        <div className="flex flex-col gap-1">
                            <button 
                                onClick={() => {
                                    handleAddBlock(block.title, block.color);
                                    setContextMenu(null);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-zinc-800/60 hover:text-white text-zinc-300 rounded-xl text-sm font-semibold transition-all flex items-center gap-2"
                            >
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                                Duplicate Block
                            </button>
                            
                            <button 
                                onClick={() => {
                                    handleDeleteBlock(block.id);
                                    setContextMenu(null);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-red-950/40 hover:text-red-400 text-red-500 rounded-xl text-sm font-semibold transition-all flex items-center gap-2"
                            >
                                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                                Delete Block
                            </button>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default TimelineCanvas;
