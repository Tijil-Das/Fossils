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
            // Normal scroll wheel movement scrolls the canvas horizontally
            if (containerRef.current) {
                e.preventDefault();
                containerRef.current.scrollLeft += e.deltaY;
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
        // Add a 30-min block at the start, or after the last block
        let newStartTime = new Date(startTime);
        if (blocks.length > 0) {
            const lastBlock = blocks[blocks.length - 1];
            newStartTime = new Date(lastBlock.endTime);
        }
        
        // Cap to end time
        if (newStartTime >= endTime) return;

        let newEndTime = new Date(newStartTime.getTime() + 30 * 60000); // 30 mins
        if (newEndTime > endTime) {
            newEndTime = new Date(endTime);
        }

        const newBlock = {
            id: `block-${Date.now()}`,
            title: 'New Action',
            startTime: newStartTime,
            endTime: newEndTime,
            color: 'bg-blue-600'
        };

        setBlocks([...blocks, newBlock]);
    };

    const updateBlock = (id, updates) => {
        setBlocks(blocks.map(b => b.id === id ? { ...b, ...updates } : b));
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
            // Skip the first tick if it's too close to the start time (less than 12 minutes)
            if (diffMinutes >= 12) {
                rulerMarks.push(new Date(tempDate));
            }
        }
        tempDate.setMinutes(tempDate.getMinutes() + intervalMinutes);
    }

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
                    <div className="absolute top-[64px] left-1/2 -translate-x-1/2 pointer-events-none select-none z-20">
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
                                className="relative rounded-2xl border border-zinc-800 bg-zinc-950/40 shadow-2xl overflow-hidden"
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
                                    />
                                ))}
                            </div>

                            {/* Time Ruler Axis (below the track) */}
                            <div className="relative h-8 mt-4 border-t border-zinc-800/60 w-full">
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
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default TimelineCanvas;
