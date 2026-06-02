import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Play, Pause, Palette, Settings as SettingsIcon, Users, ChevronLeft, Clock, Target, Edit2, Check, X, Coffee, Trophy, Square } from 'lucide-react';
import BreathingCircle from './BreathingCircle';
import JoinToasts from './JoinToasts';
import StudyDurationPanel from './StudyDurationPanel';
import { generateAvatarSVG } from '../utils/avatarUtils';
import { CustomAuth } from '../utils/CustomAuth';
import { formatStudyEndTime, localTimeToUtcEpoch, getClockHealth, getTrueUtcEpoch } from '../utils/clockDrift';
import { generateMessageId } from '../data_exchange/messageId';
import { terminateLiveRoom, TERMINATION_CODES } from '../utils/liveRoomTerminator';
import {
    getTodayUtcDate,
    calcStudySeconds,
    appendStudyInterval,
    openBreakInterval,
    closeBreakInterval,
    closeCurrentInterval,
    resetTimelineForNewDay,
    mergeTimelines,
} from '../utils/studyDuration';
import { getTodayOfflineStudySeconds } from '../utils/store';
import {
    LIVE_STUDY_STATE_KEY,
    P2P_JOIN_ROOM,
    P2P_MEMBER_PING,
    P2P_MEMBER_LEAVE,
    P2P_MEMBER_UPDATE,
    P2P_BREAK_START,
    P2P_BREAK_END,
    P2P_DAY_RESET
} from '../utils/values.js';


// ----------------------------------------------------------
// MemberCard — individual member display with optional edit
// ----------------------------------------------------------
function MemberCard({ member, onEdit }) {
    const endTimeStr = member.studyTillUtc ? formatStudyEndTime(member.studyTillUtc) : null;
    return (
        <div className={`border rounded-2xl p-3 flex flex-col items-center gap-2 transition-all duration-300 shadow-lg relative group ${
            member.isOnBreak
                ? 'bg-amber-500/5 border-amber-500/15 opacity-70'
                : 'bg-white/5 border-white/10 hover:bg-white/10'
        }`}>
            {member.isMe && (
                <>
                    <span className="absolute top-2 right-2 text-[9px] text-white/30 font-bold uppercase tracking-widest group-hover:hidden">You</span>
                    <button
                        onClick={() => onEdit?.(member)}
                        className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-white/10 hover:bg-white/20 text-white/40 hover:text-white transition-all hidden group-hover:flex items-center justify-center"
                        title="Edit your goal & study time"
                    >
                        <Edit2 size={10} />
                    </button>
                </>
            )}
            {/* DP with break overlay */}
            <div className="relative">
                {member.src ? (
                    <img src={member.src} alt={member.userName} className={`w-14 h-14 rounded-full object-cover border-[3px] border-white/20 shadow-xl transition-all ${member.isOnBreak ? 'grayscale opacity-60' : ''}`} />
                ) : (
                    <div
                        className={`w-14 h-14 rounded-full bg-white/10 border-[3px] border-white/20 flex items-center justify-center shrink-0 shadow-xl overflow-hidden transition-all ${member.isOnBreak ? 'grayscale opacity-60' : ''}`}
                        dangerouslySetInnerHTML={{ __html: generateAvatarSVG(member.userName || 'User', 56) }}
                    />
                )}
                {member.isOnBreak && (
                    <div className="absolute inset-0 flex items-center justify-center">
                        <span className="text-lg">☕</span>
                    </div>
                )}
            </div>
            <span className={`text-xs font-semibold text-center truncate w-full tracking-wide transition-all ${
                member.isOnBreak ? 'line-through text-white/30' : 'text-white/90'
            }`}>
                {member.userName}
                {member.isOnBreak && <span className="block text-[9px] text-amber-400/70 no-underline" style={{textDecoration:'none'}}>on a break</span>}
            </span>
            {member.goal && (
                <div className="w-full flex items-start gap-1 bg-white/5 rounded-lg px-2 py-1.5">
                    <Target size={10} className="text-white/40 shrink-0 mt-0.5" />
                    <span className="text-[10px] text-white/60 leading-tight break-words">{member.goal}</span>
                </div>
            )}
            {endTimeStr && (
                <div className="w-full flex items-center gap-1 bg-white/5 rounded-lg px-2 py-1.5">
                    <Clock size={10} className="text-white/40 shrink-0" />
                    <span className="text-[10px] text-white/50 leading-tight">{endTimeStr}</span>
                </div>
            )}
            {member.isLoading && (
                <div className="w-4 h-4 border border-white/20 border-t-white/60 rounded-full animate-spin" />
            )}
        </div>
    );
}

