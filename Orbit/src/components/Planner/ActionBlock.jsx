import React, { useRef, useState, useEffect } from 'react';

const ActionBlock = ({ block, scale, timelineStart, timelineEnd, trackWidth, onUpdate }) => {
    const blockRef = useRef(null);
    
    // Internal state for smooth dragging before committing to parent
    const [isDragging, setIsDragging] = useState(false);
    const [dragType, setDragType] = useState(null); // 'body', 'left', 'right'
    const [dragStartMouseX, setDragStartMouseX] = useState(0);
    const [originalStartTime, setOriginalStartTime] = useState(null);
    const [originalEndTime, setOriginalEndTime] = useState(null);
    
    const [localStartTime, setLocalStartTime] = useState(block.startTime);
    const [localEndTime, setLocalEndTime] = useState(block.endTime);

    // Sync from props if not dragging
    useEffect(() => {
        if (!isDragging) {
            setLocalStartTime(block.startTime);
            setLocalEndTime(block.endTime);
        }
    }, [block.startTime, block.endTime, isDragging]);

    // Position calculations
    const minutesFromStart = (localStartTime - timelineStart) / 60000;
    const durationMinutes = (localEndTime - localStartTime) / 60000;
    
    const leftPx = minutesFromStart * scale;
    const widthPx = durationMinutes * scale;

    const handlePointerDown = (e, type) => {
        e.stopPropagation();
        e.preventDefault(); // prevent text selection
        setIsDragging(true);
        setDragType(type);
        setDragStartMouseX(e.clientX);
        setOriginalStartTime(localStartTime);
        setOriginalEndTime(localEndTime);
    };

    useEffect(() => {
        if (!isDragging) return;

        const handlePointerMove = (e) => {
            const deltaX = e.clientX - dragStartMouseX;
            const deltaMinutes = deltaX / scale;
            const deltaMs = deltaMinutes * 60000;

            let newStart = originalStartTime;
            let newEnd = originalEndTime;

            if (dragType === 'body') {
                newStart = new Date(originalStartTime.getTime() + deltaMs);
                newEnd = new Date(originalEndTime.getTime() + deltaMs);
                
                // Bounds checking
                if (newStart < timelineStart) {
                    const offset = timelineStart.getTime() - newStart.getTime();
                    newStart = timelineStart;
                    newEnd = new Date(newEnd.getTime() + offset);
                }
                if (newEnd > timelineEnd) {
                    const offset = newEnd.getTime() - timelineEnd.getTime();
                    newEnd = timelineEnd;
                    newStart = new Date(newStart.getTime() - offset);
                }
            } else if (dragType === 'left') {
                newStart = new Date(originalStartTime.getTime() + deltaMs);
                if (newStart < timelineStart) newStart = timelineStart;
                // Minimum duration 5 mins
                if (newEnd.getTime() - newStart.getTime() < 5 * 60000) {
                    newStart = new Date(newEnd.getTime() - 5 * 60000);
                }
            } else if (dragType === 'right') {
                newEnd = new Date(originalEndTime.getTime() + deltaMs);
                if (newEnd > timelineEnd) newEnd = timelineEnd;
                // Minimum duration 5 mins
                if (newEnd.getTime() - newStart.getTime() < 5 * 60000) {
                    newEnd = new Date(newStart.getTime() + 5 * 60000);
                }
            }

            setLocalStartTime(newStart);
            setLocalEndTime(newEnd);
        };

        const handlePointerUp = () => {
            setIsDragging(false);
            setDragType(null);
            // Commit to parent
            onUpdate({
                startTime: localStartTime,
                endTime: localEndTime
            });
        };

        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);

        return () => {
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', handlePointerUp);
        };
    }, [isDragging, dragType, dragStartMouseX, scale, originalStartTime, originalEndTime, timelineStart, timelineEnd, localStartTime, localEndTime, onUpdate]);

    const formatTime = (date) => {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    return (
        <div 
            ref={blockRef}
            className={`absolute rounded-xl shadow-lg border ${
                isDragging ? 'opacity-90 z-10 cursor-grabbing ring-2 ring-white/20' : 'opacity-100 hover:ring-1 hover:ring-white/10 cursor-grab hover:z-10'
            } transition-opacity`}
            style={{ 
                left: `${leftPx}px`, 
                width: `${Math.max(widthPx, 10)}px`,
                top: '48px',
                bottom: '12px',
                backgroundColor: '#2563eb', // bg-blue-600 equivalent
                borderColor: '#1d4ed8'
            }}
            onPointerDown={(e) => handlePointerDown(e, 'body')}
        >
            {/* Left Resize Handle */}
            <div 
                className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize group"
                onPointerDown={(e) => handlePointerDown(e, 'left')}
            >
                <div className="absolute left-1 top-1/2 -translate-y-1/2 w-1 h-6 bg-white/20 rounded-full group-hover:bg-white/50 transition-colors" />
            </div>

            {/* Content */}
            <div className="h-full px-3 py-2 overflow-hidden pointer-events-none flex flex-col justify-center select-none">
                <div className="text-white font-semibold text-sm whitespace-nowrap truncate drop-shadow-md">
                    {block.title}
                </div>
                <div className="text-blue-100/80 text-xs font-medium whitespace-nowrap drop-shadow-md">
                    {formatTime(localStartTime)} - {formatTime(localEndTime)}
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
    );
};

export default ActionBlock;
