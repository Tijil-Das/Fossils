import React, { useState, useCallback, useRef } from 'react';
import { Phone, Video, X, Wifi, Loader2, Signal, UserCheck, AlertCircle, MessageSquare } from 'lucide-react';
import { generateMessageId } from '../data_exchange/messageId';
import { P2P_CALL_PRESENCE_PROBE, P2P_CALL_PRESENCE_REPLY } from '../utils/values.js';
import { generateAvatarSVG } from '../utils/avatarUtils';

// Duration to wait for replies (ms) — Hyperswarm DHT lookup can take a few seconds
const SCAN_TIMEOUT_MS = 20000;

const OnlineFriendsPanel = ({ onClose, onCallFriend }) => {
    const [phase, setPhase] = useState('idle'); // 'idle' | 'scanning' | 'done' | 'no_friends'
    const [onlineFriends, setOnlineFriends] = useState([]);
    const [elapsed, setElapsed] = useState(0);
    const unsubscribeRef = useRef(null);
    const timerRef = useRef(null);
    const elapsedRef = useRef(null);

    const startScan = useCallback(async () => {
        if (phase === 'scanning') return;
        setPhase('scanning');
        setOnlineFriends([]);
        setElapsed(0);

        // Elapsed-time ticker for the progress bar
        elapsedRef.current = setInterval(() => {
            setElapsed(prev => Math.min(prev + 100, SCAN_TIMEOUT_MS));
        }, 100);

        try {
            if (!window.electron) {
                console.log('[Call] No window.electron, setting done');
                setPhase('done');
                clearInterval(elapsedRef.current);
                return;
            }

            // 1. Fetch friends FIRST to immediately catch empty lists
            let rawFriendsList = [];
            try {
                if (window.orbit?.friends?.get) {
                    rawFriendsList = await window.orbit.friends.get();
                }
            } catch (err) {
                console.warn('[Call] Could not fetch friends list:', err);
                rawFriendsList = [];
            }

            console.log('[Call] rawFriendsList:', rawFriendsList, 'type:', typeof rawFriendsList, 'isArray:', Array.isArray(rawFriendsList));

            let friendsList = [];
            if (Array.isArray(rawFriendsList)) {
                friendsList = rawFriendsList;
            } else if (rawFriendsList && typeof rawFriendsList === 'object') {
                friendsList = Object.values(rawFriendsList);
            }

            console.log('[Call] parsed friendsList:', friendsList, 'length:', friendsList.length);
            // DEBUG ALERT FOR USER:
            if (friendsList.length !== 0) {
                alert(`DEBUG: friendsList is NOT empty. length=${friendsList.length}. First item=${JSON.stringify(friendsList[0])}`);
            }

            if (friendsList.length === 0) {
                console.log('[Call] Friends list is empty! Setting no_friends');
                setPhase('no_friends');
                clearInterval(elapsedRef.current);
                return;
            }

            // 2. Only fetch device ID if we actually have friends to scan
            const myDeviceId = await window.electron.invoke('get-device-id');

            const probeMessageId = generateMessageId();
            const discovered = new Map(); // deviceId → { userId, userName, deviceId, friendId }

            // Listen for 1304 replies
            unsubscribeRef.current = window.electron.onP2PData((payload) => {
                if (
                    payload?.data?.code === P2P_CALL_PRESENCE_REPLY &&
                    payload.data.messageId === probeMessageId
                ) {
                    const senderDeviceId = payload.from;
                    if (!discovered.has(senderDeviceId)) {
                        // Find which friend this device belongs to
                        const matchedFriend = friendsList.find(f => {
                            // We'll match by the userId in the reply, cross-referenced with friends list
                            return f.id === payload.data.userId;
                        });

                        const entry = {
                            userId: payload.data.userId,
                            userName: payload.data.userName || (matchedFriend?.name) || 'Orbit User',
                            deviceId: senderDeviceId,
                            friendId: matchedFriend?.id || payload.data.userId,
                        };

                        discovered.set(senderDeviceId, entry);
                        setOnlineFriends(Array.from(discovered.values()));
                    }
                }
            });

            // Broadcast probe to all friends
            for (const friend of friendsList) {
                try {
                    const friendDeviceId = await window.electron.invoke('get-friend-device-id', friend.id);
                    if (friendDeviceId) {
                        window.electron.sendP2PData({
                            target: friendDeviceId,
                            data: { code: P2P_CALL_PRESENCE_PROBE, messageId: probeMessageId },
                            sender: myDeviceId,
                        }).catch(e => console.log(`[Call] Friend ${friend.id} unreachable: ${e.message}`));
                    }
                } catch (e) {
                    console.warn('[Call] Could not get device id for friend:', friend.id, e.message);
                }
            }

            // Finalize after timeout
            timerRef.current = setTimeout(() => {
                console.log('[Call] Timeout reached. Setting done.');
                if (unsubscribeRef.current) {
                    unsubscribeRef.current();
                    unsubscribeRef.current = null;
                }
                clearInterval(elapsedRef.current);
                setElapsed(SCAN_TIMEOUT_MS);
                setPhase('done');
            }, SCAN_TIMEOUT_MS);

        } catch (e) {
            console.error('[Call] Scan error caught in main try-catch! Error:', e);
            clearInterval(elapsedRef.current);
            if (unsubscribeRef.current) unsubscribeRef.current();
            setPhase('done');
        }
    }, [phase]);

    const handleClose = () => {
        clearTimeout(timerRef.current);
        clearInterval(elapsedRef.current);
        if (unsubscribeRef.current) {
            unsubscribeRef.current();
            unsubscribeRef.current = null;
        }
        onClose?.();
    };

    const progressPercent = Math.round((elapsed / SCAN_TIMEOUT_MS) * 100);

    return (
        <>
            {/* Backdrop */}
            <div
                className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm"
                onClick={handleClose}
            />

            {/* Panel */}
            <div className="fixed z-[201] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2
                            w-[420px] max-h-[560px] flex flex-col
                            bg-[#0e0e12]/95 backdrop-blur-2xl
                            border border-white/10 rounded-3xl shadow-2xl
                            animate-in fade-in zoom-in-95 duration-200"
                 style={{ boxShadow: '0 0 80px rgba(99,102,241,0.15)' }}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/8 flex-shrink-0">
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center">
                            <Signal size={15} className="text-indigo-400" />
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-white tracking-tight">Find Online Friends</h2>
                            <p className="text-[11px] text-white/35 mt-0.5">Scan who's reachable right now</p>
                        </div>
                    </div>
                    <button
                        onClick={handleClose}
                        className="p-1.5 rounded-lg text-white/30 hover:text-white hover:bg-white/8 transition-all"
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto px-6 py-5 min-h-[200px]">
                    {phase === 'idle' && (
                        <div className="flex flex-col items-center justify-center py-6 gap-4">
                            <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center">
                                <Wifi size={28} className="text-indigo-400" />
                            </div>
                            <div className="text-center">
                                <p className="text-white/80 font-medium text-sm">Ready to scan</p>
                                <p className="text-white/35 text-xs mt-1">
                                    We'll ping all your friends over Hyperswarm and show who replies.
                                </p>
                            </div>
                        </div>
                    )}

                    {phase === 'scanning' && (
                        <div className="flex flex-col gap-4">
                            {/* Progress bar */}
                            <div className="flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <Loader2 size={13} className="text-indigo-400 animate-spin" />
                                        <span className="text-xs text-white/50">Pinging friends via Hyperswarm DHT…</span>
                                    </div>
                                    <span className="text-[10px] text-white/25 font-mono">{progressPercent}%</span>
                                </div>
                                <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-100"
                                        style={{ width: `${progressPercent}%` }}
                                    />
                                </div>
                            </div>

                            {/* Live results streaming in */}
                            {onlineFriends.length === 0 ? (
                                <div className="flex items-center justify-center py-4 text-white/25 text-xs">
                                    Waiting for replies…
                                </div>
                            ) : (
                                <FriendList friends={onlineFriends} onCallFriend={onCallFriend} />
                            )}
                        </div>
                    )}

                    {phase === 'done' && (
                        <div className="flex flex-col gap-3">
                            {onlineFriends.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-6 gap-3">
                                    <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/8 flex items-center justify-center">
                                        <AlertCircle size={22} className="text-white/25" />
                                    </div>
                                    <div className="text-center">
                                        <p className="text-white/50 text-sm font-medium">No friends online</p>
                                        <p className="text-white/25 text-xs mt-1">
                                            None of your friends responded within the scan window. They may be offline or the app may be closed.
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    <div className="flex items-center gap-2 mb-1">
                                        <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                        <span className="text-xs text-white/50 font-medium">
                                            {onlineFriends.length} friend{onlineFriends.length !== 1 ? 's' : ''} online
                                        </span>
                                    </div>
                                    <FriendList friends={onlineFriends} onCallFriend={onCallFriend} onClose={handleClose} />
                                </>
                            )}
                        </div>
                    )}

                    {phase === 'no_friends' && (
                        <div className="flex flex-col gap-3">
                            <div className="flex flex-col items-center justify-center py-6 gap-3">
                                <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/8 flex items-center justify-center">
                                    <UserCheck size={22} className="text-white/25" />
                                </div>
                                <div className="text-center">
                                    <p className="text-white/50 text-sm font-medium">Your friends list is empty</p>
                                    <p className="text-white/25 text-xs mt-1">
                                        Try adding some users to your friends list first.
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 pb-5 pt-3 border-t border-white/6 flex-shrink-0">
                    {phase === 'idle' && (
                        <button
                            onClick={startScan}
                            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500
                                       text-white text-sm font-semibold
                                       flex items-center justify-center gap-2
                                       transition-all shadow-lg shadow-indigo-500/20 active:scale-[0.98]"
                        >
                            <Signal size={15} />
                            Scan for Online Friends
                        </button>
                    )}
                    {phase === 'scanning' && (
                        <button
                            onClick={handleClose}
                            className="w-full py-2.5 rounded-xl bg-white/6 hover:bg-white/10
                                       text-white/50 hover:text-white text-sm font-medium
                                       transition-all"
                        >
                            Cancel
                        </button>
                    )}
                    {(phase === 'done' || phase === 'no_friends') && (
                        <button
                            onClick={startScan}
                            className="w-full py-2.5 rounded-xl bg-white/6 hover:bg-white/10
                                       text-white/60 hover:text-white text-sm font-medium
                                       flex items-center justify-center gap-2
                                       transition-all"
                        >
                            <Signal size={14} />
                            Scan Again
                        </button>
                    )}
                </div>
            </div>
        </>
    );
};

// ── Friend card list ───────────────────────────────────────────────────────────

function FriendList({ friends, onCallFriend, onClose }) {
    return (
        <div className="flex flex-col gap-2">
            {friends.map((friend) => (
                <FriendCard
                    key={friend.deviceId}
                    friend={friend}
                    onCallFriend={onCallFriend}
                    onClose={onClose}
                />
            ))}
        </div>
    );
}

function FriendCard({ friend, onCallFriend, onClose }) {
    return (
        <div className="flex items-center gap-3 bg-white/4 hover:bg-white/7 border border-white/8
                        rounded-2xl px-4 py-3 transition-all group">
            {/* Avatar */}
            <div
                className="w-10 h-10 rounded-full border-2 border-white/15 overflow-hidden
                           flex-shrink-0 shadow-lg"
                dangerouslySetInnerHTML={{ __html: generateAvatarSVG(friend.userName, 40) }}
            />

            {/* Info */}
            <div className="flex-1 overflow-hidden">
                <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-white truncate">{friend.userName}</span>
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 flex-shrink-0" title="Online" />
                </div>
                <span className="text-[10px] text-white/30 font-mono truncate block">
                    {friend.userId ? friend.userId.slice(0, 12) + '…' : 'Unknown ID'}
                </span>
            </div>

            {/* Call buttons */}
            <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                    onClick={() => { onCallFriend?.(friend, 'chat'); onClose?.(); }}
                    title="Text chat"
                    className="w-8 h-8 rounded-xl bg-blue-500/10 hover:bg-blue-500/20
                               border border-blue-500/20 hover:border-blue-500/40
                               flex items-center justify-center
                               text-blue-400 hover:text-blue-300
                               transition-all active:scale-90"
                >
                    <MessageSquare size={14} />
                </button>
                <button
                    onClick={() => { onCallFriend?.(friend, 'audio'); onClose?.(); }}
                    title="Voice call"
                    className="w-8 h-8 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20
                               border border-emerald-500/20 hover:border-emerald-500/40
                               flex items-center justify-center
                               text-emerald-400 hover:text-emerald-300
                               transition-all active:scale-90"
                >
                    <Phone size={14} />
                </button>
                <button
                    onClick={() => { onCallFriend?.(friend, 'video'); onClose?.(); }}
                    title="Video call"
                    className="w-8 h-8 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20
                               border border-indigo-500/20 hover:border-indigo-500/40
                               flex items-center justify-center
                               text-indigo-400 hover:text-indigo-300
                               transition-all active:scale-90"
                >
                    <Video size={14} />
                </button>
            </div>
        </div>
    );
}

export default OnlineFriendsPanel;
