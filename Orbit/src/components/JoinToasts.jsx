import React, { useState, useEffect } from 'react';
import { generateAvatarSVG } from '../utils/avatarUtils';

export default function JoinToasts() {
    const [toasts, setToasts] = useState([]);

    useEffect(() => {
        // --- JOIN toast handler ---
        const handleJoinEvent = async (e) => {
            const { userId, userName, goal } = e.detail;
            
            const id = Date.now().toString() + '_join';
            let src = null;
            let svg = generateAvatarSVG(userName || 'User', 40);

            try {
                if (window.orbit?.dp?.load && userId) {
                    const res = await window.orbit.dp.load(userId, 40);
                    if (res?.dataUrl) src = res.dataUrl;
                }
            } catch (err) {
                console.warn('[JoinToasts] Failed to load dp', err);
            }

            setToasts(prev => [...prev, { id, userName, src, svg, goal: goal || null, type: 'join' }]);

            setTimeout(() => {
                setToasts(prev => prev.filter(t => t.id !== id));
            }, 4000);
        };

        // --- LEAVE toast handler (from conflict resolution or explicit 1296) ---
        const handleLeaveEvent = async (e) => {
            const { userId, userName, src: existingSrc } = e.detail;

            const id = Date.now().toString() + '_leave';
            let src = existingSrc || null;
            let svg = generateAvatarSVG(userName || 'User', 40);

            // If we don't already have their DP cached, try fetching it
            if (!src) {
                try {
                    if (window.orbit?.dp?.load && userId) {
                        const res = await window.orbit.dp.load(userId, 40);
                        if (res?.dataUrl) src = res.dataUrl;
                    }
                } catch { /* ignore */ }
            }

            setToasts(prev => [...prev, { id, userName, src, svg, type: 'leave' }]);

            setTimeout(() => {
                setToasts(prev => prev.filter(t => t.id !== id));
            }, 4000);
        };

        window.addEventListener('live-study-join', handleJoinEvent);
        window.addEventListener('live-study-leave-detected', handleLeaveEvent);
        return () => {
            window.removeEventListener('live-study-join', handleJoinEvent);
            window.removeEventListener('live-study-leave-detected', handleLeaveEvent);
        };
    }, []);

    if (toasts.length === 0) return null;

    return (
        <div className="fixed bottom-6 right-6 z-[9999] flex flex-col gap-3 pointer-events-none">
            {toasts.map(toast => (
                <div
                    key={toast.id}
                    className={`${
                        toast.type === 'leave'
                            ? 'bg-zinc-900/95 border-red-500/20'
                            : 'bg-zinc-900 border-zinc-700/50'
                    } border rounded-full px-2 py-1.5 pr-4 flex items-center gap-3 shadow-2xl animate-in slide-in-from-bottom-5 fade-in duration-300`}
                >
                    {toast.src ? (
                        <img src={toast.src} alt="dp" className="w-10 h-10 rounded-full object-cover border border-white/10" />
                    ) : (
                        <div 
                            className="w-10 h-10 rounded-full overflow-hidden border border-white/10 flex items-center justify-center shrink-0"
                            dangerouslySetInnerHTML={{ __html: toast.svg }}
                        />
                    )}
                    <p className="text-sm font-medium text-white tracking-wide">
                        {toast.type === 'leave' ? (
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
            ))}
        </div>
    );
}
