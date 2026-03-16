import { useState, useEffect, useMemo } from 'react';
import {
    Calendar, CalendarDays, ListTodo, Plus, ChevronLeft, ChevronRight,
    Clock, Target, CheckCircle2, Circle, AlertTriangle, Filter
} from 'lucide-react';
import {
    getPlannerTasks, addPlannerTask, updatePlannerTask, deletePlannerTask,
    completePlannerTask, getTasksForDate, getPlannerStats, getSyllabusConfig
} from '../../utils/store';
import WeekView from './WeekView';
import DayView from './DayView';
import AgendaView from './AgendaView';
import QuickAddModal from './QuickAddModal';
import TaskPanel from './TaskPanel';
import GoalTracker from './GoalTracker';

const VIEW_WEEK = 'week';
const VIEW_DAY = 'day';
const VIEW_AGENDA = 'agenda';

const Planner = () => {
    const [currentView, setCurrentView] = useState(VIEW_AGENDA);
    const [selectedDate, setSelectedDate] = useState(new Date());
    const [tasks, setTasks] = useState([]);
    const [showQuickAdd, setShowQuickAdd] = useState(false);
    const [selectedTask, setSelectedTask] = useState(null);
    const [showTaskPanel, setShowTaskPanel] = useState(false);
    const [stats, setStats] = useState({});
    const [showGoals, setShowGoals] = useState(false);

    const syllabusConfig = getSyllabusConfig();
    const subjects = useMemo(() => {
        const allSubjects = [];
        syllabusConfig.classes?.forEach(cls => {
            cls.subjects?.forEach(sub => {
                if (!allSubjects.find(s => s.id === sub.id)) {
                    allSubjects.push({ ...sub, className: cls.name });
                }
            });
        });
        return allSubjects;
    }, [syllabusConfig]);

    const refreshTasks = () => {
        setTasks(getPlannerTasks());
        setStats(getPlannerStats());
    };

    useEffect(() => {
        refreshTasks();
    }, []);

    // Week navigation
    const getWeekStart = (date) => {
        const d = new Date(date);
        const day = d.getDay();
        const diff = d.getDate() - day;
        return new Date(d.setDate(diff));
    };

    const weekStart = getWeekStart(selectedDate);

    const navigateWeek = (direction) => {
        const newDate = new Date(selectedDate);
        newDate.setDate(newDate.getDate() + (direction * 7));
        setSelectedDate(newDate);
    };

    const navigateDay = (direction) => {
        const newDate = new Date(selectedDate);
        newDate.setDate(newDate.getDate() + direction);
        setSelectedDate(newDate);
    };

    const goToToday = () => {
        setSelectedDate(new Date());
    };

    const formatDateRange = () => {
        const end = new Date(weekStart);
        end.setDate(end.getDate() + 6);
        const startMonth = weekStart.toLocaleDateString('en-US', { month: 'short' });
        const endMonth = end.toLocaleDateString('en-US', { month: 'short' });
        const year = weekStart.getFullYear();
        if (startMonth === endMonth) {
            return `${startMonth} ${weekStart.getDate()} – ${end.getDate()}, ${year}`;
        }
        return `${startMonth} ${weekStart.getDate()} – ${endMonth} ${end.getDate()}, ${year}`;
    };

    const formatSingleDate = () => {
        return selectedDate.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric'
        });
    };

    // Task handlers
    const handleAddTask = (taskData) => {
        addPlannerTask(taskData);
        refreshTasks();
        setShowQuickAdd(false);
    };

    const handleUpdateTask = (taskId, updates) => {
        updatePlannerTask(taskId, updates);
        refreshTasks();
        if (selectedTask?.id === taskId) {
            setSelectedTask({ ...selectedTask, ...updates });
        }
    };

    const handleDeleteTask = (taskId) => {
        deletePlannerTask(taskId);
        refreshTasks();
        setShowTaskPanel(false);
        setSelectedTask(null);
    };

    const handleCompleteTask = (taskId) => {
        completePlannerTask(taskId);
        refreshTasks();
    };

    const handleTaskClick = (task) => {
        setSelectedTask(task);
        setShowTaskPanel(true);
    };

    const isToday = (date) => {
        const today = new Date();
        return date.toDateString() === today.toDateString();
    };

    // Stats summary for header
    const pendingCount = stats.pendingTasks || 0;
    const overdueCount = stats.overdueTasks || 0;

    return (
        <div className="h-full flex flex-col overflow-hidden bg-zinc-950">
            {/* Header */}
            <div className="flex-shrink-0 px-8 py-4 border-b border-zinc-800/60 bg-zinc-950/80 backdrop-blur-md sticky top-0 z-10">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-6">
                        <div>
                            <h1 className="text-xl font-bold flex items-center gap-2.5 text-white tracking-tight">
                                <Calendar className="text-blue-500" size={22} />
                                Planner
                                {pendingCount > 0 && (
                                    <span className="text-xs font-medium px-2 py-0.5 bg-zinc-800/80 text-zinc-400 rounded-full ml-1">
                                        {pendingCount} pending
                                    </span>
                                )}
                                {overdueCount > 0 && (
                                    <span className="text-xs font-medium px-2 py-0.5 bg-red-500/10 text-red-400 rounded-full">
                                        {overdueCount} overdue
                                    </span>
                                )}
                            </h1>
                            <p className="text-zinc-500 text-xs mt-0.5 ml-[30px]">
                                {currentView === VIEW_DAY ? formatSingleDate() : currentView === VIEW_WEEK ? formatDateRange() : 'Your Schedule'}
                            </p>
                        </div>

                        {/* Navigation — calendar views only */}
                        {currentView !== VIEW_AGENDA && (
                            <div className="flex items-center gap-1.5 ml-4">
                                <button
                                    onClick={() => currentView === VIEW_DAY ? navigateDay(-1) : navigateWeek(-1)}
                                    className="p-1.5 text-zinc-500 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors"
                                >
                                    <ChevronLeft size={18} />
                                </button>
                                <button
                                    onClick={goToToday}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${isToday(selectedDate)
                                            ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                                            : 'bg-zinc-800/80 text-zinc-500 hover:text-white hover:bg-zinc-700'
                                        }`}
                                >
                                    Today
                                </button>
                                <button
                                    onClick={() => currentView === VIEW_DAY ? navigateDay(1) : navigateWeek(1)}
                                    className="p-1.5 text-zinc-500 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors"
                                >
                                    <ChevronRight size={18} />
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        {/* View Switcher */}
                        <div className="flex bg-zinc-900/60 p-0.5 rounded-xl border border-zinc-800/40">
                            {[
                                { id: VIEW_AGENDA, icon: ListTodo, label: 'Agenda' },
                                { id: VIEW_WEEK, icon: CalendarDays, label: 'Week' },
                                { id: VIEW_DAY, icon: Calendar, label: 'Day' }
                            ].map(view => (
                                <button
                                    key={view.id}
                                    onClick={() => setCurrentView(view.id)}
                                    className={`px-3 py-1.5 rounded-[10px] text-xs font-medium transition-all flex items-center gap-1.5 ${currentView === view.id
                                            ? 'bg-zinc-800 text-white shadow-sm'
                                            : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/40'
                                        }`}
                                >
                                    <view.icon size={14} />
                                    {view.label}
                                </button>
                            ))}
                        </div>

                        {/* Goal Tracker Toggle */}
                        <button
                            onClick={() => setShowGoals(!showGoals)}
                            className={`p-2 rounded-xl transition-all relative ${showGoals
                                ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                                : 'text-zinc-600 hover:text-white hover:bg-zinc-800 border border-transparent'}`}
                            title="Toggle Goals"
                        >
                            <Target size={18} />
                            {!showGoals && (stats.goalsCompleted > 0) && (
                                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-500" />
                            )}
                        </button>

                        <div className="w-px h-5 bg-zinc-800/60 mx-0.5" />

                        {/* Add Task Button */}
                        <button
                            onClick={() => setShowQuickAdd(true)}
                            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold shadow-lg shadow-blue-900/20 transition-all flex items-center gap-1.5 hover:scale-[1.02] active:scale-[0.98]"
                        >
                            <Plus size={16} strokeWidth={2.5} />
                            Add Task
                        </button>
                    </div>
                </div>
            </div>

            {/* Main Content */}
            <div className="flex-1 flex overflow-hidden">
                <div className="flex-1 overflow-auto">
                    {currentView === VIEW_WEEK && (
                        <WeekView
                            weekStart={weekStart}
                            tasks={tasks}
                            onTaskClick={handleTaskClick}
                            onCompleteTask={handleCompleteTask}
                            onDateClick={(date) => {
                                setSelectedDate(date);
                                setCurrentView(VIEW_DAY);
                            }}
                            subjects={subjects}
                        />
                    )}

                    {currentView === VIEW_DAY && (
                        <DayView
                            date={selectedDate}
                            tasks={getTasksForDate(selectedDate.toISOString().split('T')[0])}
                            onTaskClick={handleTaskClick}
                            onCompleteTask={handleCompleteTask}
                            onAddTask={() => setShowQuickAdd(true)}
                            subjects={subjects}
                        />
                    )}

                    {currentView === VIEW_AGENDA && (
                        <AgendaView
                            tasks={tasks}
                            onTaskClick={handleTaskClick}
                            onCompleteTask={handleCompleteTask}
                            subjects={subjects}
                            onAddTask={(quickTaskData) => {
                                if (quickTaskData) {
                                    handleAddTask(quickTaskData);
                                } else {
                                    setShowQuickAdd(true);
                                }
                            }}
                        />
                    )}
                </div>

                {/* Sidebar — Goal Tracker */}
                {showGoals && (
                    <div className="w-80 border-l border-zinc-800/60 overflow-auto flex-shrink-0 bg-zinc-950 animate-in slide-in-from-right-5 duration-200">
                        <GoalTracker stats={stats} />
                    </div>
                )}
            </div>

            {/* Quick Add Modal */}
            {showQuickAdd && (
                <QuickAddModal
                    onClose={() => setShowQuickAdd(false)}
                    onAdd={handleAddTask}
                    subjects={subjects}
                    defaultDate={selectedDate}
                />
            )}

            {/* Task Detail Panel */}
            {showTaskPanel && selectedTask && (
                <TaskPanel
                    task={selectedTask}
                    onClose={() => {
                        setShowTaskPanel(false);
                        setSelectedTask(null);
                    }}
                    onUpdate={handleUpdateTask}
                    onDelete={handleDeleteTask}
                    onComplete={handleCompleteTask}
                    subjects={subjects}
                />
            )}
        </div>
    );
};

export default Planner;
