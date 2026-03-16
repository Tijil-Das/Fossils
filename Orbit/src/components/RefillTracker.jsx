import { useState, useRef, useEffect } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Customized } from 'recharts';
import { RefreshCw, Plus, Trash2, TrendingUp, Clock, Target, BarChart2, History, ChevronDown, ChevronUp, AlertTriangle, Paperclip, RotateCcw, X, Settings } from 'lucide-react';
import {
    getRefills, addRefill, rollbackToRefill,
    getRefillAverageTime, getRefillPerformance, getRefillPreviousPerformance, getNextRefillTarget,
    getRefillTrackingStart, startRefillTracking, getRefillTargetConfig, setRefillTargetConfig
} from '../utils/store';


// Helper Component for Time Display
const FormatDuration = ({ hours }) => {
    const totalMinutes = Math.ceil((hours || 0) * 60);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;

    if (h === 0) {
        return (
            <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold">{m}</span>
                <span className="text-sm font-medium opacity-60">min</span>
            </div>
        );
    }
    return (
        <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold">{h}</span>
            <span className="text-sm font-medium opacity-60">h</span>
            <span className="text-lg font-bold ml-1 opacity-80">{m}</span>
            <span className="text-xs font-medium opacity-60">min</span>
        </div>
    );
};

// ============================================
// REFILL FORM COMPONENT
// ============================================
const RefillForm = ({ onSubmit, nextRefillNumber, isTrackingStarted, onStartTracking }) => {
    const [isNoteEditorOpen, setIsNoteEditorOpen] = useState(false);
    const [noteText, setNoteText] = useState('');
    const [tempNote, setTempNote] = useState('');

    const handleSubmit = (e) => {
        e.preventDefault();

        if (!isTrackingStarted) {
            onStartTracking();
            return;
        }

        onSubmit({ note: noteText });
        setNoteText('');
        setTempNote('');
    };

    const handleOpenEditor = (e) => {
        e.preventDefault();
        setTempNote(noteText);
        setIsNoteEditorOpen(true);
    };

    const handleSaveNote = (e) => {
        e.preventDefault();
        setNoteText(tempNote);
        setIsNoteEditorOpen(false);
    };

    const handleCancelNote = (e) => {
        e.preventDefault();
        setIsNoteEditorOpen(false);
    };

    return (
        <form onSubmit={handleSubmit} className="bg-surface border border-zinc-800 rounded-xl p-6 mb-6">
            <div className="flex justify-between items-start mb-4">
                <h3 className="text-xl font-bold flex items-center gap-2">
                    <Plus size={20} className="text-primary" />
                    REFILL {nextRefillNumber}
                </h3>

                {isNoteEditorOpen && (
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={handleSaveNote}
                            className="w-20 py-1 bg-[#0070f3] hover:bg-[#0060d3] text-white text-[10px] font-bold rounded transition-colors"
                        >
                            Save Note
                        </button>
                        <button
                            type="button"
                            onClick={handleCancelNote}
                            className="w-20 py-1 bg-[#ff0000] hover:bg-[#dd0000] text-white text-[10px] font-bold rounded transition-colors"
                        >
                            Cancel
                        </button>
                    </div>
                )}
            </div>

            <div className="flex flex-col md:flex-row gap-6 mb-6">
                <div className="flex-1">
                    <div className="text-zinc-400 text-sm mb-4">
                        {!isTrackingStarted
                            ? "Start the timer now to track your study duration for this refill."
                            : "Ready to refill? This will record your study progress and reset the timer."
                        }
                    </div>

                    {isTrackingStarted && !isNoteEditorOpen && (
                        <div className="flex gap-4">
                            <button
                                type="submit"
                                className="flex-[3] py-3 bg-[#ffff00] hover:bg-[#e6e600] text-black font-bold rounded-lg transition-all flex items-center justify-center gap-2"
                            >
                                {noteText && <Paperclip size={16} />}
                                Complete REFILL {nextRefillNumber} and Start Tracking for REFILL {nextRefillNumber + 1}
                            </button>

                            <button
                                type="button"
                                onClick={handleOpenEditor}
                                className="flex-[2] py-3 font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white transition-all flex items-center justify-center gap-2"
                            >
                                {noteText ? 'Edit' : 'Add a'} Note for Refill {nextRefillNumber}
                            </button>
                        </div>
                    )}

                    {!isTrackingStarted && (
                        <button
                            type="submit"
                            className="w-full py-3 font-semibold rounded-lg bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 text-white transition-all"
                        >
                            {nextRefillNumber === 1 ? "Start Tracking Your First Refill!" : `Start Tracking Refill ${nextRefillNumber}`}
                        </button>
                    )}
                </div>

                {isTrackingStarted && isNoteEditorOpen && (
                    <div className="flex-[2]">
                        <textarea
                            value={tempNote}
                            onChange={(e) => setTempNote(e.target.value)}
                            placeholder="Type your note here..."
                            className="w-full h-full min-h-[100px] bg-[#1a1a1a] border border-zinc-800 rounded p-3 text-sm text-zinc-300 focus:outline-none focus:border-blue-500/50 resize-none font-sans"
                            autoFocus
                        />
                    </div>
                )}
            </div>
        </form>
    );
};

