import { useMemo } from 'react';
import { CheckCircle2, Circle, Plus } from 'lucide-react';

const WeekView = ({ weekStart, tasks, onTaskClick, onCompleteTask, onDateClick, subjects }) => {
    const days = useMemo(() => {
        const result = [];
        for (let i = 0; i < 7; i++) {
            const date = new Date(weekStart);
            date.setDate(date.getDate() + i);
            result.push(date);
        }
        return result;
    }, [weekStart]);

    const getTasksForDay = (date) => {
        const dateStr = date.toISOString().split('T')[0];
        return tasks.filter(t => {
            if (t.status === 'completed') return false;
            const dueDate = t.dueDate ? new Date(t.dueDate).toISOString().split('T')[0] : null;
            const scheduledDate = t.scheduledDate ? new Date(t.scheduledDate).toISOString().split('T')[0] : null;
            return dueDate === dateStr || scheduledDate === dateStr;
        });
    };

    const isToday = (date) => date.toDateString() === new Date().toDateString();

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

    return (
        <div className="h-full overflow-auto p-5">
            <div className="grid grid-cols-7 gap-3 min-h-[calc(100vh-200px)]">
                {days.map((day, idx) => {
                    const dayTasks = getTasksForDay(day);
                    const today = isToday(day);

                    return (
                        <div key={idx} className={`flex flex-col rounded-xl border overflow-hidden transition-all ${today
                                ? 'border-blue-500/30 bg-blue-500/[0.03]'
                                : 'border-zinc-800/40 bg-zinc-900/20 hover:border-zinc-700/60'
                            }`}>
                            {/* Day Header */}
                            <button
                                onClick={() => onDateClick(day)}
                                className="flex items-center justify-between px-3 py-2.5 border-b border-zinc-800/30 hover:bg-zinc-800/30 transition-colors"
                            >
                                <span className="text-[11px] font-semibold text-zinc-500 uppercase">
                                    {day.toLocaleDateString('en-US', { weekday: 'short' })}
                                </span>
                                <span className={`w-7 h-7 flex items-center justify-center rounded-full text-sm font-bold ${today
                                        ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/30'
                                        : 'text-zinc-400'
                                    }`}>
                                    {day.getDate()}
                                </span>
                            </button>

                            {/* Tasks */}
                            <div className="flex-1 p-2 space-y-1.5 overflow-auto">
                                {dayTasks.length === 0 && (
                                    <button
                                        onClick={() => onDateClick(day)}
                                        className="w-full py-4 flex items-center justify-center text-zinc-700 hover:text-zinc-500 transition-colors"
                                    >
                                        <Plus size={14} />
                                    </button>
                                )}
                                {dayTasks.map(task => (
                                    <div
                                        key={task.id}
                                        onClick={() => onTaskClick(task)}
                                        className="group flex items-start gap-2 px-2.5 py-2 rounded-lg bg-zinc-900/60 hover:bg-zinc-800/80 cursor-pointer transition-all hover:translate-y-[-1px] hover:shadow-md hover:shadow-black/20"
                                    >
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onCompleteTask(task.id);
                                            }}
                                            className="flex-shrink-0 mt-0.5 text-zinc-600 hover:text-green-500 transition-colors"
                                        >
                                            <Circle size={14} />
                                        </button>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs text-zinc-300 font-medium truncate leading-tight">
                                                {getTypeEmoji(task.type)} {task.title}
                                            </p>
                                            {task.scheduledTime?.start && (
                                                <p className="text-[10px] text-zinc-600 mt-0.5">{task.scheduledTime.start}</p>
                                            )}
                                        </div>
                                        <span className={`w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0 ${getPriorityDot(task.priority)}`} />
                                    </div>
                                ))}
                            </div>

                            {/* Task count */}
                            {dayTasks.length > 0 && (
                                <div className="px-3 py-1.5 border-t border-zinc-800/20 text-center">
                                    <span className="text-[10px] text-zinc-600">{dayTasks.length} task{dayTasks.length !== 1 ? 's' : ''}</span>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default WeekView;
