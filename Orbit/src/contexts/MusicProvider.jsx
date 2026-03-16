import { useState, useEffect, useRef, useCallback } from 'react';
import { MusicContext } from './MusicContext';
import {
    getMusicLibrary,
    getMusicPlayerState,
    setMusicPlayerState,
    addToRecentlyPlayed,
    saveTrackPosition,
    updateMusic
} from '../utils/store';

import { analyzeChannels } from '../utils/lufs';

export const MusicProvider = ({ children }) => {
    // Load saved state once on mount
    const [savedState] = useState(() => getMusicPlayerState());

    // Core player state
    const [currentTrack, setCurrentTrack] = useState(() => {
        if (savedState.currentTrackId) {
            const library = getMusicLibrary();
            const track = library.find(t => t.id === savedState.currentTrackId);
            return track || null;
        }
        return null;
    });
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolumeState] = useState(savedState.volume ?? 0.7);
    const [isMuted, setIsMuted] = useState(false);
    const [speed, setSpeedState] = useState(savedState.speed ?? 1);
    const [repeatMode, setRepeatModeState] = useState(savedState.repeatMode || 'off'); // 'off', 'one', 'all'
    const [shuffle, setShuffleState] = useState(savedState.shuffle ?? false);
    const [queue, setQueueState] = useState(savedState.queue || []);
    const [queueIndex, setQueueIndex] = useState(-1);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(null);

    // Loudness Normalization Settings
    const [normalizationEnabled, setNormalizationEnabled] = useState(savedState.normalizationEnabled ?? true);

    // Mini player visibility
    const [showMiniPlayer, setShowMiniPlayer] = useState(() => !!savedState.currentTrackId);
    const [showFullPlayer, setShowFullPlayer] = useState(false);
    const [isMiniPlayerCollapsed, setIsMiniPlayerCollapsed] = useState(savedState.isMiniPlayerCollapsed ?? false);

    // Sleep timer
    const [sleepTimer, setSleepTimerState] = useState(null);
    const sleepTimeoutRef = useRef(null);

    // Audio element ref
    const audioRef = useRef(null);

    // Web Audio API refs for LUFS Loudness Normalization
    const audioContextRef = useRef(null);
    const sourceNodeRef = useRef(null);
    const gainNodeRef = useRef(null);

    // Blob URL ref to revoke
    const currentBlobUrl = useRef(null);

    // Debounce ref for position saves
    const positionSaveTimeoutRef = useRef(null);

    // Function refs to avoid "accessed before declaration" issues in useEffects
    const playNextRef = useRef(null);
    const playPreviousRef = useRef(null);
    const togglePlayPauseRef = useRef(null);
    const seekByRef = useRef(null);
    const seekToRef = useRef(null);
    const toggleMuteRef = useRef(null);
    const cycleRepeatModeRef = useRef(null);

    // Helper to load track source without necessarily playing
    const loadTrackSource = useCallback((track, autoPlay = false) => {
        if (!audioRef.current || !window.require) return;

        console.log('Loading track source:', track.title);
        setIsLoading(true);
        setError(null);

        // **Force mute the gain node instantly before the new track starts loading**
        // This prevents the new track from blasting at the previous track's LUFS
        // before the React useEffect has a chance to calculate and apply the new gain.
        if (gainNodeRef.current && audioContextRef.current) {
            gainNodeRef.current.gain.cancelScheduledValues(audioContextRef.current.currentTime);
            gainNodeRef.current.gain.setValueAtTime(0, audioContextRef.current.currentTime);
        }

        try {
            const fs = window.require('fs');
            const pathModule = window.require('path');
            const audio = audioRef.current;

            // Read file using Node.js fs
            fs.readFile(track.path, (err, buffer) => {
                if (err) {
                    console.error('Error reading file:', err);
                    setError(`File error: ${err.message}`);
                    setIsLoading(false);
                    return;
                }

                // Revoke previous blob URL
                if (currentBlobUrl.current) {
                    URL.revokeObjectURL(currentBlobUrl.current);
                }

                // Determine MIME type
                const ext = pathModule.extname(track.path).toLowerCase();
                const mimeTypes = {
                    '.mp3': 'audio/mpeg',
                    '.wav': 'audio/wav',
                    '.ogg': 'audio/ogg',
                    '.m4a': 'audio/mp4',
                    '.flac': 'audio/flac',
                    '.aac': 'audio/aac'
                };
                const mimeType = mimeTypes[ext] || 'audio/mpeg';

                // Create Blob URL
                const blob = new Blob([buffer], { type: mimeType });
                const blobUrl = URL.createObjectURL(blob);
                currentBlobUrl.current = blobUrl;

                // Runtime fallback: analyze LUFS for legacy tracks that were imported
                // before pre-computation was added. Fires at most once per track.
                console.log(`[Diagnostic] loadTrackSource for ${track.title}. track.integrated_lufs is:`, track.integrated_lufs, 'type:', typeof track.integrated_lufs);
                if (typeof track.integrated_lufs !== 'number') {
                    console.log(`[LUFS] Runtime fallback for legacy track: ${track.title}`);
                    try {
                        const offlineCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 44100 * 40, 44100);
                        offlineCtx.decodeAudioData(buffer.buffer.slice(0), async (decodedData) => {
                            const channels = [];
                            for (let c = 0; c < decodedData.numberOfChannels; c++) {
                                channels.push(decodedData.getChannelData(c));
                            }
                            const lufs = await analyzeChannels(channels, decodedData.sampleRate);
                            if (lufs !== null) {
                                console.log(`[LUFS] Fallback calculated ${lufs} LUFS for ${track.title}. Saved for next playback.`);
                                updateMusic(track.id, { integrated_lufs: lufs });
                                // intentionally omitting setCurrentTrack update:
                                // we DO NOT want to abruptly change the volume mid-song for a track the user is already listening to.
                            } else {
                                console.error(`[LUFS] Fallback analysis failed for ${track.title}`);
                            }
                        }, (e) => {
                            console.error('[LUFS] Fallback decode failed:', e);
                        });
                    } catch (err) {
                        console.error('[LUFS] Fallback OfflineAudioContext error:', err);
                    }
                }

                // Setup event handlers
                audio.onloadedmetadata = () => {
                    console.log('Audio loaded, duration:', audio.duration);
                    setDuration(audio.duration);
                    setIsLoading(false);

                    if (autoPlay) {
                        audio.play().then(() => {
                            console.log('Playback started');
                            setIsPlaying(true);
                        }).catch(err => {
                            console.error('Play failed:', err);
                            setError('Playback failed');
                            setIsLoading(false);
                        });
                    }
                };

                audio.onerror = () => {
                    console.error('Audio error:', audio.error);
                    setError(`Audio error: ${audio.error?.message || 'Unknown'}`);
                    setIsLoading(false);
                };

                // Load the blob URL
                audio.src = blobUrl;
                audio.load();
            });
        } catch (err) {
            console.error('Error in loadTrackSource:', err);
            setError('Failed to load track');
            setIsLoading(false);
        }
    }, []);

    // Initialize audio element and Web Audio graph
    useEffect(() => {
        audioRef.current = new Audio();
        audioRef.current.preload = 'auto';

        // Initialize Web Audio graph
        try {
            audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
            const sourceInfo = audioContextRef.current.createMediaElementSource(audioRef.current);
            const gainNode = audioContextRef.current.createGain();

            sourceInfo.connect(gainNode);
            gainNode.connect(audioContextRef.current.destination);

            sourceNodeRef.current = sourceInfo;
            gainNodeRef.current = gainNode;
        } catch (e) {
            console.error("Failed to initialize Web Audio API for normalization:", e);
        }

        // Check if we have a current track to restore (from lazy init)
        if (currentTrack) {
            // We need to wait a tick to ensure everything is ready, or just call directly
            // Since audioRef.current is just assigned, it's ready.
            setTimeout(() => {
                loadTrackSource(currentTrack, false);
            }, 0);
        }

        return () => {
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current.src = '';
            }
            if (audioContextRef.current) {
                audioContextRef.current.close().catch(console.error);
            }
            if (currentBlobUrl.current) {
                URL.revokeObjectURL(currentBlobUrl.current);
            }
            if (sleepTimeoutRef.current) {
                clearTimeout(sleepTimeoutRef.current);
            }
            if (positionSaveTimeoutRef.current) {
                clearTimeout(positionSaveTimeoutRef.current);
            }
        };
    }, []); // Run once on mount

    // Save player state changes
    useEffect(() => {
        setMusicPlayerState({
            volume,
            speed,
            repeatMode,
            shuffle,
            isMiniPlayerCollapsed,
            queue,
            currentTrackId: currentTrack?.id || null,
            normalizationEnabled
        });
    }, [volume, speed, repeatMode, shuffle, isMiniPlayerCollapsed, queue, currentTrack, normalizationEnabled]);

    // Handle audio events
    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;

        const handleTimeUpdate = () => {
            setCurrentTime(audio.currentTime);

            // Debounced save of position
            if (currentTrack && positionSaveTimeoutRef.current === null) {
                positionSaveTimeoutRef.current = setTimeout(() => {
                    saveTrackPosition(currentTrack.id, audio.currentTime);
                    positionSaveTimeoutRef.current = null;
                }, 5000);
            }
        };

        const handleEnded = () => {
            // Only handle queue progression here
            // Single track looping is handled by audio.loop attribute
            if (repeatMode !== 'one' && playNextRef.current) {
                playNextRef.current();
            }
        };

        audio.addEventListener('timeupdate', handleTimeUpdate);
        audio.addEventListener('ended', handleEnded);

        return () => {
            audio.removeEventListener('timeupdate', handleTimeUpdate);
            audio.removeEventListener('ended', handleEnded);
        };
    }, [currentTrack, repeatMode]);

    // Apply volume changes
    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.volume = isMuted ? 0 : volume;
        }
    }, [volume, isMuted]);

    // Resume AudioContext when playback starts (browser autoplay policy)
    // This is separate from the gain effect so isPlaying doesn't cause gain re-application.
    useEffect(() => {
        if (!audioContextRef.current) return;
        if (isPlaying && audioContextRef.current.state === 'suspended') {
            audioContextRef.current.resume();
        }
    }, [isPlaying]);

    // Apply Loudness Normalization changes dynamically
    useEffect(() => {
        if (!gainNodeRef.current || !audioContextRef.current) return;

        const now = audioContextRef.current.currentTime;

        // Cancel any lingering curves from previous tracks to prevent sweeping audio leaps
        gainNodeRef.current.gain.cancelScheduledValues(now);

        // If a new track is actively loading, keep output completely silent 
        // so the old track's tail buffer doesn't blast when React batches the currentTrack state update.
        if (isLoading) {
            gainNodeRef.current.gain.setValueAtTime(0, now);
            return;
        }

        if (normalizationEnabled && currentTrack && typeof currentTrack.integrated_lufs === 'number') {
            console.log(`[Diagnostic] Applying LUFS Gain synchronously: target=-14, current=${currentTrack.integrated_lufs}`);
            // Target LUFS is -14. Formula: Required Gain (dB) = Target - Current
            const targetLUFS = -14;
            const dbGain = targetLUFS - currentTrack.integrated_lufs;

            // Limit boosting to +6dB to prevent clipping. 
            // Attenuation (negative gain) is unbounded.
            const safeGainDB = Math.min(dbGain, 6.0);

            // Convert dB to Linear Gain Multiplier
            const linearGain = Math.pow(10, safeGainDB / 20);

            // Apply instantly for track transitions to avoid audible sweeps
            gainNodeRef.current.gain.setValueAtTime(linearGain, now);
        } else {
            // Reset to 0dB offset (multiplier 1.0) instantly
            gainNodeRef.current.gain.setValueAtTime(1.0, now);
        }
    }, [normalizationEnabled, currentTrack?.id, currentTrack?.integrated_lufs, isLoading]);

    // Apply speed changes
    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.playbackRate = speed;
        }
    }, [speed]);

    // Apply repeat mode
    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.loop = (repeatMode === 'one');
        }
    }, [repeatMode]);

    // Listen for media keys from main process
    useEffect(() => {
        if (!window.require) return;

        const { ipcRenderer } = window.require('electron');

        const handlePlayPause = () => togglePlayPauseRef.current?.();
        const handleNext = () => playNextRef.current?.();
        const handlePrev = () => playPreviousRef.current?.();

        ipcRenderer.on('media-key-playpause', handlePlayPause);
        ipcRenderer.on('media-key-next', handleNext);
        ipcRenderer.on('media-key-prev', handlePrev);

        return () => {
            ipcRenderer.removeListener('media-key-playpause', handlePlayPause);
            ipcRenderer.removeListener('media-key-next', handleNext);
            ipcRenderer.removeListener('media-key-prev', handlePrev);
        };
    }, []);

    // Keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

            switch (e.code) {
                case 'Space':
                    if (currentTrack) {
                        e.preventDefault();
                        togglePlayPauseRef.current?.();
                    }
                    break;
                case 'ArrowLeft':
                    if (currentTrack && e.ctrlKey) {
                        seekByRef.current?.(-10);
                    }
                    else if (currentTrack && e.shiftKey) {
                        seekByRef.current?.(-5);
                    }
                    break;
                case 'ArrowRight':
                    if (currentTrack && e.ctrlKey) {
                        seekByRef.current?.(10);
                    }
                    else if (currentTrack && e.shiftKey) {
                        seekByRef.current?.(5);
                    }
                    break;
                case 'KeyM':
                    if (e.ctrlKey) {
                        toggleMuteRef.current?.();
                    }
                    break;
                case 'KeyL':
                    if (e.ctrlKey) {
                        cycleRepeatModeRef.current?.();
                    }
                    break;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [currentTrack]);

    // Play a specific track using Blob URL for Electron compatibility
    const playTrack = useCallback(async (track, trackQueue = null, startIndex = 0) => {
        if (!audioRef.current) return;

        console.log('Playing track:', track.title, 'Path:', track.path);

        setCurrentTrack(track);
        setShowMiniPlayer(true);
        setCurrentTime(0);
        setDuration(0);

        // Set up queue if provided
        if (trackQueue && trackQueue.length > 0) {
            const queueIds = trackQueue.map(t => t.id);
            setQueueState(queueIds);
            setQueueIndex(startIndex);
            setMusicPlayerState({ queue: queueIds, currentTrackId: track.id });
        } else {
            setQueueIndex(queue.findIndex(id => id === track.id));
            setMusicPlayerState({ currentTrackId: track.id });
        }

        // Add to recently played
        addToRecentlyPlayed(track.id);

        // Load and play
        loadTrackSource(track, true);
    }, [queue, loadTrackSource]);

    const togglePlayPause = useCallback(() => {
        if (!audioRef.current || !currentTrack) return;

        if (isPlaying) {
            audioRef.current.pause();
            setIsPlaying(false);
        } else {
            audioRef.current.play().catch(console.error);
            setIsPlaying(true);
        }
    }, [isPlaying, currentTrack]);

    const playNext = useCallback(() => {
        if (queue.length === 0) return;

        let nextIndex;
        if (shuffle) {
            nextIndex = Math.floor(Math.random() * queue.length);
        } else {
            nextIndex = queueIndex + 1;
        }

        if (nextIndex >= queue.length) {
            if (repeatMode === 'all') {
                nextIndex = 0;
            } else {
                setIsPlaying(false);
                return;
            }
        }

        const library = getMusicLibrary();
        const nextTrackId = queue[nextIndex];
        const nextTrack = library.find(t => t.id === nextTrackId);

        if (nextTrack) {
            setQueueIndex(nextIndex);
            playTrack(nextTrack);
        }
    }, [queue, queueIndex, shuffle, repeatMode, playTrack]);

    const playPrevious = useCallback(() => {
        if (queue.length === 0) return;

        if (currentTime > 3) {
            seekToRef.current?.(0);
            return;
        }

        let prevIndex = queueIndex - 1;
        if (prevIndex < 0) {
            if (repeatMode === 'all') {
                prevIndex = queue.length - 1;
            } else {
                prevIndex = 0;
            }
        }

        const library = getMusicLibrary();
        const prevTrackId = queue[prevIndex];
        const prevTrack = library.find(t => t.id === prevTrackId);

        if (prevTrack) {
            setQueueIndex(prevIndex);
            playTrack(prevTrack);
        }
    }, [queue, queueIndex, currentTime, repeatMode, playTrack]);

    const seekTo = useCallback((time) => {
        if (audioRef.current) {
            audioRef.current.currentTime = Math.max(0, Math.min(time, duration));
        }
    }, [duration]);

    const seekBy = useCallback((seconds) => {
        if (audioRef.current) {
            const newTime = audioRef.current.currentTime + seconds;
            audioRef.current.currentTime = Math.max(0, Math.min(newTime, duration));
        }
    }, [duration]);

    const setVolume = useCallback((newVolume) => {
        setVolumeState(newVolume);
        setMusicPlayerState({ volume: newVolume });
    }, []);

    const toggleMute = useCallback(() => {
        setIsMuted(prev => !prev);
    }, []);

    const setSpeed = useCallback((newSpeed) => {
        setSpeedState(newSpeed);
        setMusicPlayerState({ speed: newSpeed });
    }, []);

    const cycleRepeatMode = useCallback(() => {
        const modes = ['off', 'one', 'all'];
        const currentIndex = modes.indexOf(repeatMode);
        const nextMode = modes[(currentIndex + 1) % modes.length];
        setRepeatModeState(nextMode);
        setMusicPlayerState({ repeatMode: nextMode });
    }, [repeatMode]);

    const toggleShuffle = useCallback(() => {
        setShuffleState(prev => {
            const newValue = !prev;
            setMusicPlayerState({ shuffle: newValue });
            return newValue;
        });
    }, []);

    // Queue management
    const addToQueue = useCallback((trackId) => {
        setQueueState(prev => {
            if (prev.includes(trackId)) return prev;
            const newQueue = [...prev, trackId];
            setMusicPlayerState({ queue: newQueue });
            return newQueue;
        });
    }, []);

    const playNext_Queue = useCallback((trackId) => {
        setQueueState(prev => {
            const filtered = prev.filter(id => id !== trackId);
            const insertIndex = queueIndex + 1;
            const newQueue = [
                ...filtered.slice(0, insertIndex),
                trackId,
                ...filtered.slice(insertIndex)
            ];
            setMusicPlayerState({ queue: newQueue });
            return newQueue;
        });
    }, [queueIndex]);

    const removeFromQueue = useCallback((index) => {
        setQueueState(prev => {
            const newQueue = prev.filter((_, i) => i !== index);
            setMusicPlayerState({ queue: newQueue });
            if (index < queueIndex) {
                setQueueIndex(prev => prev - 1);
            }
            return newQueue;
        });
    }, [queueIndex]);

    const clearQueue = useCallback(() => {
        setQueueState([]);
        setQueueIndex(-1);
        setMusicPlayerState({ queue: [] });
    }, []);

    const reorderQueue = useCallback((fromIndex, toIndex) => {
        setQueueState(prev => {
            const newQueue = [...prev];
            const [removed] = newQueue.splice(fromIndex, 1);
            newQueue.splice(toIndex, 0, removed);

            if (fromIndex === queueIndex) {
                setQueueIndex(toIndex);
            } else if (fromIndex < queueIndex && toIndex >= queueIndex) {
                setQueueIndex(prev => prev - 1);
            } else if (fromIndex > queueIndex && toIndex <= queueIndex) {
                setQueueIndex(prev => prev + 1);
            }

            setMusicPlayerState({ queue: newQueue });
            return newQueue;
        });
    }, [queueIndex]);

    const jumpToQueueIndex = useCallback((index) => {
        if (index < 0 || index >= queue.length) return;

        const library = getMusicLibrary();
        const trackId = queue[index];
        const track = library.find(t => t.id === trackId);

        if (track) {
            setQueueIndex(index);
            playTrack(track);
        }
    }, [queue, playTrack]);

    // Sleep timer
    const setSleepTimer = useCallback((minutes) => {
        if (sleepTimeoutRef.current) {
            clearTimeout(sleepTimeoutRef.current);
        }

        if (minutes === null || minutes === 0) {
            setSleepTimerState(null);
            return;
        }

        setSleepTimerState(Date.now() + minutes * 60 * 1000);
        sleepTimeoutRef.current = setTimeout(() => {
            if (audioRef.current) {
                audioRef.current.pause();
                setIsPlaying(false);
            }
            setSleepTimerState(null);
        }, minutes * 60 * 1000);
    }, []);

    // Update current track metadata (e.g., after rename)
    const updateCurrentTrack = useCallback((trackId) => {
        if (currentTrack && currentTrack.id === trackId) {
            const library = getMusicLibrary();
            const updatedTrack = library.find(t => t.id === trackId);
            if (updatedTrack) {
                setCurrentTrack(updatedTrack);
            }
        }
    }, [currentTrack]);

    const stop = useCallback(() => {
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
        }
        setIsPlaying(false);
        setCurrentTrack(null);
        setShowMiniPlayer(false);
        setShowFullPlayer(false);
    }, []);

    // Keep refs synchronized with latest function versions
    useEffect(() => {
        playNextRef.current = playNext;
        playPreviousRef.current = playPrevious;
        togglePlayPauseRef.current = togglePlayPause;
        seekByRef.current = seekBy;
        seekToRef.current = seekTo;
        toggleMuteRef.current = toggleMute;
        cycleRepeatModeRef.current = cycleRepeatMode;
    }, [playNext, playPrevious, togglePlayPause, seekBy, seekTo, toggleMute, cycleRepeatMode]);

    const value = {
        // State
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
        normalizationEnabled,
        showMiniPlayer,
        showFullPlayer,
        sleepTimer,

        // Controls
        playTrack,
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
        setNormalizationEnabled,
        stop,

        // Queue
        addToQueue,
        playNext_Queue,
        removeFromQueue,
        clearQueue,
        reorderQueue,
        jumpToQueueIndex,

        // UI
        setShowMiniPlayer,
        setShowFullPlayer,
        isMiniPlayerCollapsed,
        setIsMiniPlayerCollapsed,

        // Timer
        setSleepTimer,

        // Track metadata sync
        updateCurrentTrack
    };

    return (
        <MusicContext.Provider value={value}>
            {children}
        </MusicContext.Provider>
    );
};
