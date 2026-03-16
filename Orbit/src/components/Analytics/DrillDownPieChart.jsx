import React, { useState, useMemo } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import { getAnalyticsLogs, getSyllabusConfig, getSyllabus, calculateSessionBreakdown } from '../../utils/store';
import { ChevronRight } from 'lucide-react';

const COLORS = [
    '#3b82f6', // Blue
    '#f97316', // Orange
    '#a855f7', // Purple
    '#22c55e', // Green
    '#ec4899', // Pink
    '#eab308', // Yellow
    '#06b6d4', // Cyan
    '#ef4444', // Red
    '#84cc16', // Lime
    '#6366f1', // Indigo
    '#14b8a6', // Teal
    '#f43f5e'  // Rose
];

// Helpers (Moved outside)
const countTotalChapters = (chapters) => Object.values(chapters).reduce((a, b) => a + b, 0);
const countTotal = (subjects) => {
    let total = 0;
    Object.values(subjects).forEach(chapters => {
        total += countTotalChapters(chapters);
    });
    return total;
};

// Helper to resolve names from syllabus
const resolveName = (id, type, context = {}, syllabusConfig = {}, syllabusData = {}) => {
    if (!id) return 'Unknown';

    // 1. Session Level (Class ID e.g. 'class11')
    if (type === 'session') {
        // Look up in syllabusConfig.classes
        const cls = syllabusConfig.classes?.find(c => c.id === id);
        if (cls?.name) return cls.name;
        // Fallback: Capitalize
        return id.charAt(0).toUpperCase() + id.slice(1).replace(/([A-Z])/g, ' $1');
    }

    // 2. Subject Level (e.g. 'math')
    if (type === 'subject') {
        const { classId } = context;
        // Look up in syllabusConfig.classes -> subjects
        const cls = syllabusConfig.classes?.find(c => c.id === classId);
        const subj = cls?.subjects?.find(s => s.id === id);
        if (subj?.name) return subj.name;
        // Fallback: Capitalize first letter
        return id.charAt(0).toUpperCase() + id.slice(1);
    }

    // 3. Chapter Level (e.g. 'm11-06')
    if (type === 'chapter') {
        const { classId, subjectId } = context;
        // Look up in syllabusData[classId][subjectId] array
        if (classId && subjectId && syllabusData[classId]?.[subjectId]) {
            const chapter = syllabusData[classId][subjectId].find(c => c.id === id);
            if (chapter?.name) return chapter.name;
        }
        // Fallback: Return ID
        return id;
    }

    return id;
};

// Helper: Smart Time Formatter
const formatDuration = (minutes) => {
    const mins = Math.round(minutes);
    if (mins < 60) return `${mins} mins`;
    const hrs = Math.floor(mins / 60);
    const m = mins % 60;
    return `${hrs} hr ${m > 0 ? `${m} min` : ''}`;
};


