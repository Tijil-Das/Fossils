import { memo, useRef, useCallback, useState, useEffect } from 'react';
import {
    Play, Pause, SkipBack, SkipForward, Volume2, VolumeX,
    ChevronUp, ChevronDown, Music, X, Shuffle, Repeat,
    Rewind, FastForward, Timer, Gauge, Activity
} from 'lucide-react';
import { useMusic } from '../contexts/MusicContext';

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

const MiniPlayer = memo(({ onExpand }) => {
    const {
        currentTrack,
        isPlaying,
        currentTime,
        duration,
        volume,
        isMuted,
        isLoading,
        togglePlayPause,
        playNext,
        playPrevious,
        seekTo,
        seekBy,
        setVolume,
        toggleMute,
        showMiniPlayer,
        stop,
        repeatMode,
        cycleRepeatMode,
        shuffle,
        toggleShuffle,
        speed,
        setSpeed,
        sleepTimer,
        setSleepTimer,
        isMiniPlayerCollapsed,
        setIsMiniPlayerCollapsed,
        normalizationEnabled,
        setNormalizationEnabled
    } = useMusic();

    const isCollapsed = isMiniPlayerCollapsed;
    const setIsCollapsed = setIsMiniPlayerCollapsed;
    const [isDragging, setIsDragging] = useState(false);
    const [isDraggingVolume, setIsDraggingVolume] = useState(false);
    const [dragVolume, setDragVolume] = useState(volume);

    // Derived value for display
    const displayVolume = isDraggingVolume ? dragVolume : volume;

    const progressBarRef = useRef(null);
    const volumeRef = useRef(null);
    const dragStartXRef = useRef(0);
    const lastVolumeUpdate = useRef(0);

    // Global Spacebar listener for Play/Pause
    useEffect(() => {
        const handleKeyDown = (e) => {
            // Only trigger if player is active and not typing in an input
            if (!showMiniPlayer || !currentTrack) return;
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;

            if (e.code === 'Space' && !e.repeat) {
                e.preventDefault();
                e.stopPropagation();
                togglePlayPause();
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [showMiniPlayer, currentTrack, togglePlayPause]);

    // Seek functionality with Drag support
    const handleSeekStart = useCallback((e) => {
        if (!progressBarRef.current || !duration) return;
        setIsDragging(true);
        dragStartXRef.current = e.clientX;

        const handleSeekMove = (moveEvent) => {
            if (!progressBarRef.current) return;
            const rect = progressBarRef.current.getBoundingClientRect();
            // Calculate percentage based on mouse position relative to bar width
            const percent = Math.max(0, Math.min(1, (moveEvent.clientX - rect.left) / rect.width));
            seekTo(percent * duration);
        };

        const handleSeekEnd = () => {
            setIsDragging(false);
            document.removeEventListener('mousemove', handleSeekMove);
            document.removeEventListener('mouseup', handleSeekEnd);
        };

        // Initial seek on click
        handleSeekMove(e);

        document.addEventListener('mousemove', handleSeekMove);
        document.addEventListener('mouseup', handleSeekEnd);
    }, [duration, seekTo]);

    // Volume drag handling
    const handleVolumeMouseDown = useCallback((e) => {
        setIsDraggingVolume(true);
        if (volumeRef.current) {
            const rect = volumeRef.current.getBoundingClientRect();
            const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            setDragVolume(percent);
        }

        const handleMouseMove = (e) => {
            if (!volumeRef.current) return;
            const rect = volumeRef.current.getBoundingClientRect();
            const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));

            // Immediate visual update
            setDragVolume(percent);

            // Throttled state update (limit to ~30fps)
            const now = Date.now();
            if (now - lastVolumeUpdate.current > 32) {
                setVolume(percent);
                lastVolumeUpdate.current = now;
            }
        };

        const handleMouseUp = (e) => {
            setIsDraggingVolume(false);
            // Ensure final value is set
            if (volumeRef.current) {
                const rect = volumeRef.current.getBoundingClientRect();
                const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                setVolume(percent);
            }
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    }, [setVolume]);

    if (!showMiniPlayer || !currentTrack) return null;

    // Collapsed State (Tiny Tab)
    if (isCollapsed) {
        return (
            <div className="fixed bottom-4 right-4 z-50">
                <div
                    onClick={() => setIsCollapsed(false)}
                    className="flex items-center gap-2 backdrop-blur-xl border border-zinc-700 pr-3 pl-1.5 py-1 rounded-full shadow-xl hover:bg-zinc-800 transition-all group cursor-pointer"
                    style={{ backgroundColor: 'var(--music-bar-bg)' }}
                >
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            togglePlayPause();
                        }}
                        className="w-8 h-8 hover:bg-zinc-700 rounded-full transition-colors text-primary flex items-center justify-center shrink-0"
                    >
                        {isPlaying ? (
                            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-primary">
                                <rect x="3" y="2" width="2" height="10" />
                                <rect x="9" y="2" width="2" height="10" />
                            </svg>
                        ) : (
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" className="shrink-0 ml-0.5 text-primary">
                                <path d="M4 2.5l10 5.5-10 5.5z" />
                            </svg>
                        )}
                    </button>
                    <span className="text-xs font-medium max-w-[80px] truncate">{currentTrack.title}</span>
                    <ChevronUp size={14} className="text-zinc-400 group-hover:text-white" />
                </div>
            </div>
        );
    }

    const progress = duration ? (currentTime / duration) * 100 : 0;

    return (
        <div className="fixed bottom-0 left-0 right-0 z-50">
            {/* Gradient Progress bar (Draggable) */}
            <div
                ref={progressBarRef}
                onMouseDown={handleSeekStart}
                className="h-1 w-full cursor-pointer group relative touch-none"
                style={{ backgroundColor: 'var(--music-bar-bg)' }}
                role="slider"
                aria-label="Track progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
            >
                {/* Hit area for easier clicking */}
                <div className="absolute -top-2 -bottom-2 w-full z-10" />

                <div
                    className="h-full bg-[linear-gradient(to_right,#ff0000,#ff7f00,#ffff00,#00ff00,#0000ff,#4b0082,#8b00ff)]"
                    style={{ width: `${progress}%`, backgroundSize: '100vw' }}
                />
                {/* Handle - positioned outside progress div */}
                <div
                    className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full shadow-lg transform transition-transform z-20 ${isDragging ? 'scale-125' : 'scale-100'}`}
                    style={{ left: `calc(${progress}% - 6px)` }}
                />
            </div>

            <div className="flex items-center justify-between px-3 py-1.5 h-[60px] gap-4 backdrop-blur-xl" style={{ backgroundColor: 'var(--music-bar-bg)' }}>
                {/* Left: Track Info & Time */}
                <div className="flex items-center gap-3 min-w-[200px] max-w-[300px]">
                    <div className="relative group cursor-pointer" onClick={onExpand}>
                        <img
                            src={getAlbumArtSrc(currentTrack)}
                            alt={currentTrack.title}
                            className="w-10 h-10 rounded-md object-cover flex-shrink-0 shadow-sm"
                            onError={(e) => { e.target.src = DEFAULT_ALBUM_ART; }}
                        />
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 rounded-md transition-opacity">
                            <ChevronUp size={16} className="text-white" />
                        </div>
                    </div>

                    <div className="min-w-0 flex-1 flex flex-col justify-center">
                        <h4 className="font-medium truncate text-sm leading-tight cursor-pointer hover:text-primary transition-colors max-w-[180px]" onClick={onExpand} title={currentTrack.title}>
                            {currentTrack.title}
                        </h4>

                    </div>

                    <div className={`text-xs font-medium tabular-nums text-zinc-500 whitespace-nowrap ml-2 hidden lg:block`}>
                        {formatDuration(currentTime)} / {formatDuration(duration)}
                    </div>
                </div>

                {/* Center: Transport Controls */}
                <div className="flex items-center gap-2 flex-1 justify-center">
                    <button
                        onClick={toggleShuffle}
                        className={`p-1.5 rounded-full transition-colors ${shuffle ? 'text-primary bg-primary/10' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                        title="Shuffle"
                    >
                        <Shuffle size={16} />
                    </button>

                    <button
                        onClick={playPrevious}
                        className="p-1.5 hover:bg-zinc-800 rounded-full transition-colors text-zinc-300 hover:text-white"
                        aria-label="Previous track"
                    >
                        <SkipBack size={18} />
                    </button>

                    <button
                        onClick={() => seekBy(-10)}
                        className="p-1.5 hover:bg-zinc-800 rounded-full transition-colors text-zinc-400 hover:text-white"
                        title="Rewind 10s"
                    >
                        <Rewind size={18} />
                    </button>

                    <button
                        onClick={togglePlayPause}
                        disabled={isLoading}
                        className="p-2.5 bg-primary hover:bg-blue-600 rounded-full transition-colors disabled:opacity-50 text-white shadow-lg mx-2"
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                    >
                        {isLoading ? (
                            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : isPlaying ? (
                            <Pause size={20} />
                        ) : (
                            <Play size={20} className="ml-0.5" />
                        )}
                    </button>

                    <button
                        onClick={() => seekBy(10)}
                        className="p-1.5 hover:bg-zinc-800 rounded-full transition-colors text-zinc-400 hover:text-white"
                        title="Forward 10s"
                    >
                        <FastForward size={18} />
                    </button>

                    <button
                        onClick={playNext}
                        className="p-1.5 hover:bg-zinc-800 rounded-full transition-colors text-zinc-300 hover:text-white"
                        aria-label="Next track"
                    >
                        <SkipForward size={18} />
                    </button>

                    <button
                        onClick={cycleRepeatMode}
                        className={`p-1.5 rounded-full transition-colors relative ${repeatMode !== 'off' ? 'text-primary bg-primary/10' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                        title={`Repeat: ${repeatMode}`}
                    >
                        <Repeat size={16} />
                        {repeatMode === 'one' && (
                            <span className="absolute -top-1 -right-1 text-[8px] font-bold bg-zinc-900 px-0.5 rounded text-primary">1</span>
                        )}
                    </button>
                </div>

                {/* Right: Volume & Extras */}
                <div className="flex items-center gap-3 justify-end min-w-[200px]">
                    {/* Volume (Hidden on very small screens) */}
                    <div className="hidden md:flex items-center gap-2 group/vol">
                        <button
                            onClick={toggleMute}
                            className="p-1.5 hover:bg-zinc-800 rounded-full transition-colors text-zinc-400 hover:text-white"
                        >
                            {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                        </button>
                        <div
                            ref={volumeRef}
                            onMouseDown={handleVolumeMouseDown}
                            className="w-20 h-1.5 bg-zinc-700/50 rounded-full cursor-pointer relative group-hover/vol:bg-zinc-700 transition-colors"
                        >
                            <div
                                className="h-full bg-gradient-to-r from-blue-500 to-primary rounded-full relative"
                                style={{ width: `${(isMuted ? 0 : displayVolume) * 100}%` }}
                            >
                                <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 w-3 h-3 bg-white rounded-full shadow-lg opacity-0 group-hover/vol:opacity-100 transition-opacity" />
                            </div>
                        </div>
                    </div>

                    <div className="w-px h-6 bg-zinc-800 hidden md:block" />

                    {/* Speed */}
                    <button
                        onClick={() => {
                            const speeds = [0.5, 1, 1.25, 1.5, 2];
                            const nextIndex = (speeds.indexOf(speed) + 1) % speeds.length;
                            setSpeed(speeds[nextIndex]);
                        }}
                        className="p-1.5 hover:bg-zinc-800 rounded-lg transition-colors text-zinc-400 hover:text-white text-xs font-medium w-8 text-center"
                        title="Playback Speed"
                    >
                        {speed}x
                    </button>

                    {/* Normalization Toggle */}
                    <button
                        onClick={() => setNormalizationEnabled(!normalizationEnabled)}
                        className={`p-1.5 rounded-lg transition-colors ${normalizationEnabled ? 'text-primary bg-primary/10' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                        title={normalizationEnabled ? 'Equalizer On (Loudness Normalization)' : 'Equalizer Off'}
                    >
                        <Activity size={16} />
                    </button>

                    {/* Sleep Timer */}
                    <button
                        onClick={() => {
                            // Cycle timer: off -> 15 -> 30 -> 60 -> off
                            if (!sleepTimer) setSleepTimer(15);
                            else if ((sleepTimer - Date.now()) < 16 * 60 * 1000) setSleepTimer(30); // If was 15ish (buffer for elapsed)
                            else if ((sleepTimer - Date.now()) < 31 * 60 * 1000) setSleepTimer(60);
                            else setSleepTimer(null);
                        }}
                        className={`p-1.5 rounded-lg transition-colors ${sleepTimer ? 'text-primary bg-primary/10' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                        title="Sleep Timer (Click to cycle: 15m -> 30m -> 60m -> Off)"
                    >
                        <Timer size={16} />
                    </button>

                    <div className="w-px h-6 bg-zinc-800 mx-1 hidden sm:block" />

                    {/* Close Button */}
                    <button
                        onClick={stop}
                        className="p-1.5 hover:bg-zinc-800 rounded-lg transition-colors text-zinc-400 hover:text-red-400"
                        title="Stop and Close"
                    >
                        <X size={18} />
                    </button>

                    {/* Collapse Button */}
                    <button
                        onClick={() => setIsCollapsed(true)}
                        className="p-1.5 hover:bg-zinc-800 rounded-lg transition-colors text-zinc-400 hover:text-zinc-200"
                        title="Hide Player"
                    >
                        <ChevronDown size={18} />
                    </button>
                </div>
            </div>
        </div>
    );
});

MiniPlayer.displayName = 'MiniPlayer';

export default MiniPlayer;
