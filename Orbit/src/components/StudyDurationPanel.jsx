/**
 * StudyDurationPanel.jsx
 *
 * Shows each present room member's total study time for today (UTC day).
 * - Live study room time (from presenceTimeline, breaks excluded)
 * - Offline study time today (offlineStudySecondsToday)
 * - Earlier live room time today (earlierLiveRoomSecondsToday)
 *
 * Collapsed: top-3 overlapping circular DPs at bottom of panel.
 *            DPs swap order smoothly via CSS transition when rankings change.
 * Expanded:  full list of [dp] Name: Xh Ym rows.
 *            Rows animate to their new position with a FLIP-style CSS translate.
 *
 * Resets when UTC day changes (watcher checks every 10 seconds).
 */

import React, { useState, useEffect, useRef, useMemo, useLayoutEffect } from 'react';
import { ChevronUp, ChevronDown, Clock } from 'lucide-react';
import { generateAvatarSVG } from '../utils/avatarUtils';
import { calcStudySeconds, formatDuration, getTodayUtcDate } from '../utils/studyDuration';
import { getTrueUtcEpoch } from '../utils/clockDrift';

// -----------------------------------------------------------------------
// DurationRow — a single ranked row with FLIP position animation
// -----------------------------------------------------------------------
function DurationRow({ member, rank, totalSeconds }) {
    const ref = useRef(null);
    const prevTop = useRef(null);

    // Capture position BEFORE layout updates (FLIP: First)
    useLayoutEffect(() => {
        if (ref.current) {
            const rect = ref.current.getBoundingClientRect();
            if (prevTop.current !== null && prevTop.current !== rect.top) {
                const delta = prevTop.current - rect.top;
                // Invert — snap back to old position
                ref.current.style.transition = 'none';
                ref.current.style.transform = `translateY(${delta}px)`;
                // Force reflow so the browser registers the snap
                ref.current.getBoundingClientRect();
                // Play — animate to new (natural) position
                ref.current.style.transition = 'transform 0.35s cubic-bezier(0.4,0,0.2,1)';
                ref.current.style.transform = '';
            }
            prevTop.current = rect.top;
        }
    });

    return (
        <div
            ref={ref}
            className="flex items-center gap-2.5 py-1.5 px-2 rounded-xl hover:bg-white/5 transition-colors"
        >
            {/* Rank badge */}
            <span className="text-[9px] font-bold text-white/20 w-3 text-right shrink-0">{rank}</span>

            {/* DP */}
            {member.src ? (
                <img
                    src={member.src}
                    alt={member.userName}
                    className={`w-7 h-7 rounded-full object-cover border border-white/10 shrink-0 transition-all duration-300 ${member.isOnBreak ? 'grayscale opacity-50' : ''}`}
                />
            ) : (
                <div
                    className={`w-7 h-7 rounded-full overflow-hidden border border-white/10 shrink-0 transition-all duration-300 ${member.isOnBreak ? 'grayscale opacity-50' : ''}`}
                    dangerouslySetInnerHTML={{ __html: generateAvatarSVG(member.userName || 'U', 28) }}
                />
            )}

            {/* Name */}
            <div className="flex-1 min-w-0">
                <span className={`text-xs font-medium truncate block transition-all duration-300 ${member.isOnBreak ? 'line-through text-white/30' : 'text-white/80'}`}>
                    {member.userName}{member.isMe ? ' (You)' : ''}
                </span>
            </div>

            {/* Duration */}
            <span className={`text-xs font-mono tabular-nums shrink-0 transition-all duration-300 ${
                totalSeconds >= 3600 ? 'text-teal-400' : totalSeconds >= 1800 ? 'text-blue-400' : 'text-white/40'
            }`}>
                {member.isOnBreak
                    ? <span className="text-amber-400/70 text-[10px]">☕ Break</span>
                    : formatDuration(totalSeconds)
                }
            </span>
        </div>
    );
}

