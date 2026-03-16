import { useState, useRef, useEffect } from 'react';
import { X, Calendar, Clock, Flag, BookOpen, ListTodo, ChevronDown, Bell, Plus, Repeat } from 'lucide-react';

const TASK_TYPES = [
    { id: 'study', label: 'Study', emoji: '📖' },
    { id: 'practice', label: 'Practice', emoji: '✍️' },
    { id: 'revision', label: 'Revision', emoji: '🔄' },
    { id: 'test', label: 'Test/Exam', emoji: '📝' },
    { id: 'assignment', label: 'Assignment', emoji: '📋' },
    { id: 'other', label: 'Other', emoji: '📌' }
];

const PRIORITY_OPTIONS = [
    { id: 'high', label: 'High', color: 'text-red-400', activeBg: 'bg-red-500/15 border-red-500/40 text-red-400', dot: 'bg-red-500' },
    { id: 'medium', label: 'Medium', color: 'text-amber-400', activeBg: 'bg-amber-500/15 border-amber-500/40 text-amber-400', dot: 'bg-amber-500' },
    { id: 'low', label: 'Low', color: 'text-blue-400', activeBg: 'bg-blue-500/15 border-blue-500/40 text-blue-400', dot: 'bg-blue-500' }
];

const DURATION_PRESETS = [15, 30, 45, 60, 90, 120];

