import React, { useState, useEffect, useRef } from 'react';
import { getDailyPlanToken, getMusicLibrary } from '../../utils/store';
import { decodePlan } from '../../utils/plannerCodec';
import { launchTask } from '../../utils/plannerTaskLauncher';
import { Play, Coffee, Clock, CheckCircle2, ChevronRight, Gamepad2, BookOpen } from 'lucide-react';

const OVERLAY_CHANNEL = 'orbit_planner_overlay_channel';

// ─── Task Timeline Extraction ───
// Flattens the plan into an ordered array of task events.
function extractTimelineEvents(planToken) {
    if (!planToken) return [];
    try {
        const plan = decodePlan(planToken, { getMusicLibrary });
        const planDate = new Date(plan.startTime);
        const today = new Date();
        const isSameDay = (
            planDate.getFullYear() === today.getFullYear() &&
            planDate.getMonth() === today.getMonth() &&
            planDate.getDate() === today.getDate()
        );
        if (!isSameDay) return [];

        const events = [];
        
        plan.blocks.forEach(block => {
            const subs = block.subBlocks || [];
            if (subs.length > 0) {
                subs.forEach((sub, idx) => {
                    events.push({
                        id: sub.id || `${block.id}-${idx}`,
                        startTime: new Date(sub.startTime || block.startTime),
                        endTime: new Date(sub.endTime || block.endTime),
                        block,
                        subBlock: sub,
                        isStudy: sub.type === 'study' || block.color === 'bg-red-600',
                        isGame: sub.type === 'game' || block.color === 'bg-yellow-500' || block.color === 'bg-amber-500'
                    });
                });
            } else {
                events.push({
                    id: block.id,
                    startTime: new Date(block.startTime),
                    endTime: new Date(block.endTime),
                    block,
                    subBlock: null,
                    isStudy: block.color === 'bg-red-600',
                    isGame: block.color === 'bg-yellow-500' || block.color === 'bg-amber-500'
                });
            }
        });

        // Sort by start time
        events.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
        return events;
    } catch (err) {
        console.error("Failed to decode plan in overlay:", err);
        return [];
    }
}

