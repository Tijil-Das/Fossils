import React from 'react';
import { Timer } from 'lucide-react';
import { getAnalyticsLogs } from '../../utils/store';

/**
 * Average Session Duration Analytics
 * 
 * Calculates the mean of all session active times (excluding pauses).
 * Displays: "Your average session duration is X. This is the session length that works best for you."
 */

const AverageSessionDuration = () => {
    const logs = Object.values(getAnalyticsLogs());

    const result = (() => {
        if (!logs || logs.length === 0) return null;

        // Get active minutes for each session (already excludes pauses)
        const sessionDurations = logs
            .map(session => session.activeMinutes || session.summary?.totalActiveMinutes || 0)
            .filter(mins => mins > 0); // Filter out 0-duration sessions

        if (sessionDurations.length === 0) return null;

        // Calculate mean
        const totalMinutes = sessionDurations.reduce((acc, mins) => acc + mins, 0);
        const avgMinutes = totalMinutes / sessionDurations.length;

        // Format duration
        const hours = Math.floor(avgMinutes / 60);
        const mins = Math.round(avgMinutes % 60);

        let formatted;
        if (hours > 0) {
            formatted = mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
        } else {
            formatted = `${mins} min${mins !== 1 ? 's' : ''}`;
        }

        return {
            formatted,
            sessionCount: sessionDurations.length
        };
    })();

    if (!result) {
        return (
            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                <div className="flex items-center gap-4 mb-2">
                    <div className="p-3 bg-cyan-500/10 rounded-lg">
                        <Timer className="text-cyan-500" size={24} />
                    </div>
                    <div>
                        <div className="text-sm text-secondary">Avg Session Duration</div>
                        <div className="text-lg font-bold text-zinc-400">Not enough data</div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="bg-surface border border-zinc-800 rounded-xl p-6">
            <div className="flex items-center gap-4 mb-2">
                <div className="p-3 bg-cyan-500/10 rounded-lg">
                    <Timer className="text-cyan-500" size={24} />
                </div>
                <div>
                    <div className="text-sm text-secondary">Avg Session Duration</div>
                    <div className="text-xl font-bold text-white">
                        {result.formatted}
                    </div>
                    <div className="text-xs text-zinc-400 mt-1">
                        This is the session length that works best for you
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AverageSessionDuration;