// -----------------------------------------------------------------------
// CollapsedDPs — top-3 overlapping circular DPs with smooth swap
// The DPs reorder when rankings change, with CSS transition on their x-position.
// -----------------------------------------------------------------------
function CollapsedDPs({ sorted, onClick }) {
    const top = sorted.slice(0, 3);
    const extra = sorted.length - 3;
    // Track IDs of the top-3 to enable smooth key-based reordering
    const prevIdsRef = useRef([]);
    const containerRef = useRef(null);

    // Capture each DP's rect before the next render (FLIP: First)
    const prevRects = useRef({});
    useLayoutEffect(() => {
        if (!containerRef.current) return;
        const nodes = containerRef.current.querySelectorAll('[data-dp-id]');
        nodes.forEach(node => {
            const id = node.getAttribute('data-dp-id');
            const newRect = node.getBoundingClientRect();
            const old = prevRects.current[id];
            if (old) {
                const dx = old.left - newRect.left;
                if (Math.abs(dx) > 1) {
                    node.style.transition = 'none';
                    node.style.transform = `translateX(${dx}px)`;
                    node.getBoundingClientRect(); // force reflow
                    node.style.transition = 'transform 0.4s cubic-bezier(0.4,0,0.2,1)';
                    node.style.transform = '';
                }
            }
            prevRects.current[id] = newRect;
        });
    });

    return (
        <button
            onClick={onClick}
            className="flex items-center gap-1 group"
            title="Today's Study Time — click to expand"
        >
            <div className="flex items-center" ref={containerRef}>
                {top.map((m, i) => (
                    <div
                        key={m.id}
                        data-dp-id={m.id}
                        className="relative"
                        style={{ marginLeft: i === 0 ? 0 : -8, zIndex: top.length - i }}
                    >
                        {m.src ? (
                            <img
                                src={m.src}
                                alt={m.userName}
                                className={`w-8 h-8 rounded-full object-cover border-2 border-black/80 shadow-lg transition-all duration-300 ${m.isOnBreak ? 'grayscale opacity-60' : ''}`}
                            />
                        ) : (
                            <div
                                className={`w-8 h-8 rounded-full overflow-hidden border-2 border-black/80 shadow-lg transition-all duration-300 ${m.isOnBreak ? 'grayscale opacity-60' : ''}`}
                                dangerouslySetInnerHTML={{ __html: generateAvatarSVG(m.userName || 'U', 32) }}
                            />
                        )}
                    </div>
                ))}
                {extra > 0 && (
                    <div
                        className="w-8 h-8 rounded-full bg-white/10 border-2 border-black/80 flex items-center justify-center text-[10px] font-bold text-white/60 shadow-lg"
                        style={{ marginLeft: -8 }}
                    >
                        +{extra}
                    </div>
                )}
            </div>
            <div className="ml-1 flex flex-col items-start">
                <span className="text-[9px] uppercase tracking-widest text-white/30 font-bold leading-none">Today</span>
                <Clock size={10} className="text-white/20 mt-0.5" />
            </div>
            <ChevronUp size={12} className="text-white/20 group-hover:text-white/50 transition-colors ml-0.5" />
        </button>
    );
}

// -----------------------------------------------------------------------
// Main StudyDurationPanel
// -----------------------------------------------------------------------
export default function StudyDurationPanel({ members, onDayReset }) {
    const [isExpanded, setIsExpanded] = useState(false);
    const [now, setNow] = useState(getTrueUtcEpoch());
    const lastUtcDateRef = useRef(getTodayUtcDate());

    // Update clock every 10 seconds for live duration updates + day-reset check
    useEffect(() => {
        const interval = setInterval(() => {
            setNow(getTrueUtcEpoch());

            // Day-reset watcher: detect UTC midnight crossing
            const currentDate = getTodayUtcDate();
            if (currentDate !== lastUtcDateRef.current) {
                lastUtcDateRef.current = currentDate;
                onDayReset?.(currentDate);
            }
        }, 10000);
        return () => clearInterval(interval);
    }, [onDayReset]);

    // Build sorted list (desc by study seconds). Stable key = member.id so React
    // preserves component instances across re-sorts, enabling FLIP animations.
    const sorted = useMemo(() => {
        return members
            .map(m => ({ ...m, totalSeconds: calcStudySeconds(m, now) }))
            .sort((a, b) => b.totalSeconds - a.totalSeconds);
    }, [members, now]);

    if (members.length === 0) return null;

    return (
        <>
            {/* Collapsed pill */}
            {!isExpanded && (
                <div className="flex items-center justify-start px-3 py-2 border-t border-white/5">
                    <CollapsedDPs sorted={sorted} onClick={() => setIsExpanded(true)} />
                </div>
            )}

            {/* Expanded panel */}
            {isExpanded && (
                <div className="border-t border-white/5 animate-in slide-in-from-bottom-4 fade-in duration-300">
                    {/* Header */}
                    <div className="flex items-center justify-between px-3 py-2">
                        <div className="flex items-center gap-1.5">
                            <Clock size={11} className="text-white/30" />
                            <span className="text-[9px] uppercase tracking-widest font-bold text-white/30">
                                Today's Study · UTC
                            </span>
                        </div>
                        <button
                            onClick={() => setIsExpanded(false)}
                            className="text-white/20 hover:text-white/60 transition-colors"
                        >
                            <ChevronDown size={14} />
                        </button>
                    </div>

                    {/* Rows — stable keys (m.id) so FLIP animation works across re-sorts */}
                    <div className="px-2 pb-3 space-y-0.5 max-h-[260px] overflow-y-auto" style={{ scrollbarWidth: 'none' }}>
                        {sorted.map((m, i) => (
                            <DurationRow
                                key={m.id}
                                member={m}
                                rank={i + 1}
                                totalSeconds={m.totalSeconds}
                            />
                        ))}
                    </div>
                </div>
            )}
        </>
    );
}
