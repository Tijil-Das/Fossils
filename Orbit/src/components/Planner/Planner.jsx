import { useState, useEffect, useRef } from 'react';
import TimelineCanvas from './TimelineCanvas';
import { Calendar, ChevronRight, Target, BookOpen, Gamepad2, Music, Coffee, Edit3, CheckCircle2, Clock, X, Globe, XCircle } from 'lucide-react';
import { getDailyPlanToken, getMusicLibrary, getSharingSettings, getLastPlanUploadInfo } from '../../utils/store';
import { decodePlan, encodePlan } from '../../utils/plannerCodec';

// ─── Plan Sync Status Icon ────────────────────────────────────────────────────
// Shows a Globe icon + green check (synced) or red X (edited/not uploaded).
// Only visible when studyPlan sharing is enabled.
// Compares the cleaned (no-music) token from the last upload against the
// cleaned version of the current plan token.

function stripMusicFromToken(token) {
    if (!token) return null;
    try {
        const decoded = decodePlan(token);
        const nonMusicBlocks = decoded.blocks.filter(b => b.track !== 'music');
        const cleanBlocks = nonMusicBlocks.map(b => ({
            ...b,
            subBlocks: (b.subBlocks || []).filter(sub => sub.instanceId === undefined),
        }));
        return encodePlan(cleanBlocks, decoded.startTime, decoded.endTime, decoded.planGoal || '');
    } catch {
        return null;
    }
}