// ============================================
// REFILL REPORT COMPONENT
// ============================================
const RefillReport = ({ refill, averageTime, performance, previousPerformance, nextTarget, onOpenConfig, isLatest }) => {
    if (!refill) return null;


    return (
        <div className="bg-surface border border-zinc-800 rounded-xl p-6 mb-6">
            {/* Header */}
            <div className="text-center mb-6 pb-4 border-b border-zinc-700">
                <h3 className="text-2xl font-bold">REFILL {refill.refillNumber} REPORT</h3>
                <p className="text-zinc-400 text-sm mt-1">
                    {refill.completionDate} | {refill.completionTime}
                </p>
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
                {/* Time Taken */}
                <div className="p-4 rounded-lg bg-blue-500/10 border border-blue-500/30 flex flex-col items-center justify-center">
                    <div className="text-xs text-zinc-400 mb-1">TIME TAKEN</div>
                    <div className="text-blue-400"><FormatDuration hours={refill.timeTaken} /></div>
                </div>

                {/* Performance Average */}
                <div className={`p-4 rounded-lg border flex flex-col items-center justify-center ${performance > 0 ? 'bg-green-500/10 border-green-500/30' : performance < 0 ? 'bg-red-500/10 border-red-500/30' : (refill.refillNumber === 1 ? 'bg-zinc-800 border-zinc-700' : 'bg-yellow-500/10 border-yellow-500/30')} ${refill.refillNumber === 1 ? 'opacity-30' : ''}`}>
                    <div className="text-xs text-zinc-400 mb-1">FROM AVERAGE</div>
                    <div className={`text-xl font-bold ${performance > 0 ? 'text-green-400' : performance < 0 ? 'text-red-400' : (refill.refillNumber === 1 ? 'text-zinc-500' : 'text-yellow-400')}`}>
                        {refill.refillNumber === 1 ? 'NA' : `${performance > 0 ? '+' : ''}${performance}%`}
                    </div>
                </div>

                {/* Performance Previous */}
                <div className={`p-4 rounded-lg border flex flex-col items-center justify-center ${previousPerformance > 0 ? 'bg-green-500/10 border-green-500/30' : previousPerformance < 0 ? 'bg-red-500/10 border-red-500/30' : (refill.refillNumber === 1 ? 'bg-zinc-800 border-zinc-700' : 'bg-yellow-500/10 border-yellow-500/30')} ${refill.refillNumber === 1 ? 'opacity-30' : ''}`}>
                    <div className="text-xs text-zinc-400 mb-1">FROM PREVIOUS</div>
                    <div className={`text-xl font-bold ${previousPerformance > 0 ? 'text-green-400' : previousPerformance < 0 ? 'text-red-400' : (refill.refillNumber === 1 ? 'text-zinc-500' : 'text-yellow-400')}`}>
                        {refill.refillNumber === 1 ? 'NA' : `${previousPerformance > 0 ? '+' : ''}${previousPerformance}%`}
                    </div>
                </div>

                {/* Status Hit/Miss */}
                <div className={`p-4 rounded-lg border flex flex-col items-center justify-center ${refill.timeTaken <= (averageTime || 20) ? 'bg-green-500/10 border-green-500/30' : 'bg-red-500/10 border-red-500/30'}`}>
                    <div className="text-xs text-zinc-400 mb-1">STATUS</div>
                    <div className={`text-sm font-bold flex items-center gap-2 whitespace-nowrap ${refill.timeTaken <= (averageTime || 20) ? 'text-green-400' : 'text-red-400'}`}>
                        {refill.timeTaken <= (averageTime || 20) ? 'TARGET HIT' : 'MISSED TARGET'}
                    </div>
                </div>

                {/* Next Target */}
                <div className="p-4 rounded-lg bg-purple-500/10 border border-purple-500/30 flex flex-col items-center justify-center text-center relative group">
                    {isLatest && (
                        <button
                            onClick={onOpenConfig}
                            className="absolute top-1 right-1 p-1 text-purple-400/50 hover:text-purple-400 hover:bg-purple-500/20 rounded transition-colors"
                            title="Configure Target"
                        >
                            <Settings size={12} />
                        </button>
                    )}
                    <div className="text-xs text-zinc-400 mb-1">NEXT TARGET</div>
                    <div className="text-sm font-bold text-purple-400 leading-tight">
                        {isLatest ? (
                            <>
                                By {new Date(refill.timestamp + (nextTarget.hours * 3600000)).toLocaleString([], {
                                    month: 'numeric', day: 'numeric', year: '2-digit',
                                    hour: '2-digit', minute: '2-digit'
                                })}
                            </>
                        ) : (
                            <span className="text-xl font-bold text-zinc-500">NA</span>
                        )}
                    </div>
                </div>
            </div>

            {/* Note Display */}
            {refill.note && (
                <div className="mt-4 p-4 rounded-lg bg-zinc-800/50 border border-zinc-700/50">
                    <div className="text-[10px] text-zinc-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                        <Paperclip size={10} /> REFILL NOTE
                    </div>
                    <div className="text-sm text-zinc-300 italic whitespace-pre-wrap leading-relaxed">
                        "{refill.note}"
                    </div>
                </div>
            )}
        </div>
    );
};

