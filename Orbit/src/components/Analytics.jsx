import { useState, useMemo, useEffect } from 'react';
import { TrendingUp, Clock, Calendar, RefreshCw, RefreshCcw, Shield } from 'lucide-react';
import StudyIcon from './StudyIcon';
import { getAnalyticsLogs, updateStreak } from '../utils/store';
import RefillTracker from './RefillTracker';
import StudyTimeGraph from './Analytics/StudyTimeGraph';
import DrillDownPieChart from './Analytics/DrillDownPieChart';
import BestStudyTime from './Analytics/BestStudyTime';
import AverageSessionDuration from './Analytics/AverageSessionDuration';
import MockTestTracker from './MockTestTracker';

const Analytics = () => {
    const [activeTab, setActiveTab] = useState('study'); // 'study' or 'refill'

    // New States for Analytics Overhaul
    const [selectedDate, setSelectedDate] = useState(null);
    const [refreshTrigger, setRefreshTrigger] = useState(0);

    const handleRefresh = () => {
        setRefreshTrigger(prev => prev + 1);
    };

    // Derived Data for Key Metrics
    // Replacing legacy getStudyHistory with getAnalyticsLogs for accuracy
    const logs = useMemo(() => Object.values(getAnalyticsLogs()), [refreshTrigger]);

    // Global Refresh Policy: Update every 2 minutes, or every 15s if session is active
    useEffect(() => {
        const hasActiveSession = logs.some(l => !l.endTime);
        const intervalTime = hasActiveSession ? 15000 : 120000;
        const interval = setInterval(handleRefresh, intervalTime);
        return () => clearInterval(interval);
    }, [logs]);

    const totalHours = useMemo(() => {
        const totalMinutes = logs.reduce((acc, sess) => {
            // Use summary.totalActiveMinutes (or activeMinutes if flatten)
            // The structure is session.activeMinutes (from store Update) or session.summary.totalActiveMinutes?
            // Store's updateActiveSessionMinute updates logs[id].activeMinutes.
            // Store's finalizeAnalyticsSession updates logs[id].activeMinutes (and sometimes overwrites).
            // Let's use activeMinutes which is the primary source of truth we set.
            return acc + (sess.activeMinutes || 0);
        }, 0);
        return Math.round(totalMinutes / 60 * 10) / 10;
    }, [logs]);

    // Old manual calculation removed in favor of store-based logic
    // const streak = useMemo(() => calculateStreak(logs), [logs]);

    return (
        <div className="p-8 max-w-7xl mx-auto">
            {/* Tab Navigation */}
            <div className="mb-8 flex flex-wrap gap-4 justify-between items-center">
                <div className="flex bg-zinc-900 rounded-lg p-1 border border-zinc-800">
                    <button
                        onClick={() => setActiveTab('study')}
                        className={`px-6 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${activeTab === 'study'
                            ? 'bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-sm'
                            : 'text-zinc-400 hover:text-white'
                            }`}
                    >
                        <TrendingUp size={16} />
                        Study Analytics
                    </button>
                    <button
                        onClick={() => setActiveTab('refill')}
                        className={`px-6 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${activeTab === 'refill'
                            ? 'bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-sm'
                            : 'text-zinc-400 hover:text-white'
                            }`}
                    >
                        <RefreshCw size={16} />
                        Refill Tracker
                    </button>
                </div>

                {activeTab === 'study' && (
                    <button
                        onClick={handleRefresh}
                        className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                        title="Refresh Data"
                    >
                        <RefreshCcw size={18} />
                    </button>
                )}
            </div>

            {activeTab === 'refill' && <RefillTracker />}

            {activeTab === 'study' && (
                <>
                    {/* Key Metrics - NOTE: These might need refresh too if we want them live. 
                        Currently they rely on 'history' which is read at top level. 
                        Ideally we'd wrap store reading in a hook that subscribes to changes.
                        For now, this manual refresh will at least re-render the Component and re-call getStudyHistory().
                     */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                        {/* ... (Metrics implementation unchanged) ... */}
                        <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                            <div className="flex items-center gap-4 mb-2">
                                <div className="p-3 bg-blue-500/10 rounded-lg">
                                    <Clock className="text-blue-500" size={24} />
                                </div>
                                <div key={refreshTrigger}>
                                    {/* Force re-calc visually if needed, though 'totalHours' is useMemo'd on 'history' which is re-read on render */}
                                    <div className="text-sm text-secondary">Total Study Hours</div>
                                    <div className="text-2xl font-bold">{totalHours}h</div>
                                </div>
                            </div>
                        </div>

                        <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                            <div className="flex items-center gap-4 mb-2">
                                <div className="p-3 bg-green-500/10 rounded-lg">
                                    <StudyIcon size={24} />
                                </div>
                                <div>
                                    <div className="text-sm text-secondary">Study Sessions</div>
                                    <div className="text-2xl font-bold">{logs.length}</div>
                                </div>
                            </div>
                        </div>

                        <StreakStatus refreshTrigger={refreshTrigger} />

                        {/* Best Study Time */}
                        <BestStudyTime key={`bst-${refreshTrigger}`} />

                        {/* Average Session Duration */}
                        <AverageSessionDuration key={`asd-${refreshTrigger}`} />
                    </div>

                    {/* NEW ANALYTICS SECTION */}
                    <div className="grid grid-cols-1 gap-8 mb-8">
                        {/* 1. Time Timeline (Bar Graph) */}
                        <StudyTimeGraph
                            key={`graph-${refreshTrigger}`} // Force re-mount on refresh to re-fetch logs
                            selectedDate={selectedDate}
                            onSelectDate={setSelectedDate}
                        />

                        {/* 2. Drill Down Details (Pie Chart) - Only shows if date selected */}
                        {selectedDate && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 animate-in fade-in slide-in-from-top-4 duration-500">
                                <DrillDownPieChart
                                    selectedPeriodData={selectedDate}
                                    showAllTime={true}
                                />

                                {/* Info / Context Panel */}
                                <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6 flex flex-col justify-center items-center text-center">
                                    <div className="w-16 h-16 bg-zinc-800 rounded-full flex items-center justify-center mb-4">
                                        <TrendingUp className="text-primary" size={32} />
                                    </div>
                                    <h3 className="text-xl font-bold text-white mb-2">
                                        Overall Subject Distribution
                                    </h3>
                                    <p className="text-zinc-400 max-w-sm">
                                        {`Detailed study breakdown for ${new Date(selectedDate.rawDate).toDateString()}.`}
                                    </p>
                                    <div className="mt-6 flex flex-col gap-2 w-full max-w-xs">
                                        <div className="flex justify-between items-center p-3 bg-zinc-800/50 rounded-lg border border-zinc-700/50">
                                            <span className="text-zinc-400 text-sm">Total Time</span>
                                            <span className="text-white font-bold">{selectedDate.minutes} mins</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* MOCK-TEST ANALYSIS AREA */}
                    <div className="mt-12">
                        <MockTestTracker />
                    </div>
                </>
            )}
        </div>
    );
};

const StreakStatus = ({ refreshTrigger }) => {
    const [data, setData] = useState({
        currentStreak: 0,
        todayMinutes: 0,
        targetMinutes: 30,
        status: 'pending',
        isGoalMet: false,
        longestStreak: 0,
        streakRescueBalance: 0,
        didRescue: false
    });

    useEffect(() => {
        // Wrap in timeout to avoid "setState during render" warning from linter/React
        const timer = setTimeout(() => {
            setData(updateStreak());
        }, 0);
        return () => clearTimeout(timer);
    }, [refreshTrigger]);

    const progress = Math.min(100, (data.todayMinutes / data.targetMinutes) * 100);
    const remaining = Math.max(0, data.targetMinutes - data.todayMinutes);

    // Message Logic
    let message = '';
    let subMessage = '';

    // Check for "Missed" state (Time is past 11:59 PM? No, app is open NOW).
    // If "Now + Remaining > End of Day", then it's impossible.
    const now = new Date();
    const endOfDay = new Date();
    endOfDay.setHours(23, 59, 59, 999);
    const minsUntilMidnight = (endOfDay - now) / 60000;

    const isMissed = !data.isGoalMet && (remaining > minsUntilMidnight);
    const canRescue = isMissed && (data.streakRescueBalance >= remaining);

    if (data.isGoalMet) {
        message = data.didRescue ? "Streak Rescued!" : "Streak Active!";
        subMessage = data.didRescue ? "Saved by your rescue balance." : "Great job! You've hit your daily goal.";
    } else if (isMissed) {
        if (canRescue) {
            message = "Streak Protected";
            subMessage = "Rescue balance will save you tonight.";
        } else {
            message = "Streak Missed Today";
            subMessage = "Not enough time or rescue balance. Streak will reset.";
        }
    } else {
        const hours = Math.floor(remaining / 60);
        const mins = remaining % 60;
        const timeStr = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
        message = `Study ${timeStr} more`;
        subMessage = "to continue your streak today.";
    }

    return (
        <div className="bg-surface border border-zinc-800 rounded-xl p-6 relative overflow-hidden group">
            <div className="flex items-center gap-4 mb-4 relative z-10">
                <div className={`p-3 rounded-lg ${data.isGoalMet ? 'bg-orange-500/20 text-orange-500' : (isMissed ? 'bg-red-500/10 text-red-500' : 'bg-zinc-800 text-zinc-400')}`}>
                    <Calendar size={24} />
                </div>
                <div>
                    <div className="text-sm text-secondary flex items-center gap-2">
                        Current Streak
                        {data.longestStreak > 0 && (
                            <span className="text-[10px] bg-zinc-800 px-1.5 py-0.5 rounded text-zinc-400">
                                Best: {data.longestStreak}
                            </span>
                        )}
                    </div>
                    <div className={`text-2xl font-bold ${isMissed && !canRescue ? 'text-zinc-500' : 'text-white'}`}>
                        {data.currentStreak} <span className="text-base font-normal text-zinc-500">days</span>
                    </div>
                </div>

                {/* Rescue Balance Indicator */}
                <div className="ml-auto flex flex-col items-end">
                    <div className="flex items-center gap-1 text-xs text-blue-400 font-medium mb-1" title="Every 4 mins extra study adds 1 rescue min">
                        <Shield size={12} className="fill-blue-400/20" />
                        <span>{data.streakRescueBalance}m</span>
                    </div>
                    <span className="text-[10px] text-zinc-600">Rescue Bank</span>
                </div>
            </div>

            {/* Progress Bar */}
            <div className="relative z-10">
                <div className="flex justify-between items-end mb-1">
                    <span className={`text-xs font-bold ${data.isGoalMet ? 'text-green-400' : (isMissed ? 'text-red-400' : 'text-primary')}`}>
                        {message}
                    </span>
                    <span className="text-xs text-zinc-500">
                        {data.todayMinutes}/{data.targetMinutes}m
                    </span>
                </div>
                <div className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
                    <div
                        className={`h-full transition-all duration-1000 ${data.isGoalMet ? 'bg-green-500' : (isMissed ? 'bg-red-900' : 'bg-primary')}`}
                        style={{ width: `${progress}%` }}
                    />
                </div>
                <p className="text-[10px] text-zinc-500 mt-2 truncate">
                    {subMessage}
                </p>
            </div>

        </div>
    );
};

export default Analytics;