const QuickAddModal = ({ onClose, onAdd, subjects, defaultDate }) => {
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [type, setType] = useState('study');
    const [priority, setPriority] = useState('medium');
    const [subject, setSubject] = useState('');
    const [dueDate, setDueDate] = useState(
        defaultDate ? defaultDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0]
    );
    const [scheduledDate, setScheduledDate] = useState('');
    const [scheduledTimeStart, setScheduledTimeStart] = useState('');
    const [scheduledTimeEnd, setScheduledTimeEnd] = useState('');
    const [estimatedMinutes, setEstimatedMinutes] = useState(60);
    const [subtasks, setSubtasks] = useState([]);
    const [newSubtask, setNewSubtask] = useState('');
    const [recurring, setRecurring] = useState(false);
    const [showMore, setShowMore] = useState(false);

    const titleRef = useRef(null);
    const modalRef = useRef(null);

    useEffect(() => {
        // Focus title on mount
        setTimeout(() => titleRef.current?.focus(), 100);

        // Animate in
        requestAnimationFrame(() => {
            if (modalRef.current) modalRef.current.classList.add('opacity-100', 'scale-100');
        });
    }, []);

    const handleSubmit = (e) => {
        if (e) e.preventDefault();
        if (!title.trim()) return;

        const taskData = {
            title: title.trim(),
            description: description.trim(),
            type,
            priority,
            subject: subject || null,
            dueDate: dueDate ? new Date(dueDate).toISOString() : null,
            scheduledDate: scheduledDate ? new Date(scheduledDate).toISOString() : null,
            scheduledTime: scheduledTimeStart ? {
                start: scheduledTimeStart,
                end: scheduledTimeEnd || null
            } : null,
            estimatedMinutes,
            recurring: recurring ? { frequency: 'daily' } : null,
            subtasks: subtasks.map((st, idx) => ({
                id: `sub-${Date.now()}-${idx}`,
                title: st,
                completed: false
            }))
        };

        onAdd(taskData);
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey && e.target === titleRef.current) {
            e.preventDefault();
            handleSubmit();
        }
    };

    const addSubtask = () => {
        if (newSubtask.trim()) {
            setSubtasks([...subtasks, newSubtask.trim()]);
            setNewSubtask('');
        }
    };

    const removeSubtask = (index) => {
        setSubtasks(subtasks.filter((_, i) => i !== index));
    };

    const activePriority = PRIORITY_OPTIONS.find(p => p.id === priority);

    return (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <div
                ref={modalRef}
                className="bg-zinc-950 border border-zinc-800/80 rounded-2xl w-full max-w-lg max-h-[85vh] overflow-hidden flex flex-col shadow-2xl shadow-black/50 opacity-0 scale-95 transition-all duration-200 ease-out"
            >
                {/* Header — minimal */}
                <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800/60">
                    <h2 className="text-base font-semibold text-zinc-200 flex items-center gap-2">
                        <Plus className="text-blue-500" size={18} />
                        New Task
                    </h2>
                    <button
                        onClick={onClose}
                        className="p-1.5 hover:bg-zinc-800 rounded-lg transition-colors text-zinc-500 hover:text-zinc-300"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-auto">
                    {/* === PRIMARY FIELDS (always visible) === */}
                    <div className="px-5 pt-5 pb-4 space-y-4">
                        {/* Title — large, prominent */}
                        <input
                            ref={titleRef}
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder="What do you need to do?"
                            className="w-full px-0 py-1 bg-transparent border-none focus:outline-none text-lg font-medium text-white placeholder-zinc-600"
                        />

                        {/* Due Date + Priority — compact row */}
                        <div className="flex items-center gap-3">
                            {/* Due Date chip */}
                            <label className="flex items-center gap-2 px-3 py-2 bg-zinc-900/80 border border-zinc-800/60 rounded-xl cursor-pointer hover:border-zinc-700 transition-colors flex-1">
                                <Calendar size={15} className="text-zinc-500 flex-shrink-0" />
                                <input
                                    type="date"
                                    value={dueDate}
                                    onChange={(e) => setDueDate(e.target.value)}
                                    className="bg-transparent text-sm text-zinc-300 focus:outline-none w-full cursor-pointer"
                                />
                            </label>

                            {/* Priority pills */}
                            <div className="flex gap-1 flex-shrink-0">
                                {PRIORITY_OPTIONS.map(p => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => setPriority(p.id)}
                                        className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all border ${priority === p.id
                                                ? p.activeBg
                                                : 'bg-zinc-900/60 text-zinc-500 border-zinc-800/40 hover:border-zinc-700 hover:text-zinc-400'
                                            }`}
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* === MORE OPTIONS toggle === */}
                    <div className="px-5">
                        <button
                            type="button"
                            onClick={() => setShowMore(!showMore)}
                            className="w-full py-2.5 text-xs font-medium text-zinc-500 hover:text-zinc-300 flex items-center justify-center gap-1.5 transition-colors border-t border-zinc-800/40"
                        >
                            <ChevronDown size={14} className={`transition-transform duration-200 ${showMore ? 'rotate-180' : ''}`} />
                            {showMore ? 'Less options' : 'More options'}
                        </button>
                    </div>

                    {/* === EXPANDED OPTIONS === */}
                    {showMore && (
                        <div className="px-5 pb-4 space-y-4 animate-in fade-in slide-in-from-top-2 duration-200">
                            {/* Type Selection */}
                            <div>
                                <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">Type</label>
                                <div className="flex flex-wrap gap-1.5">
                                    {TASK_TYPES.map(t => (
                                        <button
                                            key={t.id}
                                            type="button"
                                            onClick={() => setType(t.id)}
                                            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${type === t.id
                                                    ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                                                    : 'bg-zinc-900/60 text-zinc-500 border border-transparent hover:bg-zinc-800 hover:text-zinc-400'
                                                }`}
                                        >
                                            {t.emoji} {t.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Subject + Duration row */}
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">
                                        <BookOpen size={11} className="inline mr-1" />
                                        Subject
                                    </label>
                                    <select
                                        value={subject}
                                        onChange={(e) => setSubject(e.target.value)}
                                        className="w-full px-3 py-2 bg-zinc-900/80 border border-zinc-800/60 rounded-xl focus:outline-none focus:border-blue-500/50 text-sm text-zinc-300"
                                    >
                                        <option value="">None</option>
                                        {subjects.map(s => (
                                            <option key={s.id} value={s.id}>
                                                {s.icon} {s.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">
                                        <Clock size={11} className="inline mr-1" />
                                        Duration
                                    </label>
                                    <div className="flex gap-1">
                                        {DURATION_PRESETS.map(d => (
                                            <button
                                                key={d}
                                                type="button"
                                                onClick={() => setEstimatedMinutes(d)}
                                                className={`flex-1 px-1 py-2 rounded-lg text-[11px] font-medium transition-all ${estimatedMinutes === d
                                                        ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                                                        : 'bg-zinc-900/60 text-zinc-500 border border-transparent hover:bg-zinc-800'
                                                    }`}
                                            >
                                                {d >= 60 ? `${d / 60}h` : `${d}m`}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {/* Description */}
                            <div>
                                <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">Description</label>
                                <textarea
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Add details…"
                                    rows={2}
                                    className="w-full px-3 py-2.5 bg-zinc-900/80 border border-zinc-800/60 rounded-xl focus:outline-none focus:border-blue-500/50 text-sm text-zinc-300 placeholder-zinc-600 resize-none"
                                />
                            </div>

                            {/* Scheduled Date & Time */}
                            <div className="grid grid-cols-3 gap-2">
                                <div>
                                    <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">Schedule</label>
                                    <input
                                        type="date"
                                        value={scheduledDate}
                                        onChange={(e) => setScheduledDate(e.target.value)}
                                        className="w-full px-3 py-2 bg-zinc-900/80 border border-zinc-800/60 rounded-xl focus:outline-none focus:border-blue-500/50 text-sm text-zinc-300"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">Start</label>
                                    <input
                                        type="time"
                                        value={scheduledTimeStart}
                                        onChange={(e) => setScheduledTimeStart(e.target.value)}
                                        className="w-full px-3 py-2 bg-zinc-900/80 border border-zinc-800/60 rounded-xl focus:outline-none focus:border-blue-500/50 text-sm text-zinc-300"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">End</label>
                                    <input
                                        type="time"
                                        value={scheduledTimeEnd}
                                        onChange={(e) => setScheduledTimeEnd(e.target.value)}
                                        className="w-full px-3 py-2 bg-zinc-900/80 border border-zinc-800/60 rounded-xl focus:outline-none focus:border-blue-500/50 text-sm text-zinc-300"
                                    />
                                </div>
                            </div>

                            {/* Repeat + Subtasks */}
                            <div className="flex items-center gap-3 text-sm">
                                <label className="flex items-center gap-2 px-3 py-2 bg-zinc-900/80 border border-zinc-800/60 rounded-xl cursor-pointer hover:border-zinc-700 transition-colors">
                                    <input
                                        type="checkbox"
                                        checked={recurring}
                                        onChange={(e) => setRecurring(e.target.checked)}
                                        className="w-3.5 h-3.5 rounded border-zinc-600 bg-zinc-800 text-blue-500 focus:ring-blue-500/30"
                                    />
                                    <Repeat size={13} className="text-zinc-500" />
                                    <span className="text-zinc-400 text-xs">Daily</span>
                                </label>
                            </div>

                            {/* Subtasks */}
                            {subtasks.length > 0 && (
                                <div className="space-y-1.5">
                                    {subtasks.map((st, idx) => (
                                        <div key={idx} className="flex items-center gap-2 px-3 py-2 bg-zinc-900/60 rounded-lg">
                                            <span className="text-sm text-zinc-400 flex-1">{st}</span>
                                            <button
                                                type="button"
                                                onClick={() => removeSubtask(idx)}
                                                className="text-zinc-600 hover:text-red-400 transition-colors"
                                            >
                                                <X size={13} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    value={newSubtask}
                                    onChange={(e) => setNewSubtask(e.target.value)}
                                    placeholder="Add a subtask…"
                                    className="flex-1 px-3 py-2 bg-zinc-900/80 border border-zinc-800/60 rounded-xl focus:outline-none focus:border-blue-500/50 text-sm text-zinc-300 placeholder-zinc-600"
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            addSubtask();
                                        }
                                    }}
                                />
                                <button
                                    type="button"
                                    onClick={addSubtask}
                                    disabled={!newSubtask.trim()}
                                    className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 rounded-xl text-sm text-zinc-400 transition-colors"
                                >
                                    Add
                                </button>
                            </div>
                        </div>
                    )}
                </form>

                {/* Footer */}
                <div className="flex items-center justify-between px-5 py-4 border-t border-zinc-800/60">
                    <div className="flex items-center gap-2 text-xs text-zinc-600">
                        <span className={`w-2 h-2 rounded-full ${activePriority?.dot}`} />
                        <span>{activePriority?.label} priority</span>
                        {dueDate && (
                            <>
                                <span>·</span>
                                <span>Due {new Date(dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                            </>
                        )}
                    </div>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-sm font-medium text-zinc-500 hover:text-zinc-300 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleSubmit}
                            disabled={!title.trim()}
                            className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl text-sm font-semibold text-white transition-all shadow-lg shadow-blue-900/25 hover:shadow-blue-900/40 active:scale-[0.97]"
                        >
                            Add Task
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default QuickAddModal;