// Custom dot renderer based on trend (must be outside component to avoid re-creation)
const CustomDot = (props) => {
    const { cx, cy, payload } = props;
    if (!payload) return null;
    const colors = {
        first: '#eab308',    // Yellow
        same: '#eab308',     // Yellow
        improved: '#22c55e', // Green
        worsened: '#ef4444'  // Red
    };
    const color = colors[payload.trend] || '#eab308';
    return (
        <circle cx={cx} cy={cy} r={5} fill={color} stroke={color} strokeWidth={2} />
    );
};

// ============================================
// REFILL GRAPH COMPONENT
// ============================================
const RefillGraph = ({ refills, onPointClick }) => {
    // Auto-scroll logic - hooks must be before early return
    const scrollContainerRef = useRef(null);
    const useFixedWidth = refills && refills.length > 6;

    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollLeft = scrollContainerRef.current.scrollWidth;
        }
    }, [refills?.length, useFixedWidth]);

    if (!refills || refills.length === 0) {
        return (
            <div className="bg-surface border border-zinc-800 rounded-xl p-6 mb-6">
                <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                    <BarChart2 size={20} className="text-primary" />
                    Progress Graph
                </h3>
                <div className="h-40 flex items-center justify-center text-zinc-500 italic">
                    Add refills to see your progress graph
                </div>
            </div>
        );
    }

    // Calculate trend for each point
    const data = refills.map((r, idx) => {
        let trend;
        const currentMinutes = r.timeTaken * 60;
        const performance = getRefillPerformance(r.refillNumber);
        const prevPerformance = getRefillPreviousPerformance(r.refillNumber);

        if (idx === 0) {
            trend = 'first';
        } else {
            const prevMinutes = refills[idx - 1].timeTaken * 60;
            if (currentMinutes < prevMinutes) {
                trend = 'improved';
            } else if (currentMinutes > prevMinutes) {
                trend = 'worsened';
            } else {
                trend = 'same';
            }
        }
        return {
            name: `R${r.refillNumber}`,
            hours: r.timeTaken,
            minutes: currentMinutes,
            refillNumber: r.refillNumber,
            performance,
            prevPerformance,
            note: r.note,
            trend
        };
    });

    // Responsive sizing
    const pointWidth = 80;
    const chartWidth = useFixedWidth ? data.length * pointWidth : '100%';

    // Color mapping
    const colors = {
        first: '#eab308',
        same: '#eab308',
        improved: '#22c55e',
        worsened: '#ef4444'
    };

    // Segment data preparation (using minutes now)
    const dataWithSegments = data.map((d, idx) => {
        const point = { ...d };
        for (let s = 0; s < data.length - 1; s++) {
            point[`seg${s}`] = (idx === s || idx === s + 1) ? d.minutes : null;
        }
        return point;
    });

    const segmentConfigs = [];
    for (let i = 0; i < data.length - 1; i++) {
        segmentConfigs.push({
            key: `seg${i}`,
            color: colors[data[i + 1].trend] || '#71717a'
        });
    }

    // Calculate domain for Y-axis (min 0 or 90% of min, max 110%)
    const minVal = Math.min(...data.map(d => d.minutes));
    const maxVal = Math.max(...data.map(d => d.minutes));

    // Generate nice ticks for synchronization
    const domainMin = Math.max(0, minVal * 0.9);
    const domainMax = maxVal * 1.1;
    const range = domainMax - domainMin;
    const tickCount = 6;
    const rawStep = range / tickCount;
    const niceSteps = [1, 2, 5, 10, 15, 20, 30, 60];
    const step = niceSteps.find(s => s >= rawStep) || 60;

    const startTick = Math.floor(domainMin / step) * step;
    const endTick = Math.ceil(domainMax / step) * step;
    const ticks = [];
    for (let t = startTick; t <= endTick; t += step) {
        ticks.push(t);
    }
    const finalDomain = [startTick, endTick];

    // Generate chart key to force remount on data changes (fixes delete alignment)
    const chartKey = data.map(d => d.refillNumber).join(',');

    return (
        <div className="bg-surface border border-zinc-800 rounded-xl p-6 mb-6">
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <BarChart2 size={20} className="text-primary" />
                Progress Graph
                <span className="text-xs text-zinc-500 ml-auto flex items-center gap-4">
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-500"></span> Start/Same</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500"></span> Faster</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500"></span> Slower</span>
                </span>
            </h3>

            <div className="relative">
                {/* Fixed Y-Axis Container */}
                <div className="absolute left-0 top-0 w-[80px] z-10" style={{ height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={100}>
                        <LineChart key={chartKey} data={data} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
                            <YAxis
                                dataKey="minutes"
                                domain={finalDomain}
                                ticks={ticks}
                                type="number"
                                stroke="#71717a"
                                fontSize={12}
                                tickLine={false}
                                axisLine={false}
                                width={80}
                                tickFormatter={(val) => parseFloat(val.toFixed(1))}
                                label={{ value: 'MINUTES', angle: -90, position: 'insideLeft', fill: '#71717a', fontSize: 12, dx: 10 }}
                            />
                            {/* Invisible XAxis to match the height of the right chart's XAxis */}
                            <XAxis dataKey="name" height={30} tick={false} axisLine={false} padding={{ left: 20, right: 20 }} />
                            {/* Invisible line to ensure domain calculation matches */}
                            <Line dataKey="minutes" stroke="none" dot={false} />
                        </LineChart>
                    </ResponsiveContainer>
                </div>

                {/* Scrollable Chart Area */}
                <div
                    ref={scrollContainerRef}
                    className={`ml-[80px] ${useFixedWidth ? 'overflow-x-auto scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-zinc-900' : ''}`}
                >
                    <div style={{ width: chartWidth, height: 240, minWidth: useFixedWidth ? undefined : '100%' }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={100}>
                            <LineChart
                                key={chartKey}
                                data={dataWithSegments}
                                margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
                                onClick={(data) => {
                                    if (data && data.activePayload && data.activePayload.length) {
                                        const refillNum = data.activePayload[0].payload.refillNumber;
                                        const refill = refills.find(r => r.refillNumber === refillNum);
                                        if (refill && onPointClick) onPointClick(refill);
                                    }
                                }}
                            >
                                <CartesianGrid strokeDasharray="3 3" stroke="#333" vertical={false} />
                                <XAxis
                                    dataKey="name"
                                    stroke="#71717a"
                                    fontSize={12}
                                    tickLine={false}
                                    axisLine={false}
                                    height={30}
                                    padding={{ left: 20, right: 20 }}
                                />
                                <YAxis
                                    hide
                                    domain={finalDomain}
                                    ticks={ticks}
                                    type="number"
                                />
                                <Tooltip
                                    content={({ active, payload }) => {
                                        if (active && payload && payload.length) {
                                            const d = payload[0].payload;
                                            const totalM = Math.ceil(d.minutes);
                                            const h = Math.floor(totalM / 60);
                                            const m = totalM % 60;
                                            const timeDisplay = h > 0 ? `Time: ${h}h ${m}mins` : `Time: ${m}mins`;

                                            const getPerformanceText = (val, target) => {
                                                if (val === 0) return `Same as ${target}`;
                                                const suffix = target === 'Average' ? 'Average' : 'Previous';
                                                return val > 0 ? `${val}% Faster than ${suffix}` : `${Math.abs(val)}% Slower than ${suffix}`;
                                            };

                                            const words = d.note ? d.note.trim().split(/\s+/) : [];
                                            const isTruncated = words.length > 30;
                                            const displayNote = isTruncated ? words.slice(0, 30).join(' ') + '...' : d.note;

                                            return (
                                                <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-xl shadow-2xl max-w-[280px] z-50">
                                                    <div className="font-bold text-white mb-2 pb-2 border-b border-zinc-800 flex justify-between items-center">
                                                        <span>Refill {d.refillNumber}</span>
                                                        <span className={`text-[10px] px-2 py-0.5 rounded-full ${d.trend === 'improved' ? 'bg-green-500/20 text-green-400' : d.trend === 'worsened' ? 'bg-red-500/20 text-red-400' : 'bg-yellow-500/20 text-yellow-400'}`}>
                                                            {d.trend === 'improved' ? 'Faster' : d.trend === 'worsened' ? 'Slower' : d.trend === 'first' ? 'Start' : 'Same'}
                                                        </span>
                                                    </div>
                                                    <div className="space-y-1 text-xs">
                                                        <div className="font-semibold text-zinc-100 mb-1">{timeDisplay}</div>
                                                        <div className={d.prevPerformance > 0 ? 'text-green-400' : d.prevPerformance < 0 ? 'text-red-400' : (d.refillNumber === 1 ? 'text-zinc-500' : 'text-yellow-400')}>
                                                            {d.refillNumber === 1 ? 'NA' : getPerformanceText(d.prevPerformance, 'Previous')}
                                                        </div>
                                                        <div className={d.performance > 0 ? 'text-green-400' : d.performance < 0 ? 'text-red-400' : (d.refillNumber === 1 ? 'text-zinc-500' : 'text-yellow-400')}>
                                                            {d.refillNumber === 1 ? 'NA' : getPerformanceText(d.performance, 'Average')}
                                                        </div>
                                                        {d.note && (
                                                            <div className="mt-3 pt-2 border-t border-zinc-800/50">
                                                                <div className="text-[10px] text-zinc-500 mb-1 uppercase tracking-wider font-bold">Note</div>
                                                                <div className="text-zinc-300 italic leading-relaxed">
                                                                    "{displayNote}"
                                                                    {isTruncated && (
                                                                        <div className="mt-1 text-[9px] text-primary font-medium animate-pulse">
                                                                            Click point to see full report
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        }
                                        return null;
                                    }}
                                />
                                {/* Colored line segments */}
                                {segmentConfigs.map(seg => (
                                    <Line
                                        key={seg.key}
                                        type="linear"
                                        dataKey={seg.key}
                                        stroke={seg.color}
                                        strokeWidth={2}
                                        strokeDasharray="5 5"
                                        dot={false}
                                        activeDot={false}
                                        connectNulls={false}
                                        isAnimationActive={false}
                                    />
                                ))}
                                {/* Dots layer */}
                                <Line
                                    type="linear"
                                    dataKey="minutes"
                                    stroke="transparent"
                                    strokeWidth={0}
                                    dot={<CustomDot />}
                                    activeDot={{ r: 7, strokeWidth: 0 }}
                                />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>
        </div>
    );
};

// ============================================
// REFILL HISTORY COMPONENT
// ============================================
const RefillHistory = ({ refills, onViewReport, selectedRefill }) => {
    const [expanded, setExpanded] = useState(true);

    if (!refills || refills.length === 0) {
        return null;
    }

    return (
        <div className="bg-surface border border-zinc-800 rounded-xl overflow-hidden">
            <button
                onClick={() => setExpanded(!expanded)}
                className="w-full p-4 flex items-center justify-between hover:bg-zinc-800/50 transition-colors"
            >
                <h3 className="text-lg font-semibold flex items-center gap-2">
                    <History size={20} className="text-primary" />
                    Refill History ({refills.length})
                </h3>
                {expanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>

            {expanded && (
                <div className="overflow-auto max-h-64 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-zinc-900">
                    <table className="w-full relative">
                        <thead className="bg-zinc-900 sticky top-0 z-10 shadow-sm border-b border-zinc-800">
                            <tr>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-400 uppercase tracking-wider bg-zinc-900">#</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-400 uppercase tracking-wider bg-zinc-900">Date & Time</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-400 uppercase tracking-wider bg-zinc-900">Time Taken</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-400 uppercase tracking-wider bg-zinc-900"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800">
                            {refills.map((refill) => (
                                <tr
                                    key={refill.refillNumber}
                                    className={`hover:bg-zinc-800/50 transition-colors ${selectedRefill?.refillNumber === refill.refillNumber ? 'bg-blue-500/10' : ''}`}
                                >
                                    <td className="px-4 py-3 text-sm font-medium">{refill.refillNumber}</td>
                                    <td className="px-4 py-3 text-sm text-zinc-400">
                                        {refill.completionDate} | {refill.completionTime}
                                    </td>
                                    <td className="px-4 py-3 text-sm font-medium"><FormatDuration hours={refill.timeTaken} /></td>
                                    <td className="px-4 py-3 text-sm">
                                        <div className="flex gap-2">
                                            <button
                                                onClick={() => onViewReport(refill)}
                                                className="px-2 py-1 bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 rounded text-xs transition-colors"
                                            >
                                                View
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div >
    );
};

// ============================================
// MAIN REFILL TRACKER COMPONENT
// ============================================
// ============================================
// MAIN REFILL TRACKER COMPONENT
// ============================================
const RefillTracker = () => {
    // Initialize state directly from store
    const initialRefills = getRefills();
    const [refills, setRefills] = useState(initialRefills);
    const [selectedRefill, setSelectedRefill] = useState(
        initialRefills.length > 0 ? initialRefills[initialRefills.length - 1] : null
    );
    const [showRollbackModal, setShowRollbackModal] = useState(false);
    const [showConfigModal, setShowConfigModal] = useState(false);
    const [targetConfig, setTargetConfig] = useState(getRefillTargetConfig());

    // Ref for scrolling to report
    const reportRef = useRef(null);

    // ... (rest of state initialization)
    const [isTrackingStarted, setIsTrackingStarted] = useState(() => !!getRefillTrackingStart());

    const refreshData = () => {
        const allRefills = getRefills();
        setRefills(allRefills);
        setIsTrackingStarted(!!getRefillTrackingStart());

        if (allRefills.length > 0) {
            setSelectedRefill(allRefills[allRefills.length - 1]);
        } else {
            setSelectedRefill(null);
        }
    };

    const handleStartTracking = () => {
        startRefillTracking();
        refreshData();
    };

    const handleAddRefill = (formData) => {
        addRefill(formData);
        refreshData();
    };

    const handleRollback = (targetRefill) => {
        rollbackToRefill(targetRefill);
        refreshData();
        setShowRollbackModal(false);
    };

    const handleSaveConfig = (newConfig) => {
        setRefillTargetConfig(newConfig);
        setTargetConfig(newConfig);
        setShowConfigModal(false);
        refreshData(); // Force re-render to update Next Target calculation
    };

    const handleViewReport = (refill) => {
        setSelectedRefill(refill);
        // Scroll to report section
        if (reportRef.current) {
            reportRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    // Calculate metrics for selected refill
    const averageTime = getRefillAverageTime();

    const statsPerformance = refills.length > 0
        ? Math.round(refills.reduce((acc, r) => acc + getRefillPerformance(r.refillNumber), 0) / refills.length)
        : 0;

    // Calculate Best (Fastest) Refill
    const bestRefill = refills.length > 0
        ? [...refills].sort((a, b) => a.timeTaken - b.timeTaken)[0]
        : null;

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex justify-between items-center">
                <div>
                    <h2 className="text-2xl font-bold flex items-center gap-2">
                        <RefreshCw className="text-primary" />
                        Refill Tracker
                    </h2>
                    <p className="text-zinc-400 text-sm">Track your study progress milestones</p>
                </div>
                <button
                    onClick={() => setShowRollbackModal(true)}
                    className="px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg text-sm transition-colors flex items-center gap-2"
                >
                    <RotateCcw size={16} />
                    Rollback
                </button>
            </div>

            {/* Rollback Modal */}
            {showRollbackModal && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
                    <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 max-w-md mx-4 w-full">
                        <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center gap-3">
                                <RotateCcw className="text-red-500" size={24} />
                                <h3 className="text-lg font-semibold">Rollback History</h3>
                            </div>
                            <button onClick={() => setShowRollbackModal(false)} className="text-zinc-500 hover:text-white">
                                <X size={20} />
                            </button>
                        </div>
                        <p className="text-zinc-400 mb-6 text-sm">
                            Select a point to rollback to. <span className="text-red-400 font-bold">All data after this point will be lost.</span>
                        </p>

                        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-zinc-700">
                            <button
                                onClick={() => handleRollback(1)}
                                className="w-full p-3 bg-zinc-800 hover:bg-red-500/20 border border-zinc-700 hover:border-red-500/50 rounded-lg transition-all text-left flex justify-between items-center group"
                            >
                                <span className="font-semibold text-zinc-200 group-hover:text-red-400">From Beginning</span>
                                <span className="text-xs text-zinc-500 group-hover:text-red-400/70">Refill 1</span>
                            </button>

                            {refills.map((r) => (
                                <button
                                    key={r.refillNumber}
                                    onClick={() => handleRollback(r.refillNumber + 1)}
                                    className="w-full p-3 bg-zinc-800 hover:bg-red-500/20 border border-zinc-700 hover:border-red-500/50 rounded-lg transition-all text-left flex justify-between items-center group"
                                >
                                    <span className="font-semibold text-zinc-200 group-hover:text-red-400">Start from Refill {r.refillNumber + 1}</span>
                                    <span className="text-xs text-zinc-500 group-hover:text-red-400/70">Keep up to Refill {r.refillNumber}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Quick Stats */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4">
                <div className="bg-surface border border-zinc-800 rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-blue-500/10 rounded-lg">
                            <RefreshCw className="text-blue-500" size={20} />
                        </div>
                        <div>
                            <div className="text-sm text-zinc-400">Total Refills</div>
                            <div className="text-xl font-bold">{refills.length}</div>
                        </div>
                    </div>
                </div>

                <div className="bg-surface border border-zinc-800 rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-green-500/10 rounded-lg">
                            <Clock className="text-green-500" size={20} />
                        </div>
                        <div>
                            <div className="text-sm text-zinc-400">Average Time</div>
                            <div className="flex items-baseline gap-1">
                                {refills.length > 0 ? <FormatDuration hours={averageTime} /> : <span className="text-xl font-bold text-zinc-500">NA</span>}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Hit/Miss Stats */}
                <div className="bg-surface border border-zinc-800 rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-purple-500/10 rounded-lg">
                            <Target className="text-purple-500" size={20} />
                        </div>
                        <div>
                            <div className="text-sm text-zinc-400">Targets Hit</div>
                            <div className="flex items-baseline gap-2">
                                {refills.length > 0 ? (
                                    <>
                                        <span className="text-xl font-bold text-green-400">{refills.filter(r => r.timeTaken <= (averageTime || 20)).length}</span>
                                        <span className="text-sm text-zinc-500">/</span>
                                        <span className="text-xl font-bold text-red-400">{refills.filter(r => r.timeTaken > (averageTime || 20)).length}</span>
                                    </>
                                ) : (
                                    <span className="text-xl font-bold text-zinc-500">NA</span>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                <div className="bg-surface border border-zinc-800 rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-lg ${refills.length === 0 ? 'bg-zinc-500/10' : statsPerformance > 0 ? 'bg-green-500/10' : statsPerformance < 0 ? 'bg-red-500/10' : 'bg-yellow-500/10'}`}>
                            <TrendingUp className={refills.length === 0 ? 'text-zinc-500' : statsPerformance > 0 ? 'text-green-500' : statsPerformance < 0 ? 'text-red-500' : 'text-yellow-500'} size={20} />
                        </div>
                        <div>
                            <div className="text-sm text-zinc-400">Overall Performance</div>
                            <div className={`text-xl font-bold ${refills.length === 0 ? 'text-zinc-500' : statsPerformance > 0 ? 'text-green-400' : statsPerformance < 0 ? 'text-red-400' : 'text-yellow-400'}`}>
                                {refills.length === 0 ? 'NA' : `${statsPerformance > 0 ? '+' : ''}${statsPerformance}%`}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Best (Fastest) Refill */}
                <div className="bg-surface border border-zinc-800 rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-yellow-500/10 rounded-lg">
                            <TrendingUp className="text-yellow-500 rotate-90" size={20} />
                        </div>
                        <div>
                            <div className="text-sm text-zinc-400">Best (Fastest)</div>
                            <div className="flex items-baseline gap-2">
                                {bestRefill ? (
                                    <>
                                        <FormatDuration hours={bestRefill.timeTaken} />
                                        <span className="text-xs text-zinc-500 font-medium ml-1">REFILL {bestRefill.refillNumber}</span>
                                    </>
                                ) : (
                                    <span className="text-xl font-bold text-zinc-500">NA</span>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Add New Refill Form */}
            <RefillForm
                onSubmit={handleAddRefill}
                nextRefillNumber={refills.length + 1}
                isTrackingStarted={isTrackingStarted}
                onStartTracking={handleStartTracking}
            />

            {/* Report for Selected Refill */}
            {
                selectedRefill && (
                    <div ref={reportRef}>
                        <RefillReport
                            refill={selectedRefill}
                            averageTime={getRefillAverageTime()}
                            performance={getRefillPerformance(selectedRefill.refillNumber)}
                            previousPerformance={getRefillPreviousPerformance(selectedRefill.refillNumber)}
                            nextTarget={getNextRefillTarget(selectedRefill.timeTaken)}
                            onOpenConfig={() => setShowConfigModal(true)}
                            isLatest={selectedRefill.refillNumber === refills.length}
                        />
                    </div>
                )
            }

            {/* Progress Graph */}
            <RefillGraph refills={refills} onPointClick={handleViewReport} />

            {/* History Table */}
            <RefillHistory
                refills={refills}
                onViewReport={handleViewReport}
                selectedRefill={selectedRefill}
            />

            {/* Target Config Modal */}
            {showConfigModal && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
                    <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 max-w-sm mx-4 w-full">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-lg font-semibold flex items-center gap-2">
                                <Settings size={18} className="text-purple-400" />
                                Next Target Config
                            </h3>
                            <button onClick={() => setShowConfigModal(false)} className="text-zinc-500 hover:text-white">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-xs text-zinc-400 mb-1">Decrease Target By</label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="number"
                                        min="0"
                                        max="99"
                                        value={targetConfig.decreasePercent}
                                        onChange={(e) => setTargetConfig({ ...targetConfig, decreasePercent: parseInt(e.target.value) || 0 })}
                                        className="w-20 bg-zinc-800 border border-zinc-700 rounded p-2 text-white focus:outline-none focus:border-purple-500"
                                    />
                                    <span className="text-zinc-400">%</span>
                                </div>
                                <p className="text-[10px] text-zinc-500 mt-1">Reduces the target calculation to encourage faster refills.</p>
                            </div>

                            <div>
                                <label className="block text-xs text-zinc-400 mb-1">From</label>
                                <select
                                    value={targetConfig.base}
                                    onChange={(e) => setTargetConfig({ ...targetConfig, base: e.target.value })}
                                    className="w-full bg-zinc-800 border border-zinc-700 rounded p-2 text-white focus:outline-none focus:border-purple-500"
                                >
                                    <option value="average">Average Time</option>
                                    <option value="previous">Previous Refill</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs text-zinc-400 mb-1">Minimum Duration Limit (Hours)</label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="number"
                                        min="48"
                                        max="170"
                                        value={targetConfig.minDuration}
                                        onChange={(e) => setTargetConfig({ ...targetConfig, minDuration: parseInt(e.target.value) || 48 })}
                                        className="w-20 bg-zinc-800 border border-zinc-700 rounded p-2 text-white focus:outline-none focus:border-purple-500"
                                    />
                                    <span className="text-zinc-400 text-xs">(Range: 48 - 170)</span>
                                </div>
                                <p className="text-[10px] text-zinc-500 mt-1">Target will not drop below this value.</p>
                            </div>

                            <div className="pt-4 flex gap-3">
                                <button
                                    onClick={() => handleSaveConfig(targetConfig)}
                                    className="flex-1 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-medium transition-colors"
                                >
                                    Save
                                </button>
                                <button
                                    onClick={() => setShowConfigModal(false)}
                                    className="flex-1 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default RefillTracker;
