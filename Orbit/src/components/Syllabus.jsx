import { useState, useEffect, useMemo, useRef } from 'react';
import {
    ChevronDown, ChevronRight, Plus, Pencil, Trash2, Save, X,
    Settings as SettingsIcon, AlertTriangle, Eye, CheckCircle2,
    BookOpen, Zap, Clock, TrendingUp, RotateCcw, Target, BarChart2, Globe
} from 'lucide-react';
import { getSyllabus, setSyllabus, getSyllabusConfig, setSyllabusConfig, analyticsDeleteContext } from '../utils/store';
import { useDialog } from '../contexts/DialogContext';
import {
    trackActivity, ACTIVITY_TYPES,
    getPileForDisplay, getPileSize, getExpectedUploadTime, subscribeToPile
} from '../utils/syllabusActivityTracker';


// ─── Helpers ───────────────────────────────────────────────────────────────────

const getMetricColor = (val) => {
    const hue = ((val - 1) / 9) * 120;
    return `hsl(${hue}, 72%, 52%)`;
};

const getConfidenceLabel = (v) => v <= 4 ? 'Shaky' : v <= 7 ? 'Familiar' : 'Got It';
const getUrgencyLabel    = (v) => v <= 3 ? 'Forgotten' : v <= 7 ? 'Fading' : 'Fresh';

const getConfidenceCls = (v) =>
    v <= 4 ? 'bg-red-500/15 text-red-400 border-red-500/30'
           : v <= 7 ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
           : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';

const getUrgencyCls = (v) =>
    v <= 3 ? 'bg-red-500/15 text-red-400 border-red-500/30'
           : v <= 7 ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
           : 'bg-sky-500/15 text-sky-400 border-sky-500/30';

// Clickable metric pill shown INSIDE expanded chapter view
const MetricPill = ({ value, metricKey, onClick, disabled }) => {
    const label   = metricKey === 'confidence' ? getConfidenceLabel(value) : getUrgencyLabel(value);
    const colorCls = metricKey === 'confidence' ? getConfidenceCls(value) : getUrgencyCls(value);
    const heading  = metricKey === 'confidence' ? 'Confidence' : 'Urgency';
    return (
        <button
            onClick={(e) => { e.stopPropagation(); if (!disabled) onClick(e); }}
            disabled={disabled}
            title={disabled ? 'Auto-derived from sub-topics' : `${heading}: click to increase (${value}/10)`}
            className={`flex flex-col items-center px-3 py-2 rounded-xl border text-xs font-semibold transition-all gap-0.5
                ${colorCls}
                ${disabled ? 'opacity-30 cursor-not-allowed' : 'hover:brightness-125 active:scale-95 cursor-pointer'}`}
        >
            <span className="text-[10px] font-bold opacity-70 uppercase tracking-wider">{heading}</span>
            <div className="flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-black text-white shrink-0"
                    style={{ backgroundColor: getMetricColor(value) }}>
                    {value}
                </span>
                <span>{label}</span>
            </div>
        </button>
    );
};

