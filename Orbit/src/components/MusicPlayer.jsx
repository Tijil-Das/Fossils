import { useState, useEffect, useRef, memo, useCallback } from 'react';
import {
    Play, Pause, SkipBack, SkipForward, Volume2, VolumeX,
    Repeat, Repeat1, Shuffle, ChevronDown, Clock, ListMusic,
    Trash2, Save, GripVertical, Rewind, FastForward, Timer, Activity
} from 'lucide-react';
import { useMusic } from '../contexts/MusicContext';
import { getMusicLibrary, createPlaylist, addToPlaylist } from '../utils/store';

// Format duration in mm:ss
const formatDuration = (seconds) => {
    if (!seconds || isNaN(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

// Default album art (from public folder - bundled with app)
const DEFAULT_ALBUM_ART = '/Default Music Icon.png';

// Helper to get displayable album art URL
const getAlbumArtSrc = (track) => {
    if (!track) return DEFAULT_ALBUM_ART;
    if (track.thumbnailPath) {
        // Convert file path to file:// URL for Electron
        return `file://${track.thumbnailPath.replace(/\\/g, '/')}`;
    }
    // Fallback to base64 (legacy) or default
    return track.albumArt || DEFAULT_ALBUM_ART;
};

// Speed options
const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

// Sleep timer options in minutes
const SLEEP_OPTIONS = [
    { value: null, label: 'Off' },
    { value: 15, label: '15 min' },
    { value: 30, label: '30 min' },
    { value: 45, label: '45 min' },
    { value: 60, label: '1 hour' },
    { value: 120, label: '2 hours' }
];

const MusicPlayer = memo(({ onClose }) => {
    const {
        currentTrack,
        isPlaying,
        currentTime,
        duration,
        volume,
        isMuted,
        speed,
        repeatMode,
        shuffle,
        queue,
        queueIndex,
        isLoading,
        error,
        sleepTimer,
        togglePlayPause,
        playNext,
        playPrevious,
        seekTo,
        seekBy,
        setVolume,
        toggleMute,
        setSpeed,
        cycleRepeatMode,
        toggleShuffle,
        removeFromQueue,
        clearQueue,
        jumpToQueueIndex,
        setSleepTimer,
        normalizationEnabled,
        setNormalizationEnabled
    } = useMusic();

    const [showQueue, setShowQueue] = useState(true);
    const [showSpeedMenu, setShowSpeedMenu] = useState(false);
    const [showSleepMenu, setShowSleepMenu] = useState(false);

    const seekBarRef = useRef(null);
    const volumeBarRef = useRef(null);

    // Get library for queue display
    const library = getMusicLibrary();
    const queueTracks = queue.map(id => library.find(t => t.id === id)).filter(Boolean);

    // Calculate remaining sleep time
    const [sleepRemaining, setSleepRemaining] = useState(null);
    useEffect(() => {
        if (!sleepTimer) {
            setSleepRemaining(prev => prev === null ? prev : null);
            return;
        }

        const updateRemaining = () => {
            const remaining = Math.max(0, sleepTimer - Date.now());
            setSleepRemaining(Math.ceil(remaining / 60000)); // minutes
        };

        updateRemaining();
        const interval = setInterval(updateRemaining, 60000);
        return () => clearInterval(interval);
    }, [sleepTimer]);

    // Seek bar handling
    const handleSeekMouseDown = useCallback((e) => {
        const handleMouseMove = (e) => {
            if (!seekBarRef.current) return;
            const rect = seekBarRef.current.getBoundingClientRect();
            const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            seekTo(percent * duration);
        };

        const handleMouseUp = () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
        handleMouseMove(e);
    }, [duration, seekTo]);

    // Volume bar handling
    const handleVolumeMouseDown = useCallback((e) => {
        const handleMouseMove = (e) => {
            if (!volumeBarRef.current) return;
            const rect = volumeBarRef.current.getBoundingClientRect();
            const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            setVolume(percent);
        };

        const handleMouseUp = () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
        handleMouseMove(e);
    }, [setVolume]);

    // Save queue as playlist
    const handleSaveAsPlaylist = () => {
        const playlist = createPlaylist(`Playlist ${new Date().toLocaleDateString()}`);
        addToPlaylist(playlist.id, queue);
    };

    if (!currentTrack) {
        return (
            <div className="h-full flex items-center justify-center bg-zinc-900/95 backdrop-blur-xl">
                <div className="text-center text-zinc-500">
                    <ListMusic size={48} className="mx-auto mb-4 opacity-50" />
                    <p>No track playing</p>
                    <p className="text-sm mt-2">Select a track from the library</p>
                </div>
            </div>
        );
    }

    return (
        <div className="h-full flex flex-col backdrop-blur-xl" style={{ backgroundColor: 'var(--music-bar-bg)' }}>
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-zinc-800">
                <button
                    onClick={onClose}
                    className="p-2 hover:bg-zinc-800 rounded-lg transition-colors"
                    aria-label="Close player"
                >
                    <ChevronDown size={24} />
                </button>
                <h2 className="font-semibold">Now Playing</h2>
                <button
                    onClick={() => setShowQueue(!showQueue)}
                    className={`p-2 rounded-lg transition-colors ${showQueue ? 'bg-primary text-white' : 'hover:bg-zinc-800'}`}
                    aria-label="Toggle queue"
                >
                    <ListMusic size={24} />
                </button>
            </div>

            <div className="flex-1 flex overflow-hidden">
                {/* Main Player */}
                <div className="flex-1 flex flex-col items-center justify-center p-8">
                    {/* Album Art */}
                    <div className="w-64 h-64 md:w-80 md:h-80 rounded-2xl overflow-hidden shadow-2xl mb-8 bg-zinc-800">
                        <img
                            src={getAlbumArtSrc(currentTrack)}
                            alt={currentTrack.title}
                            className="w-full h-full object-cover"
                            onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
                        />
                    </div>

                    {/* Track Info */}
                    <div className="text-center mb-6 max-w-md">
                        <h1 className="text-2xl font-bold truncate">{currentTrack.title}</h1>
                        <p className="text-zinc-400 truncate">{currentTrack.artist}</p>
                        {error && <p className="text-red-400 text-sm mt-2">{error}</p>}
                    </div>

                    {/* Seek Bar */}
                    <div className="w-full max-w-lg mb-4">
                        <div
                            ref={seekBarRef}
                            className="h-2 bg-zinc-700 rounded-full cursor-pointer relative group"
                            onMouseDown={handleSeekMouseDown}
                            role="slider"
                            aria-label="Seek"
                            aria-valuemin={0}
                            aria-valuemax={duration}
                            aria-valuenow={currentTime}
                        >
                            <div
                                className="h-full bg-primary rounded-full"
                                style={{ width: `${(currentTime / duration) * 100 || 0}%` }}
                            />
                            {/* Centered thumb */}
                            <div
                                className="absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-white rounded-full shadow opacity-0 group-hover:opacity-100 transition-opacity"
                                style={{ left: `calc(${(duration ? (currentTime / duration) * 100 : 0)}% - 8px)` }}
                            />
                        </div>
                        <div className="flex justify-between text-sm text-zinc-400 mt-1">
                            <span>{formatDuration(currentTime)}</span>
                            <span>{formatDuration(duration)}</span>
                        </div>
                    </div>

                    {/* Main Controls */}
                    <div className="flex items-center gap-4 mb-6">
                        <button
                            onClick={toggleShuffle}
                            className={`p-2 rounded-full transition-colors ${shuffle ? 'text-primary' : 'text-zinc-400 hover:text-white'}`}
                            aria-label="Shuffle"
                            title={shuffle ? 'Shuffle on' : 'Shuffle off'}
                        >
                            <Shuffle size={20} />
                        </button>

                        <button
                            onClick={playPrevious}
                            className="p-3 hover:bg-zinc-800 rounded-full transition-colors"
                            aria-label="Previous track"
                        >
                            <SkipBack size={24} />
                        </button>

                        <button
                            onClick={() => seekBy(-10)}
                            className="p-2 hover:bg-zinc-800 rounded-full transition-colors"
                            aria-label="Rewind 10 seconds"
                        >
                            <Rewind size={20} />
                        </button>

                        <button
                            onClick={togglePlayPause}
                            disabled={isLoading}
                            className="p-4 bg-primary hover:bg-blue-600 rounded-full transition-colors disabled:opacity-50"
                            aria-label={isPlaying ? 'Pause' : 'Play'}
                        >
                            {isLoading ? (
                                <div className="w-8 h-8 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            ) : isPlaying ? (
                                <Pause size={32} />
                            ) : (
                                <Play size={32} className="ml-1" />
                            )}
                        </button>

                        <button
                            onClick={() => seekBy(10)}
                            className="p-2 hover:bg-zinc-800 rounded-full transition-colors"
                            aria-label="Forward 10 seconds"
                        >
                            <FastForward size={20} />
                        </button>

                        <button
                            onClick={playNext}
                            className="p-3 hover:bg-zinc-800 rounded-full transition-colors"
                            aria-label="Next track"
                        >
                            <SkipForward size={24} />
                        </button>

                        <button
                            onClick={cycleRepeatMode}
                            className={`p-2 rounded-full transition-colors ${repeatMode !== 'off' ? 'text-primary' : 'text-zinc-400 hover:text-white'}`}
                            aria-label={`Repeat ${repeatMode}`}
                            title={`Repeat ${repeatMode}`}
                        >
                            {repeatMode === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
                        </button>
                    </div>

                    {/* Secondary Controls */}
                    <div className="flex items-center gap-6">
                        {/* Normalization Toggle */}
                        <button
                            onClick={() => setNormalizationEnabled(!normalizationEnabled)}
                            className={`p-2 rounded-full transition-colors flex items-center justify-center ${normalizationEnabled ? 'text-primary' : 'text-zinc-400 hover:text-white'}`}
                            title={normalizationEnabled ? 'Equalizer On (Loudness Normalization)' : 'Equalizer Off'}
                            aria-label="Toggle Volume Equalization"
                        >
                            <Activity size={20} />
                        </button>

                        {/* Volume */}
                        <div className="flex items-center gap-2">
                            <button
                                onClick={toggleMute}
                                className="p-2 hover:bg-zinc-800 rounded-full transition-colors"
                                aria-label={isMuted ? 'Unmute' : 'Mute'}
                            >
                                {isMuted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
                            </button>
                            <div
                                ref={volumeBarRef}
                                className="w-24 h-2 bg-zinc-700 rounded-full cursor-pointer relative group"
                                onMouseDown={handleVolumeMouseDown}
                                role="slider"
                                aria-label="Volume"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(volume * 100)}
                            >
                                <div
                                    className="h-full bg-primary rounded-full"
                                    style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                                />
                                {/* Centered thumb */}
                                <div
                                    className="absolute top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full shadow opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                                    style={{ left: `calc(${(isMuted ? 0 : volume) * 100}% - 6px)` }}
                                />
                            </div>
                        </div>

                        {/* Speed */}
                        <div className="relative">
                            <button
                                onClick={() => setShowSpeedMenu(!showSpeedMenu)}
                                className="px-3 py-1 text-sm border border-zinc-700 rounded-full hover:bg-zinc-800"
                            >
                                {speed}x
                            </button>
                            {showSpeedMenu && (
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl py-1 z-50">
                                    {SPEED_OPTIONS.map(s => (
                                        <button
                                            key={s}
                                            onClick={() => {
                                                setSpeed(s);
                                                setShowSpeedMenu(false);
                                            }}
                                            className={`w-full px-4 py-1 text-sm hover:bg-zinc-700 ${speed === s ? 'text-primary' : ''}`}
                                        >
                                            {s}x
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Sleep Timer */}
                        <div className="relative">
                            <button
                                onClick={() => setShowSleepMenu(!showSleepMenu)}
                                className={`p-2 rounded-full transition-colors flex items-center gap-1 ${sleepTimer ? 'text-primary' : 'text-zinc-400 hover:text-white'}`}
                                title="Sleep timer"
                            >
                                <Timer size={20} />
                                {sleepRemaining && <span className="text-xs">{sleepRemaining}m</span>}
                            </button>
                            {showSleepMenu && (
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl py-1 z-50">
                                    {SLEEP_OPTIONS.map(opt => (
                                        <button
                                            key={opt.label}
                                            onClick={() => {
                                                setSleepTimer(opt.value);
                                                setShowSleepMenu(false);
                                            }}
                                            className={`w-full px-4 py-1 text-sm hover:bg-zinc-700 ${(sleepTimer === null && opt.value === null) ? 'text-primary' : ''
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Queue Panel */}
                {showQueue && (
                    <div className="w-80 border-l border-zinc-800 flex flex-col">
                        <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
                            <h3 className="font-semibold">Queue</h3>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={handleSaveAsPlaylist}
                                    className="p-2 hover:bg-zinc-800 rounded"
                                    title="Save as playlist"
                                >
                                    <Save size={16} />
                                </button>
                                <button
                                    onClick={clearQueue}
                                    className="p-2 hover:bg-zinc-800 rounded text-zinc-400 hover:text-red-400"
                                    title="Clear queue"
                                >
                                    <Trash2 size={16} />
                                </button>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto">
                            {queueTracks.length === 0 ? (
                                <div className="p-4 text-center text-zinc-500">
                                    <p>Queue is empty</p>
                                </div>
                            ) : (
                                queueTracks.map((track, index) => (
                                    <div
                                        key={`${track.id}-${index}`}
                                        onClick={() => jumpToQueueIndex(index)}
                                        className={`flex items-center gap-3 p-3 cursor-pointer hover:bg-zinc-800/50 ${index === queueIndex ? 'bg-primary/20' : ''
                                            }`}
                                    >
                                        <GripVertical size={14} className="text-zinc-600 cursor-grab" />
                                        <img
                                            src={getAlbumArtSrc(track)}
                                            alt={track.title}
                                            className="w-10 h-10 rounded object-cover"
                                            onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
                                        />
                                        <div className="flex-1 min-w-0">
                                            <p className={`text-sm truncate ${index === queueIndex ? 'text-primary font-medium' : ''}`}>
                                                {track.title}
                                            </p>
                                            <p className="text-xs text-zinc-500 truncate">{track.artist}</p>
                                        </div>
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                removeFromQueue(index);
                                            }}
                                            className="p-1 opacity-0 group-hover:opacity-100 hover:text-red-400"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
});

MusicPlayer.displayName = 'MusicPlayer';

export default MusicPlayer;
