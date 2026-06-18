import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { X, Plus, Trash2, Clock } from 'lucide-react';
import { getMusicLibrary } from '../../utils/store';

const DEFAULT_ALBUM_ART = '/Default Music Icon.png';

const formatDuration = (seconds) => {
    if (!seconds || isNaN(seconds)) return '--:--';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (hrs > 0) {
        return `${hrs}h ${mins.toString().padStart(2, '0')}m`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const CARD_HEIGHT = 62; // px per card including gap

const MusicConfigModal = ({ isOpen, onClose, initialSelection, onSave, onAddMore }) => {
    const [configuredSongs, setConfiguredSongs] = useState([]);
    const [draggedIdx, setDraggedIdx] = useState(null);
    const [dragOffsetY, setDragOffsetY] = useState(0); // visual offset from rest position

    // Refs so global handlers always see fresh values without stale closures
    const dragStateRef = useRef({ active: false, draggedIdx: null, startY: 0, currentY: 0 });
    const configuredSongsRef = useRef([]);

    // Keep ref in sync for use by global handlers
    useEffect(() => {
        configuredSongsRef.current = configuredSongs;
    }, [configuredSongs]);

    useEffect(() => {
        if (isOpen && initialSelection) {
            // Unpack playlists into songs and build initial config state
            const allTracks = getMusicLibrary();
            let unpacked = [];
            
            initialSelection.forEach(sel => {
                if (sel.type === 'song') {
                    unpacked.push({
                        instanceId: `${sel.id}-${Date.now()}-${Math.random()}`,
                        track: sel.item,
                        loops: 0
                    });
                } else if (sel.type === 'playlist') {
                    // Extract songs from playlist
                    const pTracks = sel.item.tracks || [];
                    pTracks.forEach(t => {
                        // t might be hydrated or just have id
                        const fullTrack = allTracks.find(at => at.id === t.id) || t;
                        unpacked.push({
                            instanceId: `${fullTrack.id}-${Date.now()}-${Math.random()}`,
                            track: fullTrack,
                            loops: 0
                        });
                    });
                } else if (sel.instanceId) {
                    // It's already a configured song (when editing an existing block)
                    unpacked.push(sel);
                }
            });
            
            setConfiguredSongs(unpacked);
        }
    }, [isOpen, initialSelection]);

    const totalSeconds = useMemo(() => {
        return configuredSongs.reduce((sum, item) => {
            const dur = item.track.duration || 0;
            const loops = parseInt(item.loops) || 0;
            return sum + (dur * (1 + loops));
        }, 0);
    }, [configuredSongs]);

    const handleLoopChange = (instanceId, newLoops) => {
        let val = parseInt(newLoops);
        if (isNaN(val) || val < 0) val = 0;
        
        setConfiguredSongs(prev => prev.map(item => 
            item.instanceId === instanceId ? { ...item, loops: val } : item
        ));
    };

    const handleDelete = (instanceId) => {
        setConfiguredSongs(prev => prev.filter(item => item.instanceId !== instanceId));
    };

    // --- Global Pointer-based Drag and Drop ---
    // We use window-level listeners + refs so pointer capture on one element
    // never blocks moves being received after a swap changes draggedIdx.

    const onGlobalPointerMove = useCallback((e) => {
        const ds = dragStateRef.current;
        if (!ds.active) return;

        ds.currentY = e.clientY;
        const deltaY = ds.currentY - ds.startY;

        // Update visual offset immediately without re-rendering whole list
        setDragOffsetY(deltaY);

        const songs = configuredSongsRef.current;
        const idx = ds.draggedIdx;

        if (deltaY > CARD_HEIGHT * 0.55 && idx < songs.length - 1) {
            // Swap down
            setConfiguredSongs(prev => {
                const updated = [...prev];
                [updated[idx], updated[idx + 1]] = [updated[idx + 1], updated[idx]];
                return updated;
            });
            ds.draggedIdx = idx + 1;
            ds.startY += CARD_HEIGHT; // shift coordinate system
            setDraggedIdx(idx + 1);
            setDragOffsetY(ds.currentY - ds.startY);
        } else if (deltaY < -CARD_HEIGHT * 0.55 && idx > 0) {
            // Swap up
            setConfiguredSongs(prev => {
                const updated = [...prev];
                [updated[idx], updated[idx - 1]] = [updated[idx - 1], updated[idx]];
                return updated;
            });
            ds.draggedIdx = idx - 1;
            ds.startY -= CARD_HEIGHT;
            setDraggedIdx(idx - 1);
            setDragOffsetY(ds.currentY - ds.startY);
        }
    }, []);

    const onGlobalPointerUp = useCallback(() => {
        dragStateRef.current.active = false;
        dragStateRef.current.draggedIdx = null;
        setDraggedIdx(null);
        setDragOffsetY(0);
    }, []);

    // Attach/detach global listeners when dragging is active
    useEffect(() => {
        if (draggedIdx !== null) {
            window.addEventListener('pointermove', onGlobalPointerMove);
            window.addEventListener('pointerup', onGlobalPointerUp);
            window.addEventListener('pointercancel', onGlobalPointerUp);
        }
        return () => {
            window.removeEventListener('pointermove', onGlobalPointerMove);
            window.removeEventListener('pointerup', onGlobalPointerUp);
            window.removeEventListener('pointercancel', onGlobalPointerUp);
        };
    }, [draggedIdx, onGlobalPointerMove, onGlobalPointerUp]);

    const handlePointerDown = (e, idx) => {
        if (e.target.closest('input') || e.target.closest('button')) return;
        e.preventDefault();
        dragStateRef.current = { active: true, draggedIdx: idx, startY: e.clientY, currentY: e.clientY };
        setDraggedIdx(idx);
        setDragOffsetY(0);
    };

    const handleSave = () => {
        onSave(configuredSongs, totalSeconds);
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="bg-zinc-900 border border-zinc-700/50 rounded-2xl w-full max-w-2xl h-[80vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
                    <h2 className="text-lg font-semibold text-white">Configure Music</h2>
                    <button onClick={onClose} className="p-1 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors">
                        <X size={20} />
                    </button>
                </div>

                {/* Sub-header Summary */}
                <div className="px-6 py-3 bg-zinc-900/50 border-b border-zinc-800 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="text-sm font-medium text-zinc-300">
                            {configuredSongs.length} track{configuredSongs.length !== 1 ? 's' : ''} in queue
                        </div>
                        <button 
                            onClick={() => onAddMore && onAddMore(configuredSongs)}
                            className="p-1 text-zinc-400 hover:text-white bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors"
                            title="Add More Music"
                        >
                            <Plus size={16} />
                        </button>
                    </div>
                    <div className="flex items-center gap-2 text-primary text-sm font-bold select-none drop-shadow-[0_0_8px_rgba(var(--color-primary),0.3)]">
                        <Clock size={16} className="text-primary animate-pulse" />
                        <span>Total Playtime:</span>
                        <span className="text-primary font-bold text-lg ml-1">
                            {formatDuration(totalSeconds)}
                        </span>
                    </div>
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                    {configuredSongs.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-zinc-500 gap-4">
                            <p>No songs selected.</p>
                            <button 
                                onClick={onAddMore}
                                className="flex items-center gap-2 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors text-sm"
                            >
                                <Plus size={16} /> Add Music
                            </button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-2">
                            {configuredSongs.map((item, idx) => (
                                 <div 
                                     key={item.instanceId}
                                     onPointerDown={(e) => handlePointerDown(e, idx)}
                                     className={`flex items-center gap-3 py-1.5 px-3 border rounded-xl group select-none cursor-grab active:cursor-grabbing ${
                                         draggedIdx === idx 
                                             ? 'opacity-95 bg-primary text-white border-transparent shadow-2xl z-50 scale-[1.02] cursor-grabbing' 
                                             : 'bg-zinc-950/50 border-zinc-800 border hover:border-zinc-700/80 hover:bg-zinc-800/40 hover:scale-[1.005]'
                                     }`}
                                     style={{
                                         transform: draggedIdx === idx ? `translateY(${dragOffsetY}px)` : 'none',
                                         touchAction: 'none',
                                         transition: draggedIdx === idx ? 'none' : 'transform 0.18s cubic-bezier(0.25, 0.46, 0.45, 0.94), border-color 0.2s, background-color 0.2s, box-shadow 0.2s'
                                     }}
                                 >
                                     <div className={`text-xs font-bold min-w-[16px] text-center select-none pointer-events-none ${draggedIdx === idx ? 'text-white/80' : 'text-zinc-500/80'}`}>
                                         {idx + 1}
                                     </div>
                                     
                                     <div className="relative w-10 h-10 rounded bg-zinc-800 shrink-0 overflow-hidden select-none pointer-events-none">
                                         <img 
                                             src={item.track.thumbnailPath ? `file://${item.track.thumbnailPath}` : DEFAULT_ALBUM_ART} 
                                             alt="" 
                                             className="w-full h-full object-cover"
                                             onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
                                         />
                                     </div>
                                     
                                     <div className="flex-1 min-w-0 select-none pointer-events-none">
                                         <div className="text-sm font-semibold truncate text-white">{item.track.title}</div>
                                         <div className={`text-xs truncate ${draggedIdx === idx ? 'text-white/80' : 'text-zinc-500'}`}>{formatDuration(item.track.duration)}</div>
                                     </div>
                                     
                                     <div className={`flex items-center gap-2 px-2 py-1 rounded-xl border pointer-events-auto select-none ${draggedIdx === idx ? 'bg-white/10 border-white/20' : 'bg-zinc-900/40 border-zinc-800/50'}`}>
                                         <div className="flex items-center gap-1.5">
                                             <span className={`text-[9px] font-bold uppercase tracking-wider ${draggedIdx === idx ? 'text-white/70' : 'text-zinc-500'}`}>Looping</span>
                                             <button
                                                 type="button"
                                                 onClick={() => {
                                                     const currentlyEnabled = item.loops > 0;
                                                     handleLoopChange(item.instanceId, currentlyEnabled ? 0 : 1);
                                                 }}
                                                 className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide border transition-all ${
                                                     item.loops > 0 
                                                         ? (draggedIdx === idx ? 'bg-white text-primary border-white' : 'bg-primary text-white border-primary') 
                                                         : (draggedIdx === idx ? 'bg-zinc-900 border-zinc-800 text-white' : 'bg-zinc-950 border border-zinc-800 text-zinc-500 hover:text-zinc-300')
                                                 }`}
                                             >
                                                 {item.loops > 0 ? 'Enabled' : 'Disabled'}
                                             </button>
                                         </div>
                                         
                                         {item.loops > 0 && (
                                             <div className={`flex items-center gap-1 border-l pl-2 animate-in fade-in slide-in-from-left-1 duration-200 ${draggedIdx === idx ? 'border-white/20' : 'border-zinc-800/80'}`}>
                                                 <span className={`text-[9px] font-bold ${draggedIdx === idx ? 'text-white/80' : 'text-zinc-500'}`}>Loop</span>
                                                 <input 
                                                     type="number" 
                                                     min="1"
                                                     value={item.loops}
                                                     onChange={(e) => handleLoopChange(item.instanceId, e.target.value)}
                                                     className={`w-8 rounded px-0.5 py-0.5 text-[10px] font-bold text-center focus:outline-none ${draggedIdx === idx ? 'bg-white text-zinc-900 focus:ring-0' : 'bg-zinc-950 border border-zinc-800/80 text-white focus:border-primary/50'}`}
                                                 />
                                                 <span className={`text-[9px] font-bold ${draggedIdx === idx ? 'text-white/80' : 'text-zinc-500'}`}>times</span>
                                             </div>
                                         )}
                                     </div>
                                     
                                     <button 
                                         onClick={() => handleDelete(item.instanceId)}
                                         className={`p-1.5 rounded-lg transition-colors pointer-events-auto ${draggedIdx === idx ? 'text-white/80 hover:text-white hover:bg-white/10' : 'text-zinc-500 hover:text-red-400 hover:bg-red-400/10'}`}
                                         title="Remove"
                                     >
                                         <Trash2 size={16} />
                                     </button>
                                 </div>
                             ))}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="p-4 border-t border-zinc-800 bg-zinc-900 flex items-center justify-end gap-2">
                    <button 
                        onClick={onClose}
                        className="px-4 py-2 text-sm font-medium text-zinc-400 hover:text-white transition-colors"
                    >
                        Cancel
                    </button>
                    <button 
                        onClick={handleSave}
                        disabled={configuredSongs.length === 0}
                        className="px-6 py-2 text-sm font-medium bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        Save Configuration
                    </button>
                </div>
            </div>
        </div>
    );
};

export default MusicConfigModal;
