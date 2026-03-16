import { useMemo, useState, useRef } from 'react';
import { CheckCircle2, Circle, Clock, AlertTriangle, Calendar, Plus } from 'lucide-react';

const Section = ({ title, tasks, icon: Icon, color, showOverdueWarning = false, onTaskClick, onCompleteTask, getSubjectColor, subjects, getTypeEmoji, formatDate, formatTime, getPriorityClass }) => {
    if (tasks.length === 0) return null;

    const TaskItem = ({ task }) => (
        <div
            onClick={() => onTaskClick(task)}
            className={`group flex items-start gap-3 p-4 rounded-xl border-l-2 cursor-pointer transition-all duration-150 ${task.status === 'completed'
                ? 'bg-zinc-900/30 border-l-green-500/50 opacity-50'
                : `bg-zinc-900/60 hover:bg-zinc-800/60 hover:translate-x-0.5 hover:shadow-lg hover:shadow-black/20 ${getPriorityClass(task.priority)}`
                }`}
        >
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onCompleteTask(task.id);
                }}
                className={`flex-shrink-0 mt-0.5 transition-all duration-200 ${task.status === 'completed'
                    ? 'text-green-500 scale-110'
                    : 'text-zinc-600 hover:text-green-500 hover:scale-110'
                    }`}
            >
                {task.status === 'completed' ? (
                    <CheckCircle2 size={20} />
                ) : (
                    <Circle size={20} />
                )}
            </button>

            <div className="flex-1 min-w-0">
                <div className={`font-medium ${task.status === 'completed' ? 'line-through text-zinc-500' : 'text-zinc-200'}`}>
                    {getTypeEmoji(task.type)} {task.title}
                </div>

                {task.description && (
                    <p className="text-sm text-zinc-500 mt-1 line-clamp-1">{task.description}</p>
                )}

                <div className="flex flex-wrap items-center gap-3 mt-2">
                    {task.subject && (
                        <span className="flex items-center gap-1.5 text-xs">
                            <div className={`w-2 h-2 rounded-full ${getSubjectColor(task.subject)}`} />
                            <span className="text-zinc-500">
                                {subjects.find(s => s.id === task.subject)?.name}
                            </span>
                        </span>
                    )}

                    {(task.dueDate || task.scheduledDate) && (
                        <span className={`flex items-center gap-1 text-xs ${showOverdueWarning ? 'text-red-400' : 'text-zinc-500'}`}>
                            <Calendar size={11} />
                            {formatDate(task.dueDate || task.scheduledDate)}
                        </span>
                    )}

                    {task.scheduledTime && (
                        <span className="flex items-center gap-1 text-xs text-zinc-500">
                            <Clock size={11} />
                            {formatTime(task.scheduledTime)}
                        </span>
                    )}

                    {task.estimatedMinutes && (
                        <span className="text-xs text-zinc-600">
                            ⏱️ {task.estimatedMinutes}min
                        </span>
                    )}

                    {task.subtasks?.length > 0 && (
                        <span className="text-xs text-zinc-600">
                            {task.subtasks.filter(s => s.completed).length}/{task.subtasks.length} subtasks
                        </span>
                    )}
                </div>
            </div>

            <div className="flex-shrink-0 text-xs text-zinc-500 text-right">
                {task.priority === 'high' && (
                    <span className="px-2 py-0.5 bg-red-500/10 text-red-400 rounded-md text-[11px] font-medium">Urgent</span>
                )}
            </div>
        </div>
    );

    return (
        <div className="mb-6">
            <div className={`flex items-center gap-2 mb-3 ${color}`}>
                <Icon size={16} />
                <h3 className="font-semibold text-sm">{title}</h3>
                <span className="text-[11px] px-1.5 py-0.5 bg-zinc-800/80 rounded-full text-zinc-400 font-medium">{tasks.length}</span>
            </div>
            <div className="space-y-2">
                {tasks.map(task => (
                    <TaskItem key={task.id} task={task} />
                ))}
            </div>
        </div>
    );
};

