import { useState } from 'react';
import { Target, Plus, X, CheckCircle2, TrendingUp, Award } from 'lucide-react';
import {
    getActiveGoals, addPlannerGoal, updateGoalProgress, deletePlannerGoal,
    getPlannerStats
} from '../../utils/store';

const GOAL_PRESETS = [
    { title: 'Study 10 hours', target: { type: 'hours', value: 10 } },
    { title: 'Study 15 hours', target: { type: 'hours', value: 15 } },
    { title: 'Study 20 hours', target: { type: 'hours', value: 20 } },
    { title: 'Complete 10 tasks', target: { type: 'tasks', value: 10 } },
    { title: 'Complete 15 tasks', target: { type: 'tasks', value: 15 } },
    { title: 'Complete 20 tasks', target: { type: 'tasks', value: 20 } }
];

const GoalTracker = ({ stats: propStats }) => {
    // Initialize goals from store immediately
    const [goals, setGoals] = useState(() => getActiveGoals());
    const [showAddGoal, setShowAddGoal] = useState(false);
    const [customGoal, setCustomGoal] = useState({ title: '', type: 'tasks', value: 10 });

    // Use propStats directly, fall back to getPlannerStats
    const stats = propStats || getPlannerStats();

    const refreshGoals = () => {
        setGoals(getActiveGoals());
    };

    const handleAddPresetGoal = (preset) => {
        const weekEnd = new Date();
        weekEnd.setDate(weekEnd.getDate() + (7 - weekEnd.getDay()));

        addPlannerGoal({
            title: preset.title,
            type: 'weekly',
            target: preset.target,
            endDate: weekEnd.toISOString()
        });
        refreshGoals();
        setShowAddGoal(false);
    };

    const handleAddCustomGoal = () => {
        if (!customGoal.title.trim() || customGoal.value <= 0) return;

        const weekEnd = new Date();
        weekEnd.setDate(weekEnd.getDate() + (7 - weekEnd.getDay()));

        addPlannerGoal({
            title: customGoal.title,
            type: 'weekly',
            target: { type: customGoal.type, value: customGoal.value },
            endDate: weekEnd.toISOString()
        });

        setCustomGoal({ title: '', type: 'tasks', value: 10 });
        refreshGoals();
        setShowAddGoal(false);
    };

    const handleDeleteGoal = (goalId) => {
        deletePlannerGoal(goalId);
        refreshGoals();
    };

    const handleUpdateProgress = (goalId, newProgress) => {
        updateGoalProgress(goalId, newProgress);
        refreshGoals();
    };

    const getProgressPercentage = (goal) => {
        return Math.min(100, Math.round((goal.progress / goal.target.value) * 100));
    };

    const getProgressColor = (percentage) => {
        if (percentage >= 100) return 'bg-green-500';
        if (percentage >= 70) return 'bg-blue-500';
        if (percentage >= 40) return 'bg-amber-500';
        return 'bg-zinc-600';
    };

    return (
        <div className="h-full flex flex-col">
            {/* Header */}
            <div className="p-4 border-b border-zinc-800">
                <h3 className="font-semibold flex items-center gap-2">
                    <Target className="text-primary" size={18} />
                    Goals & Stats
                </h3>
            </div>

            <div className="flex-1 overflow-auto p-4 space-y-6">
                {/* Quick Stats */}
                <div className="grid grid-cols-2 gap-3">
                    <div className="bg-zinc-900 rounded-xl p-3 text-center">
                        <div className="text-2xl font-bold text-primary">{stats.completedTasks || 0}</div>
                        <div className="text-xs text-secondary">Completed</div>
                    </div>
                    <div className="bg-zinc-900 rounded-xl p-3 text-center">
                        <div className="text-2xl font-bold text-amber-400">{stats.pendingTasks || 0}</div>
                        <div className="text-xs text-secondary">Pending</div>
                    </div>
                    <div className="bg-zinc-900 rounded-xl p-3 text-center">
                        <div className="text-2xl font-bold text-green-400">{stats.todayCompleted || 0}</div>
                        <div className="text-xs text-secondary">Today Done</div>
                    </div>
                    <div className="bg-zinc-900 rounded-xl p-3 text-center">
                        <div className={`text-2xl font-bold ${stats.overdueTasks > 0 ? 'text-red-400' : 'text-zinc-500'}`}>
                            {stats.overdueTasks || 0}
                        </div>
                        <div className="text-xs text-secondary">Overdue</div>
                    </div>
                </div>

                {/* Completion Rate */}
                <div className="bg-zinc-900 rounded-xl p-4">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-sm text-secondary">Overall Progress</span>
                        <span className="text-sm font-medium">{stats.completionRate || 0}%</span>
                    </div>
                    <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                        <div
                            className={`h-full transition-all duration-500 ${getProgressColor(stats.completionRate || 0)}`}
                            style={{ width: `${stats.completionRate || 0}%` }}
                        />
                    </div>
                </div>

                {/* Active Goals */}
                <div>
                    <div className="flex items-center justify-between mb-3">
                        <h4 className="text-sm font-medium flex items-center gap-2">
                            <Award size={14} className="text-amber-400" />
                            Weekly Goals
                        </h4>
                        <button
                            onClick={() => setShowAddGoal(!showAddGoal)}
                            className="p-1 hover:bg-zinc-800 rounded transition-colors"
                        >
                            {showAddGoal ? <X size={16} /> : <Plus size={16} />}
                        </button>
                    </div>

                    {/* Add Goal Form */}
                    {showAddGoal && (
                        <div className="mb-4 p-3 bg-zinc-900 rounded-xl space-y-3">
                            <p className="text-xs text-secondary">Quick Add:</p>
                            <div className="flex flex-wrap gap-2">
                                {GOAL_PRESETS.slice(0, 4).map((preset, idx) => (
                                    <button
                                        key={idx}
                                        onClick={() => handleAddPresetGoal(preset)}
                                        className="px-2 py-1 bg-zinc-800 hover:bg-zinc-700 rounded text-xs transition-colors"
                                    >
                                        {preset.title}
                                    </button>
                                ))}
                            </div>

                            <div className="border-t border-zinc-800 pt-3">
                                <p className="text-xs text-secondary mb-2">Custom Goal:</p>
                                <input
                                    type="text"
                                    value={customGoal.title}
                                    onChange={(e) => setCustomGoal({ ...customGoal, title: e.target.value })}
                                    placeholder="Goal title..."
                                    className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-sm focus:outline-none focus:border-primary mb-2"
                                />
                                <div className="flex gap-2">
                                    <select
                                        value={customGoal.type}
                                        onChange={(e) => setCustomGoal({ ...customGoal, type: e.target.value })}
                                        className="flex-1 px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs focus:outline-none"
                                    >
                                        <option value="tasks">Tasks</option>
                                        <option value="hours">Hours</option>
                                    </select>
                                    <input
                                        type="number"
                                        value={customGoal.value}
                                        onChange={(e) => setCustomGoal({ ...customGoal, value: parseInt(e.target.value) || 0 })}
                                        className="w-16 px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs focus:outline-none"
                                        min={1}
                                    />
                                    <button
                                        onClick={handleAddCustomGoal}
                                        disabled={!customGoal.title.trim()}
                                        className="px-3 py-1.5 bg-primary hover:bg-blue-600 disabled:opacity-50 rounded text-xs text-white transition-colors"
                                    >
                                        Add
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Goals List */}
                    <div className="space-y-3">
                        {goals.length === 0 ? (
                            <div className="text-center py-6 text-secondary text-sm">
                                <Target size={24} className="mx-auto mb-2 opacity-50" />
                                <p>No active goals</p>
                                <p className="text-xs mt-1">Set a goal to track your progress</p>
                            </div>
                        ) : (
                            goals.map(goal => {
                                const percentage = getProgressPercentage(goal);

                                return (
                                    <div key={goal.id} className="bg-zinc-900 rounded-xl p-3 group">
                                        <div className="flex items-start justify-between mb-2">
                                            <div className="flex-1">
                                                <div className="font-medium text-sm flex items-center gap-2">
                                                    {percentage >= 100 && (
                                                        <CheckCircle2 size={14} className="text-green-500" />
                                                    )}
                                                    {goal.title}
                                                </div>
                                                <div className="text-xs text-secondary mt-0.5">
                                                    {goal.progress} / {goal.target.value} {goal.target.type}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className={`text-sm font-bold ${percentage >= 100 ? 'text-green-400' : 'text-primary'}`}>
                                                    {percentage}%
                                                </span>
                                                <button
                                                    onClick={() => handleDeleteGoal(goal.id)}
                                                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-500/10 text-red-400 rounded transition-all"
                                                >
                                                    <X size={14} />
                                                </button>
                                            </div>
                                        </div>

                                        <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                                            <div
                                                className={`h-full transition-all duration-500 ${getProgressColor(percentage)}`}
                                                style={{ width: `${percentage}%` }}
                                            />
                                        </div>

                                        {/* Quick update buttons */}
                                        {goal.target.type === 'tasks' && percentage < 100 && (
                                            <div className="flex gap-1 mt-2">
                                                {[1, 2, 5].map(n => (
                                                    <button
                                                        key={n}
                                                        onClick={() => handleUpdateProgress(goal.id, goal.progress + n)}
                                                        className="px-2 py-0.5 bg-zinc-800 hover:bg-zinc-700 rounded text-[10px] transition-colors"
                                                    >
                                                        +{n}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Motivational Message */}
                {stats.completionRate >= 70 && (
                    <div className="bg-gradient-to-r from-green-500/10 to-blue-500/10 border border-green-500/20 rounded-xl p-4 text-center">
                        <TrendingUp className="mx-auto mb-2 text-green-400" size={24} />
                        <p className="text-sm font-medium text-green-400">Great Progress!</p>
                        <p className="text-xs text-secondary mt-1">Keep up the momentum 🚀</p>
                    </div>
                )}
            </div>
        </div>
    );
};

export default GoalTracker;
