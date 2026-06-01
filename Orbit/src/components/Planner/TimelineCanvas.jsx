import React, { useState, useRef, useEffect, useCallback } from 'react';
import ActionBlock from './ActionBlock';
import { Plus } from 'lucide-react';

// Default scaling: 10 pixels per minute
const DEFAULT_PIXELS_PER_MINUTE = 10;
const MIN_SCALE = 1;
const MAX_SCALE = 50;
const TRACK_HEIGHT = 160;

const TimelineCanvas = ({ startTime, endTime }) => {
    const containerRef = useRef(null);
    const [scale, setScale] = useState(DEFAULT_PIXELS_PER_MINUTE);
    const [blocks, setBlocks] = useState([]);
    
    // Total duration in minutes
    const totalMinutes = Math.floor((endTime - startTime) / 60000);
    const timelineWidth = totalMinutes * scale;

    // Handle Zoom (Ctrl + Scroll)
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
    const formatRulerTime = (minutesFromStart) => {
        const d = new Date(startTime.getTime() + minutesFromStart * 60000);
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    // Generate Ruler Marks (every 30 mins or 15 mins depending on zoom)
    const intervalMinutes = scale > 15 ? 15 : (scale < 3 ? 60 : 30);
    const rulerMarks = [];
    for (let i = 0; i <= totalMinutes; i += intervalMinutes) {
        rulerMarks.push(i);
    }

    return (
        <div className="h-full flex flex-col bg-zinc-950 overflow-hidden relative">
            {/* Header / Tools */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/60 bg-zinc-950/80 backdrop-blur-md z-20">
                <div>
                    <h2 className="text-xl font-bold text-white tracking-tight">Today's Timeline</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">Ctrl + Scroll to zoom</p>
                </div>
                <button
                    onClick={handleAddBlock}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold flex items-center gap-2 transition-all shadow-lg shadow-blue-900/20"
                >
                    <Plus size={16} /> Add Action Block
                </button>
            </div>

            {/* Scrollable Canvas Container */}
            <div 
                ref={containerRef}
                className="flex-1 overflow-auto relative custom-scrollbar"
                style={{
                    // Dotted matrix background
                    backgroundImage: 'radial-gradient(circle, #ffffff15 1px, transparent 1px)',
                    backgroundSize: '20px 20px',
                    backgroundPosition: '0 0'
                }}
            >
                {/* Timeline Content Wrapper */}
                <div 
                    className="relative py-12 px-8 min-h-full flex flex-col"
                    style={{ width: \`\${timelineWidth + 64}px\` }} // 64px padding offset
                >
                    {/* Time Ruler Axis */}
                    <div className="relative h-8 mb-4 border-b border-zinc-800">
                        {rulerMarks.map(minutes => {
                            const x = minutes * scale;
                            return (
                                <div 
                                    key={minutes} 
                                    className="absolute top-0 flex flex-col items-center"
                                    style={{ left: \`\${x}px\`, transform: 'translateX(-50%)' }}
                                >
                                    <div className="text-[10px] text-zinc-500 font-medium mb-1 bg-zinc-950/80 px-1 rounded">
                                        {formatRulerTime(minutes)}
                                    </div>
                                    <div className="w-px h-2 bg-zinc-700" />
                                </div>
                            );
                        })}
                    </div>

                    {/* The Track */}
                    <div 
                        className="relative rounded-lg border border-zinc-800/40 bg-zinc-900/20 shadow-inner"
                        style={{ height: \`\${TRACK_HEIGHT}px\`, width: \`\${timelineWidth}px\` }}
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
                </div>
            </div>
        </div>
    );
};

export default TimelineCanvas;
