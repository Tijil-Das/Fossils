import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  defaultDropAnimationSideEffects
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useVirtualizer } from '@tanstack/react-virtual';
import { X, Search, GripVertical, ChevronUp, ChevronDown, RotateCcw } from 'lucide-react';
import { getCustomModelPriority } from '../utils/store';

const SortableItem = ({ item, index, style, onNudge, onMoveToPos }) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging
    } = useSortable({ id: item.id });

    const dynamicStyle = {
        ...style,
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 2 : 1,
        opacity: isDragging ? 0.3 : 1,
    };

    return (
        <div ref={setNodeRef} style={dynamicStyle} className="px-4 py-2 border-b border-zinc-800/50 flex items-center gap-3 bg-zinc-900 group">
            <button {...attributes} {...listeners} className="text-zinc-500 hover:text-zinc-300 cursor-grab active:cursor-grabbing p-1">
                <GripVertical size={16} />
            </button>
            <div className="w-10 text-center text-xs font-bold text-zinc-500">#{index + 1}</div>
            <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-zinc-200 truncate">{item.label}</div>
            </div>
            
            {/* Action Buttons (visible on hover) */}
            <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                <button 
                  onClick={() => onNudge(index, -1)} 
                  className="p-1 hover:bg-zinc-800 rounded text-zinc-400 hover:text-white" 
                  title="Move Up"
                >
                  <ChevronUp size={16}/>
                </button>
                <button 
                  onClick={() => onNudge(index, 1)} 
                  className="p-1 hover:bg-zinc-800 rounded text-zinc-400 hover:text-white" 
                  title="Move Down"
                >
                  <ChevronDown size={16}/>
                </button>
                <button 
                  onClick={() => {
                      const pos = prompt(`Move "${item.label}" to position (1 - 100+):`, index + 1);
                      if (pos) onMoveToPos(index, parseInt(pos, 10) - 1);
                  }} 
                  className="ml-2 text-xs font-semibold text-blue-400 hover:text-blue-300 px-2.5 py-1 rounded bg-blue-500/10 hover:bg-blue-500/20 transition-colors"
                >
                  Move
                </button>
            </div>
        </div>
    );
};

