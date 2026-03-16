import { useMemo, useRef, useEffect } from 'react';
import { CheckCircle2, Circle, Plus, Clock } from 'lucide-react';

const HOURS = Array.from({ length: 16 }, (_, i) => i + 6); // 6 AM to 9 PM

const DayView = ({ date, tasks, onTaskClick, onCompleteTask, onAddTask, subjects }) => {
    const nowRef = useRef(null);

    // Auto-scroll to now indicator
    useEffect(() => {
        setTimeout(() => {
            nowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 300);
    }, [date]);

    const scheduled = useMemo(() => {
        return tasks.filter(t => t.scheduledTime?.start && t.status !== 'completed');
    }, [tasks]);

    const unscheduled = useMemo(() => {
        return tasks.filter(t => !t.scheduledTime?.start && t.status !== 'completed');
    }, [tasks]);

    const now = new Date();
    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();
    const isToday = date.toDateString() === now.toDateString();

    const getTypeEmoji = (type) => {
        const types = { study: '📖', practice: '✍️', revision: '🔄', test: '📝', assignment: '📋', other: '📌' };
        return types[type] || '📌';
    };

    const getPriorityDot = (priority) => {
        switch (priority) {
            case 'high': return 'bg-red-500';
            case 'medium': return 'bg-amber-500';
            case 'low': return 'bg-blue-500';
            default: return 'bg-zinc-600';
        }
    };

    const getTaskAtHour = (hour) => {
        return scheduled.filter(t => {
            const time = t.scheduledTime.start;
            const [h] = time.split(':').map(Number);
            return h === hour;
        });
    };

    return (
        <div className="h-full overflow-auto">
            <div className="max-w-4xl mx-auto p-5">
                {/* Unscheduled Tasks */}
                {unscheduled.length > 0 && (
                    <div className="mb-5 pb-5 border-b border-zinc-800/40">
                        <div className="flex items-center gap-2 mb-3 text-zinc-500">
                            <Clock size={14} />
                            <span className="text-xs font-semibold uppercase tracking-wider">Unscheduled</span>
                            <span className="text-[10px] px-1.5 py-0.5 bg-zinc-800/80 rounded-full">{unscheduled.length}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            {unscheduled.map(task => (
                                <div
                                    key={task.id}
                                    onClick={() => onTaskClick(task)}
                                    className="group flex items-center gap-3 px-3 py-2.5 bg-zinc-900/50 rounded-xl border border-zinc-800/30 hover:border-zinc-700/60 hover:bg-zinc-800/50 cursor-pointer transition-all"
                                >
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onCompleteTask(task.id);
                                        }}
                                        className="text-zinc-600 hover:text-green-500 transition-colors"
                                    >
                                        <Circle size={16} />
                                    </button>
                                    <span className="text-sm text-zinc-300 truncate flex-1">{getTypeEmoji(task.type)} {task.title}</span>
                                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${getPriorityDot(task.priority)}`} />
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Time Grid */}
                <div className="relative">
                    {HOURS.map(hour => {
                        const hourTasks = getTaskAtHour(hour);
                        const isCurrentHour = isToday && currentHour === hour;

                        return (
                            <div key={hour} className="flex group min-h-[64px] border-b border-zinc-800/20">
                                {/* Time label */}
                                <div className="w-20 flex-shrink-0 text-right pr-4 pt-1.5">
                                    <span className={`text-xs font-medium ${isCurrentHour ? 'text-blue-400' : 'text-zinc-600'}`}>
                                        {hour === 0 ? '12 AM' : hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`}
                                    </span>
                                </div>

                                {/* Content area */}
                                <div className="flex-1 relative border-l border-zinc-800/30 pl-4 py-1">
                                    {/* Now indicator */}
                                    {isCurrentHour && (
                                        <div
                                            ref={nowRef}
                                            className="absolute left-0 right-0 flex items-center z-10"
                                            style={{ top: `${(currentMinute / 60) * 100}%` }}
                                        >
                                            <div className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-lg shadow-blue-500/50 -ml-[5px]" />
                                            <div className="flex-1 h-px bg-blue-500/50" />
                                        </div>
                                    )}

                                    {/* Tasks at this hour */}
                                    {hourTasks.length > 0 ? (
                                        <div className="space-y-1.5">
                                            {hourTasks.map(task => (
                                                <div
                                                    key={task.id}
                                                    onClick={() => onTaskClick(task)}
                                                    className="flex items-center gap-3 px-3 py-2.5 bg-blue-500/5 border border-blue-500/15 rounded-xl hover:bg-blue-500/10 cursor-pointer transition-all"
                                                >
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onCompleteTask(task.id);
                                                        }}
                                                        className="text-zinc-600 hover:text-green-500 transition-colors"
                                                    >
                                                        <Circle size={16} />
                                                    </button>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm text-zinc-200 font-medium truncate">
                                                            {getTypeEmoji(task.type)} {task.title}
                                                        </p>
                                                        <p className="text-[11px] text-zinc-500 mt-0.5">
                                                            {task.scheduledTime.start}
                                                            {task.scheduledTime.end ? ` – ${task.scheduledTime.end}` : ''}
                                                        </p>
                                                    </div>
                                                    <span className={`w-2 h-2 rounded-full ${getPriorityDot(task.priority)}`} />
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="opacity-0 group-hover:opacity-100 transition-opacity">
                                            <button
                                                onClick={onAddTask}
                                                className="flex items-center gap-1.5 px-2 py-1 text-zinc-700 hover:text-zinc-500 text-xs transition-colors"
                                            >
                                                <Plus size={12} />
                                                <span>Add task</span>
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

export default DayView;