const PlanSyncStatus = () => {
    const sharingSettings = getSharingSettings();
    if (!sharingSettings?.studyPlan) return null;

    const currentToken = getDailyPlanToken();
    const uploadInfo = getLastPlanUploadInfo();

    if (!currentToken || !uploadInfo) {
        // Plan sharing is on but nothing has been uploaded yet — show unsynced
        return (
            <div
                title="Plan not uploaded yet — go to Settings → Share Study Data to upload"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-red-500/10 border border-red-500/20"
            >
                <Globe size={13} className="text-red-400" />
                <XCircle size={13} className="text-red-400" />
            </div>
        );
    }

    const currentClean = stripMusicFromToken(currentToken);
    const isSynced = currentClean === uploadInfo.token;

    if (isSynced) {
        return (
            <div
                title={`Plan synced · Uploaded ${new Date(uploadInfo.uploadedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20"
            >
                <Globe size={13} className="text-emerald-400" />
                <CheckCircle2 size={13} className="text-emerald-400" />
            </div>
        );
    }

    return (
        <div
            title="Plan has unsaved changes — not synced with network. Upload from Settings → Share Study Data."
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-red-500/10 border border-red-500/20"
        >
            <Globe size={13} className="text-red-400" />
            <XCircle size={13} className="text-red-400" />
        </div>
    );
};

// ─── Main Planner Component ──────────────────────────────────────────────────
const Planner = () => {
    const [isEditorOpen, setIsEditorOpen] = useState(false);
    const [planStartTime, setPlanStartTime] = useState(null);
    const [planEndTime, setPlanEndTime] = useState(null);
    const [panelDimensions, setPanelDimensions] = useState({ width: 1200, height: 540 });

    // Today's decoded plan
    const [todayPlan, setTodayPlan] = useState(null); // null = not yet loaded; { blocks, startTime, endTime, planGoal } | 'none'
    const [planLoadError, setPlanLoadError] = useState(false);

    // Sync status re-render trigger: re-read on editor close (plan may have changed)
    const [syncKey, setSyncKey] = useState(0);

    useEffect(() => {
        const token = getDailyPlanToken();
        if (!token) {
            setTodayPlan('none');
            return;
        }
        try {
            const decoded = decodePlan(token, { getMusicLibrary });

            // Check if plan is for today
            const planDate = new Date(decoded.startTime);
            const today    = new Date();
            const isSameDay = (
                planDate.getFullYear() === today.getFullYear() &&
                planDate.getMonth()    === today.getMonth()    &&
                planDate.getDate()     === today.getDate()
            );

            if (!isSameDay) {
                setTodayPlan('none');
                return;
            }

            setTodayPlan(decoded);
        } catch (e) {
            console.error('[Planner] Failed to decode plan token:', e);
            setPlanLoadError(true);
            setTodayPlan('none');
        }

        // Bump sync key so PlanSyncStatus re-evaluates
        setSyncKey(k => k + 1);
    }, [isEditorOpen]); // Re-decode when editor closes (in case plan was saved)

    useEffect(() => {
        if (!isEditorOpen) return;

        const updateSizes = () => {
            const rawW = Math.min(1200, Math.floor(window.innerWidth * 0.92));
            const rawH = Math.min(540, Math.floor(window.innerHeight * 0.80));
            const w = rawW % 2 === 0 ? rawW : rawW - 1;
            const h = rawH % 2 === 0 ? rawH : rawH - 1;
            setPanelDimensions({ width: w, height: h });
        };

        updateSizes();
        window.addEventListener('resize', updateSizes);
        return () => window.removeEventListener('resize', updateSizes);
    }, [isEditorOpen]);

    const handlePlanForToday = () => {
        const now = new Date();
        const start = new Date(now.getTime() + 20 * 60000);
        const endOfPlan = new Date(start);
        endOfPlan.setHours(23, 59, 0, 0);
        if (endOfPlan <= start) endOfPlan.setDate(endOfPlan.getDate() + 1);
        setPlanStartTime(start);
        setPlanEndTime(endOfPlan);
        setIsEditorOpen(true);
    };

    const handleRePlan = () => {
        if (todayPlan && todayPlan !== 'none') {
            setPlanStartTime(new Date(todayPlan.startTime));
            setPlanEndTime(new Date(todayPlan.endTime));
        } else {
            const now = new Date();
            const start = new Date(now.getTime() + 20 * 60000);
            const endOfPlan = new Date(start);
            endOfPlan.setHours(23, 59, 0, 0);
            if (endOfPlan <= start) endOfPlan.setDate(endOfPlan.getDate() + 1);
            setPlanStartTime(start);
            setPlanEndTime(endOfPlan);
        }
        setIsEditorOpen(true);
    };

    // ─── No plan: show landing screen ────────────────────────────────────────
    const showLanding = todayPlan === null || todayPlan === 'none';

    return (
        <div className="h-full flex flex-col overflow-hidden bg-zinc-950 relative">

            {showLanding ? (
                /* ── Landing screen ── */
                <div className="flex-1 flex items-center justify-center">
                    <div className="text-center max-w-md p-8">
                        <div className="bg-zinc-900/50 w-20 h-20 rounded-2xl flex items-center justify-center mx-auto mb-6 border border-zinc-800/60 shadow-xl shadow-black/50">
                            <Calendar className="text-blue-500" size={32} />
                        </div>
                        <h1 className="text-3xl font-bold text-white mb-3 tracking-tight">Daily Planner</h1>
                        <p className="text-zinc-400 mb-8 leading-relaxed">
                            Take control of your schedule. Build your day on a visual timeline to block out focus sessions and free time.
                        </p>
                        {planLoadError && (
                            <p className="text-xs text-amber-400 mb-4">
                                ⚠ Previous plan could not be loaded.
                            </p>
                        )}
                        <button
                            onClick={handlePlanForToday}
                            className="group relative inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold shadow-lg shadow-blue-900/20 transition-all hover:scale-[1.02] active:scale-[0.98] overflow-hidden"
                        >
                            <span className="relative z-10">Plan for Today</span>
                            <div className="absolute inset-0 bg-gradient-to-r from-blue-400/0 via-white/20 to-blue-400/0 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-700 ease-in-out" />
                        </button>
                    </div>
                </div>
            ) : (
                /* ── Read-only plan view ── */
                <div className="flex-1 overflow-y-auto">
                    {/* Header */}
                    <div className="flex items-center justify-between px-6 pt-6 pb-4">
                        <div>
                            <div className="flex items-center gap-2 mb-1">
                                <Calendar size={16} className="text-blue-400" />
                                <span className="text-xs text-blue-400 font-semibold uppercase tracking-wider">
                                    Today's Plan
                                </span>
                            </div>
                            <h1 className="text-2xl font-bold text-white tracking-tight">
                                {new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}
                            </h1>
                        </div>
                        <div className="flex items-center gap-2">
                            {/* Sync status — non-interactive indicator */}
                            <PlanSyncStatus key={syncKey} />

                            <button
                                onClick={handleRePlan}
                                className="flex items-center gap-2 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white rounded-xl text-sm font-semibold transition-all border border-zinc-700/60"
                            >
                                <Edit3 size={14} />
                                Re-plan
                            </button>
                        </div>
                    </div>

                    {/* Plan Goal */}
                    {todayPlan.planGoal && (
                        <div className="mx-6 mb-4 flex items-start gap-3 px-4 py-3 bg-blue-950/30 border border-blue-500/20 rounded-xl">
                            <Target size={15} className="text-blue-400 shrink-0 mt-0.5" />
                            <div>
                                <p className="text-[10px] text-blue-400 font-semibold uppercase tracking-wider mb-0.5">Plan Goal</p>
                                <p className="text-sm text-zinc-200 leading-relaxed">{todayPlan.planGoal}</p>
                            </div>
                        </div>
                    )}

                    {/* Visual Timeline */}
                    <div className="mx-6 mb-6">
                        {todayPlan.blocks.length > 0 ? (
                            <div className="rounded-2xl overflow-hidden shadow-2xl border border-zinc-700/60" style={{ height: 'fit-content', imageRendering: 'crisp-edges' }}>
                                <TimelineCanvas
                                    startTime={new Date(todayPlan.startTime)}
                                    endTime={new Date(todayPlan.endTime)}
                                    readOnly={true}
                                />
                            </div>
                        ) : (
                            <div className="text-center py-8 bg-zinc-900/60 rounded-xl border border-zinc-800/60">
                                <p className="text-zinc-500 text-sm">Your plan is empty. Hit Re-plan to add blocks.</p>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Editor Overlay Panel */}
            {isEditorOpen && planStartTime && planEndTime && (
                <>
                    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40" />
                    <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none">
                        <div
                            className="pointer-events-auto rounded-2xl overflow-hidden shadow-2xl border border-zinc-700/60"
                            style={{
                                width: `${panelDimensions.width}px`,
                                height: 'fit-content',
                                maxHeight: '95vh',
                                imageRendering: 'crisp-edges',
                                animation: 'panelIn 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.1) forwards'
                            }}
                        >
                            <TimelineCanvas
                                startTime={planStartTime}
                                endTime={planEndTime}
                                onStartTimeChange={(newStart) => setPlanStartTime(newStart)}
                                onClose={() => setIsEditorOpen(false)}
                            />
                        </div>
                    </div>
                </>
            )}

            <style dangerouslySetInnerHTML={{__html: `
                @keyframes panelIn {
                    from { opacity: 0; transform: scale(0.96); }
                    to   { opacity: 1; transform: scale(1); }
                }
            `}} />
        </div>
    );
};

export default Planner;
