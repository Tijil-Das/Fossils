import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Play, Pause, RotateCcw, Maximize2, Minimize2, X, Plus, Shield, Settings as SettingsIcon, Check, Globe, AlertCircle, Palette, Info, ChevronDown, Square, Clock, Edit2, AlertTriangle, ChevronLeft, ChevronRight, Coffee } from 'lucide-react';
import { generateMessageId } from '../data_exchange/messageId';
import { localTimeToUtcEpoch, formatStudyEndTime, initClockDriftService, getJoinerClockWarning } from '../utils/clockDrift';
import { useOwnName } from '../hooks/useOwnName';
import StudyIcon from './StudyIcon';
import BreathingCircle from './BreathingCircle';
import { LIVE_STUDY_STATE_KEY } from '../utils/values.js';

import { addStudySession, getTimerSettings, setTimerSettings, getFocusSessionColor, setFocusSessionColor, getSyllabusConfig, getFocusSelectorConfig, setFocusSelectorConfig, refreshSyllabusData, getSyllabus, startAnalyticsSession, logAnalyticsEvent, updateActiveSessionMinute, finalizeAnalyticsSession, getHonestyCheck, setHonestyCheck, getBlockWarningDismissed, setBlockWarningDismissed } from '../utils/store';


const FocusTimer = () => {
    // Check if we are in the separate Focus Window
    const isFocusWindow = new URLSearchParams(window.location.search).get('mode') === 'focus';

    const [timeLeft, setTimeLeft] = useState(25 * 60); // 25 minutes default
    const [isActive, setIsActive] = useState(false);
    const [isPaused, setIsPaused] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false); // New Loading State
    const [showSuccessDialog, setShowSuccessDialog] = useState(false); // New Success Dialog
    const [isBlocking, setIsBlocking] = useState(false); // Track if blocking is active
    const [mode, setMode] = useState('work'); // 'work' or 'break'

    // Blocking Warning State
    const [showBlockWarning, setShowBlockWarning] = useState(false);
    const [pendingSite, setPendingSite] = useState(null);
    const [warningDismissed, setWarningDismissed] = useState(getBlockWarningDismissed());
    const [allowWarningClose, setAllowWarningClose] = useState(false); // For "I understand" checkbox

    const [sessions, setSessions] = useState(0);
    const [isOvertime, setIsOvertime] = useState(false);

    // Auto-start Guard
    // const hasStartedRef = useRef(false); // Removed: Too aggressive, causing start failures


    // Start Ref for Count-Up
    const startTimeRef = useRef(null);

    // ... (rest of refs)
    const workerRef = useRef(null);
    const endTimeRef = useRef(null); // Stores target end timestamp
    const remainingTimeRef = useRef(null); // Stores precise MS remaining when paused



    // Fix Stale Closure for Completion Handler
    const onCompleteRef = useRef(() => { }); // Mutable ref to hold latest handler



    // Subject Selector State
    const [selectorConfig, setSelectorConfig] = useState(() => getFocusSelectorConfig());
    const [syllabusConfig, setSyllabusConfig] = useState(() => getSyllabusConfig());
    const [syllabusData, setSyllabusData] = useState(() => getSyllabus());

    // Analytics State
    const [analyticsSessionId, setAnalyticsSessionId] = useState(null);
    const activeSecondsAccumulator = useRef(0);
    const analyticsSessionIdRef = useRef(null); // Ref to access latest ID in worker callback

    // Sync Ref with State
    useEffect(() => {
        analyticsSessionIdRef.current = analyticsSessionId;
    }, [analyticsSessionId]);

    // Sync Syllabus Data (Updates from disk)
    // Sync Syllabus Data (Updates from disk)
    // Removed automatic polling loop (every 8s) to prevent main thread hanging due to sync I/O.
    // Ideally, we should listen for IPC events or just refresh when components mount/settings open.
    useEffect(() => {
        const syncSyllabus = () => {
            refreshSyllabusData();
            setSyllabusConfig(getSyllabusConfig());
            setSyllabusData(getSyllabus());
        };

        syncSyllabus(); // Initial load

        const interval = setInterval(syncSyllabus, 5000); // 5 seconds
        return () => clearInterval(interval);
    }, []);

    // Reset accumulator when session changes
    useEffect(() => {
        activeSecondsAccumulator.current = 0;
    }, [analyticsSessionId]);



    const updateSelector = useCallback((updates) => {
        const newConfig = { ...selectorConfig, ...updates };
        setSelectorConfig(newConfig);
        setFocusSelectorConfig(newConfig);
    }, [selectorConfig]);

    // Advanced Fallback & Self-Healing Logic
    // Automatically corrects the selector if the active session/subject/chapter is deleted
    useEffect(() => {
        if (!selectorConfig.enabled) return;
        if (!syllabusConfig.classes) return;

        let updates = {};

        // 1. Validate Session
        const sessions = syllabusConfig.classes;
        const currentSession = sessions.find(c => c.id === selectorConfig.session);

        let activeSession = currentSession;

        if (!currentSession) {
            console.warn('[FocusTimer] Active session not found (deleted?), failing over...');
            if (sessions.length > 0) {
                // Fallback to first available session
                activeSession = sessions[0];
                updates.session = activeSession.id;
            } else {
                // No sessions available at all - Disable tracking
                console.warn('[FocusTimer] No sessions available, disabling tracking.');
                updateSelector({ enabled: false });
                return;
            }
        }

        // 2. Validate Subject (within the validated session)
        const subjects = activeSession?.subjects || [];
        // Use the update if we changed session, else use current config
        const targetSubjectId = updates.session ? '' : selectorConfig.subject;
        const currentSubject = subjects.find(s => s.id === targetSubjectId);

        let activeSubject = currentSubject;

        // If we switched session OR the valid session doesn't have the target subject
        if (!currentSubject && !updates.session) {
            // If we didn't switch session but subject is gone
            if (subjects.length > 0) {
                activeSubject = subjects[0];
                updates.subject = activeSubject.id;
            } else {
                if (targetSubjectId !== '') updates.subject = ''; // Only update if not already empty
            }
        } else if (updates.session) {
            // New session, pick default subject
            if (subjects.length > 0) {
                activeSubject = subjects[0];
                updates.subject = activeSubject.id;
            } else {
                updates.subject = '';
            }
        }

        // 3. Validate Chapter & SMART MODE: Auto-disable chapter tracking if unavailable
        const resolvedSessionId = updates.session || selectorConfig.session;
        const resolvedSubjectId = updates.subject || selectorConfig.subject;
        const chapters = syllabusData?.[resolvedSessionId]?.[resolvedSubjectId] || [];

        // SMART MODE: Auto-disable chapter tracking if no chapters available
        if (chapters.length === 0 && selectorConfig.chapterTracking) {
            console.log('[FocusTimer] No chapters available, auto-disabling chapter tracking');
            updates.chapterTracking = false;
            updates.chapter = '';
        } else if (selectorConfig.chapterTracking && chapters.length > 0) {
            // Chapter tracking is enabled and chapters exist - validate selection
            const targetChapterId = selectorConfig.chapter;

            // If we just switched session/subject, we likely need to reset chapter
            if (updates.session || updates.subject) {
                updates.chapter = chapters[0].id;
            } else {
                // Same session/subject, check if chapter still exists
                const chapterExists = chapters.find(c => c.id === targetChapterId);
                if (!chapterExists) {
                    if (chapters.length > 0) {
                        updates.chapter = chapters[0].id; // Auto-select first
                    } else {
                        if (targetChapterId !== '') updates.chapter = ''; // Only update if not already empty
                    }
                }
            }
        }

        // Apply updates if any corrections were found
        if (Object.keys(updates).length > 0) {
            console.log('[FocusTimer] Self-healing applied:', updates);
            updateSelector(updates);
        }

    }, [syllabusConfig, syllabusData, selectorConfig, updateSelector]);

    // Blocker State
    const [blockedSites, setBlockedSites] = useState([]);
    const [showProperties, setShowProperties] = useState(false);
    const [newSiteInput, setNewSiteInput] = useState('');


    // Validation State
    const [isValidUrl, setIsValidUrl] = useState(false);
    const [urlError, setUrlError] = useState('');

    const [honestyConfig, setHonestyConfigState] = useState(() => getHonestyCheck());
    const honestyCheck = honestyConfig.enabled;
    const honestyPenalty = honestyConfig.penaltyPercentage;

    const updateHonestyConfig = useCallback((updates) => {
        const newConfig = { ...honestyConfig, ...updates };
        setHonestyConfigState(newConfig);
        setHonestyCheck(newConfig);
    }, [honestyConfig]);
    const [showHonestyDialog, setShowHonestyDialog] = useState(false);
    const [pendingStopAction, setPendingStopAction] = useState(null); // 'COMPLETE' or 'STOP'
    const [showCloseWarning, setShowCloseWarning] = useState(false);

    // Removed localStorage persistence as store.js handles it now

    // Window Close Interception
    useEffect(() => {
        const handleBeforeUnload = () => {
            // If we have an active analytics session, finalize it
            if (analyticsSessionIdRef.current) {
                // Determine penalty (if we were about to show honesty dialog, assume honest on force-close)
                // Note: finalizeAnalyticsSession handles saving to disk via store
                finalizeAnalyticsSession(analyticsSessionIdRef.current, activeSecondsAccumulator.current, 0);
                activeSecondsAccumulator.current = 0;
            }
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, []); // Listener remains active for the entire component lifecycle

    // Focus Window Settings State
    const [showFocusSettings, setShowFocusSettings] = useState(false);

    // Clock drift service init (once, on mount)
    useEffect(() => { initClockDriftService(); }, []);

    // Live Study Room State
    const myOwnName = useOwnName();
    const [showLiveStudyModal, setShowLiveStudyModal] = useState(false);
    const [liveStudyMode, setLiveStudyMode] = useState('START'); // 'START' | 'ENTER'
    const [liveStudyRoomName, setLiveStudyRoomName] = useState('');
    const [joinGoal, setJoinGoal] = useState('');
    const [joinStudyTill, setJoinStudyTill] = useState(''); // HH:MM local time

    const getFirstName = useCallback(() => {
        try {
            const session = JSON.parse(localStorage.getItem('orbit_custom_session'));
            const fullName = session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name || session?.user?.email?.split('@')[0] || 'User';
            return fullName.split(' ')[0];
        } catch (e) {
            return 'User';
        }
    }, []);

    const getFullName = useCallback(() => {
        try {
            const session = JSON.parse(localStorage.getItem('orbit_custom_session'));
            return session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name || session?.user?.email?.split('@')[0] || 'User';
        } catch (e) {
            return 'User';
        }
    }, []);

    const generateRoomId = useCallback(() => {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let result = '';
        for (let i = 0; i < 23; i++) {
            result += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return result;
    }, []);

    const handleStartLiveStudy = useCallback(async () => {
        const roomId = generateRoomId();
        const userName = getFullName();
        const deviceId = await window.electron?.invoke('get-device-id');
        
        let userId = 'me';
        try {
            const { CustomAuth } = await import('../utils/CustomAuth');
            const session = await CustomAuth.getValidSession();
            userId = session?.user?.id || 'me';
        } catch(e) {}

        const studyTillUtc = localTimeToUtcEpoch(joinStudyTill);

        const roomState = {
            isActive: true,
            roomId: roomId,
            userName: userName,
            userId: userId,
            deviceId: deviceId || null,
            roomName: liveStudyRoomName,
            goal: joinGoal.trim(),
            studyTillUtc: studyTillUtc,
            presentMembers: []
        };
        localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify(roomState));
        
        if (window.electron) {
            window.electron.invoke('start-live-study-session');
        }
        setShowLiveStudyModal(false);
        setJoinGoal('');
        setJoinStudyTill('');
    }, [generateRoomId, getFullName, liveStudyRoomName, joinGoal, joinStudyTill]);

    const [isScanning, setIsScanning] = useState(false);
    const [scannedRooms, setScannedRooms] = useState([]);

    const startLiveStudyScan = useCallback(async () => {
        setIsScanning(true);
        setScannedRooms([]);
        
        if (!window.orbit || !window.orbit.friends) {
            setIsScanning(false);
            return;
        }

        try {
            const myDeviceId = await window.electron.invoke('get-device-id');
            const friendsList = await window.orbit.friends.get();
            if (!friendsList || friendsList.length === 0) {
                setIsScanning(false);
                return;
            }

            const scanMessageId = generateMessageId();
            const rawResponses = [];

            const scanListener = (payload) => {
                if (payload && payload.data && payload.data.code === 1291 && payload.data.messageId === scanMessageId) {
                    rawResponses.push({
                        roomId: payload.data.roomId,
                        roomName: payload.data.roomName,
                        userName: payload.data.userName,
                        userId: payload.data.userId
                    });
                }
            };

            const unsubscribe = window.electron.onP2PData(scanListener);

            // Broadcast to all friends
            for (const friend of friendsList) {
                const friendDeviceId = await window.electron.invoke('get-friend-device-id', friend.id);
                if (friendDeviceId) {
                    window.electron.sendP2PData({
                        target: friendDeviceId, 
                        data: { code: 1290, messageId: scanMessageId }, 
                        sender: myDeviceId
                    }).catch(e => console.log(`[P2P] Friend ${friend.id} is offline or unreachable (${e.message})`));
                }
            }

            // Wait 20 seconds to allow DHT discovery
            setTimeout(() => {
                unsubscribe();
                
                // Group by roomId
                const grouped = {};
                rawResponses.forEach(r => {
                    if (!grouped[r.roomId]) {
                        grouped[r.roomId] = {
                            roomId: r.roomId,
                            roomName: r.roomName,
                            users: []
                        };
                    }
                    if (!grouped[r.roomId].users.some(u => u.userId === r.userId)) {
                        grouped[r.roomId].users.push({ userName: r.userName, userId: r.userId });
                    }
                });

                setScannedRooms(Object.values(grouped));
                setIsScanning(false);
            }, 5000);

        } catch (e) {
            console.error('[P2P] Scan failed:', e);
            setIsScanning(false);
        }
    }, []);

    const handleEnterLiveStudy = useCallback(() => {
        setLiveStudyMode('ENTER');
        setShowLiveStudyModal(true);
        startLiveStudyScan();
    }, [startLiveStudyScan]);

    const handleJoinRoom = async (roomId, roomName, presentMembers = []) => {
        try {
            const currentName = myOwnName || 'Orbit Member';
            const studyTillUtc = localTimeToUtcEpoch(joinStudyTill);
            const goal = joinGoal.trim();

            let myUserId = 'me';
            let myDeviceId = null;
            try {
                const { CustomAuth } = await import('../utils/CustomAuth');
                const session = await CustomAuth.getValidSession();
                myUserId = session?.user?.id || 'me';
            } catch(e) {}

            myDeviceId = await window.electron?.invoke('get-device-id');

            // Save to local state
            localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify({ 
                isActive: true, 
                roomId, 
                roomName, 
                userName: currentName,
                userId: myUserId,
                deviceId: myDeviceId,
                goal,
                studyTillUtc,
                presentMembers
            }));
            
            setShowLiveStudyModal(false);
            setJoinGoal('');
            setJoinStudyTill('');

            // Broadcast 1293 JOIN_ROOM to all friends
            const friendsList = await window.electron?.invoke('friends:get');

            if (friendsList?.length && myDeviceId && myUserId) {
                for (const friend of friendsList) {
                    const friendDeviceId = await window.electron.invoke('get-friend-device-id', friend.id);
                    if (friendDeviceId) {
                        const payload = { 
                            code: 1293, 
                            messageId: generateMessageId(),
                            roomId,
                            roomName,
                            userName: currentName,
                            userId: myUserId,
                            deviceId: myDeviceId,
                            goal,
                            studyTillUtc
                        };
                        window.electron.sendP2PData({
                            target: friendDeviceId,
                            data: payload,
                            sender: myDeviceId
                        }).catch(e => console.warn('[P2P] Failed to broadcast join to friend:', friend.id));
                    }
                }
            }

            // Launch live study window
            if (window.electron) {
                window.electron.invoke('start-live-study-session', { roomName, userName: currentName, roomId });
            }
        } catch (e) {
            console.error('[FocusTimer] handleJoinRoom error:', e);
        }
    };

    // REMOTE SESSION STATE (For Main App Dashboard)
    const [isRemoteSessionActive, setIsRemoteSessionActive] = useState(false);

    useEffect(() => {
        if (!isFocusWindow && window.electron) {
            // Check status on mount
            window.electron.invoke('get-session-status').then(status => setIsRemoteSessionActive(status));

            // Remote Status Listener
            const unsubscribeStatus = window.electron.on('session-status-changed', (status) => {
                setIsRemoteSessionActive(status);
                // Only reset processing state when session ENDS (status = false)
                if (!status) {
                    setIsProcessing(false);
                }
                // Also refresh blocking status when session state changes
                window.electron.invoke('get-focus-status').then(fStatus => {
                    if (fStatus.success && fStatus.isActive) setIsBlocking(true);
                    else setIsBlocking(false);
                });
            });
            return () => {
                unsubscribeStatus && unsubscribeStatus();
            };
        }
    }, [isFocusWindow]);

    // ... (rest of component)

    // START OF HANDLERS (Correcting context)

    // Helper to control blocking
    const setBlockingEnabled = useCallback(async (enabled) => {
        if (!window.electron) return;

        try {
            if (enabled) {
                // Prevent redundant UAC calls if already blocking (e.g. Resume)
                if (isBlocking) return;

                // ALWAYS start session (for dialog to work)
                await window.electron.invoke('start-session');

                // Only start DNS blocking if there are sites to block
                if (blockedSites.length > 0) {
                    await window.electron.invoke('update-blocklist', blockedSites);
                    await window.electron.invoke('start-focus-mode');


                    setIsBlocking(true);
                }
            } else {
                // Always try to stop, the backend handles check if active
                await window.electron.invoke('stop-focus-mode');
                setIsBlocking(false);
            }
        } catch (e) {
            console.error("Blocking toggle failed:", e);
            if (enabled) {
                // Start Failed (UAC Rejected)
                alert("Could not block websites: Admin Permission wasn't Approved");
            }
            // CRITICAL: Re-throw to let callers (performStop) know it failed
            throw e;
        }
    }, [blockedSites, isBlocking]);

    const handlePause = useCallback(() => {
        if (endTimeRef.current) {
            const now = Date.now();
            const left = Math.max(0, endTimeRef.current - now);
            remainingTimeRef.current = left;
            endTimeRef.current = null;
        }
        setIsActive(false);
        setIsPaused(true);
        // setBlockingEnabled(false); // REMOVED: Keep blocking active during pause
        if (analyticsSessionId) logAnalyticsEvent(analyticsSessionId, 'PAUSE');
        if (workerRef.current) workerRef.current.postMessage({ command: 'stop' });
    }, [analyticsSessionId]);

    const handleResume = useCallback(() => {
        setIsActive(true);
        setIsPaused(false);
        setBlockingEnabled(true);
        if (analyticsSessionId) logAnalyticsEvent(analyticsSessionId, 'RESUME');
    }, [analyticsSessionId, setBlockingEnabled]);

    const performStop = useCallback(async (penaltyRatio = 0) => {
        setIsProcessing(true); // Show loading state

        // Small delay to ensure React renders the processing state before blocking operations
        await new Promise(resolve => setTimeout(resolve, 100));

        // Safe Stop: Ensure blocking is disabled before closing
        // If blocking is enabled, we MUST try to stop it (which handles UAC)
        if (isBlocking) {
            try {
                // This calls electron.invoke('stop-focus-mode')
                // If UAC is rejected, it throws errors (as per our focusManager update)
                await setBlockingEnabled(false);
            } catch (error) {
                console.error("Stop aborted: Blocking disable failed", error);
                setIsProcessing(false); // Reset processing state
                // CRITICAL: Abort Close if we couldn't restore DNS
                alert("Can't Close the Study Session Without Admin Approval. Click on 'Yes' in the UAC Prompt to Approve the Admin Permission and close the Study Session");
                return;
            }
        }

        if (analyticsSessionId) {
            logAnalyticsEvent(analyticsSessionId, 'STOP');
            finalizeAnalyticsSession(analyticsSessionId, activeSecondsAccumulator.current, penaltyRatio);
            activeSecondsAccumulator.current = 0;
            setAnalyticsSessionId(null);
        }

        window.onbeforeunload = null;

        if (window.electron) {
            window.electron.invoke('force-close-window');
            setTimeout(() => window.close(), 100);
        } else {
            window.close();
        }
    }, [isBlocking, analyticsSessionId, setBlockingEnabled]);

    const handleStop = useCallback(() => {
        if (isProcessing) return; // Prevent double clicks

        // Honesty Check Interception
        if (honestyCheck && analyticsSessionId) {
            setPendingStopAction('STOP');
            setShowHonestyDialog(true);
            handlePause(); // Fully pause (updates state, captures time, stops worker)
            return;
        }
        performStop();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isProcessing, honestyCheck, analyticsSessionId, handlePause]);



    const handleHonestyResponse = (isHonest) => {
        setShowHonestyDialog(false);
        const penaltyRatio = isHonest ? 0 : (honestyPenalty / 100);

        if (pendingStopAction === 'COMPLETE') {
            if (analyticsSessionId) {
                logAnalyticsEvent(analyticsSessionId, 'COMPLETE');
                finalizeAnalyticsSession(analyticsSessionId, activeSecondsAccumulator.current, penaltyRatio);
                activeSecondsAccumulator.current = 0;
                setAnalyticsSessionId(null);
            }
            continueCompletion(); // Resume standard completion flow
        } else if (pendingStopAction === 'STOP') {
            // CRITICAL FIX: Actually perform the stop/close
            performStop(penaltyRatio);
        } else if (pendingStopAction === 'REMOTE_STOP') {
            // DASHBOARD: Send result to Focus Window
            if (window.electron) {
                window.electron.invoke('submit-honesty-result', { isHonest });
            }
        }
    };

    // Focus Window Settings State

    const [showChapterDropdown, setShowChapterDropdown] = useState(false);
    const [chapterMenuPos, setChapterMenuPos] = useState({ top: 0, left: 0 });
    const settingsRef = useRef(null);
    const chapterMenuRef = useRef(null);
    const chapterButtonRef = useRef(null);
    const presetsScrollRef = useRef(null);

    const scrollPresets = (direction) => {
        if (presetsScrollRef.current) {
            const scrollAmount = direction === 'left' ? -200 : 200;
            presetsScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
        }
    };

    // Close settings when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (settingsRef.current && !settingsRef.current.contains(event.target) && showFocusSettings) {
                setShowFocusSettings(false);
            }
            if (showChapterDropdown) {
                // If click is inside menu or button, ignore
                if (chapterMenuRef.current && chapterMenuRef.current.contains(event.target)) return;
                if (chapterButtonRef.current && chapterButtonRef.current.contains(event.target)) return;
                setShowChapterDropdown(false);
            }
        };

        if (showFocusSettings || showChapterDropdown) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [showFocusSettings, showChapterDropdown]);

    const [focusColor, setFocusColor] = useState('#0d9488'); // Default teal

    const PRESETS = ['youtube.com', 'instagram.com', 'reddit.com', 'facebook.com', 'netflix.com'];

    // Settings (Loaded from store but UI hidden)
    const [workDuration, setWorkDuration] = useState(25);
    const [breakDuration, setBreakDuration] = useState(5);


    // Duration Picker State
    const [showDurationPicker, setShowDurationPicker] = useState(false);
    const [tempHours, setTempHours] = useState(0);
    const [tempMinutes, setTempMinutes] = useState(25);
    const [isTimerless, setIsTimerless] = useState(false); // New Timerless/Count-up Mode

    // Load settings from store & Cloud/Electron status
    useEffect(() => {
        const settings = getTimerSettings();
        const savedColor = getFocusSessionColor();

        // Load blocklist from Electron
        if (window.electron) {
            window.electron.invoke('get-focus-status').then(status => {
                if (status.success) {
                    setBlockedSites(status.urls || []);
                    if (status.isActive) {
                        setIsBlocking(true);
                    }
                }
            });
        }

        queueMicrotask(() => {
            setWorkDuration(settings.workDuration);
            setBreakDuration(settings.breakDuration);
            setIsTimerless(settings.isTimerless || false); // Load timerless setting

            // Load focus session color
            if (savedColor) setFocusColor(savedColor);

            // Only reset time left if we are NOT active and NOT paused (full duration)
            // This prevents resetting if we are PAUSED (isActive=false but timeLeft < duration)
            // If NOT active and NOT paused, try to sync settings
            if (!isActive && !isPaused && mode === 'work') {
                if (settings.isTimerless) {
                    setTimeLeft(0); // Start at 0 for count-up
                } else {
                    setTimeLeft(settings.workDuration * 60);
                }
            }
        });
    }, [mode, isActive, isPaused]);

    // Constant Sync Interval for Settings (Fixes "Always 25 mins")
    useEffect(() => {
        if (isActive || isPaused || mode !== 'work') return; // Only sync when work timer is idle and not paused
        const interval = setInterval(() => {
            const currentSettings = getTimerSettings();
            if (currentSettings) {
                if (currentSettings.isTimerless) {
                    // For timerless, ensure we stay at 0 if not active
                    if (timeLeft !== 0) setTimeLeft(0);
                } else {
                    const targetSeconds = currentSettings.workDuration * 60;
                    // If diff > 1 second (account for ticking mismatch, though idle shouldn't tick)
                    if (Math.abs(timeLeft - targetSeconds) > 1) {
                        setTimeLeft(targetSeconds);
                    }
                }
            }
        }, 1000);
        return () => clearInterval(interval);
    }, [isActive, mode, timeLeft]);

    // Initialize Worker
    useEffect(() => {
        workerRef.current = new Worker(new URL('../workers/timer.worker.js', import.meta.url));

        workerRef.current.onmessage = (e) => {
            if (e.data.type === 'tick') {
                if (endTimeRef.current || isTimerless) { // Allow tick if timerless (uses startTimeRef)
                    const now = Date.now();

                    // --- NEW ANALYTICS TRACKING ---
                    // Increment local accumulator if analytics is active
                    if (analyticsSessionIdRef.current) {
                        activeSecondsAccumulator.current += 1;
                        if (activeSecondsAccumulator.current >= 60) {
                            activeSecondsAccumulator.current -= 60;
                            updateActiveSessionMinute(analyticsSessionIdRef.current);
                        }
                    }

                    if (isTimerless) {
                        // COUNT UP MODE
                        // In count-up, startTimeRef holds the START time (adjusted for pauses)
                        // We calculate elapsed time
                        if (startTimeRef.current) {
                            const elapsed = Math.floor((now - startTimeRef.current) / 1000);
                            setTimeLeft(elapsed); // Positive number
                        }
                    } else {
                        // COUNT DOWN MODE
                        const diff = Math.ceil((endTimeRef.current - now) / 1000);

                        if (diff <= 0) {
                            // OVERTIME MODE
                            setIsOvertime(true);
                            setTimeLeft(diff); // Allow negative
                            // Do NOT call onComplete (manual stop required)
                        } else {
                            setTimeLeft(diff);
                        }
                    }
                }
            }
        };

        return () => {
            workerRef.current.terminate();
        };
    }, [isTimerless]);

    const audioRef = useRef(null);



    // Core Completion Logic
    const continueCompletion = useCallback(() => {
        setIsActive(false);
        setBlockingEnabled(false); // Stop blocking on complete
        setIsPaused(false);

        if (audioRef.current) {
            audioRef.current.play().catch(() => {
                new Notification('Study Timer', {
                    body: mode === 'work' ? 'Study session complete! Time for a break.' : 'Break over! Ready to focus?',
                });
            });
        }

        if (mode === 'work') {
            // Calculate total duration including overtime
            let finalMinutes = workDuration;
            if (isOvertime && timeLeft < 0) {
                finalMinutes += Math.abs(Math.ceil(timeLeft / 60));
            }

            addStudySession({
                subject: 'General Study',
                minutes: finalMinutes,
                type: 'focus'
            });

            setSessions((prev) => prev + 1);

            // Loop back to Work Mode (No automatic break)
            setTimeLeft(workDuration * 60);
            setIsOvertime(false); // Reset overtime state

            // Cleanup worker/state logic manually here
            if (workerRef.current) workerRef.current.postMessage({ command: 'stop' });
            endTimeRef.current = null;
            remainingTimeRef.current = null;

        } else {
            // Should not happen if break is removed, but for safety: ensure Work mode
            setMode('work');
            setTimeLeft(workDuration * 60);

            if (workerRef.current) workerRef.current.postMessage({ command: 'stop' });
            endTimeRef.current = null;
            remainingTimeRef.current = null;
        }
    }, [mode, workDuration, setBlockingEnabled, isOvertime, timeLeft]);

    const handleTimerComplete = useCallback(() => {
        // Honesty Check Interception
        if (honestyCheck && analyticsSessionId) {
            setPendingStopAction('COMPLETE');
            setShowHonestyDialog(true);
            return;
        }

        if (analyticsSessionId) {
            logAnalyticsEvent(analyticsSessionId, 'COMPLETE');
            finalizeAnalyticsSession(analyticsSessionId, activeSecondsAccumulator.current, 0);
            activeSecondsAccumulator.current = 0;
            setAnalyticsSessionId(null);
        }

        continueCompletion();
    }, [honestyCheck, analyticsSessionId, continueCompletion]);




    // Keep Ref updated
    useEffect(() => {
        onCompleteRef.current = handleTimerComplete;
    }, [handleTimerComplete]);

    // Analytics: Track Context Changes
    const prevContextRef = useRef(selectorConfig);

    useEffect(() => {
        // Only log change if we are actively in a session (running or paused)
        if (analyticsSessionId) {
            // console.log('[FocusTimer] Tracking Effect Run. Config:', selectorConfig); 
            // Helper to derive effective context based on toggles
            const getEffectiveContext = (config) => {
                const isEnabled = config.enabled;
                const isChapterMode = config.chapterTracking;

                return {
                    // If tracking disabled, we might want to log 'General Session' or similar? 
                    // For now, using null/empty IDs implies "General"
                    session: isEnabled ? config.session : 'general-session',
                    subject: isEnabled ? config.subject : 'general-subject',
                    chapter: (isEnabled && isChapterMode) ? config.chapter : 'general-chapter'
                };
            };

            const prev = prevContextRef.current;
            const current = selectorConfig;

            const prevEffective = getEffectiveContext(prev);
            const currentEffective = getEffectiveContext(current);

            // Check for differences in meaningful fields
            const isDiff = prevEffective.session !== currentEffective.session ||
                prevEffective.subject !== currentEffective.subject ||
                prevEffective.chapter !== currentEffective.chapter;

            if (isDiff) {
                console.log('[FocusTimer] CONTEXT CHANGE detected!');
                console.log('  Mode:', { enabled: current.enabled, chapterTracking: current.chapterTracking });
                console.log('  From (Effective):', prevEffective);
                console.log('  To   (Effective):', currentEffective);
                console.log('  Raw Config:', current);

                logAnalyticsEvent(analyticsSessionId, 'CONTEXT_CHANGE', {
                    newContext: currentEffective
                });
                prevContextRef.current = current;
            } else {
                // Debug: Log why it didn't trigger if we think it should
                // console.log('[FocusTimer] No Context Change detected. Prev:', prevEffective, 'Curr:', currentEffective); 
            }
        } else {
            // Keep ref synced even if not active, so we don't log stale changes on start
            prevContextRef.current = selectorConfig;
        }
    }, [selectorConfig, analyticsSessionId]);




    // Start/Stop Worker based on Active State
    useEffect(() => {
        if (isActive) {
            // -- STARTING / RESUMING --

            if (isTimerless) {
                // -- STARTING TIMERLESS (Count Up) --
                if (!startTimeRef.current) {
                    startTimeRef.current = Date.now() - (remainingTimeRef.current || 0);
                }
                remainingTimeRef.current = null;
                if (workerRef.current) workerRef.current.postMessage({ command: 'start', interval: 1000 });
            } else {
                // -- STARTING REGULAR (Count Down) --
                // Calculate Target from remaining precise time OR current timeLeft
                let msRemaining;
                if (remainingTimeRef.current !== null) {
                    msRemaining = remainingTimeRef.current;
                } else {
                    msRemaining = timeLeft * 1000;
                }

                const targetTime = Date.now() + msRemaining;
                endTimeRef.current = targetTime;
                remainingTimeRef.current = null; // Clear pause buffer

                if (workerRef.current) workerRef.current.postMessage({ command: 'start', interval: 1000 });
            }
        } else {
            // -- PAUSING / STOPPING --
            // Note: Capture logic moved to handlePause to avoid race conditions.
            // But if we stop via other means (e.g. mode change), we rely on cleanup.

            if (workerRef.current) workerRef.current.postMessage({ command: 'stop' });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isActive]); // Only re-run when active state changes, timeLeft is not a dependency for RESTARTING

    // Auto-start logic for Focus Window
    useEffect(() => {
        // Simple, robust check: If in focus mode and NOT active, start it.
        // We use a small timeout to ensure data/worker is ready.
        // CRITICAL: Do NOT auto-start if explicitly PAUSED.
        if (isFocusWindow && !isActive && !isPaused) {
            const timer = setTimeout(() => {
                // Check if we failed to block in the dashboard
                const blockingFailed = localStorage.getItem('orbit_blocking_failed');

                if (blockingFailed) {
                    localStorage.removeItem('orbit_blocking_failed');
                    setIsActive(true);
                    // Show error in window
                    alert("Could not Block Websites: Admin Permission Rejected");

                    // Analytics Auto-Start...
                    if (!analyticsSessionId) {
                        const sid = startAnalyticsSession({
                            session: selectorConfig.session,
                            subject: selectorConfig.subject,
                            chapter: selectorConfig.chapter
                        });
                        setAnalyticsSessionId(sid);
                    }
                } else if (localStorage.getItem('orbit_blocking_success')) {
                    // Success!
                    localStorage.removeItem('orbit_blocking_success');
                    setIsActive(true);
                    setBlockingEnabled(true);

                    // Show Success Dialog (if not dismissed)
                    const dismissed = localStorage.getItem('orbit_dismiss_success_dialog');
                    if (!dismissed) {
                        setShowSuccessDialog(true);
                    }

                    // Analytics Auto-Start
                    if (!analyticsSessionId) {
                        const sid = startAnalyticsSession({
                            session: selectorConfig.session,
                            subject: selectorConfig.subject,
                            chapter: selectorConfig.chapter
                        });
                        setAnalyticsSessionId(sid);
                    }
                } else {
                    // Normal Start (No flag set - likely restart or manual)
                    setIsActive(true);
                    setBlockingEnabled(true);

                    // Analytics Auto-Start
                    if (!analyticsSessionId) {
                        const sid = startAnalyticsSession({
                            session: selectorConfig.session,
                            subject: selectorConfig.subject,
                            chapter: selectorConfig.chapter
                        });
                        setAnalyticsSessionId(sid);
                    }
                }
            }, 500);
            return () => clearTimeout(timer);
        }
    }, [isFocusWindow, isActive, isPaused, setBlockingEnabled, analyticsSessionId, selectorConfig, isTimerless]); // Added isPaused and isTimerless to deps

    const toggleTimer = async () => {
        if (isProcessing) return; // Prevent double clicks
        setIsProcessing(true);

        let shouldResetProcessing = true; // Flag to control finally behavior

        try {
            if (isActive) {
                // PAUSE
                handlePause();
            } else {
                // START / RESUME
                if (isPaused) {
                    handleResume();
                    return;
                }

                // FRESH START
                if (isFocusWindow) {
                    // We are the focus window, start tracking
                    // 1. Enable Blocking FIRST (Wait for UAC)
                    try {
                        await setBlockingEnabled(true);
                        // Only if successful:
                        setIsActive(true);
                        const sid = startAnalyticsSession({
                            session: selectorConfig.session,
                            subject: selectorConfig.subject,
                            chapter: selectorConfig.chapter
                        });
                        setAnalyticsSessionId(sid);
                    } catch (e) {
                        // UAC Rejected or Failed: Do NOT start session
                        console.error("Start aborted:", e);
                    }
                } else {
                    // DASHBOARD: Launch Window
                    if (isRemoteSessionActive) {
                        // Remote Stop - processing state managed by session-status-changed listener
                        if (honestyCheck) {
                            setPendingStopAction('REMOTE_STOP');
                            setShowHonestyDialog(true);
                        } else {
                            await window.electron?.invoke('request-stop-session');
                            // DON'T reset isProcessing here - listener will do it when session ends
                            shouldResetProcessing = false;
                        }
                        return;
                    } else {
                        // STARTING SESSION
                        try {
                            // 1. Trigger Blocking / UAC *FIRST* (if required)
                            if (blockedSites.length > 0 && mode === 'work') {
                                try {
                                    await window.electron?.invoke('update-blocklist', blockedSites);
                                    await window.electron?.invoke('start-focus-mode');
                                    // Set Success Flag for Window
                                    localStorage.setItem('orbit_blocking_success', 'true');
                                } catch (e) {
                                    console.error("Blocking failed:", e);
                                    // Set Flag for Window
                                    localStorage.setItem('orbit_blocking_failed', 'true');
                                    // Proceed to open window anyway
                                }
                            }

                            // 2. Open Window (Always, unless some other catastrophic error)
                            await window.electron?.invoke('start-focus-session');

                        } catch (e) {
                            console.error("Failed to start session:", e);
                        }
                    }
                }
            }
        } finally {
            if (shouldResetProcessing) {
                setIsProcessing(false);
            }
        }
    };

    // Listen for session-ended (from Window Close)
    useEffect(() => {
        const unsubscribe = window.electron?.on('session-ended', () => {
            setIsActive(false);
            setBlockingEnabled(false);
            if (isFocusWindow) {
                // Should be closing soon
            }
        });
        return () => unsubscribe && unsubscribe();
    }, [isFocusWindow, setBlockingEnabled]);

    // NEW: Listen for Remote Stop Signal (from Dashboard)
    useEffect(() => {
        const unsubscribe = window.electron?.on('trigger-stop-session', () => {
            console.log('[FocusTimer] Received remote stop signal');
            handleStop();
        });
        const unsubscribeHonesty = window.electron?.on('trigger-honesty-completion', ({ isHonest }) => {
            console.log('[FocusTimer] Received remote honesty result:', isHonest);
            // Calculate penalty here in the Focus Window context
            const penaltyRatio = isHonest ? 0 : (honestyPenalty / 100);
            performStop(penaltyRatio);
        });
        return () => {
            unsubscribe && unsubscribe();
            unsubscribeHonesty && unsubscribeHonesty();
        };
    }, [handleStop, honestyPenalty, performStop]);

    // Advanced Identifier Engine
    const validateUrl = (input) => {
        if (!input.trim()) return false;
        let domain = input.toLowerCase().trim();
        domain = domain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
        const domainRegex = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;
        return domainRegex.test(domain);
    };

    const handleInputChange = (e) => {
        const val = e.target.value;
        setNewSiteInput(val);
        setIsValidUrl(validateUrl(val));
        if (urlError) setUrlError('');
    };

    const addSiteToBlocklist = (domain) => {
        const cleanDomain = domain.toLowerCase().trim().replace(/^https?:\/\//, '').replace(/\/$/, '');

        // INTERCEPT: If list is empty AND warning not dismissed
        if (blockedSites.length === 0 && !warningDismissed) {
            setPendingSite(cleanDomain);
            setShowBlockWarning(true);
            setAllowWarningClose(false); // Reset checkbox
            return;
        }

        if (!blockedSites.includes(cleanDomain)) {
            const newList = [...blockedSites, cleanDomain];
            setBlockedSites(newList);
            if (window.electron) {
                window.electron.invoke('update-blocklist', newList);
            }
        }
    };

    const handleAddInputSite = () => {
        if (!newSiteInput.trim()) return;
        if (!isValidUrl) {
            setUrlError('Invalid URL');
            return;
        }
        addSiteToBlocklist(newSiteInput);
        setNewSiteInput('');
        setIsValidUrl(false);
    };

    const handleRemoveSite = (site) => {
        const newList = blockedSites.filter(s => s !== site);
        setBlockedSites(newList);
        if (window.electron) {
            window.electron.invoke('update-blocklist', newList);
        }
    };

    const formatTime = (seconds) => {
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = seconds % 60;

        if (h > 0) {
            return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        }
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    };

    const progress = mode === 'work'
        ? ((workDuration * 60 - timeLeft) / (workDuration * 60)) * 100
        : ((breakDuration * 60 - timeLeft) / (breakDuration * 60)) * 100;

    // Helper to generate gradient colors from a base color
    const generateGradientStyle = (baseColor) => {
        // Convert hex to HSL for manipulation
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

        // Generate gradient: darker version -> slate -> shifted hue darker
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

    // Handle RGB Input Change
    const handleRgbChange = (channel, value) => {
        const currentRgb = hexToRgb(focusColor);
        const newRgb = { ...currentRgb, [channel]: parseInt(value) || 0 };
        const newHex = rgbToHex(newRgb.r, newRgb.g, newRgb.b);
        setFocusColor(newHex);
        setFocusSessionColor(newHex);
    };

    // Render Subject Selector Bar
    const handleCancelHonesty = () => {
        setShowHonestyDialog(false);
        setPendingStopAction(null);
        // Timer remains paused (user can resume manually)
    };

    const handleForceClose = () => {
        // Skip honesty check, assume success/honest (penalty 0), and close
        performStop(0);
    };

    // Custom Icon for Honesty Check: Double Tick
    const StudyHonestyIcon = ({ className }) => (
        <svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={className}
        >
            <path d="M18 6L7 17l-5-5" />
            <path d="m22 10l-7.5 7.5L13 16" />
        </svg>
    );

    // Shared Dialog Render Logic
    const renderDialogs = () => (
        <>
            {/* Honesty Check Modal - Portal to Body */}
            {showHonestyDialog && createPortal(
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-8 max-w-md w-full shadow-2xl scale-100 animate-in zoom-in-95 duration-200 text-center">
                        <div className="w-16 h-16 bg-green-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                            <StudyHonestyIcon className="text-green-500 w-8 h-8" />
                        </div>
                        <h2 className="text-2xl font-bold text-white mb-2">Did I Study Honestly throughout this Session?</h2>
                        <p className="text-zinc-400 mb-6">
                            Verify that you were focused and honest during this session.
                        </p>
                        <div className="flex flex-col gap-3">
                            <div className="grid grid-cols-2 gap-3">
                                <button
                                    onClick={() => handleHonestyResponse(false)}
                                    className="px-4 py-3 bg-red-600 hover:bg-red-500 text-white rounded-xl font-medium transition-colors"
                                >
                                    No, I didn't
                                </button>
                                <button
                                    onClick={() => handleHonestyResponse(true)}
                                    className="px-4 py-3 bg-green-600 hover:bg-green-500 text-white rounded-xl font-medium transition-colors"
                                >
                                    Yes, I did
                                </button>
                            </div>
                            <button
                                onClick={handleCancelHonesty}
                                className="px-4 py-2 text-sm text-zinc-300 hover:text-white transition-colors border border-white/10 rounded-lg hover:bg-white/5"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Close Warning Modal - Portal to Body */}
            {showCloseWarning && createPortal(
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-8 max-w-md w-full shadow-2xl scale-100 animate-in zoom-in-95 duration-200 text-center">
                        <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                            <AlertCircle size={32} className="text-red-500" />
                        </div>
                        <h2 className="text-2xl font-bold text-white mb-2">Active Session in Progress</h2>
                        <p className="text-zinc-400 mb-8">
                            Are you sure you want to stop this session?
                        </p>
                        <div className="grid grid-cols-2 gap-4">
                            <button
                                onClick={() => setShowCloseWarning(false)}
                                className="px-4 py-3 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl font-medium transition-colors border border-zinc-700"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={() => {
                                    setShowCloseWarning(false);
                                    handleForceClose(); // Skip Honesty, just Close
                                }}
                                className="px-4 py-3 bg-red-600 hover:bg-red-500 text-white rounded-xl font-medium transition-colors shadow-lg shadow-red-500/20"
                            >
                                Stop Session
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Success Modal - Portal to Body */}
            {showSuccessDialog && createPortal(
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-8 max-w-sm w-full shadow-2xl scale-100 animate-in zoom-in-95 duration-200 text-center">
                        <div className="w-16 h-16 bg-green-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                            <Check size={32} className="text-green-500" />
                        </div>
                        <h2 className="text-xl font-bold text-white mb-2">Websites Blocked</h2>
                        <p className="text-zinc-400 mb-6 text-sm">
                            Your Study Session is Protected.
                        </p>

                        <button
                            onClick={() => {
                                const checkbox = document.getElementById('dismiss-success');
                                if (checkbox && checkbox.checked) {
                                    localStorage.setItem('orbit_dismiss_success_dialog', 'true');
                                }
                                setShowSuccessDialog(false);
                            }}
                            className="w-full py-3 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl font-medium transition-colors mb-4"
                        >
                            Got it
                        </button>

                        <div className="flex items-center justify-center gap-2">
                            <input
                                type="checkbox"
                                id="dismiss-success"
                                className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-primary focus:ring-offset-zinc-900"
                            />
                            <label htmlFor="dismiss-success" className="text-xs text-zinc-500 select-none cursor-pointer">
                                Don't show again
                            </label>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Blocking Warning Modal */}
            {showBlockWarning && createPortal(
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-6 max-w-md w-full shadow-2xl scale-100 animate-in zoom-in-95 duration-200 text-center relative">
                        <button
                            onClick={() => {
                                setShowBlockWarning(false);
                                setPendingSite(null);
                            }}
                            className="absolute top-4 right-4 text-zinc-500 hover:text-white transition-colors"
                        >
                            <X size={20} />
                        </button>
                        <div className="w-16 h-16 bg-yellow-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
                            <AlertTriangle size={32} className="text-yellow-500" />
                        </div>
                        <h2 className="text-xl font-bold text-white mb-4">Please read carefully</h2>

                        <div className="text-sm text-zinc-300 space-y-3 mb-6 text-left bg-zinc-800/50 p-4 rounded-xl border border-zinc-700/50 max-h-80 overflow-y-auto pr-2 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-zinc-700/50 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-zinc-600">
                            <p>While this app is blocking websites, <strong className="text-white">do not turn off your PC or close the app suddenly.</strong></p>
                            <p>The blocking system works by temporarily changing the DNS server settings of your active network adapter. These settings can only be changed with Administrator permission. Because of this, a Windows permission prompt appears whenever you start or end a study session, so the app can apply or restore the DNS settings safely.</p>
                            <p>Normally, the app does not allow you to close it until it has safely restored your internet settings. This helps make sure your internet keeps working properly.</p>
                            <p>However, if the app is force-closed or the PC is shut down suddenly while a blocking session is running, the app may not get enough time to finish restoring the settings. When this happens, websites may stop loading and the internet may seem broken.</p>
                            <p className="text-white font-medium pt-2">If this happens, don’t worry.</p>
                            <p>Simply open the app again. The app will automatically check your internet settings and fix them before starting.</p>
                        </div>

                        <div className="flex items-center gap-3 mb-6 p-3 rounded-lg border border-zinc-700/50 hover:bg-zinc-800/30 transition-colors cursor-pointer" onClick={() => setAllowWarningClose(!allowWarningClose)}>
                            <div className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${allowWarningClose ? 'bg-primary border-primary' : 'border-zinc-500 bg-transparent'}`}>
                                {allowWarningClose && <Check size={14} className="text-white" />}
                            </div>
                            <span className="text-sm text-zinc-300 select-none">I Understand and Agree to Continue</span>
                        </div>

                        <div className="flex flex-col gap-3">
                            <button
                                onClick={() => {
                                    const checkbox = document.getElementById('dismiss-warning');
                                    if (checkbox && checkbox.checked) {
                                        setBlockWarningDismissed(true);
                                        setWarningDismissed(true);
                                    }

                                    // Add site
                                    if (pendingSite) {
                                        if (!blockedSites.includes(pendingSite)) {
                                            const newList = [...blockedSites, pendingSite];
                                            setBlockedSites(newList);
                                            if (window.electron) window.electron.invoke('update-blocklist', newList);
                                        }
                                    }
                                    setShowBlockWarning(false);
                                    setPendingSite(null);
                                }}
                                disabled={!allowWarningClose}
                                className={`w-full py-3 rounded-xl font-medium transition-all ${allowWarningClose ? 'bg-primary hover:bg-blue-600 text-white shadow-lg shadow-blue-500/20' : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'}`}
                            >
                                OK
                            </button>

                            <div className="flex items-center justify-center gap-2 mt-2">
                                <input
                                    type="checkbox"
                                    id="dismiss-warning"
                                    className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-primary focus:ring-offset-zinc-900"
                                />
                                <label htmlFor="dismiss-warning" className="text-xs text-zinc-500 select-none cursor-pointer">
                                    Don't show again
                                </label>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </>
    );

    const renderSubjectSelector = () => {
        if (!selectorConfig.enabled) return null;

        const sessions = syllabusConfig.classes || [];

        // Find current selections
        const currentSession = sessions.find(c => c.id === selectorConfig.session);
        const currentSubject = currentSession?.subjects?.find(s => s.id === selectorConfig.subject);

        // Get Chapters
        const chapters = syllabusData?.[selectorConfig.session]?.[selectorConfig.subject] || [];
        const currentChapter = chapters.find(c => c.id === selectorConfig.chapter);

        // Derive options
        const sessionOptions = sessions;


        const subjectOptions = currentSession?.subjects || [];
        const chapterOptions = chapters;

        // Common Styles
        const pillClass = "relative flex items-center bg-white/10 hover:bg-white/20 border border-white/10 rounded-full px-4 py-1.5 transition-all text-sm font-medium cursor-pointer group/pill";
        const textClass = "font-medium text-white px-1";

        // Helper Renderers
        const renderChapterPill = () => (
            chapterOptions.length > 0 ? (
                <>
                    <button
                        ref={chapterButtonRef}
                        onClick={() => {
                            if (!showChapterDropdown && chapterButtonRef.current) {
                                const rect = chapterButtonRef.current.getBoundingClientRect();
                                setChapterMenuPos({ top: rect.bottom + 8, left: rect.left });
                            }
                            setShowChapterDropdown(!showChapterDropdown);
                        }}
                        className={`${pillClass} ${showChapterDropdown ? 'bg-white/20 ring-1 ring-white/20' : ''}`}
                    >
                        <span className="mr-2 max-w-[150px] truncate">{currentChapter?.name || 'Select Chapter'}</span>
                        <ChevronDown size={14} className={`opacity-50 transition-transform duration-200 ${showChapterDropdown ? 'rotate-180 opacity-100' : ''}`} />
                    </button>

                    {showChapterDropdown && createPortal(
                        <div
                            ref={chapterMenuRef}
                            style={{
                                position: 'fixed',
                                top: chapterMenuPos.top,
                                left: chapterMenuPos.left,
                            }}
                            className="w-72 bg-zinc-900 border border-white/10 rounded-xl shadow-2xl overflow-hidden z-[9999] animate-in fade-in zoom-in-95 duration-200 backdrop-blur-xl bg-black/80"
                        >
                            <div className="max-h-[250px] overflow-y-auto py-2 custom-scrollbar scroll-smooth">
                                {chapterOptions.map(ch => (
                                    <button
                                        key={ch.id}
                                        onClick={() => {
                                            updateSelector({ chapter: ch.id, chapterTracking: true, enabled: true });
                                            setShowChapterDropdown(false);
                                        }}
                                        className={`w-full text-left px-4 py-2.5 text-sm transition-all hover:bg-white/10 flex items-center justify-between group ${selectorConfig.chapter === ch.id ? 'text-primary bg-primary/5 font-semibold' : 'text-white/70'}`}
                                    >
                                        <span className="truncate">{ch.name}</span>
                                        {selectorConfig.chapter === ch.id && <Check size={14} className="text-primary" />}
                                    </button>
                                ))}
                            </div>
                        </div>,
                        document.body
                    )}
                </>
            ) : (
                <span className={textClass}>No Chapters</span>
            )
        );

        const renderSubjectPill = () => (
            subjectOptions.length > 1 ? (
                <div className={pillClass}>
                    <select
                        value={selectorConfig.subject}
                        onChange={(e) => {
                            const newSub = e.target.value;
                            // Reset chapter to first available in new subject
                            const newChaps = syllabusData?.[selectorConfig.session]?.[newSub] || [];
                            updateSelector({ subject: newSub, chapter: newChaps[0]?.id || '', enabled: true });
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    >
                        {subjectOptions.map(sub => (
                            <option key={sub.id} value={sub.id} className="bg-zinc-900 text-white">{sub.name}</option>
                        ))}
                    </select>
                    <span className="mr-2">{currentSubject?.name || 'Select Subject'}</span>
                    <ChevronDown size={14} className="opacity-50 group-hover/pill:opacity-100 transition-opacity" />
                </div>
            ) : (
                <span className={textClass}>{currentSubject?.name || selectorConfig.subject}</span>
            )
        );

        const renderSessionPill = () => (
            sessionOptions.length > 1 ? (
                <div className={pillClass}>
                    <select
                        value={selectorConfig.session}
                        onChange={(e) => {
                            const newSessionId = e.target.value;
                            const newClass = sessions.find(c => c.id === newSessionId);
                            const newSubs = newClass?.subjects || [];

                            // Auto-select valid subject
                            const stillValid = newSubs.find(s => s.id === selectorConfig.subject);
                            const nextSubject = stillValid ? selectorConfig.subject : (newSubs[0]?.id || '');

                            // Reset chapter
                            const newChaps = syllabusData?.[newSessionId]?.[nextSubject] || [];

                            updateSelector({ session: newSessionId, subject: nextSubject, chapter: newChaps[0]?.id || '', enabled: true });
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    >
                        {sessionOptions.map(sess => (
                            <option key={sess.id} value={sess.id} className="bg-zinc-900 text-white">{sess.name}</option>
                        ))}
                    </select>
                    <span className="mr-2">{currentSession?.name || selectorConfig.session}</span>
                    <ChevronDown size={14} className="opacity-50 group-hover/pill:opacity-100 transition-opacity" />
                </div>
            ) : (
                <span className={textClass}>{currentSession?.name || selectorConfig.session}</span>
            )
        );

        const isChapterMode = selectorConfig.chapterTracking;

        // SMART TEXT: Determine what to show based on available data
        const hasSubjects = subjectOptions.length > 0;
        const hasChapters = chapterOptions.length > 0;

        return (
            <div className={`absolute bottom-[35%] left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 text-white/90 bg-black/30 backdrop-blur-md px-8 py-3 rounded-full border border-white/10 shadow-xl animate-in slide-in-from-bottom-4 fade-in duration-500 whitespace-nowrap max-w-[90vw] overflow-visible`}>
                <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pb-1 -mb-1 mask-linear-fade flex-1">
                    <span className="text-base font-light tracking-wide text-white/60 flex-shrink-0">I am now Studying</span>

                    {!hasSubjects ? (
                        // Case 1: No subjects → "I am now Studying <Session> Content"
                        <>
                            {renderSessionPill()}
                            <span className="text-base font-light tracking-wide text-white/70 flex-shrink-0">Content</span>
                        </>
                    ) : !hasChapters || !isChapterMode ? (
                        // Case 2: No chapters OR chapter tracking disabled → "I am now Studying <Subject> of <Session>"
                        <>
                            {renderSubjectPill()}
                            <span className="text-base font-light tracking-wide text-white/60 flex-shrink-0">of</span>
                            {renderSessionPill()}
                        </>
                    ) : (
                        // Case 3: Full hierarchy → "I am now Studying <Chapter> of <Session>, <Subject>"
                        <>
                            {renderChapterPill()}
                            <span className="text-base font-light tracking-wide text-white/60 flex-shrink-0">of</span>
                            {renderSessionPill()}
                            <span className="text-base font-light tracking-wide text-white/60 flex-shrink-0">,</span>
                            {renderSubjectPill()}
                        </>
                    )}
                </div>

                {/* Info Tooltip */}
                <div className="relative group ml-1 pt-0.5 flex-shrink-0">
                    <Info size={14} className="opacity-40 group-hover:opacity-100 cursor-default transition-opacity" />
                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 w-64 p-3 bg-black/90 backdrop-blur-xl rounded-xl text-xs text-white/70 text-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-white/10 shadow-2xl z-50 whitespace-normal">
                        Any Changes in Sessions or their Subjects and Chapters can be made in the Syllabus section of the App
                        <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-4 border-transparent border-t-black/90"></div>
                    </div>
                </div>
                <audio ref={audioRef} src="data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBh1y0fDTgjMGHm7A7+OZUQ0PVqnn7bllHgU3k9jxy3IqBSN90fDaj0IJGGC17+ehUxELUp/i8adcGAg+ltryxHUpCCJ40fDajkAPE1+367NpIAU3ktjw0XQrBXnF8N+QQQYNW7Tp7KhabggvgtLvx3coBiFv0vDajkAOGWW57+CYUwwQU6bi8ql" />
            </div>
        );
    };

    // Handle color change
    const handleColorChange = (e) => {
        const newColor = e.target.value;
        setFocusColor(newColor);
        setFocusSessionColor(newColor);
    };

    // RENDER: Focus Window Mode
    if (isFocusWindow) {
        return (
            <div
                className={`fixed inset-0 z-50 flex flex-col items-center justify-center text-white overflow-hidden transition-all duration-700 ${isPaused ? 'grayscale brightness-75' : ''}`}
                style={generateGradientStyle(focusColor)}
            >
                <BreathingCircle isPaused={isPaused} />
                {renderSubjectSelector()}

                {/* Control Bar - Bottom Center */}
                <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-40 flex items-center gap-6 animate-in slide-in-from-bottom-8 fade-in duration-700">

                    {/* Take a Break replaces the old Pause icon */}
                    {!isPaused ? (
                        <button
                            onClick={handlePause}
                            disabled={!isActive}
                            className={`group relative flex items-center gap-2 px-4 py-2.5 rounded-full backdrop-blur-md border border-white/10 shadow-2xl transition-all duration-300 ${
                                !isActive
                                    ? 'bg-white/5 opacity-50 cursor-not-allowed'
                                    : 'bg-white/10 hover:bg-white/20 hover:scale-105 active:scale-95'
                            }`}
                            title="Take a Break"
                        >
                            <Coffee size={18} className="text-white/80" />
                            <span className="text-xs font-semibold tracking-widest uppercase text-white/80">Take a Break</span>
                        </button>
                    ) : (
                        <button
                            onClick={handleResume}
                            className="group relative flex items-center justify-center w-16 h-16 rounded-full bg-white text-black shadow-[0_0_40px_rgba(255,255,255,0.3)] hover:scale-105 active:scale-95 transition-all duration-300"
                            title="Resume Session"
                        >
                            <Play size={28} className="fill-black ml-1" />
                            <div className="absolute inset-0 rounded-full border border-white/50 animate-ping opacity-20"></div>
                        </button>
                    )}

                    {/* Stop Button - Direct Close */}
                    <button
                        onClick={handleStop}
                        className="group relative flex items-center justify-center w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 backdrop-blur-md hover:bg-red-500/20 hover:border-red-500/40 hover:scale-105 active:scale-95 transition-all duration-300"
                        title="End Session"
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
                    title="Window Settings"
                >
                    <SettingsIcon
                        size={22}
                        className={`transition-all duration-300 ${showFocusSettings ? 'rotate-90 opacity-100' : 'opacity-50 hover:opacity-100'
                            }`}
                    />
                </button>

                {renderDialogs()}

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
                                        title="Choose window color"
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
                                        className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-2 text-center text-sm font-mono focus:outline-none focus:border-white/30 focus:bg-white/10 transition-all hover:bg-white/10"
                                    />
                                </div>
                            ))}
                        </div>

                        {/* Feature Toggles */}
                        <div className="mt-6 pt-4 border-t border-white/10 space-y-4">
                            {/* Syllabus Tracking */}
                            <div className="flex items-center justify-between group/syllabus relative">
                                <div className="flex items-center gap-1.5 cursor-default">
                                    <span className="text-[10px] text-white/60 uppercase tracking-widest font-bold">Syllabus Tracking</span>
                                    <Info size={11} className="text-white/40 group-hover/syllabus:text-white/80 transition-colors cursor-default" />
                                </div>
                                {/* Recommendation Tooltip */}
                                <div className="absolute bottom-full left-0 mb-2 w-56 p-2 bg-zinc-900 border border-zinc-700 rounded-lg text-[10px] text-zinc-300 leading-relaxed shadow-xl opacity-0 translate-y-1 group-hover/syllabus:opacity-100 group-hover/syllabus:translate-y-0 transition-all pointer-events-none z-50">
                                    It is highly recommended to keep the Syllabus and the Chapterwise Tracking Enabled to precisely track your study pattern
                                </div>
                                <button
                                    onClick={() => updateSelector({ enabled: !selectorConfig.enabled })}
                                    className={`w-8 h-4 rounded-full transition-colors relative ${selectorConfig.enabled ? 'bg-teal-500' : 'bg-white/10'}`}
                                    title={selectorConfig.enabled ? "Enabled" : "Disabled"}
                                >
                                    <div className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-transform shadow-sm ${selectorConfig.enabled ? 'translate-x-4' : ''}`} />
                                </button>
                            </div>

                            {/* Chapter-Wise Tracking (Sub-menu) */}
                            {selectorConfig.enabled && (
                                <div className="flex items-center justify-between pl-3 border-l-2 border-white/10 ml-1 relative group/chapter">
                                    <div className="flex items-center gap-1.5 cursor-default">
                                        <span className={`text-[10px] uppercase tracking-widest font-bold ${(syllabusData?.[selectorConfig.session]?.[selectorConfig.subject] || []).length === 0 ? 'text-white/30' : 'text-white/60'}`}>Chapter-Wise</span>
                                    </div>
                                    <button
                                        onClick={() => {
                                            const chapters = syllabusData?.[selectorConfig.session]?.[selectorConfig.subject] || [];
                                            if (chapters.length > 0) {
                                                updateSelector({ chapterTracking: !selectorConfig.chapterTracking });
                                            }
                                        }}
                                        disabled={(syllabusData?.[selectorConfig.session]?.[selectorConfig.subject] || []).length === 0}
                                        className={`w-8 h-4 rounded-full transition-colors relative ${(syllabusData?.[selectorConfig.session]?.[selectorConfig.subject] || []).length === 0
                                            ? 'bg-white/5 cursor-not-allowed opacity-40'
                                            : selectorConfig.chapterTracking ? 'bg-teal-500' : 'bg-white/10'
                                            }`}
                                        title={
                                            (syllabusData?.[selectorConfig.session]?.[selectorConfig.subject] || []).length === 0
                                                ? 'No chapters available for this subject'
                                                : (selectorConfig.chapterTracking ? 'Enabled' : 'Disabled')
                                        }
                                    >
                                        <div className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-transform shadow-sm ${selectorConfig.chapterTracking && (syllabusData?.[selectorConfig.session]?.[selectorConfig.subject] || []).length > 0 ? 'translate-x-4' : ''
                                            }`} />
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* Minimal Timer Overlay */}
                <div className={`z-10 text-center pointer-events-none mb-24 select-none transition-all duration-500 ${isPaused ? 'opacity-40 grayscale' : ''}`}>
                    <div className="text-8xl font-light tracking-wider font-mono opacity-90 mb-6 drop-shadow-lg">
                        {formatTime(isOvertime ? Math.abs(timeLeft) : timeLeft)}
                    </div>
                    <div className="text-xs font-medium opacity-40 uppercase tracking-[0.3em] flex items-center justify-center gap-4">
                        {isPaused ? (
                            <span className="font-bold text-white tracking-[0.8em] animate-pulse">PAUSED</span>
                        ) : (
                            isTimerless ? 'STUDIED' : (isOvertime ? 'STUDIED EXTRA' : (mode === 'work' ? null : 'BREAK'))
                        )}
                    </div>
                </div>



            </div >
        );
    }

    // RENDER: Dashboard Mode
    return (
        <div className="p-8 max-w-4xl mx-auto">
            <div className="mb-8 flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold mb-2 flex items-center gap-3">
                        <StudyIcon size={32} />
                        Study Timer
                    </h1>
                    <p className="text-secondary">Track your study sessions and breaks</p>
                </div>
            </div>

            {/* REMOVED: Old Duration Input Block */}

            <div className="bg-surface border border-zinc-800 rounded-xl p-12 mb-8 transition-all duration-300">
                <div className="text-center">
                    <div className="relative w-64 h-64 mx-auto mb-8">
                        <svg className="transform -rotate-90 w-64 h-64">
                            <circle
                                cx="128"
                                cy="128"
                                r="120"
                                stroke="currentColor"
                                strokeWidth="8"
                                fill="transparent"
                                className="text-zinc-800"
                            />
                            <circle
                                cx="128"
                                cy="128"
                                r="120"
                                stroke="currentColor"
                                strokeWidth="8"
                                fill="transparent"
                                strokeDasharray={2 * Math.PI * 120}
                                strokeDashoffset={2 * Math.PI * 120 * (1 - progress / 100)}
                                className={isBlocking ? 'text-green-500' : 'text-primary'}
                                style={{ transition: 'stroke-dashoffset 1s linear' }}
                            />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                            <div className={`text-6xl font-bold mb-2 transition-all ${Math.abs(timeLeft) >= 3600 ? 'text-5xl' : ''}`}>
                                {(isTimerless && !isActive && !isPaused && timeLeft === 0)
                                    ? (
                                        <div className="flex flex-col items-center gap-1 leading-none">
                                            <span className="text-xl font-light text-white/50 tracking-[0.1em]">As much as</span>
                                            <span className="text-4xl font-bold text-white uppercase tracking-tight">I Can</span>
                                        </div>
                                    )
                                    : formatTime(isOvertime || isTimerless ? Math.abs(timeLeft) : timeLeft)
                                }
                            </div>
                            <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 opacity-60">
                                {isPaused ? (
                                    <span className="text-white animate-pulse">PAUSED</span>
                                ) : (
                                    isTimerless
                                        ? (isActive ? 'STUDIED' : null)
                                        : (isOvertime ? 'Studied Extra' : (mode === 'work' ? null : 'Break'))
                                )}
                            </div>

                            {/* New Edit Button */}
                            {!isActive && !isPaused && (
                                <div className="relative">
                                    <button
                                        onClick={() => {
                                            // Initialize with current duration
                                            setTempHours(Math.floor(workDuration / 60));
                                            setTempMinutes(workDuration % 60);
                                            setShowDurationPicker(true);
                                        }}
                                        className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 hover:text-primary transition-all hover:scale-105 active:scale-95"
                                        title="Edit Duration"
                                    >
                                        Edit
                                    </button>

                                    {/* Duration Picker Popover */}
                                    {showDurationPicker && (
                                        <div className="absolute top-full left-1/2 -translate-x-1/2 mt-3 bg-zinc-900 border border-zinc-700 rounded-xl p-4 shadow-2xl z-50 w-64 animate-in fade-in zoom-in-95 duration-200">
                                            <h4 className="text-sm font-medium text-zinc-400 mb-3 uppercase tracking-wider text-center">Set Duration</h4>

                                            {/* Segmented Control */}
                                            <div className="flex p-1 bg-zinc-800 rounded-lg mb-4">
                                                <button
                                                    onClick={() => setIsTimerless(false)}
                                                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${!isTimerless ? 'bg-zinc-700 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-300'}`}
                                                >
                                                    Fixed
                                                </button>
                                                <button
                                                    onClick={() => setIsTimerless(true)}
                                                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${isTimerless ? 'bg-primary text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-300'}`}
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
                                                            className="w-16 bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-center text-xl font-bold focus:outline-none focus:border-primary"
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
                                                            className="w-16 bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-center text-xl font-bold focus:outline-none focus:border-primary"
                                                        />
                                                        <span className="text-[10px] text-zinc-500 mt-1 uppercase">Mins</span>
                                                    </div>
                                                </div>
                                            )}

                                            <div className="grid grid-cols-2 gap-2">
                                                <button
                                                    onClick={() => {
                                                        setShowDurationPicker(false);
                                                        // Reset toggle visual if cancelled? 
                                                        // Actually, we should probably reset isTimerless to saved settings too if cancelled.
                                                        const settings = getTimerSettings();
                                                        setIsTimerless(settings.isTimerless || false);
                                                    }}
                                                    className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-sm text-zinc-300 transition-colors"
                                                >
                                                    Cancel
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        const totalMins = (tempHours * 60) + tempMinutes;
                                                        // For timerless, we don't need positive duration validation
                                                        if (isTimerless || totalMins > 0) {
                                                            setWorkDuration(totalMins);

                                                            if (isTimerless) {
                                                                setTimeLeft(0);
                                                            } else {
                                                                setTimeLeft(totalMins * 60);
                                                            }

                                                            setTimerSettings({ workDuration: totalMins, isTimerless });
                                                            setShowDurationPicker(false);
                                                        }
                                                    }}
                                                    className="px-3 py-2 bg-primary hover:bg-blue-600 rounded-lg text-sm text-white font-medium transition-colors"
                                                >
                                                    Save
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {isActive && mode === 'work' && isBlocking && (
                                <div className="flex items-center gap-1 text-green-500 text-sm font-medium animate-pulse mt-2">
                                    <Shield size={14} />
                                    <span>Protected</span>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="text-lg text-secondary mb-8">
                        Sessions Completed: {sessions}
                    </div>

                    <div className="flex gap-4 justify-center flex-wrap items-center">
                        {!isActive && !isPaused && !isRemoteSessionActive ? (
                            <>
                                <div className="bg-primary hover:bg-blue-600 rounded-full p-1.5 flex items-center gap-2 pr-8 shadow-sm transition-all duration-300 group hover:scale-[1.02]">
                                    {/* Circular Settings Button inside the pill */}
                                    <button
                                        onClick={(e) => { e.stopPropagation(); setShowProperties(!showProperties); }}
                                        style={{ 
                                            backgroundColor: showProperties ? '#59239B' : '#1e40af',
                                            borderColor: showProperties ? '#59239B33' : 'transparent'
                                        }}
                                        className="w-10 h-10 rounded-full flex items-center justify-center transition-all hover:bg-white/30 active:scale-90 border"
                                        title="Session Properties"
                                    >
                                        <SettingsIcon size={24} className="text-black" />
                                    </button>

                                    {/* Main Start Action */}
                                    <button
                                        onClick={toggleTimer}
                                        disabled={isProcessing}
                                        className="flex items-center text-black outline-none pl-2 py-1"
                                    >
                                        <div className="flex flex-col items-start leading-tight">
                                            <span className="text-lg font-bold tracking-wider">Start Study Session</span>
                                            {blockedSites.length > 0 && mode === 'work' && (
                                                <span className="text-[10px] opacity-80 font-normal uppercase tracking-wider">
                                                    Requires Admin Approval
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                </div>

                                {/* Live Study Room Buttons */}
                                <div className="flex gap-4">
                                    <button
                                        onClick={handleEnterLiveStudy}
                                        className="h-[52px] bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/50 hover:border-zinc-600 rounded-full px-8 shadow-sm transition-all duration-300 hover:scale-[1.02] flex items-center gap-2 group text-white font-medium text-lg leading-tight"
                                    >
                                        <div className="flex flex-col items-start">
                                            <span className="font-bold tracking-wider text-[15px]">Enter Live Study Room</span>
                                            <span className="text-[9px] opacity-75 font-normal uppercase tracking-wider">
                                                Join an existing session
                                            </span>
                                        </div>
                                    </button>
                                    
                                    <button
                                        onClick={() => {
                                            setLiveStudyMode('START');
                                            setLiveStudyRoomName(`${getFirstName()}'s Study Session`);
                                            setShowLiveStudyModal(true);
                                        }}
                                        className="h-[52px] bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/50 hover:border-zinc-600 rounded-full px-8 shadow-sm transition-all duration-300 hover:scale-[1.02] flex items-center gap-2 group text-white font-medium text-lg leading-tight"
                                    >
                                        <div className="flex flex-col items-start">
                                            <span className="font-bold tracking-wider text-[15px]">Start Live Study Room</span>
                                            <span className="text-[9px] opacity-75 font-normal uppercase tracking-wider">
                                                No Logging & No Blocking
                                            </span>
                                        </div>
                                    </button>
                                </div>
                            </>
                        ) : (
                            /* Active / Paused / Remote States */
                            <div className="flex gap-4 items-center flex-wrap justify-center">
                                <button
                                    onClick={toggleTimer}
                                    disabled={isProcessing}
                                    className={`px-10 py-3 rounded-full transition-all duration-300 flex items-center gap-4 text-white shadow-sm h-12 ${isActive
                                        ? 'bg-zinc-700 hover:bg-zinc-600'
                                        : (isRemoteSessionActive ? 'bg-red-600 hover:bg-red-500' : 'bg-primary hover:bg-blue-600')
                                        } ${isProcessing ? 'opacity-50 cursor-wait' : 'hover:scale-[1.02] active:scale-95'}`}
                                >
                                    {isProcessing ? (
                                        <div className="flex items-center gap-3 text-lg font-medium">
                                            <div className="w-5 h-5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                            Processing...
                                        </div>
                                    ) : isActive ? (
                                        <div className="text-lg font-medium">Pause</div>
                                    ) : (
                                        <div className="flex flex-col items-start leading-tight">
                                            <span className="text-lg font-medium">
                                                {isPaused ? 'Resume Session' : (isRemoteSessionActive ? 'Stop Session' : 'Start Session')}
                                            </span>
                                            {(isRemoteSessionActive && isBlocking && mode === 'work') && (
                                                <span className="text-[10px] opacity-80 font-normal uppercase tracking-wider">
                                                    Requires Admin Approval
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </button>

                                {(isActive || isPaused) && (
                                    <button
                                        onClick={handleStop}
                                        disabled={isProcessing}
                                        className={`px-10 py-3 rounded-full transition-all duration-300 text-white shadow-sm h-12 ${isProcessing ? 'bg-red-800 cursor-wait' : 'bg-red-600 hover:bg-red-500 hover:scale-[1.02] active:scale-95'}`}
                                    >
                                        <div className="flex flex-col items-start leading-tight">
                                            <span className="text-lg font-medium">{isProcessing ? 'Processing...' : 'End Session'}</span>
                                            {!isProcessing && !isRemoteSessionActive && isBlocking && mode === 'work' && (
                                                <span className="text-[10px] opacity-80 font-normal uppercase tracking-wider">
                                                    Requires Admin Approval
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                )}

                                <button
                                    onClick={() => setShowProperties(!showProperties)}
                                    style={{ 
                                        backgroundColor: !showProperties ? '#59239B' : '#3f3f46',
                                        borderColor: !showProperties ? '#59239B33' : '#52525b',
                                        color: '#000'
                                    }}
                                    className={`w-12 h-12 rounded-full transition-all duration-300 flex items-center justify-center border shadow-sm ${showProperties ? 'shadow-inner' : 'hover:scale-105'}`}
                                    title="Session Properties"
                                >
                                    <SettingsIcon size={26} className={!showProperties ? "text-black" : "text-white"} />
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Session Properties Configuration Box */}
                    {showProperties && (
                        <div className="mt-8 mx-auto max-w-3xl text-left animate-in slide-in-from-top-2">
                            <div className={`bg-zinc-900/60 backdrop-blur-xl border border-zinc-800/80 rounded-2xl p-8 relative transition-all duration-300 shadow-[0_20px_50px_rgba(0,0,0,0.5)] ${isActive || isRemoteSessionActive ? 'opacity-40 pointer-events-none select-none grayscale-[0.5]' : ''}`}>
                                {(isActive || isRemoteSessionActive) && (
                                    <div className="absolute inset-0 z-20 flex items-center justify-center">
                                        <div className="bg-zinc-900/90 text-zinc-200 px-4 py-2.5 rounded-xl text-sm font-medium border border-zinc-700/50 shadow-2xl backdrop-blur-md flex items-center gap-2">
                                            <AlertCircle size={16} className="text-yellow-500" />
                                            Stop active session to configure
                                        </div>
                                    </div>
                                )}
                                <h3 className="text-lg font-semibold mb-6 flex items-center gap-2 text-zinc-100">
                                    <Shield size={18} style={{ color: '#59239B' }} />
                                    Session Properties
                                </h3>

                                <div className="space-y-4">
                                    {/* Website Blocker Section */}
                                    <div 
                                        style={{ backgroundColor: '#00FF400d', borderColor: '#00FF4033' }}
                                        className="border rounded-xl p-5 relative overflow-hidden"
                                    >
                                        <div style={{ backgroundColor: '#00FF400d' }} className="absolute top-0 right-0 w-32 h-32 rounded-full blur-3xl -mr-10 -mt-10 pointer-events-none"></div>
                                        <label className="text-sm font-medium mb-2 flex items-center gap-2 text-white">
                                            <span>Website Blocker</span>
                                            <span 
                                                style={{ backgroundColor: isBlocking ? '#22c55e33' : '#00FF404d', color: isBlocking ? '#4ade80' : '#00FF40' }}
                                                className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
                                            >
                                                {isBlocking ? 'Active' : 'Inactive'}
                                            </span>
                                            <span className="text-white/60 font-normal ml-auto text-xs whitespace-nowrap">
                                                ({isBlocking ? `Currently Blocking ${blockedSites.length} Sites` : `${blockedSites.length} Sites to be Blocked`})
                                            </span>
                                        </label>
                                        <p className="text-xs mb-4 relative z-10 text-white/40">These sites will be inaccessible during the Study Session.</p>

                                        <div className="flex items-center gap-2 mb-1">
                                            {/* Presets Row (Left) - Scrollable */}
                                            <div className="relative flex-1 group/presets overflow-hidden">
                                                {/* Left Arrow */}
                                                <button 
                                                    onClick={() => scrollPresets('left')}
                                                    className="absolute left-0 top-0 bottom-0 z-20 w-8 bg-gradient-to-r from-zinc-900 to-transparent flex items-center justify-start text-white/40 hover:text-white transition-all opacity-0 group-hover/presets:opacity-100"
                                                >
                                                    <ChevronLeft size={20} />
                                                </button>

                                                <div 
                                                    ref={presetsScrollRef}
                                                    className="flex gap-2 overflow-x-auto scroll-smooth no-scrollbar [&::-webkit-scrollbar]:h-0"
                                                >
                                                    {PRESETS.map(site => (
                                                        <button
                                                            key={site}
                                                            onClick={() => addSiteToBlocklist(site)}
                                                            className="h-10 flex items-center px-4 text-xs bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700/50 rounded-lg text-zinc-100 transition-all active:scale-95 whitespace-nowrap shrink-0 border"
                                                        >
                                                            {site}
                                                        </button>
                                                    ))}
                                                </div>

                                                {/* Right Arrow */}
                                                <button 
                                                    onClick={() => scrollPresets('right')}
                                                    className="absolute right-0 top-0 bottom-0 z-20 w-8 bg-gradient-to-l from-zinc-900 to-transparent flex items-center justify-end text-white/40 hover:text-white transition-all opacity-0 group-hover/presets:opacity-100"
                                                >
                                                    <ChevronRight size={20} />
                                                </button>
                                            </div>

                                            <div className="relative w-64 shrink-0 z-10">
                                                <div className="flex gap-2 h-10">
                                                    <div className="relative flex-1 h-full flex items-center">
                                                        <Globe size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${isValidUrl ? 'text-green-500' : 'text-zinc-500'}`} />
                                                        <input
                                                            type="text"
                                                            value={newSiteInput}
                                                            onChange={handleInputChange}
                                                            onKeyDown={(e) => e.key === 'Enter' && handleAddInputSite()}
                                                            placeholder="example.com"
                                                            className="w-full h-full pl-10 pr-4 bg-zinc-900 border border-zinc-700/50 rounded-lg focus:outline-none focus:border-zinc-500 text-sm text-zinc-100 placeholder:opacity-30 transition-colors leading-none"
                                                        />
                                                    </div>
                                                    <button
                                                        onClick={handleAddInputSite}
                                                        className={`h-full aspect-square flex items-center justify-center rounded-lg transition-colors border ${isValidUrl ? 'bg-green-600 hover:bg-green-500 border-green-500 text-white' : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-400'} `}
                                                    >
                                                        <Plus size={18} />
                                                    </button>
                                                </div>
                                                {urlError && (
                                                    <div className="absolute -bottom-6 left-0 flex items-center gap-1 text-red-400 text-xs animate-in fade-in slide-in-from-top-1">
                                                        <AlertCircle size={12} />
                                                        <span>{urlError}</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {blockedSites.length > 0 && (
                                            <div 
                                                className="flex flex-wrap gap-2 min-h-[40px] p-2 bg-zinc-900 border border-zinc-800 rounded-lg mt-4 relative z-10"
                                            >
                                                {blockedSites.map((site) => (
                                                    <div key={site} 
                                                        className="px-3 py-1 bg-zinc-800 border border-zinc-700 rounded-full flex items-center gap-2 group"
                                                    >
                                                        <span className="text-xs text-zinc-100">{site}</span>
                                                        <button
                                                            onClick={() => handleRemoveSite(site)}
                                                            className="text-zinc-500 hover:text-red-400 transition-colors"
                                                        >
                                                            <X size={12} />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    {/* Honesty Check Section */}
                                    <div 
                                        style={{ backgroundColor: '#EAFF000d', borderColor: '#EAFF0033' }}
                                        className="border rounded-xl p-5 relative overflow-hidden"
                                    >
                                        <div style={{ backgroundColor: '#EAFF000d' }} className="absolute top-0 right-0 w-32 h-32 rounded-full blur-3xl -mr-10 -mt-10 pointer-events-none"></div>
                                        <div className="flex items-center justify-between mb-2 relative z-10">
                                            <label className="text-sm font-medium text-white">Honesty Check</label>
                                            <button
                                                onClick={() => updateHonestyConfig({ enabled: !honestyCheck })}
                                                style={{ backgroundColor: honestyCheck ? '#EAFF00' : '#EAFF0033' }}
                                                className="w-10 h-5 rounded-full transition-colors relative"
                                            >
                                                <div className={`absolute top-1 left-1 w-3 h-3 bg-black rounded-full transition-transform ${honestyCheck ? 'translate-x-5' : ''}`} />
                                            </button>
                                        </div>
                                        <p className="text-xs mb-4 relative z-10 text-white/40">
                                            Require approving a statement: 'Did I Study Honestly?' at the end of the Session.
                                        </p>

                                        {honestyCheck && (
                                            <div className="animate-in fade-in slide-in-from-top-2 relative z-10 flex justify-center">
                                                <div 
                                                    className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 rounded-full px-4 py-2 flex-wrap max-w-fit"
                                                >
                                                    <span className="text-sm text-zinc-400">If not Studied Honestly,</span>
                                                    <select
                                                        value={honestyPenalty}
                                                        onChange={(e) => updateHonestyConfig({ penaltyPercentage: Number(e.target.value) })}
                                                        style={{ 
                                                            color: '#EAFF00',
                                                            borderColor: '#EAFF0033'
                                                        }}
                                                        className="bg-zinc-800 rounded-full px-3 py-1 text-sm font-bold focus:outline-none transition-colors border"
                                                    >
                                                        {[10, 20, 30, 40, 50, 60].map(val => (
                                                            <option key={val} value={val} className="bg-zinc-900 text-white">{val}%</option>
                                                        ))}
                                                    </select>
                                                    <span className="text-sm text-zinc-400">of the Session's Study Time will be Discarded</span>
                                                </div>
                                            </div>
                                        )}
                                    </div>


                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {renderDialogs()}

            {/* Live Study Room Modal */}
            {showLiveStudyModal && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 w-full max-w-md shadow-2xl relative overflow-hidden flex flex-col max-h-[80vh]">
                        <h2 className="text-xl font-bold text-white mb-6 tracking-wide shrink-0">
                            {liveStudyMode === 'START' ? 'Start a Live Study Room' : 'Enter a Live Study Room'}
                        </h2>

                        {/* Shared Goal + Study Till fields (appear in both modes) */}
                        <div className="flex flex-col gap-4 mb-4 shrink-0">
                            {liveStudyMode === 'START' && (
                                <>
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-sm font-medium text-zinc-400">Study Session Name</label>
                                        <input
                                            type="text"
                                            value={liveStudyRoomName}
                                            onChange={(e) => setLiveStudyRoomName(e.target.value)}
                                            className="bg-zinc-800/50 border border-zinc-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                                            placeholder="e.g. Sunday Night Grind"
                                        />
                                    </div>
                                </>
                            )}
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-zinc-400">Your Goal <span className="text-zinc-600 font-normal">(optional)</span></label>
                                <input
                                    type="text"
                                    value={joinGoal}
                                    onChange={(e) => setJoinGoal(e.target.value)}
                                    className="bg-zinc-800/50 border border-zinc-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                                    placeholder="e.g. Finish Chapter 5"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-zinc-400">Expected to study till <span className="text-zinc-600 font-normal">(optional)</span></label>
                                <input
                                    type="time"
                                    value={joinStudyTill}
                                    onChange={(e) => setJoinStudyTill(e.target.value)}
                                    className="bg-zinc-800/50 border border-zinc-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-colors [color-scheme:dark]"
                                />
                                {joinStudyTill && (
                                    <p className="text-xs text-zinc-500 mt-0.5">
                                        {formatStudyEndTime(localTimeToUtcEpoch(joinStudyTill))}
                                    </p>
                                )}
                                {(() => {
                                    const warning = getJoinerClockWarning();
                                    return warning ? (
                                        <div className="flex items-start gap-2 bg-amber-900/20 border border-amber-700/30 rounded-lg px-3 py-2 mt-1">
                                            <span className="text-amber-400 shrink-0 text-xs mt-0.5">⚠</span>
                                            <p className="text-[11px] text-amber-400/80 leading-snug">{warning}</p>
                                        </div>
                                    ) : null;
                                })()}
                            </div>
                        </div>

                        {liveStudyMode === 'ENTER' && (
                            <div className="flex flex-col gap-4 mb-8 overflow-y-auto flex-1 min-h-0">
                                {isScanning ? (
                                    <div className="flex flex-col items-center justify-center py-10 gap-4">
                                        <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin"></div>
                                        <p className="text-zinc-400 font-medium tracking-wide animate-pulse">Scanning for active rooms...</p>
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-3">
                                        {scannedRooms.length === 0 ? (
                                            <div className="text-center py-8 text-zinc-500 bg-zinc-800/20 rounded-xl border border-zinc-800/50">
                                                No active rooms found right now.
                                            </div>
                                        ) : (
                                            scannedRooms.map(room => (
                                                <div key={room.roomId} className="bg-zinc-800/40 border border-zinc-700 rounded-xl p-4 flex flex-col gap-2">
                                                    <h3 className="text-white font-bold tracking-wide">{room.roomName}</h3>
                                                    <div className="flex flex-wrap gap-1.5 mb-1">
                                                        {room.users.map((user, idx) => (
                                                            <div key={idx} className="flex flex-col bg-zinc-700/50 px-2.5 py-1.5 rounded-lg text-xs text-zinc-300">
                                                                <span className="font-semibold text-white">{user.userName || user}</span>
                                                                {user.goal && <span className="text-zinc-400 mt-0.5">🎯 {user.goal}</span>}
                                                                {user.studyTillUtc && <span className="text-zinc-400">{formatStudyEndTime(user.studyTillUtc)}</span>}
                                                            </div>
                                                        ))}
                                                    </div>
                                                    <button
                                                        onClick={() => handleJoinRoom(room.roomId, room.roomName, room.users)}
                                                        className="mt-1 w-full bg-blue-600 hover:bg-blue-500 text-white font-semibold py-2 rounded-lg transition-colors text-sm"
                                                    >
                                                        Join Now
                                                    </button>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="flex gap-3 justify-end relative z-10 shrink-0 pt-2">
                            <button
                                onClick={() => { setShowLiveStudyModal(false); setJoinGoal(''); setJoinStudyTill(''); }}
                                className="px-6 py-2.5 rounded-full hover:bg-white/5 text-zinc-300 font-medium transition-colors"
                            >
                                {liveStudyMode === 'ENTER' ? 'Close' : 'Cancel'}
                            </button>
                            {liveStudyMode === 'START' && (
                                <button
                                    onClick={handleStartLiveStudy}
                                    className="bg-white text-black hover:bg-zinc-200 px-6 py-2.5 rounded-full font-bold transition-all hover:scale-[1.02] active:scale-95"
                                >
                                    Start Room
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <audio ref={audioRef} src="data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwJFHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBh1y0fDTgjMGHm7A7+OZUQ0PVqnn7bllHgU3k9jxy3IqBSN90fDaj0IJGGC17+ehUxELUp/i8adcGAg+ltryxHUpCCJ40fDajkAPE1+367NpIAU3ktjw0XQrBXnF8N+QQQYNW7Tp7KhabggvgtLvx3coBiFv0vDajkAOGWW57+CYUwwQU6bi8ql" />
        </div>
    );
};

export default FocusTimer;