export default function PriorityOrderEditor({ defaultItems = [], onClose, onSave }) {
    const [orderedIds, setOrderedIds] = useState(() => {
        const savedOrder = getCustomModelPriority();
        if (savedOrder && savedOrder.length > 0) {
            const savedSet = new Set(savedOrder);
            const newIds = defaultItems.map(item => item.id).filter(id => !savedSet.has(id));
            const defaultSet = new Set(defaultItems.map(item => item.id));
            const validSavedOrder = savedOrder.filter(id => defaultSet.has(id));
            return [...validSavedOrder, ...newIds];
        } else {
            return defaultItems.map(item => item.id);
        }
    });

    const onSaveRef = useRef(onSave);
    useEffect(() => { onSaveRef.current = onSave; });

    const isFirstRender = useRef(true);
    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;
            return;
        }
        onSaveRef.current(orderedIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orderedIds]);

    const [searchQuery, setSearchQuery] = useState('');
    const [activeId, setActiveId] = useState(null);
    const parentRef = useRef(null);

    // Provide the underlying model items ordered by `orderedIds`
    const itemsMap = useMemo(() => {
        const map = new Map();
        defaultItems.forEach(item => map.set(item.id, item));
        return map;
    }, [defaultItems]);
    
    // Sort items based on custom order.
    const sortedItems = useMemo(() => {
        return orderedIds.map(id => itemsMap.get(id)).filter(Boolean);
    }, [orderedIds, itemsMap]);

    // Apply search filter (does NOT change the underlying rank logic)
    // We need to keep track of the original index to display it correctly
    const displayItems = useMemo(() => {
        if (!searchQuery.trim()) return sortedItems.map((item, index) => ({ ...item, originalIndex: index }));
        
        const q = searchQuery.toLowerCase();
        return sortedItems
            .map((item, index) => ({ ...item, originalIndex: index }))
            .filter(item => item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q));
    }, [sortedItems, searchQuery]);

    const handleJumpToRank = (e) => {
        if (e.key === 'Enter') {
            const rank = parseInt(e.target.value, 10);
            if (!isNaN(rank) && rank > 0 && rank <= sortedItems.length) {
                virtualizer.scrollToIndex(rank - 1, { align: 'start', behavior: 'smooth' });
            }
            e.target.value = ''; // clear
        }
    };

    const handleReset = () => {
        if (confirm('Are you sure you want to reset the priority order to the default settings?')) {
            setOrderedIds(defaultItems.map(item => item.id));
        }
    };

    // --- Virtualizer Setup ---
    const virtualizer = useVirtualizer({
        count: displayItems.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 49, // Approx height of each row in px
        overscan: 10,
    });

    // --- DND Handlers ---
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );

    const handleDragStart = (event) => {
        setActiveId(event.active.id);
    };

    const handleDragEnd = (event) => {
        const { active, over } = event;
        if (over && active.id !== over.id) {
            setOrderedIds((items) => {
                const oldIndex = items.indexOf(active.id);
                const newIndex = items.indexOf(over.id);
                return arrayMove(items, oldIndex, newIndex);
            });
        }
        setActiveId(null);
    };

    const handleDragCancel = () => {
        setActiveId(null);
    };

    const handleNudge = useCallback((index, direction) => {
        setOrderedIds((prev) => {
            if ((direction === -1 && index === 0) || (direction === 1 && index === prev.length - 1)) return prev;
            return arrayMove(prev, index, index + direction);
        });
    }, []);

    const handleMoveToPos = useCallback((oldIndex, newIndex) => {
        setOrderedIds((prev) => {
            let clampedIndex = newIndex;
            if (clampedIndex < 0) clampedIndex = 0;
            if (clampedIndex >= prev.length) clampedIndex = prev.length - 1;
            return arrayMove(prev, oldIndex, clampedIndex);
        });
    }, []);

    const activeItem = useMemo(() => {
        return activeId ? itemsMap.get(activeId) : null;
    }, [activeId, itemsMap]);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-3xl h-[85vh] flex flex-col shadow-2xl overflow-hidden">
                
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-900/50 backdrop-blur">
                    <div>
                        <h2 className="text-xl font-bold tracking-tight text-white mb-1">Customize Model Priority</h2>
                        <p className="text-sm text-zinc-400">Drag to reorder models. Higher ranked models are prioritized.</p>
                    </div>
                    <div className="flex items-center gap-3">
                        <button onClick={handleReset} className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-red-400 hover:bg-red-500/10 hover:text-red-300 rounded-lg transition-colors border border-transparent hover:border-red-500/20">
                            <RotateCcw size={16} />
                            Reset Defaults
                        </button>
                        <button onClick={onClose} className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-xl transition-colors">
                            <X size={20} />
                        </button>
                    </div>
                </div>

                {/* Toolbar */}
                <div className="p-4 border-b border-zinc-800/80 bg-zinc-900 flex flex-wrap gap-4 items-center justify-between">
                    <div className="relative flex-1 max-w-sm">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={16} />
                        <input
                            type="text"
                            placeholder="Filter models..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-4 py-2 bg-zinc-800/50 border border-zinc-700/50 hover:border-zinc-600 focus:border-blue-500 rounded-lg text-sm transition-colors text-white outline-none placeholder:text-zinc-600"
                        />
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                        <div className="flex items-center gap-2 text-zinc-400 font-medium">
                            <span>Jump to rank:</span>
                            <input
                                type="number"
                                placeholder="#"
                                min={1}
                                max={sortedItems.length}
                                onKeyDown={handleJumpToRank}
                                className="w-16 px-2 py-1 bg-zinc-800/50 border border-zinc-700/50 rounded flex text-center outline-none focus:border-blue-500 text-white"
                            />
                        </div>
                        <div className="text-zinc-500 tabular-nums">
                            {searchQuery ? `${displayItems.length} matching` : `${displayItems.length} total`}
                        </div>
                    </div>
                </div>

                {/* List Container */}
                <div className="flex-1 overflow-auto bg-zinc-950/50" ref={parentRef}>
                    {/* Fallback state when length is 0 */}
                    {displayItems.length === 0 && (
                        <div className="flex items-center justify-center p-12 text-zinc-500">
                            No models found matching your search.
                        </div>
                    )}
                    <DndContext 
                        sensors={sensors} 
                        collisionDetection={closestCenter} 
                        onDragStart={handleDragStart} 
                        onDragEnd={handleDragEnd} 
                        onDragCancel={handleDragCancel}
                    >
                        <SortableContext 
                            items={displayItems.map(item => item.id)} 
                            strategy={verticalListSortingStrategy}
                        >
                            <div
                                style={{
                                    height: `${virtualizer.getTotalSize()}px`,
                                    width: '100%',
                                    position: 'relative',
                                }}
                            >
                                {virtualizer.getVirtualItems().map((virtualItem) => {
                                    const itemWrap = displayItems[virtualItem.index];
                                    return (
                                        <SortableItem
                                            key={itemWrap.id}
                                            item={itemWrap}
                                            index={itemWrap.originalIndex}
                                            onNudge={handleNudge}
                                            onMoveToPos={handleMoveToPos}
                                            style={{
                                                position: 'absolute',
                                                top: 0,
                                                left: 0,
                                                width: '100%',
                                                height: `${virtualItem.size}px`,
                                                transform: `translateY(${virtualItem.start}px)`,
                                            }}
                                        />
                                    );
                                })}
                            </div>
                        </SortableContext>
                        <DragOverlay dropAnimation={{
                            duration: 200,
                            easing: 'cubic-bezier(0.18, 0.67, 0.6, 1.22)',
                            sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0.4' } } }),
                        }}>
                            {activeItem ? (
                                <div className="px-4 py-2 border border-zinc-700 shadow-2xl flex items-center gap-3 bg-zinc-800/90 rounded-md ring-2 ring-primary">
                                    <div className="text-zinc-400 p-1"><GripVertical size={16} /></div>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-sm font-medium text-white truncate">{activeItem.label}</div>
                                    </div>
                                </div>
                            ) : null}
                        </DragOverlay>
                    </DndContext>
                </div>
            </div>
        </div>
    );
}