const DrillDownPieChart = ({ selectedPeriodData, showAllTime }) => {
    // viewStack: ['session', 'subject', 'chapter']
    const [currentLevel, setCurrentLevel] = useState('session');
    const [selectedSessionId, setSelectedSessionId] = useState(null); // Actually ClassId (e.g. 'class11')
    const [selectedSubjectId, setSelectedSubjectId] = useState(null);

    // Reset handled by parent 'key' prop remounting component
    // useEffect(() => { ... }) removed to avoid synchronous state update warning

    const chartData = useMemo(() => {
        if (!selectedPeriodData && !showAllTime) return [];

        const logs = getAnalyticsLogs();
        const dataMap = {};

        // Helper: Check if log falls within period
        const isLogInPeriod = (log) => {
            if (showAllTime) return true; // Show Total Till Now

            const logDate = new Date(log.startTime);
            const keyDate = logDate.toISOString().split('T')[0]; // YYYY-MM-DD

            return keyDate === selectedPeriodData.fullDate;
        };

        Object.values(logs).forEach(log => {
            if (!isLogInPeriod(log)) return;

            // Use the comprehensive helper that handles both finalized and active sessions
            const breakdown = calculateSessionBreakdown(log);

            if (!breakdown) return;

            // log.summary.contextBreakdown structure:
            // { [sessionId]: { [subjectId]: { [chapterId]: minutes } } }
            // Note: sessionId here refers to Class ID (e.g., 'class11') based on context

            Object.entries(breakdown).forEach(([sessId, subjects]) => {
                if (currentLevel === 'session') {
                    // Level 1: Aggregate by Session (Class)
                    dataMap[sessId] = (dataMap[sessId] || 0) + countTotal(subjects);
                } else if (currentLevel === 'subject') {
                    // Level 2: Aggregate by Subject (only for selected session)
                    if (sessId !== selectedSessionId) return;
                    Object.entries(subjects).forEach(([subjId, chapters]) => {
                        dataMap[subjId] = (dataMap[subjId] || 0) + countTotalChapters(chapters);
                    });
                } else if (currentLevel === 'chapter') {
                    // Level 3: Aggregate by Chapter (only for selected session & subject)
                    if (sessId !== selectedSessionId) return;
                    const chapters = subjects[selectedSubjectId];
                    if (!chapters) return;
                    Object.entries(chapters).forEach(([chapId, mins]) => {
                        dataMap[chapId] = (dataMap[chapId] || 0) + mins;
                    });
                }
            });
        });

        // Convert map to array with RESOLVED NAMES and EXPLICIT IDs
        return Object.entries(dataMap)
            .map(([id, value]) => ({
                id, // ID for logic/clicks
                name: resolveName(id, currentLevel, { classId: selectedSessionId, subjectId: selectedSubjectId }, getSyllabusConfig() || {}, getSyllabus() || {}), // Resolved Name for Display
                value: Math.round(value * 10) / 10
            }))
            .filter(item => item.value > 0)
            .sort((a, b) => b.value - a.value); // Sort descending

    }, [selectedPeriodData, currentLevel, selectedSessionId, selectedSubjectId, showAllTime]);

    // Navigation Handlers
    const handleClick = (entry) => {
        // Recharts might wrap data in 'payload'
        const id = entry.id || entry.payload?.id;

        if (!id) {
            console.warn("DrillDownPieChart: No ID found in click entry", entry);
            return;
        }

        if (currentLevel === 'session') {
            setSelectedSessionId(id); // Store ID, not resolved name
            setCurrentLevel('subject');
        } else if (currentLevel === 'subject') {
            setSelectedSubjectId(id);
            setCurrentLevel('chapter');
        }
    };



    // Render Logic
    if (!selectedPeriodData && !showAllTime) return (
        <div className="h-64 flex items-center justify-center text-zinc-500 border border-zinc-800 rounded-2xl bg-zinc-900/30">
            Select a bar above to view detailed breakdown
        </div>
    );

    if (chartData.length === 0) return (
        <div className="h-64 flex items-center justify-center text-zinc-500 border border-zinc-800 rounded-2xl bg-zinc-900/30">
            No detailed tracking data available for this period.
        </div>
    );

    return (
        <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6 h-[500px] flex flex-col">
            {/* Header / Breadcrumbs */}
            {/* Header / Breadcrumbs */}
            <div className="flex items-center gap-2 mb-4 text-sm flex-shrink-0">
                <button
                    onClick={() => {
                        setCurrentLevel('session');
                        setSelectedSessionId(null);
                        setSelectedSubjectId(null);
                    }}
                    disabled={currentLevel === 'session'}
                    className={`transition-colors ${currentLevel === 'session' ? 'text-white font-bold cursor-default' : 'text-zinc-400 hover:text-white hover:underline'}`}
                >
                    Sessions
                </button>

                {currentLevel !== 'session' && (
                    <>
                        <ChevronRight size={14} className="text-zinc-600" />
                        <button
                            onClick={() => {
                                setCurrentLevel('subject');
                                setSelectedSubjectId(null);
                            }}
                            disabled={currentLevel === 'subject'}
                            className={`transition-colors ${currentLevel === 'subject' ? 'text-white font-bold cursor-default' : 'text-zinc-400 hover:text-white hover:underline'}`}
                        >
                            {resolveName(selectedSessionId, 'session', {}, getSyllabusConfig() || {}, getSyllabus() || {})}
                        </button>
                    </>
                )}

                {currentLevel === 'chapter' && (
                    <>
                        <ChevronRight size={14} className="text-zinc-600" />
                        <span className="text-white font-bold cursor-default">
                            {resolveName(selectedSubjectId, 'subject', { classId: selectedSessionId }, getSyllabusConfig() || {}, getSyllabus() || {})}
                        </span>
                    </>
                )}
            </div>

            {/* Content Area (Scrollable) */}
            <div className="flex-1 overflow-y-auto custom-scrollbar min-h-0 pr-2">
                {/* Chart Area - Fixed Height inside scroll view? No, chart should be visible always? 
                   User said: "content inside a scrollable one... box of same dimensions".
                   If chart is large, it takes space.
                   I'll make the chart take fixed height, and legend flow below it.
                */}
                <div className="h-[280px] relative w-full flex-shrink-0 mb-4">
                    {/* Center Label - Placed BEFORE Chart to ensure Chart (and Tooltip) render ON TOP (Z-Index equivalent) */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
                        <div className="flex flex-col items-center justify-center text-center">
                            <div className="text-3xl font-bold text-white">
                                {formatDuration(chartData.reduce((a, b) => a + b.value, 0)).split(' ')[0]}
                            </div>
                            <div className="text-xs text-zinc-500 uppercase tracking-widest">
                                {formatDuration(chartData.reduce((a, b) => a + b.value, 0)).split(' ').slice(1).join(' ') || 'Mins'}
                            </div>
                        </div>
                    </div>

                    <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={100} className="relative z-10">
                        <PieChart>
                            <Pie
                                data={chartData}
                                cx="50%"
                                cy="50%"
                                innerRadius={60}
                                outerRadius={110}
                                paddingAngle={4}
                                dataKey="value"
                                onClick={handleClick}
                                stroke="none"
                            >
                                {chartData.map((entry, index) => (
                                    <Cell
                                        key={`cell-${index}`}
                                        fill={COLORS[index % COLORS.length]}
                                        style={{ cursor: (currentLevel !== 'chapter' && entry.id !== 'general') ? 'pointer' : 'default' }}
                                    />
                                ))}
                            </Pie>
                            <Tooltip
                                content={({ active, payload }) => {
                                    if (active && payload && payload.length) {
                                        const data = payload[0].payload;
                                        const total = chartData.reduce((a, b) => a + b.value, 0);
                                        const percent = Math.ceil((data.value / total) * 100);

                                        return (
                                            <div className="bg-zinc-900 border border-zinc-700 rounded-lg p-3 shadow-xl text-sm z-50 text-center opacity-100">
                                                <div className="font-bold text-white mb-1 border-b border-zinc-700 pb-1">
                                                    {data.name}
                                                </div>
                                                <div className="text-zinc-300">
                                                    <span className="text-primary font-bold">{percent}%</span> of {formatDuration(total)}
                                                </div>
                                                <div className="text-yellow-400 font-medium text-xs mt-0.5">
                                                    = {formatDuration(data.value)}
                                                </div>
                                            </div>
                                        );
                                    }
                                    return null;
                                }}
                            />
                            {/* Legend moved outside to be scrollable in flow */}
                        </PieChart>
                    </ResponsiveContainer>
                </div>

                {/* Custom Legend (Scrollable) */}
                <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 mb-4 px-2">
                    {chartData.map((entry, index) => (
                        <div key={entry.id} className="flex items-center gap-2 text-sm">
                            <div
                                className="w-3 h-3 rounded-full flex-shrink-0"
                                style={{ backgroundColor: COLORS[index % COLORS.length] }}
                            />
                            <span className="text-zinc-300">
                                {entry.name}
                            </span>
                        </div>
                    ))}
                </div>

                {/* Disclaimers */}
                <div className="p-3 bg-blue-500/5 border border-blue-500/10 rounded-xl text-xs text-blue-300/80 text-center mx-2 mb-2">
                    {(currentLevel === 'session' || currentLevel === 'subject') && (
                        <p>Accurate data requires Syllabus tracking enabled during a study session.</p>
                    )}
                    {currentLevel === 'chapter' && (
                        <p>Accurate data requires Chapter-wise tracking enabled during a study session.</p>
                    )}
                    <p className="mt-1">No specific tracking adds up to General Study Time.</p>
                </div>
            </div>
        </div>
    );
};

export default DrillDownPieChart;
