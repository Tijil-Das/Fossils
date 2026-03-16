import { useState, useEffect, useRef } from 'react';
import {
    X, CheckCircle2, Trash2, Calendar, Clock, BookOpen,
    ListTodo, Plus, AlertTriangle, Flag, Repeat, Edit3
} from 'lucide-react';
import { addSubtask, toggleSubtask, deleteSubtask } from '../../utils/store';

const TaskPanel = ({ task, onClose, onUpdate, onDelete, onComplete, subjects }) => {
    const [editedTask, setEditedTask] = useState({ ...task });
    const [localSubtasks, setLocalSubtasks] = useState(task.subtasks || []);
    const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const panelRef = useRef(null);
    const subtaskInputRef = useRef(null);

    useEffect(() => {
        setEditedTask({ ...task });
        setLocalSubtasks(task.subtasks || []);
    }, [task]);

    // Animate in
    useEffect(() => {
        requestAnimationFrame(() => {
            if (panelRef.current) panelRef.current.classList.add('translate-x-0', 'opacity-100');
        });
    }, []);

    // Auto-save on change (debounced)
    const saveTimeout = useRef(null);
    const handleFieldChange = (field, value) => {
        const updated = { ...editedTask, [field]: value };
        setEditedTask(updated);

        clearTimeout(saveTimeout.current);
        saveTimeout.current = setTimeout(() => {
            onUpdate(task.id, { [field]: value });
        }, 600);
    };

    const handleAddSubtask = () => {
        if (!newSubtaskTitle.trim()) return;
        const newSub = addSubtask(task.id, newSubtaskTitle.trim());
        if (newSub) {
            setLocalSubtasks([...localSubtasks, newSub]);
        }
        setNewSubtaskTitle('');
    };

    const handleToggleSubtask = (subtaskId) => {
        toggleSubtask(task.id, subtaskId);
        setLocalSubtasks(localSubtasks.map(st =>
            st.id === subtaskId ? { ...st, completed: !st.completed } : st
        ));
    };

    const handleDeleteSubtask = (subtaskId) => {
        deleteSubtask(task.id, subtaskId);
        setLocalSubtasks(localSubtasks.filter(st => st.id !== subtaskId));
    };

    const completedSubtasks = localSubtasks.filter(s => s.completed).length;
    const totalSubtasks = localSubtasks.length;
    const subtaskProgress = totalSubtasks > 0 ? Math.round((completedSubtasks / totalSubtasks) * 100) : 0;

    const isCompleted = task.status === 'completed';

    const priorityConfig = {
        high: { label: 'High', color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/30', dot: 'bg-red-500' },
        medium: { label: 'Medium', color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/30', dot: 'bg-amber-500' },
        low: { label: 'Low', color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/30', dot: 'bg-blue-500' }
    };

    const getTypeEmoji = (type) => {
        const types = { study: '📖', practice: '✍️', revision: '🔄', test: '📝', assignment: '📋', other: '📌' };
        return types[type] || '📌';
    };

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex justify-end" onClick={onClose}>
            <div
                ref={panelRef}
                className="w-full max-w-md bg-zinc-950 border-l border-zinc-800/60 flex flex-col h-full translate-x-8 opacity-0 transition-all duration-200 ease-out shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/60">
                    <div className="flex items-center gap-2">
                        <span className="text-lg">{getTypeEmoji(task.type)}</span>
                        <span className="text-xs text-zinc-500 font-medium uppercase">Task Details</span>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1.5 hover:bg-zinc-800 rounded-lg transition-colors text-zinc-500 hover:text-zinc-300"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Body — scrollable */}
                <div className="flex-1 overflow-auto px-6 py-5 space-y-6">
                    {/* Title — inline editable */}
                    <div>
                        <input
                            type="text"
                            value={editedTask.title || ''}
                            onChange={(e) => handleFieldChange('title', e.target.value)}
                            className={`w-full text-lg font-semibold bg-transparent border-none focus:outline-none focus:bg-zinc-900/50 rounded-lg px-0 py-1 ${isCompleted ? 'line-through text-zinc-500' : 'text-white'}`}
                        />
                    </div>

                    {/* Status + Priority row */}
                    <div className="flex items-center gap-2 flex-wrap">
                        {isCompleted && (
                            <span className="px-2.5 py-1 bg-green-500/10 text-green-400 rounded-lg text-xs font-medium flex items-center gap-1">
                                <CheckCircle2 size={13} /> Done
                            </span>
                        )}
                        {Object.entries(priorityConfig).map(([key, config]) => (
                            <button
                                key={key}
                                onClick={() => handleFieldChange('priority', key)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${editedTask.priority === key
                                        ? config.bg + ' ' + config.color
                                        : 'border-transparent text-zinc-600 hover:text-zinc-400 hover:bg-zinc-900'
                                    }`}
                            >
                                {config.label}
                            </button>
                        ))}
                    </div>

                    {/* Description */}
                    <div>
                        <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">Description</label>
                        <textarea
                            value={editedTask.description || ''}
                            onChange={(e) => handleFieldChange('description', e.target.value)}
                            placeholder="Add notes or details…"
                            rows={3}
                            className="w-full px-3 py-2.5 bg-zinc-900/60 border border-zinc-800/50 rounded-xl focus:outline-none focus:border-blue-500/40 text-sm text-zinc-300 placeholder-zinc-600 resize-none"
                        />
                    </div>

                    {/* Due Date + Subject row */}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">
                                <Calendar size={11} /> Due Date
                            </label>
                            <input
                                type="date"
                                value={editedTask.dueDate ? new Date(editedTask.dueDate).toISOString().split('T')[0] : ''}
                                onChange={(e) => handleFieldChange('dueDate', e.target.value ? new Date(e.target.value).toISOString() : null)}
                                className="w-full px-3 py-2 bg-zinc-900/60 border border-zinc-800/50 rounded-xl focus:outline-none focus:border-blue-500/40 text-sm text-zinc-300"
                            />
                        </div>
                        <div>
                            <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">
                                <BookOpen size={11} /> Subject
                            </label>
                            <select
                                value={editedTask.subject || ''}
                                onChange={(e) => handleFieldChange('subject', e.target.value || null)}
                                className="w-full px-3 py-2 bg-zinc-900/60 border border-zinc-800/50 rounded-xl focus:outline-none focus:border-blue-500/40 text-sm text-zinc-300"
                            >
                                <option value="">None</option>
                                {subjects.map(s => (
                                    <option key={s.id} value={s.id}>{s.icon} {s.name}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* Recurring indicator */}
                    {task.recurring && (
                        <div className="flex items-center gap-2 text-xs text-zinc-500 px-3 py-2 bg-zinc-900/40 rounded-xl">
                            <Repeat size={13} />
                            <span>Repeats {task.recurring.frequency || 'daily'}</span>
                        </div>
                    )}

                    {/* Subtasks */}
                    <div>
                        <div className="flex items-center justify-between mb-3">
                            <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                                <ListTodo size={11} /> Subtasks
                            </label>
                            {totalSubtasks > 0 && (
                                <span className="text-[11px] text-zinc-500">{subtaskProgress}%</span>
                            )}
                        </div>

                        {totalSubtasks > 0 && (
                            <div className="h-1 bg-zinc-800 rounded-full mb-3 overflow-hidden">
                                <div
                                    className="h-full bg-blue-500 rounded-full transition-all duration-500 ease-out"
                                    style={{ width: `${subtaskProgress}%` }}
                                />
                            </div>
                        )}

                        <div className="space-y-1.5 mb-3">
                            {localSubtasks.map(st => (
                                <div key={st.id} className="group flex items-center gap-2.5 px-3 py-2 bg-zinc-900/40 rounded-lg hover:bg-zinc-800/60 transition-colors">
                                    <button
                                        onClick={() => handleToggleSubtask(st.id)}
                                        className={`flex-shrink-0 transition-all ${st.completed ? 'text-green-500' : 'text-zinc-600 hover:text-green-500'}`}
                                    >
                                        {st.completed ? <CheckCircle2 size={16} /> : <div className="w-4 h-4 rounded-full border-2 border-current" />}
                                    </button>
                                    <span className={`flex-1 text-sm ${st.completed ? 'line-through text-zinc-600' : 'text-zinc-300'}`}>
                                        {st.title}
                                    </span>
                                    <button
                                        onClick={() => handleDeleteSubtask(st.id)}
                                        className="opacity-0 group-hover:opacity-100 text-zinc-600 hover:text-red-400 transition-all"
                                    >
                                        <X size={13} />
                                    </button>
                                </div>
                            ))}
                        </div>

                        <div className="flex gap-2">
                            <input
                                ref={subtaskInputRef}
                                type="text"
                                value={newSubtaskTitle}
                                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                                placeholder="Add subtask…"
                                className="flex-1 px-3 py-2 bg-zinc-900/60 border border-zinc-800/50 rounded-xl focus:outline-none focus:border-blue-500/40 text-sm text-zinc-300 placeholder-zinc-600"
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleAddSubtask();
                                    }
                                }}
                            />
                            <button
                                onClick={handleAddSubtask}
                                disabled={!newSubtaskTitle.trim()}
                                className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 rounded-xl transition-colors"
                            >
                                <Plus size={16} className="text-zinc-400" />
                            </button>
                        </div>
                    </div>

                    {/* Timestamps */}
                    <div className="border-t border-zinc-800/40 pt-4 text-[11px] text-zinc-600 space-y-1">
                        {task.createdAt && (
                            <p>Created {new Date(task.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</p>
                        )}
                        {task.completedAt && (
                            <p>Completed {new Date(task.completedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</p>
                        )}
                    </div>
                </div>

                {/* Footer — actions */}
                <div className="flex items-center justify-between px-6 py-4 border-t border-zinc-800/60">
                    {/* Delete */}
                    <div className="relative">
                        {showDeleteConfirm ? (
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-red-400">Delete this task?</span>
                                <button
                                    onClick={() => onDelete(task.id)}
                                    className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white text-xs font-medium rounded-lg transition-colors"
                                >
                                    Yes
                                </button>
                                <button
                                    onClick={() => setShowDeleteConfirm(false)}
                                    className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 text-xs font-medium rounded-lg transition-colors"
                                >
                                    No
                                </button>
                            </div>
                        ) : (
                            <button
                                onClick={() => setShowDeleteConfirm(true)}
                                className="p-2 text-zinc-600 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-all"
                                title="Delete task"
                            >
                                <Trash2 size={18} />
                            </button>
                        )}
                    </div>

                    {/* Complete */}
                    {!isCompleted && (
                        <button
                            onClick={() => onComplete(task.id)}
                            className="px-5 py-2.5 bg-green-600 hover:bg-green-500 text-white rounded-xl text-sm font-semibold transition-all flex items-center gap-2 shadow-lg shadow-green-900/20 active:scale-[0.97]"
                        >
                            <CheckCircle2 size={16} />
                            Mark Complete
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default TaskPanel;