// Status badge — compact, in chapter list rows
const STATUS_CONFIG = {
    'untouched':   { label: 'Untouched',    cls: 'bg-zinc-800 text-zinc-500 border-zinc-700/60',                dot: 'bg-zinc-600' },
    'in-progress': { label: 'In Progress',  cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30',            dot: 'bg-blue-400' },
    'done':        { label: 'Done',         cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',   dot: 'bg-emerald-400' },
};
const STATUS_NEXT = { 'untouched': 'in-progress', 'in-progress': 'done', 'done': 'untouched' };

const StatusBadge = ({ status, onChange, disabled }) => {
    const s = typeof status === 'string' ? status : 'untouched';
    const cfg = STATUS_CONFIG[s] || STATUS_CONFIG.untouched;
    return (
        <button
            onClick={(e) => { e.stopPropagation(); if (!disabled) onChange(STATUS_NEXT[s]); }}
            disabled={disabled}
            title={disabled ? 'Status derived from sub-topics' : 'Click to change'}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all shrink-0
                ${cfg.cls}
                ${disabled ? 'opacity-30 cursor-not-allowed' : 'hover:brightness-125 active:scale-95 cursor-pointer'}`}
        >
            <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
            {cfg.label}
        </button>
    );
};

// ─── Color palette ─────────────────────────────────────────────────────────────
const SUBJECT_COLORS = [
    { id: 'blue',   cls: 'bg-blue-500' },   { id: 'green',  cls: 'bg-green-500' },
    { id: 'purple', cls: 'bg-purple-500' }, { id: 'red',    cls: 'bg-red-500' },
    { id: 'orange', cls: 'bg-orange-500' }, { id: 'amber',  cls: 'bg-amber-500' },
    { id: 'pink',   cls: 'bg-pink-500' },   { id: 'teal',   cls: 'bg-teal-500' },
];
const SUBJECT_ICONS = ['📚','⚛️','🧪','📐','🧬','🌍','💻','📖','🎨','🔬','📊','🧮','✏️','🎯'];

const COLOR_MAP = {
    blue:{ h:217, s:'90%' }, green:{ h:142, s:'70%' }, purple:{ h:270, s:'85%' }, red:{ h:350, s:'80%' },
    orange:{ h:24, s:'90%' }, amber:{ h:45, s:'90%' }, pink:{ h:330, s:'80%' }, teal:{ h:174, s:'80%' },
};

const getSubjectStyles = (colorId) => {
    const c = COLOR_MAP[colorId] || COLOR_MAP.blue;
    return {
        border:  `hsla(${c.h}, ${c.s}, 45%, 0.22)`,
        accent:  `hsla(${c.h}, ${c.s}, 62%, 1)`,
        bg:      `hsla(${c.h}, ${c.s}, 11%, 0.8)`,
        innerBg: `hsla(${c.h}, ${c.s}, 5%, 0.92)`,
    };
};

// ─── Session Insights (collapsed by default) ───────────────────────────────────
const buildStats = (subjects, syllabusData, classId) => {
    let total = 0, done = 0, inProgress = 0, untouched = 0;
    let urgentRevisit = [], shakyCh = [], neverRevised = [], untouchedItems = [];
    subjects.forEach(subj => {
        (syllabusData[classId]?.[subj.id] || []).forEach(ch => {
            total++;
            const st  = typeof ch.status === 'string' ? ch.status : 'untouched';
            const conf = typeof ch.confidence === 'number' ? ch.confidence : 1;
            const urg  = typeof ch.revisitUrgency === 'number' ? ch.revisitUrgency : 1;
            const rev  = typeof ch.revisions === 'number' ? ch.revisions : 0;
            if (st === 'done')            done++;
            else if (st === 'in-progress') inProgress++;
            else                           untouched++;
            if (st === 'untouched')                       untouchedItems.push({ name: ch.name, subject: subj.name });
            if (st !== 'untouched' && conf <= 4)          shakyCh.push({ name: ch.name, conf });
            if (st !== 'untouched' && urg >= 8)           urgentRevisit.push({ name: ch.name, urg });
            if (st !== 'untouched' && rev === 0)          neverRevised.push({ name: ch.name });
        });
    });
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, done, inProgress, untouched, pct, urgentRevisit, shakyCh, neverRevised, untouchedItems };
};

const SessionInsights = ({ subjects, syllabusData, classId }) => {
    const [open, setOpen] = useState(false);
    const stats = useMemo(() => buildStats(subjects, syllabusData, classId), [subjects, syllabusData, classId]);
    if (stats.total === 0) return null;

    return (
        <div className="mb-5">
            {/* Toggle button — minimal */}
            <button
                onClick={() => setOpen(o => !o)}
                className="flex items-center gap-2 text-xs text-zinc-500 hover:text-zinc-300 transition-colors px-1 mb-2"
            >
                <BarChart2 size={13} />
                <span className="font-semibold">Session Insights</span>
                <span className="text-zinc-600">— {stats.pct}% complete · {stats.done}/{stats.total} chapters</span>
                <ChevronDown size={12} className={`transition-transform ml-auto ${open ? 'rotate-180' : ''}`} />
            </button>

            {/* Expanded panel */}
            {open && (
                <div className="rounded-2xl border border-zinc-800/60 bg-zinc-900/50 overflow-hidden">
                    {/* Progress bar */}
                    <div className="px-5 py-3 border-b border-zinc-800/40">
                        <div className="flex items-center gap-3 mb-2">
                            <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                                <div className="h-full rounded-full transition-all duration-700"
                                    style={{ width: `${stats.pct}%`, background: stats.pct === 100 ? 'linear-gradient(90deg, #10b981, #059669)' : 'linear-gradient(90deg, #3b82f6, #6366f1)' }} />
                            </div>
                            <span className="text-xs font-bold text-blue-400 shrink-0">{stats.pct}%</span>
                        </div>
                        <div className="flex gap-4 text-xs">
                            <span className="flex items-center gap-1 text-emerald-400"><CheckCircle2 size={11} /> <b>{stats.done}</b> done</span>
                            <span className="flex items-center gap-1 text-blue-400"><Zap size={11} /> <b>{stats.inProgress}</b> in progress</span>
                            <span className="flex items-center gap-1 text-zinc-500"><Clock size={11} /> <b>{stats.untouched}</b> untouched</span>
                        </div>
                    </div>

                    {/* Four insight cards */}
                    <div className="grid grid-cols-2 md:grid-cols-4 divide-x divide-y divide-zinc-800/40">
                        <InsightCard icon={<AlertTriangle size={12} className="text-red-400" />}
                            label="Revisit Urgently" accentCls="text-red-400"
                            items={stats.urgentRevisit.slice(0, 3)} count={stats.urgentRevisit.length}
                            renderItem={i => <li key={i.name} className="flex justify-between gap-1"><span className="truncate">{i.name}</span><b className="text-red-400 shrink-0">U:{i.urg}</b></li>}
                            empty="Nothing urgent 🎉" />
                        <InsightCard icon={<Target size={12} className="text-amber-400" />}
                            label="Least Confident" accentCls="text-amber-400"
                            items={stats.shakyCh.slice(0, 3)} count={stats.shakyCh.length}
                            renderItem={i => <li key={i.name} className="flex justify-between gap-1"><span className="truncate">{i.name}</span><b className="text-amber-400 shrink-0">C:{i.conf}</b></li>}
                            empty="All confident ✨" />
                        <InsightCard icon={<RotateCcw size={12} className="text-purple-400" />}
                            label="Never Revised" accentCls="text-purple-400"
                            items={stats.neverRevised.slice(0, 3)} count={stats.neverRevised.length}
                            renderItem={i => <li key={i.name} className="truncate">{i.name}</li>}
                            empty="All revised 👏" />
                        <InsightCard icon={<Eye size={12} className="text-zinc-400" />}
                            label="Not Started" accentCls="text-zinc-400"
                            items={stats.untouchedItems.slice(0, 3)} count={stats.untouchedItems.length}
                            renderItem={i => <li key={i.name} className="truncate">{i.name}</li>}
                            empty="All started 🚀" />
                    </div>
                </div>
            )}
        </div>
    );
};

const InsightCard = ({ icon, label, accentCls, items, count, renderItem, empty }) => (
    <div className="p-4">
        <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
                {icon}
                <span className={`text-xs font-bold ${accentCls}`}>{label}</span>
            </div>
            {count > 0 && <span className={`text-xs font-bold px-1.5 py-0.5 rounded bg-white/5 ${accentCls}`}>{count}</span>}
        </div>
        <ul className="space-y-1 text-[11px] text-zinc-400">
            {items.length === 0
                ? <li className="text-zinc-600 italic">{empty}</li>
                : items.map(renderItem)
            }
            {count > 3 && <li className="text-zinc-600">+{count - 3} more</li>}
        </ul>
    </div>
);

// ─── Main Syllabus ─────────────────────────────────────────────────────────────
const Syllabus = () => {
    const { showConfirm } = useDialog();
    const [config, setConfig] = useState(getSyllabusConfig());
    const [selectedClass, setSelectedClass] = useState(config.classes?.[0]?.id || '');
    const [syllabusData, setSyllabusData] = useState(getSyllabus());
    const [expandedSubjects, setExpandedSubjects] = useState({});
    const [isAddingChapter, setIsAddingChapter] = useState(null);
    const [newChapterName, setNewChapterName] = useState('');
    const [showConfigModal, setShowConfigModal] = useState(false);
    const [newItemName, setNewItemName] = useState('');
    const [editingSessionId, setEditingSessionId] = useState(null);
    const [editedSessionName, setEditedSessionName] = useState('');
    const [expandedSessionSubjects, setExpandedSessionSubjects] = useState({});
    const [editingSubjectId, setEditingSubjectId] = useState(null);
    const [editedSubject, setEditedSubject] = useState({ name: '', icon: '📚', color: 'blue' });
    const [addingSubjectToSession, setAddingSubjectToSession] = useState(null);
    const [newSubject, setNewSubject] = useState({ name: '', icon: '📚', color: 'blue' });

    // Globe / pending pile state
    const [pileSize, setPileSize] = useState(() => getPileSize());
    const [showPilePopover, setShowPilePopover] = useState(false);
    const pilePopoverRef = useRef(null);

    // Refresh pile count whenever syllabus data changes
    useEffect(() => {
        setPileSize(getPileSize());
    }, [syllabusData]);

    // Keep pile count in sync with activity tracker pile mutations
    useEffect(() => {
        const unsubscribe = subscribeToPile(() => {
            setPileSize(getPileSize());
        });
        return unsubscribe;
    }, []);

    // Close popover on outside click
    useEffect(() => {
        if (!showPilePopover) return;
        const handler = (e) => {
            if (pilePopoverRef.current && !pilePopoverRef.current.contains(e.target)) {
                setShowPilePopover(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [showPilePopover]);


    const currentClassSubjects = useMemo(() => {
        const cls = config.classes.find(c => c.id === selectedClass);
        return cls?.subjects || [];
    }, [config.classes, selectedClass]);

    useEffect(() => { setSyllabus(syllabusData); }, [syllabusData]);

    const toggleSubject = (id) =>
        setExpandedSubjects(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));

    const updateChapterMetrics = (subjectId, chapterId, updates) => {
        // Capture old state for tracking deltas
        const oldChapter = syllabusData[selectedClass]?.[subjectId]?.find(ch => ch.id === chapterId);
        const subjectName = currentClassSubjects.find(s => s.id === subjectId)?.name || '';

        setSyllabusData(prev => {
            const d = { ...prev };
            if (!d[selectedClass]) d[selectedClass] = {};
            if (!d[selectedClass][subjectId]) d[selectedClass][subjectId] = [];
            d[selectedClass][subjectId] = d[selectedClass][subjectId].map(ch =>
                ch.id === chapterId ? { ...ch, ...updates } : ch
            );
            return d;
        });

        // ── Activity tracking ──────────────────────────────────────────────────
        if (!oldChapter) return;
        const chapterName = oldChapter.name;
        const oldStatus = typeof oldChapter.status === 'string' ? oldChapter.status : 'untouched';
        const oldRevisions = typeof oldChapter.revisions === 'number' ? oldChapter.revisions : 0;
        const oldConfidence = typeof oldChapter.confidence === 'number' ? oldChapter.confidence : 1;

        if (updates.status) {
            const newStatus = updates.status;
            if (newStatus === 'in-progress') {
                // Any transition INTO in-progress = "Started studying"
                // (untouched→in-progress, or done→in-progress)
                trackActivity(ACTIVITY_TYPES.STARTED_CHAPTER, { ch: chapterName, sub: subjectName });
                // If coming from done, also revert the finished event
                if (oldStatus === 'done') {
                    trackActivity(ACTIVITY_TYPES.FINISHED_CHAPTER, { ch: chapterName, sub: subjectName }, { isRevert: true });
                }
            } else if (newStatus === 'done') {
                trackActivity(ACTIVITY_TYPES.FINISHED_CHAPTER, { ch: chapterName, sub: subjectName });
                // Revert any pending "started" since finishing supersedes it
                trackActivity(ACTIVITY_TYPES.STARTED_CHAPTER,  { ch: chapterName, sub: subjectName }, { isRevert: true });
            } else if (newStatus === 'untouched') {
                // Fully reverted — remove started & finished from pile
                trackActivity(ACTIVITY_TYPES.STARTED_CHAPTER,  { ch: chapterName, sub: subjectName }, { isRevert: true });
                trackActivity(ACTIVITY_TYPES.FINISHED_CHAPTER, { ch: chapterName, sub: subjectName }, { isRevert: true });
            }
        }
        if (typeof updates.revisions === 'number' && updates.revisions > oldRevisions) {
            trackActivity(ACTIVITY_TYPES.REVISION_LOGGED, { ch: chapterName, n: updates.revisions });
        }
        if (typeof updates.confidence === 'number') {
            if (updates.confidence >= 8 && oldConfidence < 8) {
                // Crossed into "Got It" zone
                trackActivity(ACTIVITY_TYPES.CONFIDENCE_GOT_IT, { ch: chapterName, v: updates.confidence });
            } else if (updates.confidence < 8 && oldConfidence >= 8) {
                // Fell back below "Got It" — revert
                trackActivity(ACTIVITY_TYPES.CONFIDENCE_GOT_IT, { ch: chapterName, v: updates.confidence }, { isRevert: true });
            }
        }

        // Refresh pile badge
        setPileSize(getPileSize());
    };


    const addChapter = (subjectId) => {
        if (!newChapterName.trim()) return;
        setSyllabusData(prev => {
            const d = { ...prev };
            if (!d[selectedClass]) d[selectedClass] = {};
            if (!d[selectedClass][subjectId]) d[selectedClass][subjectId] = [];
            d[selectedClass][subjectId] = [...d[selectedClass][subjectId], {
                id: `${selectedClass}-${subjectId}-custom-${Date.now()}`,
                name: newChapterName.trim(), status: 'untouched',
                revisitUrgency: 1, confidence: 1, revisions: 0,
            }];
            return d;
        });
        setNewChapterName(''); setIsAddingChapter(null);
    };

    const deleteChapter = async (subjectId, chapterId) => {
        const ok = await showConfirm('Delete Chapter',
            'Delete this chapter? It will be anonymized in your study history.',
            { variant: 'danger', confirmText: 'Delete' });
        if (!ok) return;
        analyticsDeleteContext('chapter', chapterId, subjectId, selectedClass);
        setSyllabusData(prev => {
            const d = { ...prev };
            if (d[selectedClass]?.[subjectId])
                d[selectedClass][subjectId] = d[selectedClass][subjectId].filter(ch => ch.id !== chapterId);
            return d;
        });
    };

    const editChapterName = (subjectId, chapterId, newName) =>
        setSyllabusData(prev => {
            const d = { ...prev };
            if (d[selectedClass]?.[subjectId])
                d[selectedClass][subjectId] = d[selectedClass][subjectId].map(ch =>
                    ch.id === chapterId ? { ...ch, name: newName } : ch
                );
            return d;
        });

    const updateChapterSubtopics = (subjectId, chapterId, subTopics) => {
        // Capture old sub-topics for delta detection
        const oldChapter = syllabusData[selectedClass]?.[subjectId]?.find(ch => ch.id === chapterId);
        const oldSubTopics = oldChapter?.subTopics || [];

        setSyllabusData(prev => {
            const d = { ...prev };
            if (d[selectedClass]?.[subjectId]) {
                d[selectedClass][subjectId] = d[selectedClass][subjectId].map(ch => {
                    if (ch.id !== chapterId) return ch;
                    if (!subTopics || subTopics.length === 0) return { ...ch, subTopics };
                    const allDone = subTopics.every(st => st.status === 'done');
                    const allUntouched = subTopics.every(st => st.status === 'untouched');
                    return {
                        ...ch, subTopics,
                        status: allDone ? 'done' : allUntouched ? 'untouched' : 'in-progress',
                        revisitUrgency: Math.round(subTopics.reduce((s, st) => s + (st.revisitUrgency || 1), 0) / subTopics.length),
                        confidence: Math.round(subTopics.reduce((s, st) => s + (st.confidence || 1), 0) / subTopics.length),
                    };
                });
            }
            return d;
        });

        // ── Activity tracking for sub-topic completions + chapter-level transitions ──
        if (oldChapter && Array.isArray(subTopics) && subTopics.length > 0) {
            const subjectName = currentClassSubjects.find(s => s.id === subjectId)?.name || '';
            const oldChStatus = typeof oldChapter.status === 'string' ? oldChapter.status : 'untouched';

            // Derive the new chapter status the same way updateChapterSubtopics will
            const allDone      = subTopics.every(st => st.status === 'done');
            const allUntouched = subTopics.every(st => st.status === 'untouched');
            const newChStatus  = allDone ? 'done' : allUntouched ? 'untouched' : 'in-progress';

            // Chapter-level tracking (mirrors updateChapterMetrics logic)
            if (newChStatus !== oldChStatus) {
                if (newChStatus === 'in-progress') {
                    trackActivity(ACTIVITY_TYPES.STARTED_CHAPTER, { ch: oldChapter.name, sub: subjectName });
                    if (oldChStatus === 'done') {
                        trackActivity(ACTIVITY_TYPES.FINISHED_CHAPTER, { ch: oldChapter.name, sub: subjectName }, { isRevert: true });
                    }
                } else if (newChStatus === 'done') {
                    trackActivity(ACTIVITY_TYPES.FINISHED_CHAPTER, { ch: oldChapter.name, sub: subjectName });
                    trackActivity(ACTIVITY_TYPES.STARTED_CHAPTER,  { ch: oldChapter.name, sub: subjectName }, { isRevert: true });
                } else if (newChStatus === 'untouched') {
                    trackActivity(ACTIVITY_TYPES.STARTED_CHAPTER,  { ch: oldChapter.name, sub: subjectName }, { isRevert: true });
                    trackActivity(ACTIVITY_TYPES.FINISHED_CHAPTER, { ch: oldChapter.name, sub: subjectName }, { isRevert: true });
                }
            }

            // Sub-topic completions
            subTopics.forEach(st => {
                const oldSt = oldSubTopics.find(o => o.id === st.id);
                const oldStStatus = typeof oldSt?.status === 'string' ? oldSt.status : 'untouched';
                if (st.status === 'done' && oldStStatus !== 'done') {
                    trackActivity(ACTIVITY_TYPES.FINISHED_SUBTOPIC, { st: st.name, ch: oldChapter.name });
                } else if (st.status !== 'done' && oldStStatus === 'done') {
                    trackActivity(ACTIVITY_TYPES.FINISHED_SUBTOPIC, { st: st.name, ch: oldChapter.name }, { isRevert: true });
                }
            });
            setPileSize(getPileSize());
        }
    };


    // Session/Subject CRUD
    const handleAddConfigItem = () => {
        if (!newItemName.trim()) return;
        const nc = JSON.parse(JSON.stringify(config));
        const id = newItemName.toLowerCase().replace(/\s+/g, '') + Date.now();
        nc.classes.push({ id, name: newItemName.trim(), subjects: [
            { id: 'physics'+Date.now(), name:'Physics', color:'blue', icon:'⚛️' },
            { id: 'chem'+(Date.now()+1), name:'Chemistry', color:'green', icon:'🧪' },
            { id: 'math'+(Date.now()+2), name:'Mathematics', color:'purple', icon:'📐' },
        ]});
        setConfig(nc); setSyllabusConfig(nc); setNewItemName(''); setSyllabusData(getSyllabus());
    };
    const handleRenameSession = (sessionId, newName) => {
        if (!newName.trim()) return;
        const nc = JSON.parse(JSON.stringify(config));
        const s = nc.classes.find(c => c.id === sessionId);
        if (s) { s.name = newName.trim(); setConfig(nc); setSyllabusConfig(nc); }
        setEditingSessionId(null); setEditedSessionName('');
    };
    const handleDeleteConfigItem = async (id) => {
        const ok = await showConfirm('Delete Session', 'This removes the session and anonymizes its history.', { variant:'danger', confirmText:'Delete Session' });
        if (!ok) return;
        analyticsDeleteContext('session', id);
        const nc = JSON.parse(JSON.stringify(config));
        nc.classes = nc.classes.filter(c => c.id !== id);
        if (selectedClass === id) setSelectedClass(nc.classes[0]?.id || '');
        setConfig(nc); setSyllabusConfig(nc);
        setSyllabusData(prev => { const d = { ...prev }; delete d[id]; return d; });
    };
    const handleAddSubject = (sessionId) => {
        if (!newSubject.name.trim()) return;
        const nc = JSON.parse(JSON.stringify(config));
        const s = nc.classes.find(c => c.id === sessionId);
        if (s) {
            s.subjects.push({ id: newSubject.name.toLowerCase().replace(/\s+/g,'')+Date.now(), name: newSubject.name.trim(), color: newSubject.color||'blue', icon: newSubject.icon||'📚' });
            setConfig(nc); setSyllabusConfig(nc); setSyllabusData(getSyllabus());
        }
        setAddingSubjectToSession(null); setNewSubject({ name:'', icon:'📚', color:'blue' });
    };
    const handleSaveSubjectEdit = (sessionId, subjectId) => {
        if (!editedSubject.name.trim()) return;
        const nc = JSON.parse(JSON.stringify(config));
        const s = nc.classes.find(c => c.id === sessionId);
        if (s) {
            const subj = s.subjects.find(x => x.id === subjectId);
            if (subj) { subj.name = editedSubject.name.trim(); subj.icon = editedSubject.icon||'📚'; subj.color = editedSubject.color||'blue'; setConfig(nc); setSyllabusConfig(nc); }
        }
        setEditingSubjectId(null); setEditedSubject({ name:'', icon:'📚', color:'blue' });
    };
    const handleDeleteSubject = async (sessionId, subjectId) => {
        const ok = await showConfirm('Delete Subject', 'This permanently deletes all chapters and anonymizes study history.', { variant:'danger', confirmText:'Delete Subject' });
        if (!ok) return;
        analyticsDeleteContext('subject', subjectId, sessionId);
        const nc = JSON.parse(JSON.stringify(config));
        const s = nc.classes.find(c => c.id === sessionId);
        if (s) {
            s.subjects = s.subjects.filter(x => x.id !== subjectId);
            setConfig(nc); setSyllabusConfig(nc);
            setSyllabusData(prev => { const d = { ...prev }; if (d[sessionId]) { d[sessionId]={...d[sessionId]}; delete d[sessionId][subjectId]; } return d; });
        }
    };

    const getCompletedCount = (subjectId) =>
        (syllabusData[selectedClass]?.[subjectId] || []).filter(ch => ch.status === 'done').length;

    return (
        <div className="p-6 max-w-4xl mx-auto">
            {/* Header */}
            <div className="mb-7 mt-3 flex justify-between items-center">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Syllabus</h1>
                    <p className="text-zinc-500 text-sm mt-0.5">Track every chapter across your subjects</p>
                </div>
                <div className="flex items-center gap-2">
                    {/* Globe button — only when activities are pending upload */}
                    {pileSize > 0 && (
                        <div className="relative" ref={pilePopoverRef}>
                            <button
                                onClick={() => setShowPilePopover(o => !o)}
                                title={`${getPileForDisplay().length === 1 ? '1 activity' : `${getPileForDisplay().length} activities`} pending upload`}
                                className="relative px-3 py-2 bg-zinc-900 hover:bg-zinc-800 text-emerald-400 hover:text-emerald-300 rounded-xl text-sm font-medium flex items-center gap-2 transition-all border border-zinc-800 hover:border-emerald-500/30"
                            >
                                <Globe size={14} />
                                <span className="text-xs font-semibold">{getPileForDisplay().length}</span>
                            </button>

                            {showPilePopover && (
                                <div className="absolute right-0 top-full mt-2 w-80 bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl z-50 overflow-hidden">
                                    <div className="px-4 py-3 border-b border-zinc-800/60 flex items-center gap-2">
                                        <Globe size={14} className="text-emerald-400" />
                                        <span className="text-sm font-semibold text-white">Pending Activities</span>
                                        <span className="ml-auto text-xs text-zinc-600">uploading in ~24h</span>
                                    </div>
                                    <div className="max-h-56 overflow-y-auto divide-y divide-zinc-800/40">
                                        {getPileForDisplay().map((item, i) => (
                                            <div key={i} className="px-4 py-2.5">
                                                <p className="text-xs text-zinc-300 leading-snug">{item.sentence}</p>
                                                <p className="text-[10px] text-zinc-600 mt-0.5">
                                                    {new Date(item.ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                    {getExpectedUploadTime() && (
                                        <div className="px-4 py-2.5 border-t border-zinc-800/60 bg-zinc-900/40">
                                            <p className="text-[10px] text-zinc-500">
                                                Expected upload: <span className="text-zinc-400 font-medium">{getExpectedUploadTime()}</span>
                                                <span className="text-zinc-600 ml-1">(only if app is online)</span>
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    <button onClick={() => setShowConfigModal(true)}
                        className="px-3.5 py-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white rounded-xl text-sm font-medium flex items-center gap-2 transition-all border border-zinc-800">
                        <SettingsIcon size={14} /> Manage
                    </button>
                </div>
            </div>


            {/* Session tabs */}
            {config.classes.length > 0 && (
                <div className="flex gap-2 mb-5 overflow-x-auto pb-1 no-scrollbar">
                    {config.classes.map(cls => (
                        <button key={cls.id} onClick={() => setSelectedClass(cls.id)}
                            className={`px-4 py-2 rounded-xl font-semibold text-sm transition-all whitespace-nowrap border
                                ${selectedClass === cls.id
                                    ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-500/20'
                                    : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:bg-zinc-800 hover:text-white'}`}>
                            {cls.name}
                        </button>
                    ))}
                </div>
            )}

            {/* Insights — collapsed by default */}
            {currentClassSubjects.length > 0 && (
                <SessionInsights subjects={currentClassSubjects} syllabusData={syllabusData} classId={selectedClass} />
            )}

            {/* Empty state */}
            {currentClassSubjects.length === 0 && (
                <div className="text-center py-16 text-zinc-500 bg-zinc-900/40 rounded-2xl border border-zinc-800 flex flex-col items-center gap-3">
                    <BookOpen size={32} className="opacity-30" />
                    <p className="font-medium">No subjects in this session yet.</p>
                    <button onClick={() => setShowConfigModal(true)} className="text-sm text-blue-400 hover:underline">
                        Open Manage to add subjects →
                    </button>
                </div>
            )}

            {/* Subject cards */}
            <div className="space-y-2.5">
                {currentClassSubjects.map(subject => {
                    const styles = getSubjectStyles(subject.color);
                    const chapters = syllabusData[selectedClass]?.[subject.id] || [];
                    const completedCnt = getCompletedCount(subject.id);
                    const isExpanded = expandedSubjects[subject.id] !== false;

                    return (
                        <div key={subject.id} className="rounded-2xl overflow-hidden border transition-all"
                            style={{ borderColor: styles.border, background: styles.bg }}>

                            {/* Subject header */}
                            <button onClick={() => toggleSubject(subject.id)}
                                className="w-full px-5 py-3.5 flex items-center gap-3 hover:brightness-110 transition-all">
                                <div className="w-[3px] h-5 rounded-full shrink-0" style={{ background: styles.accent }} />
                                {isExpanded ? <ChevronDown size={16} className="text-zinc-500 shrink-0" /> : <ChevronRight size={16} className="text-zinc-500 shrink-0" />}
                                <span className="text-xl leading-none">{subject.icon}</span>
                                <span className="font-bold text-white text-sm flex-1 text-left">{subject.name}</span>
                                {/* Compact progress */}
                                <span className="text-xs text-zinc-500 shrink-0 ml-auto">
                                    {completedCnt}/{chapters.length}
                                    <span className="text-zinc-700 ml-1">done</span>
                                </span>
                            </button>

                            {/* Chapters */}
                            {isExpanded && (
                                <div className="border-t" style={{ borderColor: styles.border, background: styles.innerBg }}>
                                    {chapters.length === 0 && (
                                        <p className="px-7 py-3.5 text-xs text-zinc-600 italic">No chapters yet — add one below.</p>
                                    )}
                                    {chapters.map(chapter => (
                                        <ChapterRow key={chapter.id} chapter={chapter} subjectId={subject.id}
                                            accentColor={styles.accent}
                                            onUpdateMetrics={updateChapterMetrics}
                                            onDelete={deleteChapter} onEdit={editChapterName}
                                            onUpdateSubtopics={updateChapterSubtopics} />
                                    ))}

                                    {/* Add chapter */}
                                    {isAddingChapter === subject.id ? (
                                        <div className="px-5 py-3 flex gap-2 border-t border-zinc-800/30">
                                            <input autoFocus type="text" value={newChapterName}
                                                onChange={e => setNewChapterName(e.target.value)}
                                                placeholder="Chapter name…"
                                                className="flex-1 px-3 py-1.5 bg-zinc-900 border border-zinc-700 rounded-lg text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-blue-500"
                                                onKeyDown={e => { if (e.key === 'Enter') addChapter(subject.id); if (e.key === 'Escape') { setIsAddingChapter(null); setNewChapterName(''); } }}
                                            />
                                            <button onClick={() => addChapter(subject.id)}
                                                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-sm font-semibold flex items-center gap-1.5 transition-all">
                                                <Save size={13} /> Save
                                            </button>
                                            <button onClick={() => { setIsAddingChapter(null); setNewChapterName(''); }}
                                                className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 rounded-lg transition-all">
                                                <X size={13} />
                                            </button>
                                        </div>
                                    ) : (
                                        <button onClick={() => setIsAddingChapter(subject.id)}
                                            className="w-full px-7 py-2.5 text-left text-xs text-zinc-600 hover:text-zinc-400 hover:bg-white/3 transition-all flex items-center gap-1.5 border-t border-zinc-800/20">
                                            <Plus size={12} /> Add chapter
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Config Modal */}
            {showConfigModal && (
                <ConfigModal
                    config={config}
                    expandedSessionSubjects={expandedSessionSubjects}
                    editingSessionId={editingSessionId} editedSessionName={editedSessionName}
                    editingSubjectId={editingSubjectId} editedSubject={editedSubject}
                    addingSubjectToSession={addingSubjectToSession} newSubject={newSubject}
                    newItemName={newItemName}
                    onClose={() => { setShowConfigModal(false); setEditingSessionId(null); setEditingSubjectId(null); setAddingSubjectToSession(null); }}
                    onToggleSession={id => setExpandedSessionSubjects(prev => ({ ...prev, [id]: !prev[id] }))}
                    onStartEditSession={(id, name) => { setEditingSessionId(id); setEditedSessionName(name); }}
                    onCancelEditSession={() => { setEditingSessionId(null); setEditedSessionName(''); }}
                    onEditedSessionNameChange={setEditedSessionName}
                    onSaveSessionRename={handleRenameSession}
                    onDeleteSession={handleDeleteConfigItem}
                    onStartEditSubject={subj => { setEditingSubjectId(subj.id); setEditedSubject({ name: subj.name, icon: subj.icon||'📚', color: subj.color||'blue' }); }}
                    onCancelEditSubject={() => { setEditingSubjectId(null); setEditedSubject({ name:'', icon:'📚', color:'blue' }); }}
                    onEditedSubjectChange={setEditedSubject}
                    onSaveSubjectEdit={handleSaveSubjectEdit}
                    onDeleteSubject={handleDeleteSubject}
                    onSetAddingSubject={setAddingSubjectToSession}
                    onNewSubjectChange={setNewSubject}
                    onAddSubject={handleAddSubject}
                    onNewItemNameChange={setNewItemName}
                    onAddSession={handleAddConfigItem}
                />
            )}
        </div>
    );
};

// ─── Config Modal ──────────────────────────────────────────────────────────────
const ConfigModal = ({
    config, expandedSessionSubjects, editingSessionId, editedSessionName,
    editingSubjectId, editedSubject, addingSubjectToSession, newSubject,
    newItemName, onClose, onToggleSession, onStartEditSession, onCancelEditSession,
    onEditedSessionNameChange, onSaveSessionRename, onDeleteSession,
    onStartEditSubject, onCancelEditSubject, onEditedSubjectChange,
    onSaveSubjectEdit, onDeleteSubject, onSetAddingSubject, onNewSubjectChange,
    onAddSubject, onNewItemNameChange, onAddSession,
}) => (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4">
        <div className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col shadow-2xl">
            <div className="p-5 border-b border-zinc-800 flex justify-between items-center shrink-0">
                <div>
                    <h2 className="text-base font-bold">Manage Sessions & Subjects</h2>
                    <p className="text-xs text-zinc-500 mt-0.5">Sessions group your subjects together</p>
                </div>
                <button onClick={onClose} className="p-2 hover:bg-zinc-800 rounded-xl text-zinc-400 hover:text-white transition-all"><X size={17} /></button>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-2">
                {config.classes.map(session => (
                    <div key={session.id} className="bg-zinc-900 rounded-xl overflow-hidden border border-zinc-800">
                        <div className="flex items-center gap-2 px-3 py-2.5">
                            <button onClick={() => onToggleSession(session.id)} className="text-zinc-500 hover:text-white p-0.5 transition-colors">
                                {expandedSessionSubjects[session.id] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {editingSessionId === session.id ? (
                                <input autoFocus value={editedSessionName}
                                    onChange={e => onEditedSessionNameChange(e.target.value)}
                                    className="flex-1 px-2 py-1 bg-zinc-800 border border-zinc-700 rounded-lg text-sm focus:outline-none focus:border-blue-500"
                                    onKeyDown={e => { if (e.key === 'Enter') onSaveSessionRename(session.id, editedSessionName); if (e.key === 'Escape') onCancelEditSession(); }}
                                />
                            ) : (
                                <span className="font-semibold flex-1 text-sm">{session.name}</span>
                            )}
                            <div className="flex items-center gap-0.5">
                                {editingSessionId === session.id ? (
                                    <>
                                        <button onClick={() => onSaveSessionRename(session.id, editedSessionName)} className="p-1.5 hover:bg-emerald-500/15 text-emerald-400 rounded-lg"><Save size={13} /></button>
                                        <button onClick={onCancelEditSession} className="p-1.5 hover:bg-zinc-700 text-zinc-400 rounded-lg"><X size={13} /></button>
                                    </>
                                ) : (
                                    <>
                                        <button onClick={() => onStartEditSession(session.id, session.name)} className="p-1.5 hover:bg-zinc-700 text-zinc-500 hover:text-white rounded-lg" title="Rename"><Pencil size={12} /></button>
                                        <button onClick={() => onDeleteSession(session.id)} className="p-1.5 hover:bg-red-500/15 text-zinc-500 hover:text-red-400 rounded-lg" title="Delete"><Trash2 size={12} /></button>
                                    </>
                                )}
                            </div>
                        </div>

                        {expandedSessionSubjects[session.id] && (
                            <div className="border-t border-zinc-800 bg-black/20 px-3 pb-3 pt-2 space-y-1.5">
                                {session.subjects.map(subj => (
                                    <div key={subj.id} className="bg-zinc-900 rounded-xl p-2.5 border border-zinc-800">
                                        {editingSubjectId === subj.id ? (
                                            <div className="space-y-2">
                                                <input autoFocus value={editedSubject.name}
                                                    onChange={e => onEditedSubjectChange(prev => ({ ...prev, name: e.target.value }))}
                                                    className="w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded-lg text-sm focus:outline-none focus:border-blue-500"
                                                    onKeyDown={e => { if (e.key === 'Enter') onSaveSubjectEdit(session.id, subj.id); }} />
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs text-zinc-500 w-10 shrink-0">Icon</span>
                                                    <div className="flex gap-1 flex-wrap">{SUBJECT_ICONS.map(ic => (
                                                        <button key={ic} onClick={() => onEditedSubjectChange(prev => ({ ...prev, icon: ic }))}
                                                            className={`p-1 rounded text-sm ${editedSubject.icon === ic ? 'bg-blue-500/20 ring-1 ring-blue-500' : 'hover:bg-zinc-700'}`}>{ic}</button>
                                                    ))}</div>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs text-zinc-500 w-10 shrink-0">Color</span>
                                                    <div className="flex gap-1.5">{SUBJECT_COLORS.map(col => (
                                                        <button key={col.id} onClick={() => onEditedSubjectChange(prev => ({ ...prev, color: col.id }))}
                                                            className={`w-5 h-5 rounded-full ${col.cls} ${editedSubject.color === col.id ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950' : ''}`} />
                                                    ))}</div>
                                                </div>
                                                <div className="flex gap-2 pt-0.5">
                                                    <button onClick={() => onSaveSubjectEdit(session.id, subj.id)}
                                                        className="flex-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-all">
                                                        <Save size={12} /> Save
                                                    </button>
                                                    <button onClick={onCancelEditSubject}
                                                        className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs flex items-center gap-1 transition-all">
                                                        <X size={12} /> Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex items-center justify-between">
                                                <div className="flex items-center gap-2">
                                                    <span>{subj.icon}</span>
                                                    <span className="text-sm font-medium">{subj.name}</span>
                                                    <span className={`w-2 h-2 rounded-full ${SUBJECT_COLORS.find(c => c.id === subj.color)?.cls || 'bg-blue-500'}`} />
                                                </div>
                                                <div className="flex items-center gap-0.5">
                                                    <button onClick={() => onStartEditSubject(subj)} className="p-1.5 hover:bg-zinc-700 text-zinc-500 hover:text-white rounded-lg transition-all"><Pencil size={12} /></button>
                                                    <button onClick={() => onDeleteSubject(session.id, subj.id)} className="p-1.5 hover:bg-red-500/15 text-zinc-500 hover:text-red-400 rounded-lg transition-all"><Trash2 size={12} /></button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ))}

                                {addingSubjectToSession === session.id ? (
                                    <div className="bg-zinc-800/50 rounded-xl p-3 space-y-2 border border-zinc-700/40">
                                        <input autoFocus value={newSubject.name}
                                            onChange={e => onNewSubjectChange(prev => ({ ...prev, name: e.target.value }))}
                                            placeholder="Subject name…"
                                            className="w-full px-3 py-1.5 bg-zinc-900 border border-zinc-700 rounded-lg text-sm focus:outline-none focus:border-blue-500"
                                            onKeyDown={e => { if (e.key === 'Enter') onAddSubject(session.id); }} />
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs text-zinc-500 w-10 shrink-0">Icon</span>
                                            <div className="flex gap-1 flex-wrap">{SUBJECT_ICONS.map(ic => (
                                                <button key={ic} onClick={() => onNewSubjectChange(prev => ({ ...prev, icon: ic }))}
                                                    className={`p-1 rounded text-sm ${newSubject.icon === ic ? 'bg-blue-500/20 ring-1 ring-blue-500' : 'hover:bg-zinc-700'}`}>{ic}</button>
                                            ))}</div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs text-zinc-500 w-10 shrink-0">Color</span>
                                            <div className="flex gap-1.5">{SUBJECT_COLORS.map(col => (
                                                <button key={col.id} onClick={() => onNewSubjectChange(prev => ({ ...prev, color: col.id }))}
                                                    className={`w-5 h-5 rounded-full ${col.cls} ${newSubject.color === col.id ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950' : ''}`} />
                                            ))}</div>
                                        </div>
                                        <div className="flex gap-2">
                                            <button onClick={() => onAddSubject(session.id)}
                                                className="flex-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-sm font-semibold transition-all">Add Subject</button>
                                            <button onClick={() => { onSetAddingSubject(null); onNewSubjectChange({ name:'', icon:'📚', color:'blue' }); }}
                                                className="px-3 py-1.5 bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg text-sm transition-all">Cancel</button>
                                        </div>
                                    </div>
                                ) : (
                                    <button onClick={() => onSetAddingSubject(session.id)}
                                        className="w-full py-1.5 text-xs text-zinc-600 hover:text-blue-400 hover:bg-zinc-800 rounded-lg flex items-center justify-center gap-1 transition-all">
                                        <Plus size={11} /> Add Subject
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                ))}
            </div>

            <div className="p-4 border-t border-zinc-800 shrink-0">
                <p className="text-xs text-zinc-500 mb-2 font-semibold">New Session</p>
                <div className="flex gap-2">
                    <input value={newItemName} onChange={e => onNewItemNameChange(e.target.value)}
                        placeholder="e.g. Class 12 / Semester 2…"
                        className="flex-1 px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-xl text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-blue-500"
                        onKeyDown={e => { if (e.key === 'Enter') onAddSession(); }} />
                    <button onClick={onAddSession}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold text-sm transition-all">
                        <Plus size={15} />
                    </button>
                </div>
            </div>
        </div>
    </div>
);

// ─── Chapter Row ───────────────────────────────────────────────────────────────
const ChapterRow = ({ chapter, subjectId, accentColor, onUpdateMetrics, onDelete, onEdit, onUpdateSubtopics }) => {
    const { showAlert } = useDialog();
    const [expanded, setExpanded] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editedName, setEditedName] = useState(chapter.name);
    const [newSubTopicName, setNewSubTopicName] = useState('');

    const hasSubtopics = chapter.subTopics && chapter.subTopics.length > 0;
    const status    = typeof chapter.status === 'string' ? chapter.status : 'untouched';
    const urgency   = typeof chapter.revisitUrgency === 'number' ? chapter.revisitUrgency : 1;
    const confidence = typeof chapter.confidence === 'number' ? chapter.confidence : 1;
    const revisions = typeof chapter.revisions === 'number' ? chapter.revisions : 0;

    const handleSaveEdit = () => {
        if (editedName.trim()) { onEdit(subjectId, chapter.id, editedName.trim()); setIsEditing(false); }
    };
    const handleAddSubTopic = () => {
        if (!newSubTopicName.trim()) return;
        onUpdateSubtopics(subjectId, chapter.id, [...(chapter.subTopics||[]), {
            id: 'sub-'+Date.now(), name: newSubTopicName.trim(),
            status: 'untouched', revisitUrgency: 1, confidence: 1,
        }]);
        setNewSubTopicName('');
    };
    const updateSubTopic = (subId, updates) =>
        onUpdateSubtopics(subjectId, chapter.id, (chapter.subTopics||[]).map(st => st.id===subId ? {...st,...updates} : st));
    const deleteSubTopic = (subId) =>
        onUpdateSubtopics(subjectId, chapter.id, (chapter.subTopics||[]).filter(st => st.id!==subId));

    const handleMetricClick = (e, isChapterLevel, item, metricKey) => {
        e.stopPropagation();
        if (isChapterLevel && hasSubtopics) {
            showAlert('Auto-derived', 'This is calculated from sub-topics. Edit individual sub-topics instead.', { variant: 'info' });
            return;
        }
        const itemStatus = typeof item.status === 'string' ? item.status : 'untouched';
        if (itemStatus === 'untouched') {
            showAlert('Not yet', 'Set this to In-Progress or Done first, then you can rate Confidence and Urgency.', { variant: 'info' });
            return;
        }
        const newVal = ((item[metricKey]||1) % 10) + 1;
        if (isChapterLevel) onUpdateMetrics(subjectId, chapter.id, { [metricKey]: newVal });
        else updateSubTopic(item.id, { [metricKey]: newVal });
    };

    return (
        <div className="border-b border-zinc-800/30 last:border-0">
            {/* Chapter list row — name + status only */}
            <div className="px-5 py-2.5 flex items-center gap-2.5 group cursor-pointer hover:bg-white/[0.025] transition-colors"
                onClick={() => !isEditing && setExpanded(e => !e)}>

                <span className="text-zinc-700 group-hover:text-zinc-500 transition-colors shrink-0">
                    {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>

                {/* Name */}
                <div className="flex-1 min-w-0" onClick={e => isEditing && e.stopPropagation()}>
                    {isEditing ? (
                        <input autoFocus value={editedName}
                            onChange={e => setEditedName(e.target.value)}
                            className="w-full px-2 py-1 bg-zinc-900 border border-zinc-700 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
                            onKeyDown={e => { if (e.key === 'Enter') handleSaveEdit(); if (e.key === 'Escape') { setEditedName(chapter.name); setIsEditing(false); } }}
                        />
                    ) : (
                        <span className={`text-sm ${status === 'done' ? 'text-zinc-600 line-through' : 'text-zinc-200'}`}>
                            {chapter.name}
                        </span>
                    )}
                </div>

                {/* Right: status badge + edit/delete on hover */}
                <div className="flex items-center gap-2 shrink-0" onClick={e => e.stopPropagation()}>
                    {isEditing ? (
                        <>
                            <button onClick={handleSaveEdit} className="p-1.5 hover:bg-emerald-500/15 text-emerald-400 rounded-lg"><Save size={13} /></button>
                            <button onClick={() => { setEditedName(chapter.name); setIsEditing(false); }} className="p-1.5 hover:bg-zinc-700 text-zinc-400 rounded-lg"><X size={13} /></button>
                        </>
                    ) : (
                        <>
                            <StatusBadge status={status} disabled={hasSubtopics}
                                onChange={ns => onUpdateMetrics(subjectId, chapter.id, { status: ns })} />
                            {/* Edit/delete hidden until hover */}
                            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button onClick={() => { setIsEditing(true); setExpanded(true); }}
                                    className="p-1.5 hover:bg-zinc-700 text-zinc-600 hover:text-white rounded-lg transition-all" title="Rename"><Pencil size={11} /></button>
                                <button onClick={() => onDelete(subjectId, chapter.id)}
                                    className="p-1.5 hover:bg-red-500/15 text-zinc-600 hover:text-red-400 rounded-lg transition-all" title="Delete"><Trash2 size={11} /></button>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Expanded: metrics + sub-topics */}
            {expanded && !isEditing && (
                <div className="mx-4 mb-3 rounded-xl bg-black/30 border border-zinc-800/50 overflow-hidden">
                    {/* Metrics bar */}
                    <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-800/40 flex-wrap">
                        <MetricPill value={confidence} metricKey="confidence"
                            onClick={e => handleMetricClick(e, true, chapter, 'confidence')} disabled={hasSubtopics} />
                        <MetricPill value={urgency} metricKey="revisitUrgency"
                            onClick={e => handleMetricClick(e, true, chapter, 'revisitUrgency')} disabled={hasSubtopics} />
                        <div className="ml-auto flex items-center gap-2">
                            {/* Revision counter */}
                            <button onClick={e => { e.stopPropagation(); onUpdateMetrics(subjectId, chapter.id, { revisions: revisions+1 }); }}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-700/50 bg-zinc-900/60 hover:bg-zinc-800 text-zinc-400 hover:text-white text-xs font-mono transition-all"
                                title="Tap to log a revision">
                                <RotateCcw size={11} /> {revisions} {revisions===1 ? 'revision' : 'revisions'}
                            </button>
                        </div>
                    </div>

                    {/* Sub-topics */}
                    <div className="px-4 py-3 space-y-2">
                        <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-600">Sub-topics</span>
                            {hasSubtopics && (
                                <span className="text-[10px] text-zinc-600">
                                    {chapter.subTopics.filter(st => st.status==='done').length}/{chapter.subTopics.length} done
                                </span>
                            )}
                        </div>

                        {!hasSubtopics && (
                            <p className="text-xs text-zinc-700 italic py-0.5">
                                No sub-topics — add some below, or use the metrics above for the whole chapter.
                            </p>
                        )}

                        {(chapter.subTopics||[]).map(st => (
                            <div key={st.id}
                                className="flex items-center gap-2.5 p-2 bg-zinc-900/70 border border-zinc-800/50 rounded-xl group/st hover:border-zinc-700/50 transition-colors">
                                <StatusBadge status={st.status} onChange={ns => updateSubTopic(st.id, { status: ns })} />
                                <span className={`text-xs flex-1 font-medium ${(typeof st.status==='string'?st.status:'untouched')==='done' ? 'text-zinc-600 line-through' : 'text-zinc-300'}`}>
                                    {st.name}
                                </span>
                                <div className="flex items-center gap-1.5 opacity-0 group-hover/st:opacity-100 transition-opacity">
                                    <MetricPill value={st.confidence||1} metricKey="confidence"
                                        onClick={e => handleMetricClick(e, false, st, 'confidence')} />
                                    <MetricPill value={st.revisitUrgency||1} metricKey="revisitUrgency"
                                        onClick={e => handleMetricClick(e, false, st, 'revisitUrgency')} />
                                    <button onClick={() => deleteSubTopic(st.id)}
                                        className="p-1 hover:text-red-400 text-zinc-600 rounded-lg transition-colors ml-1"><Trash2 size={11} /></button>
                                </div>
                            </div>
                        ))}

                        <div className="flex gap-2 pt-1">
                            <input value={newSubTopicName} onChange={e => setNewSubTopicName(e.target.value)}
                                placeholder="Add a sub-topic or concept…"
                                className="flex-1 px-3 py-1.5 bg-zinc-900 border border-zinc-800 rounded-xl text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors"
                                onKeyDown={e => { if (e.key === 'Enter') handleAddSubTopic(); }}
                            />
                            <button onClick={handleAddSubTopic}
                                className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white border border-zinc-700/50 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all">
                                <Plus size={12} /> Add
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Syllabus;