// ─── Planner Task Overlay Component ───
export default function PlannerTaskOverlay({ navigate }) {
    const [activeOverlay, setActiveOverlay] = useState(null); 
    // activeOverlay shape: { type: 'start'|'transition'|'end', currentTask: obj, nextTask: obj|null, snoozeMins: number }
    
    const timersRef = useRef([]);
    const channelRef = useRef(null);
    const [snoozeMins, setSnoozeMins] = useState(10);
    const [extendMins, setExtendMins] = useState(10);

    // Sync across windows
    useEffect(() => {
        const channel = new BroadcastChannel(OVERLAY_CHANNEL);
        channelRef.current = channel;

        channel.onmessage = (e) => {
            if (e.data.action === 'dismiss') {
                setActiveOverlay(null);
            } else if (e.data.action === 'launch') {
                setActiveOverlay(null);
            } else if (e.data.action === 'launch_remote' && navigate) {
                // We are the main window, we have 'navigate'
                setActiveOverlay(null);
                import('../../utils/plannerTaskLauncher').then(({ launchTask }) => {
                    launchTask(e.data.task, navigate);
                });
            }
        };

        return () => channel.close();
    }, []);

    // Scheduler logic
    useEffect(() => {
        // Clear old timers
        timersRef.current.forEach(clearTimeout);
        timersRef.current = [];

        const token = getDailyPlanToken();
        const events = extractTimelineEvents(token);
        if (events.length === 0) return;

        const nowMs = Date.now();

        // Find relevant events
        events.forEach((evt, idx) => {
            const startMs = evt.startTime.getTime();
            const endMs = evt.endTime.getTime();
            const nextEvt = events[idx + 1];

            // 1. Start timer
            if (startMs > nowMs) {
                const delay = startMs - nowMs;
                const timerId = setTimeout(() => {
                    const isFirst = idx === 0 || (events[idx - 1].endTime.getTime() < startMs - 60000); // 1 min gap = fresh start
                    if (isFirst) {
                        setActiveOverlay({ type: 'start', currentTask: evt });
                    } else {
                        setActiveOverlay({ type: 'transition', currentTask: events[idx - 1], nextTask: evt });
                    }
                }, delay);
                timersRef.current.push(timerId);
            }

            // 2. End timer (only if there is a gap after it)
            if (endMs > nowMs) {
                const gapToNext = nextEvt ? nextEvt.startTime.getTime() - endMs : Infinity;
                if (gapToNext > 60000) { // More than 1 min gap = free time
                    const delay = endMs - nowMs;
                    const timerId = setTimeout(() => {
                        setActiveOverlay({ type: 'end', currentTask: evt });
                    }, delay);
                    timersRef.current.push(timerId);
                }
            }
        });

        // Re-run scheduler every minute to stay aligned
        const intervalId = setInterval(() => {
            // We just let the timeout triggers do the work, but a full refresh on token change is handled by localstorage event
        }, 60000);

        // Listen for token changes
        const handleStorage = (e) => {
            if (e.key === 'orbit_daily_plan') {
                // Re-mount effect handles it
                window.location.reload(); // Simple sync hack or better: custom event
            }
        };
        window.addEventListener('storage', handleStorage);

        return () => {
            timersRef.current.forEach(clearTimeout);
            clearInterval(intervalId);
            window.removeEventListener('storage', handleStorage);
        };
    }, []);

    const broadcastDismiss = () => {
        setActiveOverlay(null);
        if (channelRef.current) channelRef.current.postMessage({ action: 'dismiss' });
    };

    const handleLaunch = (task) => {
        setActiveOverlay(null);
        if (navigate) {
            launchTask(task, navigate);
            if (channelRef.current) channelRef.current.postMessage({ action: 'launch' });
        } else {
            // We are a standalone window, tell the main window to navigate
            if (channelRef.current) channelRef.current.postMessage({ action: 'launch_remote', task });
        }
    };

    const handleSnooze = () => {
        // Just dismiss for now (it will technically miss the start).
        // To implement real snooze, we'd add a new timeout.
        const delay = snoozeMins * 60000;
        const task = activeOverlay.nextTask || activeOverlay.currentTask;
        const type = activeOverlay.type;
        const prevTask = activeOverlay.currentTask;

        broadcastDismiss();
        
        setTimeout(() => {
            setActiveOverlay({ type, currentTask: prevTask, nextTask: task });
        }, delay);
    };

    const handleQueueToPending = () => {
        // Push current task to pending tasks (using store.js)
        import('../../utils/store').then(({ getPlannerTasks, setPlannerTasks }) => {
            const tasks = getPlannerTasks();
            const taskObj = activeOverlay.currentTask;
            const desc = taskObj.subBlock ? taskObj.subBlock.subject : taskObj.block.title;
            tasks.push({
                id: \`pending-\${Date.now()}\`,
                date: new Date().toISOString(),
                description: desc,
                completed: false
            });
            setPlannerTasks(tasks);
        });
        
        // Launch next task
        if (activeOverlay.nextTask) {
            handleLaunch(activeOverlay.nextTask);
        } else {
            broadcastDismiss();
        }
    };

    if (!activeOverlay) return null;

    const { type, currentTask, nextTask } = activeOverlay;

    // Helper to render task title
    const renderTaskTitle = (task) => {
        if (!task) return '';
        const title = task.subBlock?.subject || task.block.title || 'Task';
        return title;
    };

    const renderTaskSubtitle = (task) => {
        if (!task) return null;
        if (task.block.goal) {
            return <p className="text-sm text-zinc-400 mt-1 italic">Goal: {task.block.goal}</p>;
        }
        return null;
    };

    return (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/80 backdrop-blur-md pointer-events-auto" onClick={broadcastDismiss} />
            
            <div className="relative bg-[#18181b] border border-zinc-800/80 rounded-3xl p-8 max-w-md w-full shadow-2xl overflow-hidden pointer-events-auto animate-in zoom-in-95 duration-200">
                {/* Glow effect */}
                <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-blue-500/50 to-transparent" />
                <div className="absolute -top-24 -right-24 w-48 h-48 bg-blue-500/10 blur-[64px] rounded-full" />
                
                {/* Close Button */}
                <button onClick={broadcastDismiss} className="absolute top-6 right-6 text-zinc-500 hover:text-white transition-colors">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                </button>

                {/* Variant 1: First Task of the Day */}
                {type === 'start' && (
                    <div className="text-center mt-2">
                        <div className="w-16 h-16 bg-blue-500/10 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-[0_0_30px_rgba(59,130,246,0.15)]">
                            <Play className="text-blue-500" size={32} fill="currentColor" />
                        </div>
                        <h2 className="text-2xl font-bold text-white mb-2 tracking-tight">Time to start today's tasks 🚀</h2>
                        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 mb-8 text-left mt-6">
                            <div className="flex items-center gap-3">
                                {currentTask.isStudy ? <BookOpen className="text-red-400" size={20} /> : <Gamepad2 className="text-yellow-400" size={20} />}
                                <div>
                                    <p className="font-semibold text-white">{renderTaskTitle(currentTask)}</p>
                                    <p className="text-xs text-zinc-400">{currentTask.startTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                </div>
                            </div>
                            {renderTaskSubtitle(currentTask)}
                        </div>

                        <div className="flex flex-col gap-3">
                            <button onClick={() => handleLaunch(currentTask)} className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold transition-all shadow-lg shadow-blue-900/20">
                                Let's Start
                            </button>
                            <div className="flex items-center gap-2">
                                <button onClick={() => setSnoozeMins(Math.max(1, snoozeMins - 1))} className="px-4 py-3 bg-zinc-900 hover:bg-zinc-800 rounded-xl text-white transition-colors border border-zinc-800/60">-</button>
                                <button onClick={handleSnooze} className="flex-1 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white rounded-xl font-semibold transition-colors border border-zinc-800/60">
                                    Start after {snoozeMins} mins
                                </button>
                                <button onClick={() => setSnoozeMins(snoozeMins + 1)} className="px-4 py-3 bg-zinc-900 hover:bg-zinc-800 rounded-xl text-white transition-colors border border-zinc-800/60">+</button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Variant 2: Task Transition */}
                {type === 'transition' && (
                    <div className="mt-2">
                        <div className="flex items-center justify-center gap-3 mb-8">
                            <Clock className="text-blue-500" size={24} />
                            <h2 className="text-xl font-bold text-white tracking-tight">
                                {currentTask.endTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </h2>
                        </div>

                        <div className="space-y-4 mb-8">
                            {/* Next task card */}
                            <div className="bg-zinc-900/80 border border-blue-500/30 rounded-2xl p-4 shadow-[0_0_20px_rgba(59,130,246,0.05)] relative overflow-hidden">
                                <div className="absolute top-0 left-0 w-1 h-full bg-blue-500" />
                                <p className="text-xs text-blue-400 font-semibold uppercase tracking-wider mb-2">Up Next</p>
                                <div className="flex items-center gap-3">
                                    {nextTask?.isStudy ? <BookOpen className="text-red-400" size={20} /> : <Gamepad2 className="text-yellow-400" size={20} />}
                                    <p className="font-semibold text-white text-lg">{renderTaskTitle(nextTask)}</p>
                                </div>
                                {renderTaskSubtitle(nextTask)}
                            </div>
                        </div>

                        <div className="flex flex-col gap-3">
                            <button onClick={() => handleLaunch(nextTask)} className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold transition-all shadow-lg shadow-blue-900/20">
                                Ok, start new task
                            </button>
                            <button onClick={handleQueueToPending} className="w-full py-3.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl font-semibold transition-all border border-zinc-700/50 flex items-center justify-center gap-2">
                                <CheckCircle2 size={18} className="text-emerald-400" />
                                A bit left. Queue to pending tasks
                            </button>
                            <div className="flex items-center gap-2 mt-2">
                                <button onClick={() => setExtendMins(Math.max(1, extendMins - 1))} className="px-4 py-3 bg-zinc-900 hover:bg-zinc-800 rounded-xl text-zinc-400 transition-colors border border-zinc-800/60">-</button>
                                <button onClick={() => { /* Wait logic */ broadcastDismiss(); }} className="flex-1 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 rounded-xl font-semibold transition-colors border border-zinc-800/60 text-sm">
                                    Extend current task for +{extendMins} mins
                                </button>
                                <button onClick={() => setExtendMins(extendMins + 1)} className="px-4 py-3 bg-zinc-900 hover:bg-zinc-800 rounded-xl text-zinc-400 transition-colors border border-zinc-800/60">+</button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Variant 3: Task End (Free time gap after) */}
                {type === 'end' && (
                    <div className="text-center mt-2">
                        <div className="w-16 h-16 bg-emerald-500/10 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-[0_0_30px_rgba(16,185,129,0.15)]">
                            <Coffee className="text-emerald-500" size={32} />
                        </div>
                        <h2 className="text-xl font-bold text-white mb-2 tracking-tight">{renderTaskTitle(currentTask)} ended</h2>
                        <p className="text-zinc-400 text-sm mb-8">You have some free time until your next block.</p>
                        
                        <div className="flex flex-col gap-3">
                            <button onClick={broadcastDismiss} className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-semibold transition-all shadow-lg shadow-emerald-900/20">
                                Got it
                            </button>
                            <div className="flex items-center gap-2">
                                <button onClick={() => setExtendMins(Math.max(1, extendMins - 1))} className="px-4 py-3 bg-zinc-900 hover:bg-zinc-800 rounded-xl text-white transition-colors border border-zinc-800/60">-</button>
                                <button onClick={() => { /* Wait logic */ broadcastDismiss(); }} className="flex-1 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white rounded-xl font-semibold transition-colors border border-zinc-800/60 text-sm">
                                    Extend current task for +{extendMins} mins
                                </button>
                                <button onClick={() => setExtendMins(extendMins + 1)} className="px-4 py-3 bg-zinc-900 hover:bg-zinc-800 rounded-xl text-white transition-colors border border-zinc-800/60">+</button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
