import React, { useState, useEffect, useMemo } from 'react';
import { X, Search, Grid, List, Music, ListPlus, Check } from 'lucide-react';
import { getMusicLibrary, getPlaylists } from '../../utils/store';

const DEFAULT_ALBUM_ART = '/Default Music Icon.png';

const MusicSelectionModal = ({ isOpen, onClose, onSelect, initialSelection = [] }) => {
    const [tracks, setTracks] = useState([]);
    const [playlists, setPlaylists] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState('grid');
    const [selectedItems, setSelectedItems] = useState([]); // Array of { type: 'song' | 'playlist', id }
    const [activeTab, setActiveTab] = useState('songs');

    useEffect(() => {
        if (isOpen) {
            setTracks(getMusicLibrary().filter(t => !t.isHidden));
            setPlaylists(getPlaylists());
            setSelectedItems(initialSelection || []);
            setSearchQuery('');
        }
    }, [isOpen, initialSelection]);

    const filteredTracks = useMemo(() => {
        if (!searchQuery.trim()) return tracks;
        const query = searchQuery.toLowerCase();
        return tracks.filter(t => (t.title || '').toLowerCase().includes(query));
    }, [tracks, searchQuery]);

    const filteredPlaylists = useMemo(() => {
        if (!searchQuery.trim()) return playlists;
        const query = searchQuery.toLowerCase();
        return playlists.filter(p => (p.name || '').toLowerCase().includes(query));
    }, [playlists, searchQuery]);

    const toggleSelection = (type, item) => {
        setSelectedItems(prev => {
            const exists = prev.find(i => i.type === type && i.id === item.id);
            if (exists) {
                return prev.filter(i => !(i.type === type && i.id === item.id));
            } else {
                return [...prev, { type, id: item.id, item }];
            }
        });
    };

    const isSelected = (type, id) => selectedItems.some(i => i.type === type && i.id === id);

    const handleConfirm = () => {
        onSelect(selectedItems);
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="bg-zinc-900 border border-zinc-700/50 rounded-2xl w-full max-w-2xl h-[80vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
                    <h2 className="text-lg font-semibold text-white">Select Music</h2>
                    <button onClick={onClose} className="p-1 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors">
                        <X size={20} />
                    </button>
                </div>

                {/* Toolbar */}
                <div className="px-6 py-3 flex items-center justify-between border-b border-zinc-800 bg-zinc-900/50">
                    <div className="flex gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800/80">
                        <button 
                            onClick={() => setActiveTab('songs')}
                            className={`px-4 py-1.5 text-sm font-bold rounded-lg transition-all ${
                                activeTab === 'songs' 
                                    ? 'bg-primary text-white shadow-md shadow-primary/10' 
                                    : 'text-zinc-500 hover:text-zinc-300'
                            }`}
                        >
                            Songs ({filteredTracks.length})
                        </button>
                        <button 
                            onClick={() => setActiveTab('playlists')}
                            className={`px-4 py-1.5 text-sm font-bold rounded-lg transition-all ${
                                activeTab === 'playlists' 
                                    ? 'bg-primary text-white shadow-md shadow-primary/10' 
                                    : 'text-zinc-500 hover:text-zinc-300'
                            }`}
                        >
                            Playlists ({filteredPlaylists.length})
                        </button>
                    </div>

                    <div className="flex items-center gap-4">
                        <div className="relative">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" size={16} />
                            <input 
                                type="text"
                                placeholder="Search..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-48 bg-zinc-950 border border-zinc-800 rounded-lg pl-9 pr-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary/50 transition-colors"
                            />
                        </div>
                        <div className="flex items-center gap-1 bg-zinc-950 rounded-lg p-1 border border-zinc-800">
                            <button 
                                onClick={() => setViewMode('grid')}
                                className={`p-1 rounded ${viewMode === 'grid' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-white'}`}
                            >
                                <Grid size={16} />
                            </button>
                            <button 
                                onClick={() => setViewMode('list')}
                                className={`p-1 rounded ${viewMode === 'list' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-white'}`}
                            >
                                <List size={16} />
                            </button>
                        </div>
                    </div>
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
                    {activeTab === 'songs' ? (
                        <div className={viewMode === 'grid' ? 'grid grid-cols-4 sm:grid-cols-5 gap-4' : 'flex flex-col gap-2'}>
                            {filteredTracks.map(track => {
                                const selected = isSelected('song', track.id);
                                return viewMode === 'grid' ? (
                                    <div 
                                        key={track.id}
                                        onClick={() => toggleSelection('song', track)}
                                        className={`group relative flex flex-col items-center gap-1.5 p-1.5 rounded-xl cursor-pointer transition-all ${selected ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'hover:bg-zinc-800'}`}
                                    >
                                        <div className="relative w-full aspect-square rounded-lg overflow-hidden bg-zinc-800">
                                            <img 
                                                src={track.thumbnailPath ? `file://${track.thumbnailPath}` : DEFAULT_ALBUM_ART} 
                                                alt="" 
                                                className="w-full h-full object-cover"
                                                onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
                                            />
                                            {selected && (
                                                <div className="absolute inset-0 bg-primary/30 flex items-center justify-center backdrop-blur-[2px]">
                                                    <div className="bg-primary text-white rounded-full p-1 shadow-lg">
                                                        <Check size={16} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                        <span className={`text-[11px] text-center font-medium truncate w-full px-1 ${selected ? 'text-white' : 'text-zinc-300'}`}>{track.title}</span>
                                    </div>
                                ) : (
                                    <div 
                                        key={track.id}
                                        onClick={() => toggleSelection('song', track)}
                                        className={`flex items-center gap-3 p-1.5 rounded-lg cursor-pointer transition-colors ${selected ? 'bg-primary text-white shadow-md shadow-primary/10' : 'hover:bg-zinc-800'}`}
                                    >
                                        <div className="relative w-8 h-8 rounded shrink-0 overflow-hidden bg-zinc-800">
                                            <img 
                                                src={track.thumbnailPath ? `file://${track.thumbnailPath}` : DEFAULT_ALBUM_ART} 
                                                alt="" 
                                                className="w-full h-full object-cover"
                                                onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
                                            />
                                            {selected && (
                                                <div className="absolute inset-0 bg-primary/20 flex items-center justify-center backdrop-blur-[2px]">
                                                    <Check size={14} className="text-white drop-shadow-md" />
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className={`text-sm font-medium truncate ${selected ? 'text-white font-semibold' : 'text-zinc-200'}`}>{track.title}</div>
                                        </div>
                                    </div>
                                );
                            })}
                            {filteredTracks.length === 0 && (
                                <div className="col-span-full py-10 text-center text-zinc-500 text-sm">No songs found.</div>
                            )}
                        </div>
                    ) : (
                        <div className={viewMode === 'grid' ? 'grid grid-cols-4 sm:grid-cols-5 gap-4' : 'flex flex-col gap-2'}>
                            {filteredPlaylists.map(playlist => {
                                const selected = isSelected('playlist', playlist.id);
                                return viewMode === 'grid' ? (
                                    <div 
                                        key={playlist.id}
                                        onClick={() => toggleSelection('playlist', playlist)}
                                        className={`group relative flex flex-col items-center gap-1.5 p-1.5 rounded-xl cursor-pointer transition-all ${selected ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'hover:bg-zinc-800'}`}
                                    >
                                        <div className="relative w-full aspect-square rounded-lg bg-zinc-800 flex items-center justify-center">
                                            <ListPlus size={28} className={selected ? 'text-white' : 'text-zinc-600'} />
                                            {selected && (
                                                <div className="absolute inset-0 bg-primary/30 flex items-center justify-center backdrop-blur-[2px] rounded-lg">
                                                    <div className="bg-primary text-white rounded-full p-1 shadow-lg">
                                                        <Check size={16} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                        <div className="w-full text-center px-1">
                                            <div className={`text-[11px] font-medium truncate ${selected ? 'text-white font-semibold' : 'text-zinc-300'}`}>{playlist.name}</div>
                                            <div className={`text-[9px] ${selected ? 'text-white/90' : 'text-zinc-500'}`}>{playlist.tracks.length} songs</div>
                                        </div>
                                    </div>
                                ) : (
                                    <div 
                                        key={playlist.id}
                                        onClick={() => toggleSelection('playlist', playlist)}
                                        className={`flex items-center gap-3 p-1.5 rounded-lg cursor-pointer transition-colors ${selected ? 'bg-primary text-white shadow-md shadow-primary/10' : 'hover:bg-zinc-800'}`}
                                    >
                                        <div className="relative w-8 h-8 rounded shrink-0 bg-zinc-800 flex items-center justify-center">
                                            <ListPlus size={18} className={selected ? 'text-white/90' : 'text-zinc-500'} />
                                            {selected && (
                                                <div className="absolute inset-0 bg-primary/20 flex items-center justify-center backdrop-blur-[2px] rounded">
                                                    <Check size={14} className="text-white drop-shadow-md" />
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className={`text-sm font-medium truncate ${selected ? 'text-white font-semibold' : 'text-zinc-200'}`}>{playlist.name}</div>
                                            <div className={`text-xs ${selected ? 'text-white/90' : 'text-zinc-500'}`}>{playlist.tracks.length} songs</div>
                                        </div>
                                    </div>
                                );
                            })}
                            {filteredPlaylists.length === 0 && (
                                <div className="col-span-full py-10 text-center text-zinc-500 text-sm">No playlists found.</div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="p-4 border-t border-zinc-800 bg-zinc-900 flex items-center justify-between">
                    <div className="text-sm text-zinc-400">
                        {selectedItems.length} item{selectedItems.length !== 1 ? 's' : ''} selected
                    </div>
                    <div className="flex gap-2">
                        <button 
                            onClick={onClose}
                            className="px-4 py-2 text-sm font-medium text-zinc-400 hover:text-white transition-colors"
                        >
                            Cancel
                        </button>
                        <button 
                            onClick={handleConfirm}
                            disabled={selectedItems.length === 0}
                            className="px-4 py-2 text-sm font-medium bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            Select
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default MusicSelectionModal;