// ----------------------------------------------------------
// Inline editor for own goal + studyTill
// ----------------------------------------------------------
function EditMyGoalPanel({ currentGoal, currentStudyTillUtc, onSave, onCancel }) {
    const [goal, setGoal] = useState(currentGoal || '');
    // Derive HH:MM from the UTC epoch (rendered in viewer's local time)
    const [studyTill, setStudyTill] = useState(() => {
        if (!currentStudyTillUtc) return '';
        const d = new Date(currentStudyTillUtc);
        return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    });

    return (
        <div className="bg-black/60 backdrop-blur-xl border border-white/15 rounded-2xl p-4 flex flex-col gap-3 animate-in fade-in zoom-in-95 duration-200">
            <h4 className="text-[10px] font-bold text-white/40 uppercase tracking-widest text-center">Edit Your Session</h4>
            <div className="flex flex-col gap-1">
                <label className="text-[9px] text-white/30 uppercase tracking-widest">Goal</label>
                <input
                    type="text"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-white/30 transition-colors"
                    placeholder="e.g. Finish Chapter 5"
                    autoFocus
                />
            </div>
            <div className="flex flex-col gap-1">
                <label className="text-[9px] text-white/30 uppercase tracking-widest">Study till</label>
                <input
                    type="time"
                    value={studyTill}
                    onChange={(e) => setStudyTill(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-white/30 transition-colors [color-scheme:dark]"
                />
                {studyTill && (
                    <span className="text-[9px] text-white/30 mt-0.5">
                        {formatStudyEndTime(localTimeToUtcEpoch(studyTill))}
                    </span>
                )}
            </div>
            <div className="flex gap-2">
                <button onClick={onCancel} className="flex-1 flex items-center justify-center gap-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg py-1.5 text-[10px] text-white/50 transition-colors">
                    <X size={10} /> Cancel
                </button>
                <button
                    onClick={() => onSave({ goal: goal.trim(), studyTillUtc: localTimeToUtcEpoch(studyTill) })}
                    className="flex-1 flex items-center justify-center gap-1 bg-white/15 hover:bg-white/25 border border-white/20 rounded-lg py-1.5 text-[10px] text-white font-semibold transition-colors"
                >
                    <Check size={10} /> Save
                </button>
            </div>
        </div>
    );
}

// ==================================================================
// CONFLICT RESOLUTION ENGINE (Pure P2P, No Central DB)
// ==================================================================
//
// Philosophy: Since there is no central database, "truth" is derived
// from gossip consensus during each 3-minute ping cycle.
//
// 1. SELF-SOVEREIGNTY: Each member is the ONLY authority on their OWN
//    data (goal, studyTillUtc). When they pong, their self-reported
//    data is taken as canonical. Nobody else can override it.
//
// 2. PRESENCE CONSENSUS: A member is "present" IFF they directly reply
//    to a ping (pong). If they don't reply, we cross-reference: how
//    many OTHER peers believe that member is still present? (Each pong
//    includes `memberIds` — the responder's view of the room.)
//
//    - If 0 other peers report the absent member → immediate removal.
//    - If missed 2+ consecutive pings AND <50% of peers report them
//      → removal (handles partitioned but alive peers).
//
// 3. DATA CONFLICT RESOLUTION via Lamport Versioning + Gossip:
//    Each member's goal/studyTillUtc carries a `dataVersion` (Lamport
//    clock incremented on every self-update). Each 1295 PONG includes
//    `peerData` — the responder's full gossip view of all members.
//
//    For any member X:
//    - If X ponged directly: their self-report is canonical (self-sovereignty).
//    - If X did NOT pong: collect `peerData[X]` from all responders,
//      take the entry with the highest `dataVersion`, apply if it's
//      newer than what we have locally.
//
//    WHY dataVersion works for studyTillUtc despite timezone/clock concerns:
//    - studyTillUtc is stored as a TRUE UTC epoch (drift-corrected by the
//      member's own machine at creation). It is a raw number with no
//      per-peer interpretation — just "which number is fresher?".
//    - Timezone and clock-drift are display-only concerns, handled by
//      formatStudyEndTime() on each peer's side independently.
//    - So: highest dataVersion = most recent update = correct value. Done.
//
// 4. PHANTOM MEMBERS: If a peer pongs but they're NOT in our list
//    (they joined while we had a network blip), we add them.
//
// 5. POST-RESOLUTION: Removed members trigger a "left the Room" toast.
//    localStorage memberData is synced after every state change so
//    future pong responses carry the freshest gossip.
//
// ==================================================================

function runConflictResolution(pongs, currentMembers, missedPings) {
    const directlyPonged = new Set(pongs.map(p => p.userId));
    const peerViews = pongs.map(p => new Set(p.memberIds || []));
    const totalResponders = pongs.length;

    const toRemove = [];
    const toUpdate = {};

    // ----------------------------------------------------------------
    // Build gossip data map: for each userId, collect peerData entries
    // from all pongs and keep the one with the highest dataVersion.
    // This is what other peers know about members who didn't pong.
    // ----------------------------------------------------------------
    const gossipData = {}; // { [userId]: { goal, studyTillUtc, dataVersion, userName } }
    for (const pong of pongs) {
        for (const entry of (pong.peerData || [])) {
            if (!entry?.userId) continue;
            const existing = gossipData[entry.userId];
            if (!existing || (entry.dataVersion || 0) > (existing.dataVersion || 0)) {
                gossipData[entry.userId] = entry;
            }
        }
    }

    // ---- CHECK EACH CURRENT MEMBER (except self) ----
    for (const member of currentMembers) {
        if (member.isMe) continue;

        if (directlyPonged.has(member.id)) {
            // ✅ They replied directly — self-sovereignty applies.
            // Their pong is authoritative for their own data.
            missedPings[member.id] = 0;

            const pong = pongs.find(p => p.userId === member.id);
            if (pong) {
                toUpdate[member.id] = {
                    goal: pong.goal ?? member.goal,
                    studyTillUtc: pong.studyTillUtc ?? member.studyTillUtc,
                    userName: pong.userName || member.userName,
                    deviceId: pong.deviceId || member.deviceId,
                    dataVersion: pong.dataVersion ?? member.dataVersion ?? 0
                };
            }
        } else {
            // ❌ They did NOT pong this cycle.
            missedPings[member.id] = (missedPings[member.id] || 0) + 1;

            if (totalResponders === 0) continue; // network is down — don't touch anything

            // ---- DATA RESOLUTION for absent member ----
            // Even if they're still present (grace period), check if
            // peers have a fresher version of their goal/studyTillUtc.
            const gossip = gossipData[member.id];
            if (gossip && (gossip.dataVersion || 0) > (member.dataVersion || 0)) {
                // A peer has a fresher version of this member's data.
                // Apply it — this fixes the case where a 1297 UPDATE was
                // received by some peers but missed by us.
                toUpdate[member.id] = {
                    ...(toUpdate[member.id] || {}),
                    goal: gossip.goal ?? member.goal,
                    studyTillUtc: gossip.studyTillUtc ?? member.studyTillUtc,
                    userName: gossip.userName || member.userName,
                    dataVersion: gossip.dataVersion,
                    // FIX: The Gossip Gap
                    // We must also inherit the timeline and break status from gossip,
                    // otherwise absent members' timers will permanently corrupt if they
                    // take a break while we are briefly disconnected.
                    isOnBreak: gossip.isOnBreak ?? member.isOnBreak ?? false,
                    presenceTimeline: mergeTimelines([], gossip.presenceTimeline || []),
                    offlineStudySecondsToday: gossip.offlineStudySecondsToday ?? (member.offlineStudySecondsToday || 0)
                };
            }

            // ---- PRESENCE RESOLUTION ----
            const peersWhoHaveThem = peerViews.filter(v => v.has(member.id)).length;
            const peerRatio = peersWhoHaveThem / totalResponders;

            if (peersWhoHaveThem === 0) {
                toRemove.push(member);
            } else if (missedPings[member.id] >= 2 && peerRatio < 0.5) {
                toRemove.push(member);
            }
            // < 2 misses or >= 50% vouch → grace period, keep them
        }
    }

    // ---- PHANTOM MEMBER DISCOVERY ----
    const currentIds = new Set(currentMembers.map(m => m.id));
    const toAdd = [];
    for (const pong of pongs) {
        if (!currentIds.has(pong.userId)) {
            toAdd.push({
                id: pong.userId,
                deviceId: pong.deviceId,
                userName: pong.userName,
                goal: pong.goal,
                studyTillUtc: pong.studyTillUtc,
                dataVersion: pong.dataVersion || 0,
                isOnBreak: pong.isOnBreak ?? false,
                presenceTimeline: pong.presenceTimeline || [],
                offlineStudySecondsToday: pong.offlineStudySecondsToday || 0,
                earlierLiveRoomSecondsToday: pong.earlierLiveRoomSecondsToday || 0,
                todayUtcDate: pong.todayUtcDate || getTodayUtcDate(),
                joinedRoomAtUtc: pong.joinedRoomAtUtc || Date.now(),
                isMe: false
            });
        }
        // Extended resolution: also update break state + timeline for directly-ponged members
        if (currentIds.has(pong.userId) && !toUpdate[pong.userId]) {
            toUpdate[pong.userId] = { ...(toUpdate[pong.userId] || {}) };
        }
        if (currentIds.has(pong.userId)) {
            // Self-report: adopt their timeline (self-sovereignty for timelines)
            toUpdate[pong.userId] = {
                ...(toUpdate[pong.userId] || {}),
                isOnBreak: pong.isOnBreak ?? false,
                presenceTimeline: mergeTimelines([], pong.presenceTimeline || []),
                offlineStudySecondsToday: pong.offlineStudySecondsToday ?? (toUpdate[pong.userId]?.offlineStudySecondsToday ?? 0),
            };
        }
    }

    return { toRemove, toUpdate, toAdd };
}


const LiveStudyRoom = () => {
    const [timeLeft, setTimeLeft] = useState(25 * 60);
    const [isActive, setIsActive] = useState(false);
    const [isPaused, setIsPaused] = useState(false);
    const [isOvertime, setIsOvertime] = useState(false);
    
    const [focusColor, setFocusColor] = useState('#0d9488');
    const [showFocusSettings, setShowFocusSettings] = useState(false);
    
    const [workDuration, setWorkDuration] = useState(25);
    const [showDurationPicker, setShowDurationPicker] = useState(false);
    const [tempHours, setTempHours] = useState(0);
    const [tempMinutes, setTempMinutes] = useState(25);
    const [isTimerless, setIsTimerless] = useState(false);

    // Present members state
    const [isColumnOpen, setIsColumnOpen] = useState(false);
    const [members, setMembers] = useState([]);
    const membersRef = useRef([]);

    // Edit state
    const [isEditingGoal, setIsEditingGoal] = useState(false);

    // Exit panel state (honesty + goal-achieved)
    const [showExitPanel, setShowExitPanel] = useState(false);
    const [honestyAnswer, setHonestyAnswer] = useState(null);
    const [goalAnswer, setGoalAnswer] = useState(null);
    const [isTerminating, setIsTerminating] = useState(false);

    // Track UTC day for day-reset logic
    const currentUtcDateRef = useRef(getTodayUtcDate());

    // Conflict resolution state
    const missedPingsRef = useRef({});     // { memberId: consecutiveMissCount }
    const currentPingIdRef = useRef(null);  // messageId of the current ping cycle
    const pongCollectorRef = useRef([]);    // collected pongs for current cycle
    const resolutionTimerRef = useRef(null);

    const workerRef = useRef(null);
    const settingsRef = useRef(null);
    const audioRef = useRef(null);
    const pingIntervalRef = useRef(null);

    // -- Network monitor gate -----------------------------------------------
    // 'checking' → waiting for first probe result
    // 'online'   → connected, room is active
    // 'offline'  → no internet on initial gate
    // 'lost'     → dropped mid-session
    const NET_SESSION = 'live-room';
    const [netState, setNetState] = useState('checking');

    // Keep ref in sync so callbacks can read latest members without stale closures
    useEffect(() => { membersRef.current = members; }, [members]);

    // ---- Sync memberIds + memberData to localStorage (full gossip snapshot) ----
    // Every state change persists the full view so PONG responses carry accurate
    // gossip for all data fields: goal, timeline, break state, study seconds, etc.
    useEffect(() => {
        try {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (stateStr) {
                const state = JSON.parse(stateStr);
                state.memberIds = members.map(m => m.id);
                state.memberData = {};
                for (const m of members) {
                    state.memberData[m.id] = {
                        userId: m.id,
                        userName: m.userName,
                        goal: m.goal ?? null,
                        studyTillUtc: m.studyTillUtc ?? null,
                        dataVersion: m.dataVersion ?? 0,
                        isOnBreak: m.isOnBreak ?? false,
                        presenceTimeline: m.presenceTimeline ?? [],
                        offlineStudySecondsToday: m.offlineStudySecondsToday ?? 0,
                        earlierLiveRoomSecondsToday: m.earlierLiveRoomSecondsToday ?? 0,
                        todayUtcDate: m.todayUtcDate ?? getTodayUtcDate(),
                        joinedRoomAtUtc: m.joinedRoomAtUtc ?? null,
                    };
                }
                localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify(state));
            }
        } catch { /* ignore */ }
    }, [members]);

    // Close settings when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (settingsRef.current && !settingsRef.current.contains(event.target) && showFocusSettings) {
                setShowFocusSettings(false);
            }
        };
        if (showFocusSettings) document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [showFocusSettings]);

    // ------------------------------------------------------------------
    // IPC Relay setup — bridge live-study-join to DOM for JoinToasts
    // ------------------------------------------------------------------
    useEffect(() => {
        if (!window.electron) return;

        const removeJoinRelay = window.electron.on('live-study-join', (data) => {
            window.dispatchEvent(new CustomEvent('live-study-join', { detail: data }));
        });

        // Also relay leave-detected events (from conflict resolution) for toasts
        const handleLeaveToast = (e) => {
            // Already a DOM event, JoinToasts will pick it up
        };

        return () => removeJoinRelay();
    }, []);

    // ------------------------------------------------------------------
    // Network monitor: start on mount, stop on unmount
    // ------------------------------------------------------------------
    useEffect(() => {
        if (!window.networkMonitor) return;

        const cleanups = [
            window.networkMonitor.on('net:online',  ({ sessionId }) => {
                if (sessionId !== NET_SESSION) return;
                setNetState('online');
            }),
            window.networkMonitor.on('net:offline', ({ sessionId }) => {
                if (sessionId !== NET_SESSION) return;
                setNetState('offline');
            }),
            window.networkMonitor.on('net:lost',    ({ sessionId }) => {
                if (sessionId !== NET_SESSION) return;
                setNetState('lost');
            }),
        ];

        window.networkMonitor.start(NET_SESSION);

        return () => {
            window.networkMonitor.stop(NET_SESSION);
            cleanups.forEach(fn => fn());
        };
    }, []);

    // ------------------------------------------------------------------
    // Add member to list (with DP fetch from the others-DP module)
    // ------------------------------------------------------------------
    const addOrUpdateMember = useCallback(async ({
        id, deviceId, userName, goal, studyTillUtc, dataVersion = 0, isMe = false,
        isOnBreak = false, presenceTimeline = [], offlineStudySecondsToday = 0,
        earlierLiveRoomSecondsToday = 0, todayUtcDate: memberDate = null,
        joinedRoomAtUtc = null,
    }) => {
        // Guard: don't add duplicates
        setMembers(prev => {
            if (prev.some(m => m.id === id)) return prev;
            return [...prev, {
                id, deviceId, userName: userName || 'User', src: null, isLoading: true,
                goal: goal || null, studyTillUtc: studyTillUtc || null, dataVersion, isMe,
                isOnBreak, presenceTimeline, offlineStudySecondsToday,
                earlierLiveRoomSecondsToday,
                todayUtcDate: memberDate || getTodayUtcDate(),
                joinedRoomAtUtc,
            }];
        });

        // Async DP load (uses the OTHER user's DP fetcher, not own-DP)
        try {
            let src = null;
            if (window.orbit?.dp?.load && id && id !== 'me') {
                const res = await window.orbit.dp.load(id, 60);
                if (res?.dataUrl) src = res.dataUrl;
            }
            setMembers(prev => prev.map(m => m.id === id ? { ...m, src, isLoading: false } : m));
        } catch {
            setMembers(prev => prev.map(m => m.id === id ? { ...m, isLoading: false } : m));
        }
    }, []);

    // ------------------------------------------------------------------
    // Broadcast break state (1300 / 1301) to all friends in same room
    // ------------------------------------------------------------------
    const broadcastBreak = useCallback(async (code, payloadData) => {
        if (!window.electron) return;
        try {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (!stateStr) return;
            const state = JSON.parse(stateStr);
            if (!state.isActive || !state.roomId) return;

            const myDeviceId = await window.electron.invoke('get-device-id');
            const friendsList = await window.electron.invoke('friends:get');
            if (!friendsList?.length || !myDeviceId) return;

            const payload = {
                code,
                messageId: generateMessageId(),
                roomId: state.roomId,
                userId: state.userId,
                deviceId: myDeviceId,
                userName: state.userName,
                ...payloadData
            };

            for (const friend of friendsList) {
                const friendDeviceId = await window.electron.invoke('get-friend-device-id', friend.id);
                if (friendDeviceId) {
                    window.electron.sendP2PData({
                        target: friendDeviceId,
                        data: payload,
                        sender: myDeviceId
                    }).catch(() => {});
                }
            }
        } catch { /* ignore */ }
    }, []);

    // ------------------------------------------------------------------
    // Broadcast P2P_MEMBER_UPDATE to all friends in same room
    // ------------------------------------------------------------------
    const broadcastMemberUpdate = useCallback(async (updatedFields) => {
        if (!window.electron) return;
        try {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (!stateStr) return;
            const state = JSON.parse(stateStr);
            if (!state.isActive || !state.roomId) return;

            const myDeviceId = await window.electron.invoke('get-device-id');
            const friendsList = await window.electron.invoke('friends:get');
            if (!friendsList?.length || !myDeviceId) return;

            const payload = {
                code: P2P_MEMBER_UPDATE,
                messageId: generateMessageId(),
                roomId: state.roomId,
                userId: state.userId,
                deviceId: myDeviceId,
                userName: state.userName,
                ...updatedFields
            };

            for (const friend of friendsList) {
                const friendDeviceId = await window.electron.invoke('get-friend-device-id', friend.id);
                if (friendDeviceId) {
                    window.electron.sendP2PData({
                        target: friendDeviceId,
                        data: payload,
                        sender: myDeviceId
                    }).catch(() => {});
                }
            }
        } catch { /* ignore */ }
    }, []);

    // ------------------------------------------------------------------
    // Handle saving edited goal / study-till
    // ------------------------------------------------------------------
    const handleSaveMyGoal = useCallback(async ({ goal, studyTillUtc }) => {
        // Increment Lamport clock — every self-update bumps the version.
        // Peers use this to know which copy of our data is freshest.
        let newDataVersion = 1;
        try {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (stateStr) {
                const state = JSON.parse(stateStr);
                newDataVersion = (state.dataVersion || 0) + 1;
                state.goal = goal;
                state.studyTillUtc = studyTillUtc;
                state.dataVersion = newDataVersion;
                localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify(state));
            }
        } catch { /* ignore */ }

        // 1. Update local React state (with new version)
        setMembers(prev => prev.map(m => m.isMe ? { ...m, goal, studyTillUtc, dataVersion: newDataVersion } : m));

        // 2. Broadcast 1297 to all peers (includes dataVersion so they can resolve conflicts)
        await broadcastMemberUpdate({ goal, studyTillUtc, dataVersion: newDataVersion });

        setIsEditingGoal(false);
    }, [broadcastMemberUpdate]);

    // ------------------------------------------------------------------
    // Initialize: add self + presentMembers from state
    // ------------------------------------------------------------------
    useEffect(() => {
        const initMembers = async () => {
            // 1. Add self — compute offline study seconds + build initial timeline
            try {
                const session = await CustomAuth.getValidSession();
                const userId = session?.user?.id;
                const userName = session?.user?.user_metadata?.full_name || 'Me';
                const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
                let goal = null, studyTillUtc = null, dataVersion = 0;
                let existingTimeline = [];
                let joinedRoomAtUtc = null;

                const nowUtc = getTrueUtcEpoch();
                const todayUtcDate = getTodayUtcDate();
                // Compute offline study seconds for today (UTC date)
                let offlineStudySecondsToday = 0;
                try { offlineStudySecondsToday = getTodayOfflineStudySeconds(); } catch { /* ignore */ }

                if (stateStr) {
                    const s = JSON.parse(stateStr);
                    goal = s.goal || null;
                    studyTillUtc = s.studyTillUtc || null;
                    dataVersion = s.dataVersion || 0;

                    // If joining fresh (no existing timeline or different day), start fresh
                    if (s.todayUtcDate === todayUtcDate && Array.isArray(s.presenceTimeline) && s.presenceTimeline.length > 0) {
                        // Re-joining same UTC day: continue existing timeline
                        existingTimeline = appendStudyInterval(s.presenceTimeline, nowUtc);
                        joinedRoomAtUtc = s.joinedRoomAtUtc || nowUtc;
                    } else {
                        // Fresh join or new UTC day
                        existingTimeline = [{ type: 'study', startUtc: nowUtc, endUtc: null }];
                        joinedRoomAtUtc = nowUtc;
                    }

                    // Persist updated timeline + day info back to state
                    s.todayUtcDate = todayUtcDate;
                    s.presenceTimeline = existingTimeline;
                    s.joinedRoomAtUtc = joinedRoomAtUtc;
                    s.offlineStudySecondsToday = offlineStudySecondsToday;
                    s.earlierLiveRoomSecondsToday = s.earlierLiveRoomSecondsToday || 0;
                    s.isOnBreak = false;
                    localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify(s));
                }

                await addOrUpdateMember({
                    id: userId || 'me', userName, goal, studyTillUtc, dataVersion, isMe: true,
                    isOnBreak: false,
                    presenceTimeline: existingTimeline,
                    offlineStudySecondsToday,
                    earlierLiveRoomSecondsToday: 0,
                    todayUtcDate,
                    joinedRoomAtUtc,
                });
            } catch {
                await addOrUpdateMember({ id: 'me', userName: 'Me', isMe: true });
            }

            // 2. Add already present members from state
            try {
                const stateStr = localStorage.getItem('orbit_live_study_state');
                if (stateStr) {
                    const state = JSON.parse(stateStr);
                    if (state.presentMembers && Array.isArray(state.presentMembers)) {
                        for (const member of state.presentMembers) {
                            await addOrUpdateMember({
                                id: member.userId || member.id,
                                deviceId: member.deviceId,
                                userName: member.userName,
                                goal: member.goal,
                                studyTillUtc: member.studyTillUtc,
                                isMe: false
                            });
                        }
                    }
                }
            } catch { /* ignore */ }
        };

        initMembers();
    }, [addOrUpdateMember]);

    // ------------------------------------------------------------------
    // Listen for IPC events: join, pong (routed to collector), leave, update
    // ------------------------------------------------------------------
    useEffect(() => {
        if (!window.electron) return;

        // JOIN — add new member (with full presence data)
        const removeJoin = window.electron.on('live-study-join', (data) => {
            missedPingsRef.current[data.userId] = 0;
            addOrUpdateMember({
                id: data.userId,
                deviceId: data.deviceId,
                userName: data.userName,
                goal: data.goal,
                studyTillUtc: data.studyTillUtc,
                dataVersion: data.dataVersion || 0,
                isMe: false,
                isOnBreak: false,
                presenceTimeline: data.presenceTimeline || [{ type: 'study', startUtc: data.joinedRoomAtUtc || Date.now(), endUtc: null }],
                offlineStudySecondsToday: data.offlineStudySecondsToday || 0,
                earlierLiveRoomSecondsToday: data.earlierLiveRoomSecondsToday || 0,
                todayUtcDate: data.todayUtcDate || getTodayUtcDate(),
                joinedRoomAtUtc: data.joinedRoomAtUtc || Date.now(),
            });
        });

        // PONG — route to the conflict resolution collector
        const removePong = window.electron.on('live-study-pong', (data) => {
            // Collect for the conflict resolution pass (runs after 20s)
            if (data.messageId === currentPingIdRef.current) {
                pongCollectorRef.current.push(data);
            }
            // Also apply immediate data update for responsiveness
            // Only apply if the pong's dataVersion is newer than what we hold
            setMembers(prev => {
                const exists = prev.some(m => m.id === data.userId);
                if (exists) {
                    return prev.map(m => {
                        if (m.id !== data.userId) return m;
                        // Self-sovereignty: pong is always authoritative for the sender
                        return {
                            ...m,
                            goal: data.goal ?? m.goal,
                            studyTillUtc: data.studyTillUtc ?? m.studyTillUtc,
                            deviceId: data.deviceId || m.deviceId,
                            dataVersion: data.dataVersion ?? m.dataVersion ?? 0,
                            isOnBreak: data.isOnBreak ?? m.isOnBreak,
                            presenceTimeline: mergeTimelines(m.presenceTimeline, data.presenceTimeline || [])
                        };
                    });
                }
                return prev;
            });
            // If truly unknown to us, add them
            if (!membersRef.current.some(m => m.id === data.userId)) {
                addOrUpdateMember({
                    id: data.userId,
                    deviceId: data.deviceId,
                    userName: data.userName,
                    goal: data.goal,
                    studyTillUtc: data.studyTillUtc,
                    dataVersion: data.dataVersion || 0,
                    isMe: false
                });
            }
        });

        // LEAVE — explicit leave signal
        const removeLeave = window.electron.on('live-study-leave', (data) => {
            // Show leave toast
            const leavingMember = membersRef.current.find(m => m.id === data.userId);
            if (leavingMember) {
                window.dispatchEvent(new CustomEvent('live-study-leave-detected', {
                    detail: { userId: data.userId, userName: leavingMember.userName, src: leavingMember.src }
                }));
            }
            delete missedPingsRef.current[data.userId];
            setMembers(prev => prev.filter(m => m.id !== data.userId));
        });

        // UPDATE (1297) — a peer changed their goal/time
        // Only apply if the incoming dataVersion is strictly newer (prevents
        // stale re-deliveries from overwriting a fresher local state)
        const removeUpdate = window.electron.on('live-study-member-update', (data) => {
            setMembers(prev => prev.map(m => {
                if (m.id !== data.userId) return m;
                const incomingVersion = data.dataVersion ?? 0;
                const localVersion = m.dataVersion ?? 0;
                if (incomingVersion <= localVersion) return m; // stale — ignore
                return {
                    ...m,
                    goal: data.goal ?? m.goal,
                    studyTillUtc: data.studyTillUtc ?? m.studyTillUtc,
                    userName: data.userName || m.userName,
                    deviceId: data.deviceId || m.deviceId,
                    dataVersion: incomingVersion
                };
            }));
        });

        // 1298: peer left normally
        const removeLeave1298 = window.electron.on('live-study-leave-1298', (data) => {
            const leavingMember = membersRef.current.find(m => m.id === data.userId) || { userName: data.userName };
            window.dispatchEvent(new CustomEvent('live-study-leave-1298', {
                detail: { userId: data.userId, userName: leavingMember.userName }
            }));
            delete missedPingsRef.current[data.userId];
            setMembers(prev => prev.filter(m => m.id !== data.userId));
        });

        // 1299: peer left after achieving goal
        const removeLeave1299 = window.electron.on('live-study-leave-1299', (data) => {
            const leavingMember = membersRef.current.find(m => m.id === data.userId) || { userName: data.userName };
            window.dispatchEvent(new CustomEvent('live-study-leave-1299', {
                detail: { userId: data.userId, userName: leavingMember.userName }
            }));
            delete missedPingsRef.current[data.userId];
            setMembers(prev => prev.filter(m => m.id !== data.userId));
        });

        // 1300: peer started a break
        const removeBreakStart = window.electron.on('live-study-break-start', (data) => {
            const ts = data.breakStartUtc || Date.now();
            setMembers(prev => prev.map(m => {
                if (m.id !== data.userId) return m;
                return {
                    ...m,
                    isOnBreak: true,
                    presenceTimeline: openBreakInterval(m.presenceTimeline || [], ts),
                };
            }));
        });

        // 1301: peer ended their break
        const removeBreakEnd = window.electron.on('live-study-break-end', (data) => {
            const ts = data.breakEndUtc || Date.now();
            setMembers(prev => prev.map(m => {
                if (m.id !== data.userId) return m;
                return {
                    ...m,
                    isOnBreak: false,
                    presenceTimeline: closeBreakInterval(m.presenceTimeline || [], ts),
                };
            }));
        });

        // 1302: UTC day reset signal from a peer
        const removeDayReset = window.electron.on('live-study-day-reset', (data) => {
            const newDate = data.newUtcDate;
            if (!newDate || newDate === currentUtcDateRef.current) return;
            currentUtcDateRef.current = newDate;
            // Reset all member timelines for the new day
            setMembers(prev => prev.map(m => ({
                ...m,
                presenceTimeline: m.isMe
                    ? [{ type: 'study', startUtc: Date.now(), endUtc: null }]
                    : [],
                offlineStudySecondsToday: m.isMe ? (() => { try { return getTodayOfflineStudySeconds(); } catch { return 0; } })() : 0,
                todayUtcDate: newDate,
                isOnBreak: false,
            })));
        });

        return () => {
            removeJoin();
            removePong();
            removeLeave();
            removeUpdate();
            removeLeave1298();
            removeLeave1299();
            removeBreakStart();
            removeBreakEnd();
            removeDayReset();
        };
    }, [addOrUpdateMember]);

    // ------------------------------------------------------------------
    // Periodic PING with conflict resolution (every 3 minutes)
    // ------------------------------------------------------------------
    useEffect(() => {
        const sendPingAndScheduleResolution = async () => {
            if (!window.electron) return;
            try {
                const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
                if (!stateStr) return;
                const state = JSON.parse(stateStr);
                if (!state.isActive || !state.roomId) return;

                const myDeviceId = await window.electron.invoke('get-device-id');
                const friendsList = await window.electron.invoke('friends:get');
                if (!friendsList?.length) return;

                // Start a new ping cycle
                const messageId = generateMessageId();
                currentPingIdRef.current = messageId;
                pongCollectorRef.current = [];

                // Broadcast P2P_MEMBER_PING
                for (const friend of friendsList) {
                    const friendDeviceId = await window.electron.invoke('get-friend-device-id', friend.id);
                    if (friendDeviceId) {
                        window.electron.sendP2PData({
                            target: friendDeviceId,
                            data: { code: P2P_MEMBER_PING, messageId, roomId: state.roomId },
                            sender: myDeviceId
                        }).catch(() => {});
                    }
                }

                // After 20 seconds, run conflict resolution on collected pongs
                if (resolutionTimerRef.current) clearTimeout(resolutionTimerRef.current);
                resolutionTimerRef.current = setTimeout(() => {
                    // Only resolve if this is still the active ping cycle
                    if (currentPingIdRef.current !== messageId) return;

                    const pongs = [...pongCollectorRef.current];
                    const currentMembers = [...membersRef.current];

                    // Skip resolution if we're the only member
                    if (currentMembers.filter(m => !m.isMe).length === 0 && pongs.length === 0) return;

                    const { toRemove, toUpdate, toAdd } = runConflictResolution(
                        pongs,
                        currentMembers,
                        missedPingsRef.current
                    );

                    // Apply removals — show leave toast for each
                    if (toRemove.length > 0) {
                        for (const member of toRemove) {
                            window.dispatchEvent(new CustomEvent('live-study-leave-detected', {
                                detail: { userId: member.id, userName: member.userName, src: member.src }
                            }));
                            delete missedPingsRef.current[member.id];
                        }
                        const removeIds = new Set(toRemove.map(m => m.id));
                        setMembers(prev => prev.filter(m => !removeIds.has(m.id)));
                    }

                    // Apply data updates from authoritative self-reports
                    if (Object.keys(toUpdate).length > 0) {
                        setMembers(prev => prev.map(m => {
                            if (toUpdate[m.id]) {
                                return { ...m, ...toUpdate[m.id] };
                            }
                            return m;
                        }));
                    }

                    // Add phantom members we didn't know about — also show join toast
                    for (const newMember of toAdd) {
                        addOrUpdateMember(newMember);
                        // Fire join toast so the user sees "[dp] X Joined"
                        window.dispatchEvent(new CustomEvent('live-study-join', {
                            detail: {
                                userId: newMember.id,
                                userName: newMember.userName,
                                goal: newMember.goal || null
                            }
                        }));
                    }

                    console.log(`[ConflictRes] Cycle ${messageId.slice(0,6)}: ${pongs.length} pongs, ${toRemove.length} removed, ${toAdd.length} added, ${Object.keys(toUpdate).length} updated`);
                }, 20000);

            } catch { /* ignore */ }
        };

        // First ping after 10s, then every 3 min
        const firstTimeout = setTimeout(() => {
            sendPingAndScheduleResolution();
            pingIntervalRef.current = setInterval(sendPingAndScheduleResolution, 3 * 60 * 1000);
        }, 10000);

        return () => {
            clearTimeout(firstTimeout);
            if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
            if (resolutionTimerRef.current) clearTimeout(resolutionTimerRef.current);
        };
    }, [addOrUpdateMember]);

    // ------------------------------------------------------------------
    // Broadcast 1296 MEMBER_LEAVE when window closes
    // ------------------------------------------------------------------
    useEffect(() => {
        const broadcastLeave = async () => {
            try {
                const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
                if (!stateStr) return;
                const state = JSON.parse(stateStr);
                if (!state.isActive || !state.roomId) return;

                const myDeviceId = await window.electron?.invoke('get-device-id');
                const friendsList = await window.electron?.invoke('friends:get');
                if (!friendsList?.length || !myDeviceId) return;

                for (const friend of friendsList) {
                    const friendDeviceId = await window.electron.invoke('get-friend-device-id', friend.id);
                    if (friendDeviceId) {
                        window.electron.sendP2PData({
                            target: friendDeviceId,
                            data: { code: P2P_MEMBER_LEAVE, roomId: state.roomId, userId: state.userId },
                            sender: myDeviceId
                        }).catch(() => {});
                    }
                }
            } catch { /* ignore */ }
        };

        window.addEventListener('beforeunload', broadcastLeave);
        return () => window.removeEventListener('beforeunload', broadcastLeave);
    }, []);

    // Initialize Worker
    useEffect(() => {
        workerRef.current = new Worker(new URL('../workers/timer.worker.js', import.meta.url));
        workerRef.current.onmessage = (e) => {
            if (e.data.type === 'tick') {
                setTimeLeft((prev) => {
                    if (isTimerless) return prev + 1;
                    const next = prev - 1;
                    if (next <= 0) setIsOvertime(true);
                    return next;
                });
            }
        };
        return () => { if (workerRef.current) workerRef.current.terminate(); };
    }, [isTimerless]);

    useEffect(() => {
        if (isActive) workerRef.current?.postMessage({ command: 'start', interval: 1000 });
        else workerRef.current?.postMessage({ command: 'stop' });
    }, [isActive]);

    useEffect(() => {
        if (!isTimerless && timeLeft === 0 && isActive && !isOvertime) {
            audioRef.current?.play().catch(() => {});
            setIsActive(false);
            setIsPaused(false);
            setIsOvertime(false);
            setTimeLeft(workDuration * 60);
        }
    }, [timeLeft, isTimerless, isActive, isOvertime, workDuration]);

    // Break start/end handlers (also broadcast P2P_BREAK_START/P2P_BREAK_END)
    const handleBreakStart = useCallback(async () => {
        setIsActive(false);
        setIsPaused(true);
        const ts = getTrueUtcEpoch();
        
        // Update own timeline in React state
        setMembers(prev => prev.map(m => {
            if (!m.isMe) return m;
            return { ...m, isOnBreak: true, presenceTimeline: openBreakInterval(m.presenceTimeline || [], ts) };
        }));
        
        // Persist to localStorage synchronously
        try {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (stateStr) {
                const s = JSON.parse(stateStr);
                s.isOnBreak = true;
                s.presenceTimeline = openBreakInterval(s.presenceTimeline || [], ts);
                localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify(s));
            }
        } catch { /* ignore */ }
        
        // Broadcast P2P_BREAK_START to peers
        await broadcastBreak(P2P_BREAK_START, { breakStartUtc: ts });
    }, [broadcastBreak]);

    const handleBreakEnd = useCallback(async () => {
        setIsActive(true);
        setIsPaused(false);
        const ts = getTrueUtcEpoch();
        
        // Update own timeline in React state
        setMembers(prev => prev.map(m => {
            if (!m.isMe) return m;
            return { ...m, isOnBreak: false, presenceTimeline: closeBreakInterval(m.presenceTimeline || [], ts) };
        }));
        
        // Persist
        try {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (stateStr) {
                const s = JSON.parse(stateStr);
                s.isOnBreak = false;
                s.presenceTimeline = closeBreakInterval(s.presenceTimeline || [], ts);
                localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify(s));
            }
        } catch { /* ignore */ }
        
        // Broadcast P2P_BREAK_END to peers
        await broadcastBreak(P2P_BREAK_END, { breakEndUtc: ts });
    }, [broadcastBreak]);

    const handlePause = useCallback(() => { handleBreakStart(); }, [handleBreakStart]);
    const handleResume = useCallback(() => { handleBreakEnd(); }, [handleBreakEnd]);

    // Day-reset handler — called by StudyDurationPanel watcher
    const handleDayReset = useCallback(async (newDate) => {
        if (newDate === currentUtcDateRef.current) return;
        currentUtcDateRef.current = newDate;

        const ts = Date.now();
        const freshOffline = (() => { try { return getTodayOfflineStudySeconds(); } catch { return 0; } })();

        // Reset own timeline
        setMembers(prev => prev.map(m => ({
            ...m,
            presenceTimeline: m.isMe ? [{ type: 'study', startUtc: ts, endUtc: null }] : [],
            offlineStudySecondsToday: m.isMe ? freshOffline : 0,
            todayUtcDate: newDate,
            isOnBreak: false,
        })));

        // Persist
        try {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (stateStr) {
                const s = JSON.parse(stateStr);
                s.todayUtcDate = newDate;
                s.presenceTimeline = [{ type: 'study', startUtc: ts, endUtc: null }];
                s.offlineStudySecondsToday = freshOffline;
                s.isOnBreak = false;
                localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify(s));
            }
        } catch { /* ignore */ }

        // Broadcast P2P_DAY_RESET so all peers also reset
        if (!window.electron) return;
        try {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (!stateStr) return;
            const state = JSON.parse(stateStr);
            if (!state.isActive || !state.roomId) return;
            const myDeviceId = await window.electron.invoke('get-device-id');
            const friendsList = await window.electron.invoke('friends:get');
            if (!friendsList?.length) return;
            for (const friend of friendsList) {
                const fd = await window.electron.invoke('get-friend-device-id', friend.id);
                if (fd) window.electron.sendP2PData({
                    target: fd,
                    data: { code: P2P_DAY_RESET, roomId: state.roomId, userId: state.userId, newUtcDate: newDate, messageId: generateMessageId() },
                    sender: myDeviceId
                }).catch(() => {});
            }
        } catch { /* ignore */ }
    }, []);

    // Show the exit panel — Stop button and window-close both route here
    const triggerExitPanel = useCallback(() => {
        setIsActive(false);
        setIsPaused(true);
        setHonestyAnswer(null);
        setGoalAnswer(null);
        setShowExitPanel(true);
    }, []);

    // Window close interception: show the exit panel instead of hard-closing
    // (main.cjs sends 'trigger-live-study-stop' for the X button; beforeunload
    //  also fires for app-level closes — handled by the IPC listener below)
    useEffect(() => {
        if (!window.electron) return;
        const removeTrigger = window.electron.on('trigger-live-study-stop', () => {
            triggerExitPanel();
        });
        return () => removeTrigger();
    }, [triggerExitPanel]);

    // Called when user finishes both panels and clicks Confirm
    const confirmExit = useCallback(async (goalAchieved) => {
        if (isTerminating) return;
        setIsTerminating(true);
        const code = goalAchieved ? TERMINATION_CODES.GOAL_ACHIEVED : TERMINATION_CODES.NORMAL_LEAVE;
        await terminateLiveRoom(code);
    }, [isTerminating]);

    // Cancelled — resume
    const cancelExit = useCallback(() => {
        setShowExitPanel(false);
        setHonestyAnswer(null);
        setGoalAnswer(null);
        setIsActive(true);
        setIsPaused(false);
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

    const generateGradientStyle = (baseColor) => {
        const hexToHsl = (hex) => {
            let r = parseInt(hex.slice(1, 3), 16) / 255;
            let g = parseInt(hex.slice(3, 5), 16) / 255;
            let b = parseInt(hex.slice(5, 7), 16) / 255;
            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            let h, s, l = (max + min) / 2;
            if (max === min) { h = s = 0; } else {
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
        return {
            background: `linear-gradient(to bottom right, hsl(${hsl.h}, ${Math.min(hsl.s + 20, 100)}%, ${Math.max(hsl.l - 35, 5)}%), hsl(220, 20%, 12%), hsl(${(hsl.h + 60) % 360}, ${Math.min(hsl.s + 10, 80)}%, ${Math.max(hsl.l - 30, 8)}%))`
        };
    };

    const hexToRgb = (hex) => ({ r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) });
    const rgbToHex = (r, g, b) => `#${[r,g,b].map(c => Math.max(0, Math.min(255, c)).toString(16).padStart(2,'0')).join('')}`;

    const handleRgbChange = (channel, value) => {
        const rgb = hexToRgb(focusColor);
        setFocusColor(rgbToHex(
            channel === 'r' ? parseInt(value)||0 : rgb.r,
            channel === 'g' ? parseInt(value)||0 : rgb.g,
            channel === 'b' ? parseInt(value)||0 : rgb.b
        ));
    };

    const myMember = members.find(m => m.isMe);

    // -- Network gate overlay: blocks room while offline --
    if (netState === 'checking' || netState === 'offline' || netState === 'lost') {
        return (
            <div
                className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 text-white"
                style={generateGradientStyle(focusColor)}
            >
                <BreathingCircle isPaused />
                {netState === 'checking' && (
                    <>
                        <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <p className="text-white/60 text-sm font-medium tracking-wide">Checking connection…</p>
                    </>
                )}
                {(netState === 'offline' || netState === 'lost') && (
                    <>
                        <div className="flex flex-col items-center gap-2 text-center">
                            <span className="text-5xl">📡</span>
                            <p className="text-white font-semibold text-lg tracking-wide">
                                {netState === 'lost' ? 'Connection Lost' : 'No Internet Connection'}
                            </p>
                            <p className="text-white/40 text-xs max-w-xs">
                                {netState === 'lost'
                                    ? 'Your internet dropped. Re-enable it to rejoin the room.'
                                    : 'The Live Study Room requires internet to broadcast your presence to other members.'}
                            </p>
                        </div>
                        <div className="flex flex-col gap-2 w-56">
                            <button
                                onClick={() => window.networkMonitor?.openSettings()}
                                className="w-full py-3 rounded-2xl bg-white text-black text-sm font-bold hover:bg-zinc-100 transition-all"
                            >
                                Open Network Settings
                            </button>
                            <button
                                onClick={() => window.networkMonitor?.retry(NET_SESSION)}
                                className="w-full py-3 rounded-2xl bg-white/10 border border-white/20 text-white text-sm font-medium hover:bg-white/20 transition-all"
                            >
                                I'm Back Online — Retry
                            </button>
                        </div>
                    </>
                )}
            </div>
        );
    }

    return (
        <div
            className={`fixed inset-0 z-50 flex flex-col items-center justify-center text-white overflow-hidden transition-all duration-700 ${isPaused ? 'grayscale brightness-75' : ''}`}
            style={generateGradientStyle(focusColor)}
        >
            <BreathingCircle isPaused={isPaused || !isActive} />

            {/* Left Collapsible Members Panel */}
            <div className={`absolute top-0 left-0 bottom-0 z-30 flex transition-transform duration-500 ${isColumnOpen ? 'translate-x-0' : '-translate-x-full'}`}>
                <div className="w-52 bg-black/50 backdrop-blur-2xl border-r border-white/10 h-full flex flex-col">
                    {/* Header */}
                    <div className="pt-20 px-4 pb-3 border-b border-white/5">
                        <h3 className="text-[10px] font-bold text-white/40 uppercase tracking-widest text-center">
                            Present Members
                        </h3>
                        <p className="text-[9px] text-white/25 text-center mt-1">{members.length} in room</p>
                    </div>
                    
                    {/* Member list */}
                    <div className="flex-1 overflow-y-auto px-3 py-4 space-y-3" style={{ scrollbarWidth: 'none' }}>
                        {isEditingGoal && myMember ? (
                            <EditMyGoalPanel
                                currentGoal={myMember.goal}
                                currentStudyTillUtc={myMember.studyTillUtc}
                                onSave={handleSaveMyGoal}
                                onCancel={() => setIsEditingGoal(false)}
                            />
                        ) : null}
                        {members.map(member => (
                            <MemberCard
                                key={member.id}
                                member={member}
                                onEdit={() => setIsEditingGoal(true)}
                            />
                        ))}
                    </div>

                    {/* Study Duration Panel — below member list */}
                    <StudyDurationPanel members={members} onDayReset={handleDayReset} />
                </div>

                {/* Toggle handle */}
                <button
                    onClick={() => setIsColumnOpen(!isColumnOpen)}
                    className="absolute top-1/2 -right-11 -translate-y-1/2 bg-black/50 backdrop-blur-md border border-white/10 border-l-0 rounded-r-2xl px-2 py-4 text-white/50 hover:text-white hover:bg-black/70 transition-all group flex flex-col items-center gap-2"
                    title="Present Members"
                >
                    <Users size={16} className="group-hover:scale-110 transition-transform" />
                    {members.length > 0 && (
                        <span className="text-[9px] font-bold text-white/40">{members.length}</span>
                    )}
                    <ChevronLeft size={12} className={`transition-transform duration-300 ${isColumnOpen ? '' : 'rotate-180'}`} />
                </button>
            </div>

            {/* Top Bar */}
            <div className="absolute top-6 right-6 z-20 flex items-center gap-4">
                <div className="bg-black/30 backdrop-blur-md px-4 py-1.5 rounded-full border border-white/10 text-xs font-medium text-white/70">
                    {(() => {
                        try {
                            const s = JSON.parse(localStorage.getItem(LIVE_STUDY_STATE_KEY));
                            if (s?.isActive && s?.roomName) return s.roomName;
                        } catch { /* */ }
                        return 'Live Study Room';
                    })()}
                </div>
            </div>

            {/* Timer */}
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

                {!isActive && !isPaused && (
                    <div className="relative mt-4">
                        <button
                            onClick={() => { setTempHours(Math.floor(workDuration / 60)); setTempMinutes(workDuration % 60); setShowDurationPicker(true); }}
                            className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 hover:text-white transition-all hover:scale-105 active:scale-95 bg-white/5 border border-white/10 px-3 py-1 rounded-full pointer-events-auto"
                        >
                            Edit Duration
                        </button>

                        {showDurationPicker && (
                            <div className="absolute top-full left-1/2 -translate-x-1/2 mt-3 bg-zinc-900 border border-zinc-700 rounded-xl p-4 shadow-2xl z-50 w-64 animate-in fade-in zoom-in-95 duration-200 pointer-events-auto text-left">
                                <h4 className="text-sm font-medium text-zinc-400 mb-3 uppercase tracking-wider text-center">Set Duration</h4>
                                <div className="flex p-1 bg-zinc-800 rounded-lg mb-4">
                                    <button onClick={() => setIsTimerless(false)} className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${!isTimerless ? 'bg-zinc-700 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-300'}`}>Fixed</button>
                                    <button onClick={() => setIsTimerless(true)} className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${isTimerless ? 'bg-teal-500 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-300'}`}>Timerless</button>
                                </div>
                                {isTimerless ? (
                                    <div className="flex flex-col items-center justify-center h-20 mb-4 text-center px-2">
                                        <span className="text-sm text-zinc-300 font-medium opacity-90 italic mb-1">"As much as I can"</span>
                                        <span className="text-[10px] text-zinc-500 leading-tight">Timer counts up indefinitely until you stop.</span>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2 justify-center mb-4">
                                        <div className="flex flex-col items-center">
                                            <input type="number" min="0" max="12" value={tempHours} onChange={(e) => setTempHours(Math.max(0, parseInt(e.target.value) || 0))} className="w-16 bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-center text-xl font-bold text-white focus:outline-none focus:border-teal-500" />
                                            <span className="text-[10px] text-zinc-500 mt-1 uppercase">Hrs</span>
                                        </div>
                                        <span className="text-xl font-bold text-zinc-600 pb-4">:</span>
                                        <div className="flex flex-col items-center">
                                            <input type="number" min="0" max="59" value={tempMinutes} onChange={(e) => setTempMinutes(Math.max(0, Math.min(59, parseInt(e.target.value) || 0)))} className="w-16 bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-2 text-center text-xl font-bold text-white focus:outline-none focus:border-teal-500" />
                                            <span className="text-[10px] text-zinc-500 mt-1 uppercase">Mins</span>
                                        </div>
                                    </div>
                                )}
                                <div className="grid grid-cols-2 gap-2">
                                    <button onClick={() => setShowDurationPicker(false)} className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-sm text-zinc-300 transition-colors text-center">Cancel</button>
                                    <button onClick={() => {
                                        const totalMins = (tempHours * 60) + tempMinutes;
                                        if (isTimerless || totalMins > 0) {
                                            setWorkDuration(totalMins);
                                            setTimeLeft(isTimerless ? 0 : totalMins * 60);
                                            setIsOvertime(false);
                                            setShowDurationPicker(false);
                                        }
                                    }} className="px-3 py-2 bg-teal-600 hover:bg-teal-500 rounded-lg text-sm text-white font-medium transition-colors text-center">Save</button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Control Bar */}
            <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-40 flex items-center gap-6 animate-in slide-in-from-bottom-8 fade-in duration-700">
                {!isActive ? (
                    <button onClick={handleResume} className="group relative flex items-center justify-center w-16 h-16 rounded-full bg-white text-black shadow-[0_0_40px_rgba(255,255,255,0.3)] hover:scale-105 active:scale-95 transition-all duration-300" title={isPaused ? 'Resume Session' : 'Start Session'}>
                        <svg viewBox="0 0 24 24" fill="black" width={28} height={28} className="ml-1"><path d="M8 5v14l11-7z"/></svg>
                        {!isPaused && <div className="absolute inset-0 rounded-full border border-white/50 animate-ping opacity-20"></div>}
                    </button>
                ) : (
                    // "Take a Break" replaces the old Pause circle
                    <button
                        onClick={handlePause}
                        className="group relative flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/15 shadow-2xl transition-all duration-300 hover:scale-105 active:scale-95 text-white"
                        title="Take a Break"
                    >
                        <Coffee size={18} className="text-white/80" />
                        <span className="text-xs font-semibold tracking-widest uppercase text-white/80">Take a Break</span>
                    </button>
                )}
                <button
                    onClick={triggerExitPanel}
                    className="group relative flex items-center justify-center w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 backdrop-blur-md hover:bg-red-500/20 hover:border-red-500/40 hover:scale-105 active:scale-95 transition-all duration-300"
                    title="Stop & Leave Room"
                >
                    <Square size={20} className="fill-red-400 text-red-400 group-hover:fill-red-300 group-hover:text-red-300 transition-all" />
                </button>
            </div>

            {/* Settings Button */}
            <button onClick={() => setShowFocusSettings(!showFocusSettings)} className={`absolute top-6 left-6 z-20 p-3 rounded-xl transition-all duration-300 ${showFocusSettings ? 'bg-white/20 backdrop-blur-sm' : 'bg-white/5 hover:bg-white/15'}`} title="Color Theme Settings">
                <SettingsIcon size={22} className={`transition-all duration-300 ${showFocusSettings ? 'rotate-90 opacity-100' : 'opacity-50 hover:opacity-100'}`} />
            </button>

            {/* Settings Panel */}
            {showFocusSettings && (
                <div ref={settingsRef} className="absolute top-20 left-6 z-20 bg-black/40 backdrop-blur-xl rounded-2xl p-6 border border-white/10 shadow-2xl animate-in slide-in-from-top-2 fade-in duration-200 min-w-[220px]">
                    <h3 className="text-sm font-semibold mb-6 flex items-center justify-center gap-2 text-white/90 uppercase tracking-widest text-[10px]">
                        <Palette size={14} /> Color Theme
                    </h3>
                    <div className="flex justify-center mb-6">
                        <div className="relative group">
                            <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-white/10 group-hover:border-white/30 transition-all shadow-xl">
                                <input type="color" value={focusColor} onChange={(e) => setFocusColor(e.target.value)} className="w-[150%] h-[150%] -mt-[25%] -ml-[25%] cursor-pointer p-0 border-0" title="Choose room color" />
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                        {['r', 'g', 'b'].map(channel => (
                            <div key={channel} className="flex flex-col gap-1">
                                <label className="text-[10px] text-white/40 uppercase font-bold text-center tracking-wider">{channel}</label>
                                <input type="number" min="0" max="255" value={hexToRgb(focusColor)[channel]} onChange={(e) => handleRgbChange(channel, e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-lg px-2 py-2 text-center text-sm font-mono text-white focus:outline-none focus:border-white/30 focus:bg-white/10 transition-all hover:bg-white/10" />
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <audio ref={audioRef} src="data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwJFHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBh1y0fDTgjMGHm7A7+OZUQ0PVqnn7bllHgU3k9jxy3IqBSN90fDaj0IJGGC17+ehUxELUp/i8adcGAg+ltryxHUpCCJ40fDajkAPE1+367NpIAU3ktjw0XQrBXnF8N+QQQYNW7Tp7KhabggvgtLvx3coBiFv0vDajkAOGWW57+CYUwwQU6bi8ql" />
            <JoinToasts />

            {/* ============================================================
                EXIT PANEL PORTAL
                Two side-by-side cards:
                  LEFT  — Honesty check ("Did I study honestly?")
                  RIGHT — Goal check ("Did you achieve your room goal?")
                Both must be answered before the Confirm button unlocks.
                ============================================================ */}
            {showExitPanel && createPortal(
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
                    <div className="flex gap-4 max-w-2xl w-full px-6">

                        {/* LEFT — Honesty Panel */}
                        <div className="flex-1 bg-zinc-900/95 border border-zinc-700/60 rounded-2xl p-6 flex flex-col items-center text-center shadow-2xl">
                            <div className="w-14 h-14 bg-green-500/10 rounded-full flex items-center justify-center mb-4">
                                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-green-500">
                                    <path d="M18 6L7 17l-5-5" />
                                    <path d="m22 10l-7.5 7.5L13 16" />
                                </svg>
                            </div>
                            <h3 className="text-lg font-bold text-white mb-1">Did I Study Honestly?</h3>
                            <p className="text-xs text-zinc-400 mb-5 leading-relaxed">Were you genuinely focused during this session?</p>
                            <div className="grid grid-cols-2 gap-2 w-full">
                                <button
                                    onClick={() => setHonestyAnswer(false)}
                                    className={`py-2.5 rounded-xl text-sm font-medium transition-all border ${
                                        honestyAnswer === false
                                            ? 'bg-red-600 border-red-500 text-white shadow-lg shadow-red-500/20'
                                            : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
                                    }`}
                                >
                                    No, I didn't
                                </button>
                                <button
                                    onClick={() => setHonestyAnswer(true)}
                                    className={`py-2.5 rounded-xl text-sm font-medium transition-all border ${
                                        honestyAnswer === true
                                            ? 'bg-green-600 border-green-500 text-white shadow-lg shadow-green-500/20'
                                            : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
                                    }`}
                                >
                                    Yes, I did
                                </button>
                            </div>
                        </div>

                        {/* RIGHT — Goal Achieved Panel */}
                        <div className="flex-1 bg-zinc-900/95 border border-zinc-700/60 rounded-2xl p-6 flex flex-col items-center text-center shadow-2xl">
                            <div className="w-14 h-14 bg-yellow-500/10 rounded-full flex items-center justify-center mb-4">
                                <Trophy size={26} className="text-yellow-400" />
                            </div>
                            <h3 className="text-lg font-bold text-white mb-1">Did you achieve your Study Room Goal?</h3>
                            <p className="text-xs text-zinc-400 mb-5 leading-relaxed">
                                {(() => {
                                    try {
                                        const s = JSON.parse(localStorage.getItem(LIVE_STUDY_STATE_KEY));
                                        return s?.goal ? `🎯 ${s.goal}` : 'Your session goal';
                                    } catch { return 'Your session goal'; }
                                })()}
                            </p>
                            <div className="grid grid-cols-2 gap-2 w-full">
                                <button
                                    onClick={() => setGoalAnswer(false)}
                                    className={`py-2.5 rounded-xl text-sm font-medium transition-all border ${
                                        goalAnswer === false
                                            ? 'bg-zinc-600 border-zinc-500 text-white shadow-lg'
                                            : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
                                    }`}
                                >
                                    Not yet
                                </button>
                                <button
                                    onClick={() => setGoalAnswer(true)}
                                    className={`py-2.5 rounded-xl text-sm font-medium transition-all border ${
                                        goalAnswer === true
                                            ? 'bg-yellow-500 border-yellow-400 text-black shadow-lg shadow-yellow-500/20'
                                            : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
                                    }`}
                                >
                                    Yes! 🎉
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Action row */}
                    <div className="absolute bottom-12 flex gap-3 items-center">
                        <button
                            onClick={cancelExit}
                            className="px-6 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-full text-sm text-white/60 hover:text-white transition-all"
                        >
                            Resume Session
                        </button>
                        <button
                            onClick={() => confirmExit(goalAnswer === true)}
                            disabled={honestyAnswer === null || goalAnswer === null || isTerminating}
                            className={`px-8 py-2.5 rounded-full text-sm font-bold tracking-wide transition-all ${
                                honestyAnswer !== null && goalAnswer !== null && !isTerminating
                                    ? 'bg-white text-black hover:bg-zinc-200 shadow-[0_0_30px_rgba(255,255,255,0.2)] hover:scale-105 active:scale-95'
                                    : 'bg-white/10 text-white/30 cursor-not-allowed'
                            }`}
                        >
                            {isTerminating ? 'Leaving...' : 'Confirm & Leave'}
                        </button>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export default LiveStudyRoom;
