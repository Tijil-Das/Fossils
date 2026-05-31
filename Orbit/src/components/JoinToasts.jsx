import React, { useState, useEffect } from 'react';
import { generateAvatarSVG } from '../utils/avatarUtils';

// ---------------------------------------------------------------------------
// Helper: fetch a user's display picture (other-user DP fetcher, not own)
// ---------------------------------------------------------------------------
async function fetchUserDP(userId, userName) {
    let src = null;
    const svg = generateAvatarSVG(userName || 'User', 40);
    try {
        if (window.orbit?.dp?.load && userId) {
            const res = await window.orbit.dp.load(userId, 40);
            if (res?.dataUrl) src = res.dataUrl;
        }
    } catch { /* ignore */ }
    return { src, svg };
}

// ---------------------------------------------------------------------------
// Toast types
//   'join'         — someone joined (or phantom-member discovery)
//   'leave'        — 1296 / conflict-resolved leave (normal)
//   'leave-goal'   — 1299 left after achieving goal
// ---------------------------------------------------------------------------
export default function JoinToasts() {
    const [toasts, setToasts] = useState([]);

    const addToast = (toast, durationMs = 5000) => {
        setToasts(prev => [...prev, toast]);
        setTimeout(() => {
            setToasts(prev => prev.filter(t => t.id !== toast.id));
        }, durationMs);
    };

    useEffect(() => {
        // --- JOIN toast (1293 JOIN_ROOM or phantom-member discovery) ---
        const handleJoinEvent = async (e) => {
            const { userId, userName, goal } = e.detail;
            const id = `${Date.now()}_join`;
            const { src, svg } = await fetchUserDP(userId, userName);
            addToast({ id, userId, userName, src, svg, goal: goal || null, type: 'join' });
        };

        // --- LEAVE toast (1296 or conflict-resolver phantom removal) ---
        const handleLeaveEvent = async (e) => {
            const { userId, userName, src: existingSrc } = e.detail;
            const id = `${Date.now()}_leave`;
            let src = existingSrc || null;
            let svg = generateAvatarSVG(userName || 'User', 40);
            if (!src) {
                const dp = await fetchUserDP(userId, userName);
                src = dp.src; svg = dp.svg;
            }
            addToast({ id, userId, userName, src, svg, type: 'leave' });
        };

        // --- LEAVE-NORMAL toast (1298 broadcasted by liveRoomTerminator) ---
        const handleLeave1298 = async (e) => {
            const { userId, userName } = e.detail;
            const id = `${Date.now()}_1298`;
            const { src, svg } = await fetchUserDP(userId, userName);
            addToast({ id, userId, userName, src, svg, type: 'leave' });
        };

        // --- LEAVE-GOAL toast (1299 broadcasted by liveRoomTerminator) ---
        const handleLeave1299 = async (e) => {
            const { userId, userName } = e.detail;
            const id = `${Date.now()}_1299`;
            const { src, svg } = await fetchUserDP(userId, userName);
            addToast({ id, userId, userName, src, svg, type: 'leave-goal' }, 6000);
        };

        window.addEventListener('live-study-join',            handleJoinEvent);
        window.addEventListener('live-study-leave-detected',  handleLeaveEvent);
        window.addEventListener('live-study-leave-1298',      handleLeave1298);
        window.addEventListener('live-study-leave-1299',      handleLeave1299);

        return () => {
            window.removeEventListener('live-study-join',            handleJoinEvent);
            window.removeEventListener('live-study-leave-detected',  handleLeaveEvent);
            window.removeEventListener('live-study-leave-1298',      handleLeave1298);
            window.removeEventListener('live-study-leave-1299',      handleLeave1299);
        };
    }, []);

    if (toasts.length === 0) return null;

    return (
        <div className="fixed bottom-6 right-6 z-[9999] flex flex-col gap-3 pointer-events-none">
            {toasts.map(toast => {
                const isLeave     = toast.type === 'leave';
                const isLeaveGoal = toast.type === 'leave-goal';

                return (
                    <div
                        key={toast.id}
                        className={`border rounded-full px-2 py-1.5 pr-4 flex items-center gap-3 shadow-2xl animate-in slide-in-from-bottom-5 fade-in duration-300 ${
                            isLeaveGoal
                                ? 'bg-zinc-900/95 border-yellow-500/30'
                                : isLeave
                                    ? 'bg-zinc-900/95 border-red-500/20'
                                    : 'bg-zinc-900 border-zinc-700/50'
                        }`}
                    >
                        {/* Display picture */}
                        {toast.src ? (
                            <img src={toast.src} alt="dp" className="w-10 h-10 rounded-full object-cover border border-white/10" />
                        ) : (
                            <div
                                className="w-10 h-10 rounded-full overflow-hidden border border-white/10 flex items-center justify-center shrink-0"
                                dangerouslySetInnerHTML={{ __html: toast.svg }}
                            />
                        )}

                        {/* Message */}
                        <p className="text-sm font-medium text-white tracking-wide">
                            {isLeaveGoal ? (
                                <>
                                    <span className="font-bold text-yellow-400">{toast.userName}</span>
                                    {' '}Left the Room after achieving their{' '}
                                    <span className="text-yellow-300">Goal</span>! 🏆
                                </>
                            ) : isLeave ? (
                                <>
                                    <span className="font-bold text-red-400">{toast.userName}</span> left the Study Room
                                </>
                            ) : (
                                <>
                                    <span className="font-bold text-blue-400">{toast.userName}</span> joined the Study Room
                                    {toast.goal && <span className="block text-xs text-zinc-400 mt-0.5">🎯 {toast.goal}</span>}
                                </>
                            )}
                        </p>
                    </div>
                );
            })}
        </div>
    );
}
