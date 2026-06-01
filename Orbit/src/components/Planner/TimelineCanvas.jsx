import React, { useState, useRef, useEffect, useCallback } from 'react';
import ActionBlock from './ActionBlock';
import { Plus } from 'lucide-react';

// Default scaling: 10 pixels per minute
const DEFAULT_PIXELS_PER_MINUTE = 10;
const MIN_SCALE = 1;
const MAX_SCALE = 50;
const TRACK_HEIGHT = 180;

const TimelineCanvas = ({ startTime, endTime }) => {
    const containerRef = useRef(null);
    const [scale, setScale] = useState(DEFAULT_PIXELS_PER_MINUTE);
    const [blocks, setBlocks] = useState([]);
    const [contextMenu, setContextMenu] = useState(null); // { x: number, y: number, blockId: string }
    const [editingBlockTimes, setEditingBlockTimes] = useState(null); // block object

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

    const handleAddBlock = () => {
        // Find first free space of at least 30 mins, then 15 mins, then largest gap
        let defaultDuration = 30 * 60000; // 30 mins
        let gapStart = null;
        let gapDuration = defaultDuration;

        const sorted = [...blocks].sort((a, b) => a.startTime - b.startTime);

        // Function to find a gap of a given size
        const findGap = (sizeMs) => {
            let current = new Date(startTime);
            for (let b of sorted) {
                if (b.startTime.getTime() - current.getTime() >= sizeMs) {
                    return current;
                }
                if (b.endTime > current) {
                    current = new Date(b.endTime);
                }
            }
            if (endTime.getTime() - current.getTime() >= sizeMs) {
                return current;
            }
            return null;
        };

        // Try 30 mins
        let foundStart = findGap(30 * 60000);
        if (foundStart) {
            gapStart = foundStart;
            gapDuration = 30 * 60000;
        } else {
            // Try 15 mins
            foundStart = findGap(15 * 60000);
            if (foundStart) {
                gapStart = foundStart;
                gapDuration = 15 * 60000;
            } else {
                // Find the largest gap
                let largestGapMs = 0;
                let largestGapStart = null;
                let current = new Date(startTime);
                
                for (let b of sorted) {
                    const gap = b.startTime.getTime() - current.getTime();
                    if (gap > largestGapMs) {
                        largestGapMs = gap;
                        largestGapStart = new Date(current);
                    }
                    if (b.endTime > current) {
                        current = new Date(b.endTime);
                    }
                }
                const finalGap = endTime.getTime() - current.getTime();
                if (finalGap > largestGapMs) {
                    largestGapMs = finalGap;
                    largestGapStart = new Date(current);
                }

                // Minimum size for a block is 5 mins
                if (largestGapMs >= 5 * 60000) {
                    gapStart = largestGapStart;
                    gapDuration = Math.min(largestGapMs, 30 * 60000);
                }
            }
        }

        if (!gapStart) {
            alert("No available free space left on the timeline!");
            return;
        }

        const newStartTime = gapStart;
        const newEndTime = new Date(gapStart.getTime() + gapDuration);

        // First scroll to the target horizontal position inside the viewport
        const minutesFromStart = (newStartTime.getTime() - startTime.getTime()) / 60000;
        const targetX = minutesFromStart * scale;
        
        if (containerRef.current) {
            const viewportWidth = containerRef.current.clientWidth;
            // Center the gap in the viewport (gap start position + half of gap width - half of viewport width)
            const scrollLeftTarget = targetX + (gapDuration * scale / 2) - viewportWidth / 2;
            
            containerRef.current.scrollTo({
                left: Math.max(0, scrollLeftTarget),
                behavior: 'smooth'
            });
        }

        // Delay adding the block to the state to allow the smooth scroll to finish first, then trigger zoom-in animation
        setTimeout(() => {
            const newBlock = {
                id: `block-${Date.now()}`,
                title: 'New Action',
                startTime: newStartTime,
                endTime: newEndTime,
                color: 'bg-blue-600'
            };
            setBlocks(prev => [...prev, newBlock].sort((a, b) => a.startTime - b.startTime));
        }, 500);
    };

    const updateBlock = (id, updates) => {
        let updatedBlocks = blocks.map(b => b.id === id ? { ...b, ...updates } : b);
        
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
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const x = e.clientX - rect.left + container.scrollLeft;
        const y = e.clientY - rect.top;
        setContextMenu({ x, y, blockId });
    };

    const handleDeleteBlock = (blockId) => {
        setBlocks(blocks.filter(b => b.id !== blockId));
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
        <div className="h-full flex flex-col bg-zinc-950 overflow-hidden relative">
            {/* Header / Tools */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/60 bg-zinc-950/80 backdrop-blur-md z-20">
                <div>
                    <h2 className="text-xl font-bold text-white tracking-tight">Today's Timeline</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">Scroll to navigate • Ctrl + Scroll to zoom</p>
                </div>
                <button
                    onClick={handleAddBlock}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold flex items-center gap-2 transition-all shadow-lg shadow-blue-900/20"
                >
                    <Plus size={16} /> Add Action Block
                </button>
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
                                            <div className="text-[10px] text-zinc-500 font-medium mt-1 bg-zinc-950/80 px-1.5 py-0.5 rounded select-none">
                                                {formatRulerTime(date)}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Absolute Context Menu */}
                            {contextMenu && (
                                <div 
                                    className="absolute bg-zinc-900 border border-zinc-800 text-white rounded-xl shadow-2xl py-1.5 w-48 z-40"
                                    style={{ 
                                        left: `${contextMenu.x}px`, 
                                        top: `${contextMenu.y}px` 
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <button 
                                        onClick={() => {
                                            const block = blocks.find(b => b.id === contextMenu.blockId);
                                            setEditingBlockTimes(block);
                                            setContextMenu(null);
                                        }}
                                        className="w-full px-4 py-2 text-left hover:bg-zinc-800 text-sm font-medium transition-colors"
                                    >
                                        Edit Block Times
                                    </button>
                                    <div className="h-px bg-zinc-800 my-1" />
                                    <button 
                                        onClick={() => {
                                            handleDeleteBlock(contextMenu.blockId);
                                            setContextMenu(null);
                                        }}
                                        className="w-full px-4 py-2 text-left hover:bg-red-950/40 hover:text-red-400 text-red-500 text-sm font-medium transition-colors"
                                    >
                                        Delete Block
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Edit Time Modal */}
                {editingBlockTimes && (
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center animate-in fade-in duration-200">
                        <div 
                            className="bg-zinc-900 border border-zinc-800 p-6 rounded-2xl w-96 shadow-2xl flex flex-col gap-4"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <h3 className="text-lg font-bold text-white tracking-tight">Edit Action</h3>
                            
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">Title</label>
                                <input 
                                    type="text"
                                    defaultValue={editingBlockTimes.title}
                                    id="edit-block-title"
                                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-white text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div className="flex flex-col gap-1.5">
                                    <label className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">Start Time</label>
                                    <input 
                                        type="time" 
                                        defaultValue={dateToTimeString24(editingBlockTimes.startTime)}
                                        id="edit-block-start"
                                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-white text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 [color-scheme:dark]"
                                    />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <label className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">End Time</label>
                                    <input 
                                        type="time" 
                                        defaultValue={dateToTimeString24(editingBlockTimes.endTime)}
                                        id="edit-block-end"
                                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-white text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 [color-scheme:dark]"
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 mt-2">
                                <button 
                                    onClick={() => setEditingBlockTimes(null)}
                                    className="px-4 py-2 hover:bg-zinc-800 text-zinc-300 rounded-xl text-sm font-semibold transition-colors"
                                >
                                    Cancel
                                </button>
                                <button 
                                    onClick={() => {
                                        const newTitle = document.getElementById('edit-block-title').value;
                                        const newStartStr = document.getElementById('edit-block-start').value;
                                        const newEndStr = document.getElementById('edit-block-end').value;
                                        
                                        if (newStartStr && newEndStr) {
                                            const newStart = timeString24ToDate(newStartStr, editingBlockTimes.startTime);
                                            const newEnd = timeString24ToDate(newEndStr, editingBlockTimes.endTime);
                                            
                                            if (newEnd > newStart) {
                                                updateBlock(editingBlockTimes.id, { 
                                                    title: newTitle, 
                                                    startTime: newStart, 
                                                    endTime: newEnd 
                                                });
                                                setEditingBlockTimes(null);
                                            } else {
                                                alert("End time must be after start time");
                                            }
                                        }
                                    }}
                                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold transition-colors shadow-lg shadow-blue-900/20"
                                >
                                    Save
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default TimelineCanvas;
