import React from 'react';
import { Clock } from 'lucide-react';
import { getAnalyticsLogs } from '../../utils/store';

/**
 * Algorithm: Best Study Time
 * 
 * 1. For each session, find midpoints of active periods (between START/RESUME and PAUSE/STOP).
 * 2. Calculate mean datetime (m) of these midpoints.
 * 3. Calculate total active duration (t).
 * 4. Session's active window: [m - t/2, m + t/2].
 * 
 * Overall:
 * 1. Calculate mean of all session midpoints (b).
 * 2. Calculate average session duration (c).
 * 3. Strip date from b, compute r1 = b_time - c/2, r2 = b_time + c/2.
 * 4. Display: "You are Most active between r1 and r2".
 */

const BestStudyTime = () => {
    const logs = Object.values(getAnalyticsLogs());

    const result = (() => {
        if (!logs || logs.length === 0) return null;

        const sessionData = [];

        logs.forEach(session => {
            if (!session.events || session.events.length === 0) return;

            const activePeriods = [];
            let periodStart = null;

            session.events.forEach(event => {
                if (event.type === 'START' || event.type === 'RESUME') {
                    periodStart = event.timestamp;
                } else if ((event.type === 'PAUSE' || event.type === 'STOP' || event.type === 'COMPLETE') && periodStart) {
                    activePeriods.push({
                        start: periodStart,
                        end: event.timestamp,
                        midpoint: (periodStart + event.timestamp) / 2
                    });
                    periodStart = null;
                }
            });

            // If session ended abruptly (no explicit stop/pause at end), estimate from last event
            // This handles ongoing sessions or incomplete data.
            if (periodStart && session.endTime) {
                activePeriods.push({
                    start: periodStart,
                    end: new Date(session.endTime).getTime(),
                    midpoint: (periodStart + new Date(session.endTime).getTime()) / 2
                });
            }

            if (activePeriods.length === 0) return;

            // Calculate mean of midpoints (m) for this session
            const sumMidpoints = activePeriods.reduce((acc, p) => acc + p.midpoint, 0);
            const m = sumMidpoints / activePeriods.length;

            // Calculate total active duration (t) for this session
            const t = activePeriods.reduce((acc, p) => acc + (p.end - p.start), 0);

            if (t <= 0) return;

            sessionData.push({
                sessionMidpoint: m, // This is the 'a' value for this session
                totalDuration: t   // Total active ms
            });
        });

        if (sessionData.length === 0) return null;

        // Calculate overall mean of session midpoints (b)
        const sumSessionMidpoints = sessionData.reduce((acc, s) => acc + s.sessionMidpoint, 0);
        const b = sumSessionMidpoints / sessionData.length; // Mean timestamp

        // Calculate average session duration (c)
        const totalAllDurations = sessionData.reduce((acc, s) => acc + s.totalDuration, 0);
        const c = totalAllDurations / sessionData.length; // Average duration in ms

        // Strip date from b, keep only time-of-day component
        const bDate = new Date(b);
        const bTimeMs = (bDate.getHours() * 3600 + bDate.getMinutes() * 60 + bDate.getSeconds()) * 1000;

        // Calculate r1 and r2 (time of day in ms)
        const halfC = c / 2;
        let r1Ms = bTimeMs - halfC;
        let r2Ms = bTimeMs + halfC;

        // Handle day wrapping (if r1 is negative or r2 > 24 hours)
        const msInDay = 24 * 60 * 60 * 1000;
        if (r1Ms < 0) r1Ms += msInDay;
        if (r2Ms >= msInDay) r2Ms -= msInDay;

        // Format as HH:MM
        const formatTime = (ms) => {
            const totalSeconds = Math.floor(ms / 1000);
            const hours = Math.floor(totalSeconds / 3600) % 24;
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const ampm = hours >= 12 ? 'PM' : 'AM';
            const h12 = hours % 12 || 12;
            return `${h12}:${String(minutes).padStart(2, '0')} ${ampm}`;
        };

        return {
            r1: formatTime(r1Ms),
            r2: formatTime(r2Ms),
            avgDurationMins: Math.round(c / 60000) // For display
        };
    })();

    if (!result) {
        return (
            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                <div className="flex items-center gap-4 mb-2">
                    <div className="p-3 bg-purple-500/10 rounded-lg">
                        <Clock className="text-purple-500" size={24} />
                    </div>
                    <div>
                        <div className="text-sm text-secondary">Best Study Time</div>
                        <div className="text-lg font-bold text-zinc-400">Not enough data</div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="bg-surface border border-zinc-800 rounded-xl p-6">
            <div className="flex items-center gap-4 mb-2">
                <div className="p-3 bg-purple-500/10 rounded-lg">
                    <Clock className="text-purple-500" size={24} />
                </div>
                <div>
                    <div className="text-sm text-secondary">Best Study Time</div>
                    <div className="text-xl font-bold text-white">
                        {result.r1} – {result.r2}
                    </div>
                    <div className="text-xs text-zinc-400 mt-1">
                        You are most active during this window
                    </div>
                </div>
            </div>
        </div>
    );
};

export default BestStudyTime;