const AgendaView = ({ tasks, onTaskClick, onCompleteTask, subjects, onAddTask }) => {
    const [inlineTitle, setInlineTitle] = useState('');
    const inlineRef = useRef(null);

    // Group tasks by status and date
    const { overdue, today, thisWeek, later, completed } = useMemo(() => {
        const now = new Date();
        now.setHours(0, 0, 0, 0);

        const todayEnd = new Date(now);
        todayEnd.setHours(23, 59, 59, 999);

        const weekEnd = new Date(now);
        weekEnd.setDate(weekEnd.getDate() + 7);

        const groups = {
            overdue: [],
            today: [],
            thisWeek: [],
            later: [],
            completed: []
        };

        tasks.forEach(task => {
            if (task.status === 'completed') {
                groups.completed.push(task);
                return;
            }

            const dueDate = task.dueDate ? new Date(task.dueDate) : null;
            const scheduledDate = task.scheduledDate ? new Date(task.scheduledDate) : null;
            const relevantDate = dueDate || scheduledDate;

            if (!relevantDate) {
                groups.later.push(task);
            } else if (relevantDate < now) {
                groups.overdue.push(task);
            } else if (relevantDate <= todayEnd) {
                groups.today.push(task);
            } else if (relevantDate <= weekEnd) {
                groups.thisWeek.push(task);
            } else {
                groups.later.push(task);
            }
        });

        const sortByDate = (a, b) => {
            const dateA = new Date(a.dueDate || a.scheduledDate || 0);
            const dateB = new Date(b.dueDate || b.scheduledDate || 0);
            return dateA - dateB;
        };

        Object.keys(groups).forEach(key => {
            groups[key].sort(sortByDate);
        });

        return groups;
    }, [tasks]);

    const getSubjectColor = (subjectId) => {
        const subject = subjects.find(s => s.id === subjectId);
        if (!subject) return 'bg-zinc-600';
        const colorMap = {
            blue: 'bg-blue-500', green: 'bg-green-500', purple: 'bg-purple-500',
            red: 'bg-red-500', orange: 'bg-orange-500', amber: 'bg-amber-500',
            pink: 'bg-pink-500', teal: 'bg-teal-500'
        };
        return colorMap[subject.color] || 'bg-zinc-600';
    };

    const getPriorityClass = (priority) => {
        switch (priority) {
            case 'high': return 'border-l-red-500 bg-red-500/[0.03]';
            case 'medium': return 'border-l-amber-500 bg-amber-500/[0.03]';
            case 'low': return 'border-l-blue-500 bg-blue-500/[0.03]';
            default: return 'border-l-zinc-700';
        }
    };

    const getTypeEmoji = (type) => {
        const types = {
            study: '📖', practice: '✍️', revision: '🔄',
            test: '📝', assignment: '📋', other: '📌'
        };
        return types[type] || '📌';
    };

    const formatDate = (dateStr) => {
        if (!dateStr) return 'No date';
        const date = new Date(dateStr);
        const now = new Date();
        const diff = Math.ceil((date - now) / (1000 * 60 * 60 * 24));

        if (diff === 0) return 'Today';
        if (diff === 1) return 'Tomorrow';
        if (diff === -1) return 'Yesterday';
        if (diff < -1) return `${Math.abs(diff)} days ago`;
        if (diff <= 7) return `${diff} days`;

        return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    };

    const formatTime = (time) => {
        if (!time?.start) return null;
        return time.start;
    };

    const handleInlineAdd = () => {
        if (!inlineTitle.trim()) return;
        onAddTask({
            title: inlineTitle.trim(),
            type: 'study',
            priority: 'medium',
            dueDate: new Date().toISOString(),
            estimatedMinutes: 60,
            subtasks: []
        });
        setInlineTitle('');
    };

    const isEmpty = overdue.length === 0 && today.length === 0 && thisWeek.length === 0 && later.length === 0;
    const hasCompleted = completed.length > 0;

    const sectionProps = {
        onTaskClick, onCompleteTask, getSubjectColor, subjects,
        getTypeEmoji, formatDate, formatTime, getPriorityClass
    };

    return (
        <div className="h-full overflow-auto p-6">
            <div className="max-w-3xl mx-auto">
                {/* Inline Quick Add — always visible at top */}
                <div className="mb-6">
                    <div
                        className="flex items-center gap-3 px-4 py-3 bg-zinc-900/40 border border-zinc-800/50 rounded-xl hover:border-zinc-700/60 transition-all focus-within:border-blue-500/40 focus-within:bg-zinc-900/60"
                    >
                        <Plus size={18} className="text-zinc-600 flex-shrink-0" />
                        <input
                            ref={inlineRef}
                            type="text"
                            value={inlineTitle}
                            onChange={(e) => setInlineTitle(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleInlineAdd();
                                }
                            }}
                            placeholder="Quick add a task…"
                            className="flex-1 bg-transparent text-sm text-zinc-300 placeholder-zinc-600 focus:outline-none"
                        />
                        {inlineTitle.trim() && (
                            <button
                                onClick={handleInlineAdd}
                                className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold transition-all"
                            >
                                Add
                            </button>
                        )}
                    </div>
                </div>

                {isEmpty ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center animate-in fade-in duration-500">
                        {hasCompleted ? (
                            <>
                                <div className="w-16 h-16 bg-green-500/10 rounded-2xl flex items-center justify-center mb-5 text-green-500">
                                    <CheckCircle2 size={32} />
                                </div>
                                <h3 className="text-xl font-bold mb-2 text-white">All caught up!</h3>
                                <p className="text-zinc-500 text-sm max-w-sm mx-auto">
                                    You've completed all your tasks. Enjoy your free time or plan ahead.
                                </p>
                            </>
                        ) : (
                            <>
                                <div className="w-16 h-16 bg-blue-500/10 rounded-2xl flex items-center justify-center mb-5 text-blue-500 ring-1 ring-blue-500/20 shadow-[0_0_30px_-10px_rgba(59,130,246,0.3)]">
                                    <Calendar size={32} />
                                </div>
                                <h3 className="text-xl font-bold mb-2 text-white">Welcome to Planner</h3>
                                <p className="text-zinc-500 text-sm max-w-sm mx-auto mb-6">
                                    Track assignments, schedule study sessions, and manage your time effectively.
                                </p>
                                <button
                                    onClick={() => onAddTask()}
                                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold shadow-lg shadow-blue-900/20 transition-all flex items-center gap-2 hover:scale-105 active:scale-95"
                                >
                                    <Plus size={18} />
                                    Get Started
                                </button>
                            </>
                        )}
                    </div>
                ) : (
                    <>
                        <Section
                            title="Overdue"
                            tasks={overdue}
                            icon={AlertTriangle}
                            color="text-red-400"
                            showOverdueWarning
                            {...sectionProps}
                        />

                        <Section
                            title="Today"
                            tasks={today}
                            icon={Calendar}
                            color="text-blue-400"
                            {...sectionProps}
                        />

                        <Section
                            title="This Week"
                            tasks={thisWeek}
                            icon={Calendar}
                            color="text-amber-400"
                            {...sectionProps}
                        />

                        <Section
                            title="Later"
                            tasks={later}
                            icon={Calendar}
                            color="text-green-400"
                            {...sectionProps}
                        />
                    </>
                )}

                {completed.length > 0 && (
                    <div className="mt-8 pt-6 border-t border-zinc-800/40">
                        <Section
                            title="Completed"
                            tasks={completed.slice(0, 10)}
                            icon={CheckCircle2}
                            color="text-zinc-600"
                            {...sectionProps}
                        />
                        {completed.length > 10 && (
                            <p className="text-center text-xs text-zinc-600">
                                +{completed.length - 10} more completed tasks
                            </p>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default AgendaView;
