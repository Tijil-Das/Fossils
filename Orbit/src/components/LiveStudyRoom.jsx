import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Play, Pause, Palette, Settings as SettingsIcon, X, Users, ChevronLeft } from 'lucide-react';
import BreathingCircle from './BreathingCircle';
import JoinToasts from './JoinToasts';
import { generateAvatarSVG } from '../utils/avatarUtils';
import { CustomAuth } from '../utils/CustomAuth';

const LiveStudyRoom = () => {
    const [timeLeft, setTimeLeft] = useState(25 * 60); // 25 minutes default
    const [isActive, setIsActive] = useState(false);
    const [isPaused, setIsPaused] = useState(false);
    const [isOvertime, setIsOvertime] = useState(false);
    
    // settings state
    const [focusColor, setFocusColor] = useState('#0d9488'); // Default teal
    const [showFocusSettings, setShowFocusSettings] = useState(false);
    
    // Duration picker state
    const [workDuration, setWorkDuration] = useState(25);
    const [showDurationPicker, setShowDurationPicker] = useState(false);
    const [tempHours, setTempHours] = useState(0);
    const [tempMinutes, setTempMinutes] = useState(25);
    const [isTimerless, setIsTimerless] = useState(false);

    // Present members state
    const [isColumnOpen, setIsColumnOpen] = useState(false);
    const [members, setMembers] = useState([]);

    const workerRef = useRef(null);
    const settingsRef = useRef(null);
    const audioRef = useRef(null);

    // Close settings when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (settingsRef.current && !settingsRef.current.contains(event.target) && showFocusSettings) {
                setShowFocusSettings(false);
            }
        };

        if (showFocusSettings) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [showFocusSettings]);

    // Setup IPC relay for P2P messages from Main App
    useEffect(() => {
        if (!window.electron) return;
        const removeListener = window.electron.on('live-study-join', (data) => {
            window.dispatchEvent(new CustomEvent('live-study-join', { detail: data }));
        });
        return () => removeListener();
    }, []);

    // Initialize current user
    useEffect(() => {
        const initCurrentUser = async () => {
            try {
                const session = await CustomAuth.getValidSession();
                const userId = session?.user?.id;
                const userName = session?.user?.user_metadata?.full_name || 'Me';
                
                let src = null;
                if (window.orbit?.dp?.load && userId) {
                    const res = await window.orbit.dp.load(userId, 60);
                    if (res?.dataUrl) src = res.dataUrl;
                }
                
                setMembers(prev => {
                    if (prev.some(m => m.isMe)) return prev;
                    return [...prev, { id: userId || 'me', userName, src, isMe: true }];
                });
            } catch(e) {
                setMembers(prev => {
                    if (prev.some(m => m.isMe)) return prev;
                    return [...prev, { id: 'me', userName: 'Me', isMe: true }];
                });
            }
        };
        initCurrentUser();
    }, []);

    // Listen for other users joining
    useEffect(() => {
        const handleJoinEvent = async (e) => {
            const { userId, userName } = e.detail;
            
            setMembers(prev => {
                if (prev.some(m => m.id === userId)) return prev;
                // Add temporarily without dp
                return [...prev, { id: userId, userName: userName || 'User', src: null, isLoading: true }];
            });

            try {
                let src = null;
                if (window.orbit?.dp?.load && userId) {
                    const res = await window.orbit.dp.load(userId, 60);
                    if (res?.dataUrl) src = res.dataUrl;
                }
                
                setMembers(prev => prev.map(m => 
                    m.id === userId ? { ...m, src, isLoading: false } : m
                ));
            } catch (err) {
                console.warn('[LiveStudyRoom] Failed to load dp for member', err);
                setMembers(prev => prev.map(m => 
                    m.id === userId ? { ...m, isLoading: false } : m
                ));
            }
        };

        window.addEventListener('live-study-join', handleJoinEvent);
        return () => window.removeEventListener('live-study-join', handleJoinEvent);
    }, []);

    // Initialize Worker
    useEffect(() => {
        workerRef.current = new Worker(new URL('../workers/timer.worker.js', import.meta.url));

        workerRef.current.onmessage = (e) => {
            if (e.data.type === 'tick') {
                setTimeLeft((prev) => {
                    if (isTimerless) {
                        return prev + 1;
                    } else {
                        const next = prev - 1;
                        if (next <= 0) {
                            setIsOvertime(true);
                        }
                        return next;
                    }
                });
            }
        };

        return () => {
            if (workerRef.current) {
                workerRef.current.terminate();
            }
        };
    }, [isTimerless]);

    // Start/Stop Worker based on Active State
    useEffect(() => {
        if (isActive) {
            if (workerRef.current) {
                workerRef.current.postMessage({ command: 'start', interval: 1000 });
            }
        } else {
            if (workerRef.current) {
                workerRef.current.postMessage({ command: 'stop' });
            }
        }
    }, [isActive]);

    // Check timer completion
    useEffect(() => {
        if (!isTimerless && timeLeft === 0 && isActive && !isOvertime) {
            // Completed! Play audio
            if (audioRef.current) {
                audioRef.current.play().catch((err) => console.log('Audio playback prevented:', err));
            }
            setIsActive(false);
            setIsPaused(false);
            setIsOvertime(false);
            setTimeLeft(workDuration * 60);
        }
    }, [timeLeft, isTimerless, isActive, isOvertime, workDuration]);

    const handlePause = useCallback(() => {
        setIsActive(false);
        setIsPaused(true);
    }, []);

    const handleResume = useCallback(() => {
        setIsActive(true);
        setIsPaused(false);
    }, []);

    const handleStop = useCallback(() => {
        // Direct close live study room window
        if (window.electron) {
            window.electron.invoke('force-close-live-study-window');
        } else {
            window.close();
        }
    }, []);

    const formatTime = (seconds) => {
        const isNegative = seconds < 0;
        const absSeconds = Math.abs(seconds);
        const h = Math.floor(absSeconds / 3600);
        const m = Math.floor((absSeconds % 3600) / 60);
        const s = absSeconds % 60;

        const timeString = h > 0
            ? `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
            : `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;

        return isNegative ? `-${timeString}` : timeString;
    };

    // Helper to generate gradient colors from a base color
    const generateGradientStyle = (baseColor) => {
        const hexToHsl = (hex) => {
            let r = parseInt(hex.slice(1, 3), 16) / 255;
            let g = parseInt(hex.slice(3, 5), 16) / 255;
            let b = parseInt(hex.slice(5, 7), 16) / 255;

            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            let h, s, l = (max + min) / 2;

            if (max === min) {
                h = s = 0;
            } else {
                const d = max - min;
                s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
                switch (max) {
                    case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
                    case g: h = ((b - r) / d + 2) / 6; break;
                    case b: h = ((r - g) / d + 4) / 6; break;
                    default: h = 0;
                }
            }
            return { h: h * 360, s: s * 100, l: l * 100 };
        };

        const hsl = hexToHsl(baseColor);
        const fromColor = `hsl(${hsl.h}, ${Math.min(hsl.s + 20, 100)}%, ${Math.max(hsl.l - 35, 5)}%)`;
        const viaColor = `hsl(220, 20%, 12%)`; // Slate-900
        const toColor = `hsl(${(hsl.h + 60) % 360}, ${Math.min(hsl.s + 10, 80)}%, ${Math.max(hsl.l - 30, 8)}%)`;

        return {
            background: `linear-gradient(to bottom right, ${fromColor}, ${viaColor}, ${toColor})`
        };
    };

    // Color Helpers
    const hexToRgb = (hex) => {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return { r, g, b };
    };

    const rgbToHex = (r, g, b) => {
        const toHex = (c) => {
            const hex = Math.max(0, Math.min(255, c)).toString(16);
            return hex.length === 1 ? '0' + hex : hex;
        };
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    };

    const handleRgbChange = (channel, value) => {
        const currentRgb = hexToRgb(focusColor);
        const newRgb = { ...currentRgb, [channel]: parseInt(value) || 0 };
        const newHex = rgbToHex(newRgb.r, newRgb.g, newRgb.b);
        setFocusColor(newHex);
    };

    const handleColorChange = (e) => {
        setFocusColor(e.target.value);
    };

    return (
        <div
            className={`fixed inset-0 z-50 flex flex-col items-center justify-center text-white overflow-hidden transition-all duration-700 ${isPaused ? 'grayscale brightness-75' : ''}`}
            style={generateGradientStyle(focusColor)}
        >
            <BreathingCircle isPaused={isPaused || !isActive} />

            {/* Left Collapsible Column for Members */}
            <div className={`absolute top-0 left-0 bottom-0 z-30 flex transition-transform duration-500 ${isColumnOpen ? 'translate-x-0' : '-translate-x-full'}`}>
                <div className="w-48 bg-black/40 backdrop-blur-2xl border-r border-white/10 h-full flex flex-col pt-24 pb-6 px-4">
                    <h3 className="text-[10px] font-bold text-white/50 uppercase tracking-widest mb-6 px-1 text-center">Present Members</h3>
                    <div className="flex-1 overflow-y-auto space-y-4 custom-scrollbar px-1 hide-scrollbar">
                        {members.map(member => (
                            <div key={member.id} className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col items-center justify-center gap-3 hover:bg-white/10 transition-colors shadow-lg">
                                {member.src ? (
                                    <img src={member.src} alt={member.userName} className="w-16 h-16 rounded-full object-cover border-[3px] border-white/20 shadow-xl" />
                                ) : (
                                    <div 
                                        className="w-16 h-16 rounded-full bg-white/10 border-[3px] border-white/20 flex items-center justify-center shrink-0 shadow-xl"
                                        dangerouslySetInnerHTML={{ __html: generateAvatarSVG(member.userName || 'User', 64) }}
                                    />
                                )}
                                <span className="text-xs font-semibold text-white/90 text-center truncate w-full tracking-wide">
                                    {member.userName}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
                
                {/* Toggle Button */}
                <button 
                    onClick={() => setIsColumnOpen(!isColumnOpen)}
                    className="absolute top-1/2 -right-12 -translate-y-1/2 bg-black/40 backdrop-blur-md border border-white/10 border-l-0 rounded-r-2xl p-2 text-white/50 hover:text-white hover:bg-black/60 transition-colors group"
                    title="Present Members"
                >
                    {isColumnOpen ? <ChevronLeft size={20} className="group-hover:-translate-x-0.5 transition-transform" /> : <Users size={20} className="group-hover:scale-110 transition-transform" />}
                </button>
            </div>

            {/* Top Bar for Draggable Window with Info */}
            <div className="absolute top-6 right-6 z-20 flex items-center gap-4">
                <div className="bg-black/30 backdrop-blur-md px-4 py-1.5 rounded-full border border-white/10 text-xs font-medium text-white/70">
                    {(() => {
                        try {
                            const stateStr = localStorage.getItem('orbit_live_study_state');
                            if (stateStr) {
                                const state = JSON.parse(stateStr);
                                if (state.isActive && state.roomName) return state.roomName;
                            }
                        } catch (e) {}
                        return "Live Study Room";
                    })()}
                </div>
            </div>

            {/* Minimal Timer Overlay */}
            <div className={`z-10 text-center select-none transition-all duration-500 mb-8 ${isPaused ? 'opacity-40 grayscale' : ''}`}>
                <div className="text-8xl font-light tracking-wider font-mono opacity-90 mb-6 drop-shadow-lg">
                    {formatTime(timeLeft)}
                </div>
                <div className="text-xs font-medium opacity-40 uppercase tracking-[0.3em] flex items-center justify-center gap-4">
                    {isPaused ? (
                        <span className="font-bold text-white tracking-[0.8em] animate-pulse">PAUSED</span>
                    ) : (
                        isTimerless ? 'STUDIED (TIMERLESS)' : (isOvertime ? 'STUDIED EXTRA' : 'LIVE STUDY')
                    )}
                </div>

                {/* Edit Button - Visible when not active/paused */}
                {!isActive && !isPaused && (
                    <div className="relative mt-4">
                        <button
                            onClick={() => {
                                setTempHours(Math.floor(workDuration / 60));
                                setTempMinutes(workDuration % 60);
                                setShowDurationPicker(true);
                            }}
                            className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 hover:text-white transition-all hover:scale-105 active:scale-95 bg-white/5 border border-white/10 px-3 py-1 rounded-full pointer-events-auto"
                            title="Edit Duration"
                        >
                            Edit Duration
                        </button>

                        {/* Duration Picker Popover */}
                        {showDurationPicker && (
                            <div className="absolute top-full left-1/2 -translate-x-1/2 mt-3 bg-zinc-900 border border-zinc-700 rounded-xl p-4 shadow-2xl z-50 w-64 animate-in fade-in zoom-in-95 duration-200 pointer-events-auto text-left">
                                <h4 className="text-sm font-medium text-zinc-400 mb-3 uppercase tracking-wider text-center">Set Duration</h4>

                                <div className="flex p-1 bg-zinc-800 rounded-lg mb-4">
                                    <button
                                        onClick={() => setIsTimerless(false)}
                                        className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${!isTimerless ? 'bg-zinc-700 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-300'}`}
                                    >
                                        Fixed
                                    </button>
                                    <button
                                        onClick={() => setIsTimerless(true)}
                                        className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${isTimerless ? 'bg-teal-500 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-300'}`}
                                    >
                                        Timerless
                                    </button>
                                </div>

                                {isTimerless ? (
                                    <div className="flex flex-col items-center justify-center h-20 mb-4 text-center px-2">
                                        <span className="text-sm text-zinc-300 font-medium opacity-90 italic mb-1">
                                            "As much as I can"
                                        </span>
                                        <span className="text-[10px] text-zinc-500 leading-tight">
                                            Timer counts up indefinitely until you stop.
                                        </span>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2 justify-center mb-4">
                                        <div className="flex flex-col items-center">
                                            <input
                                                type="number"
                                                min="0"
                                                max="12"
                                                value={tempHours}
                                                onChange={(e) => setTempHours(Math.max(0, parseInt(e.target.value) || 0))}
                                                className="w-16 bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-center text-xl font-bold text-white focus:outline-none focus:border-teal-500"
                                            />
                                            <span className="text-[10px] text-zinc-500 mt-1 uppercase">Hrs</span>
                                        </div>
                                        <span className="text-xl font-bold text-zinc-600 pb-4">:</span>
                                        <div className="flex flex-col items-center">
                                            <input
                                                type="number"
                                                min="0"
                                                max="59"
                                                value={tempMinutes}
                                                onChange={(e) => setTempMinutes(Math.max(0, Math.min(59, parseInt(e.target.value) || 0)))}
                                                className="w-16 bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-center text-xl font-bold text-white focus:outline-none focus:border-teal-500"
                                            />
                                            <span className="text-[10px] text-zinc-500 mt-1 uppercase">Mins</span>
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        onClick={() => setShowDurationPicker(false)}
                                        className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-sm text-zinc-300 transition-colors text-center"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={() => {
                                            const totalMins = (tempHours * 60) + tempMinutes;
                                            if (isTimerless || totalMins > 0) {
                                                setWorkDuration(totalMins);
                                                if (isTimerless) {
                                                    setTimeLeft(0);
                                                } else {
                                                    setTimeLeft(totalMins * 60);
                                                }
                                                setIsOvertime(false);
                                                setShowDurationPicker(false);
                                            }
                                        }}
                                        className="px-3 py-2 bg-teal-600 hover:bg-teal-500 rounded-lg text-sm text-white font-medium transition-colors text-center"
                                    >
                                        Save
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Control Bar - Bottom Center */}
            <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-40 flex items-center gap-6 animate-in slide-in-from-bottom-8 fade-in duration-700">
                {/* Play/Pause/Resume Toggle */}
                {!isActive ? (
                    <button
                        onClick={handleResume}
                        className="group relative flex items-center justify-center w-16 h-16 rounded-full bg-white text-black shadow-[0_0_40px_rgba(255,255,255,0.3)] hover:scale-105 active:scale-95 transition-all duration-300"
                        title={isPaused ? "Resume Session" : "Start Session"}
                    >
                        <Play size={28} className="fill-black ml-1 text-black" />
                        {!isPaused && <div className="absolute inset-0 rounded-full border border-white/50 animate-ping opacity-20"></div>}
                    </button>
                ) : (
                    <button
                        onClick={handlePause}
                        className="group relative flex items-center justify-center w-16 h-16 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/10 shadow-2xl transition-all duration-300 hover:scale-105 active:scale-95"
                        title="Pause Session"
                    >
                        <Pause size={28} className="fill-white text-white" />
                    </button>
                )}

                {/* Stop Button - Direct Close */}
                <button
                    onClick={handleStop}
                    className="group relative flex items-center justify-center w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 backdrop-blur-md hover:bg-red-500/20 hover:border-red-500/40 hover:scale-105 active:scale-95 transition-all duration-300"
                    title="Close Room"
                >
                    <div className="w-5 h-5 rounded-[4px] bg-red-400 group-hover:bg-red-300 shadow-[0_0_15px_rgba(248,113,113,0.4)] transition-all" />
                </button>
            </div>

            {/* Settings Button - Upper Left */}
            <button
                onClick={() => setShowFocusSettings(!showFocusSettings)}
                className={`absolute top-6 left-6 z-20 p-3 rounded-xl transition-all duration-300 ${showFocusSettings
                    ? 'bg-white/20 backdrop-blur-sm'
                    : 'bg-white/5 hover:bg-white/15'
                    }`}
                title="Color Theme Settings"
            >
                <SettingsIcon
                    size={22}
                    className={`transition-all duration-300 ${showFocusSettings ? 'rotate-90 opacity-100' : 'opacity-50 hover:opacity-100'
                        }`}
                />
            </button>

            {/* Settings Panel */}
            {showFocusSettings && (
                <div ref={settingsRef} className="absolute top-20 left-6 z-20 bg-black/40 backdrop-blur-xl rounded-2xl p-6 border border-white/10 shadow-2xl animate-in slide-in-from-top-2 fade-in duration-200 min-w-[220px]">
                    <h3 className="text-sm font-semibold mb-6 flex items-center justify-center gap-2 text-white/90 uppercase tracking-widest text-[10px]">
                        <Palette size={14} />
                        Color Theme
                    </h3>

                    {/* Circular Color Wheel */}
                    <div className="flex justify-center mb-6">
                        <div className="relative group">
                            <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-white/10 group-hover:border-white/30 transition-all shadow-xl">
                                <input
                                    type="color"
                                    value={focusColor}
                                    onChange={handleColorChange}
                                    className="w-[150%] h-[150%] -mt-[25%] -ml-[25%] cursor-pointer p-0 border-0"
                                    style={{
                                        backgroundColor: 'transparent',
                                    }}
                                    title="Choose room color"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                        {['r', 'g', 'b'].map(channel => (
                            <div key={channel} className="flex flex-col gap-1">
                                <label className="text-[10px] text-white/40 uppercase font-bold text-center tracking-wider">{channel}</label>
                                <input
                                    type="number"
                                    min="0"
                                    max="255"
                                    value={hexToRgb(focusColor)[channel]}
                                    onChange={(e) => handleRgbChange(channel, e.target.value)}
                                    className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-2 text-center text-sm font-mono text-white focus:outline-none focus:border-white/30 focus:bg-white/10 transition-all hover:bg-white/10"
                                />
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <audio ref={audioRef} src="data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwJFHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBh1y0fDTgjMGHm7A7+OZUQ0PVqnn7bllHgU3k9jxy3IqBSN90fDaj0IJGGC17+ehUxELUp/i8adcGAg+ltryxHUpCCJ40fDajkAPE1+367NpIAU3ktjw0XQrBXnF8N+QQQYNW7Tp7KhabggvgtLvx3coBiFv0vDajkAOGWW57+CYUwwQU6bi8ql" />
            <JoinToasts />
        </div>
    );
};

export default LiveStudyRoom;
