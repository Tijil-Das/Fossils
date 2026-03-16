import { useState, useEffect, memo, useCallback } from 'react';
import {
    Plus, Folder, FileText, ChevronRight, Edit3, Trash2, X, Check,
    BookOpen, ArrowLeft, MoreVertical, Pin, Palette, PinOff
} from 'lucide-react';
import {
    getNotebooks, addNotebook, updateNotebook, deleteNotebook,
    getChapters, addChapter, updateChapter, deleteChapter,
    getNotes, addNote, deleteNote, updateNote
} from '../utils/store';
import { AgentCommandBus } from '../lib/agent/AgentCommandBus';
import { AgentContext } from '../lib/agent/AgentContext';

// Dialog component for create/edit
const Dialog = memo(({ isOpen, type, title, placeholder, initialValue, onConfirm, onCancel }) => {
    const [value, setValue] = useState(initialValue || '');
    const [noteType, setNoteType] = useState('advanced');

    useEffect(() => {
        // eslint-disable-next-line
        setValue(initialValue || '');
        if (isOpen) setNoteType('advanced');
    }, [initialValue, isOpen]);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onCancel}>
            <div
                className="bg-zinc-900 rounded-xl p-6 w-full max-w-md border border-zinc-700 shadow-2xl"
                onClick={e => e.stopPropagation()}
            >
                <h3 className="text-lg font-semibold mb-4">{title}</h3>
                <input
                    type="text"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={placeholder}
                    className="w-full px-4 py-3 bg-zinc-800 border border-zinc-600 rounded-lg focus:outline-none focus:border-blue-500 text-white"
                    autoFocus
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && value.trim()) onConfirm(value.trim(), noteType);
                        if (e.key === 'Escape') onCancel();
                    }}
                />

                {type === 'note' && (
                    <div className="mt-4 flex gap-3">
                        <button
                            onClick={() => setNoteType('basic')}
                            className={`flex-1 p-3 rounded-lg border transition-all text-left ${noteType === 'basic' ? 'bg-blue-600/20 border-blue-500 ring-1 ring-blue-500' : 'bg-zinc-800 border-zinc-700 hover:border-zinc-600'}`}
                        >
                            <div className={`text-sm font-bold ${noteType === 'basic' ? 'text-blue-400' : 'text-zinc-300'}`}>Basic</div>
                            <div className="text-[10px] text-zinc-500 line-clamp-1">Fast, Responsive, Simple</div>
                        </button>
                        <button
                            onClick={() => setNoteType('advanced')}
                            className={`flex-1 p-3 rounded-lg border transition-all text-left ${noteType === 'advanced' ? 'bg-purple-600/20 border-purple-500 ring-1 ring-purple-500' : 'bg-zinc-800 border-zinc-700 hover:border-zinc-600'}`}
                        >
                            <div className={`text-sm font-bold ${noteType === 'advanced' ? 'text-purple-400' : 'text-zinc-300'}`}>Advanced</div>
                            <div className="text-[10px] text-zinc-500 line-clamp-1">Performance-heavy, Feature-rich</div>
                        </button>
                    </div>
                )}

                <div className="flex justify-end gap-3 mt-6">
                    <button
                        onClick={onCancel}
                        className="px-4 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={() => value.trim() && onConfirm(value.trim(), noteType)}
                        disabled={!value.trim()}
                        className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                        Confirm
                    </button>
                </div>
            </div>
        </div>
    );
});

Dialog.displayName = 'Dialog';

// Confirm delete dialog
const ConfirmDialog = memo(({ isOpen, title, message, onConfirm, onCancel }) => {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onCancel}>
            <div
                className="bg-zinc-900 rounded-xl p-6 w-full max-w-md border border-zinc-700 shadow-2xl"
                onClick={e => e.stopPropagation()}
            >
                <h3 className="text-lg font-semibold mb-2">{title}</h3>
                <p className="text-zinc-400 mb-6">{message}</p>
                <div className="flex justify-end gap-3">
                    <button
                        onClick={onCancel}
                        className="px-4 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={onConfirm}
                        className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 transition-colors"
                    >
                        Delete
                    </button>
                </div>
            </div>
        </div>
    );
});

ConfirmDialog.displayName = 'ConfirmDialog';

// Card component for items
// Card component for items
const ItemCard = memo(({ icon, title, subtitle, onClick, onEdit, onDelete, onPin, onColor, color = 'blue', isPinned }) => {
    const IconView = icon;
    const [showMenu, setShowMenu] = useState(false);
    const [showColorMenu, setShowColorMenu] = useState(false);

    const availableColors = [
        { name: 'blue', hex: '#3b82f6' },
        { name: 'purple', hex: '#a855f7' },
        { name: 'green', hex: '#22c55e' },
        { name: 'orange', hex: '#f97316' },
        { name: 'pink', hex: '#ec4899' },
        { name: 'red', hex: '#ef4444' },
        { name: 'cyan', hex: '#06b6d4' },
        { name: 'yellow', hex: '#eab308' },
        { name: 'indigo', hex: '#6366f1' },
        { name: 'rose', hex: '#f43f5e' },
        { name: 'teal', hex: '#14b8a6' },
        { name: 'amber', hex: '#f59e0b' }
    ];

    // Helper to get dynamic styles for custom colors
    const getCustomStyle = (c) => {
        const preset = availableColors.find(ac => ac.name === c);
        const baseColor = preset ? preset.hex : c;

        return {
            background: `linear-gradient(135deg, ${baseColor}33, ${baseColor}1a)`,
            borderColor: `${baseColor}4D`
        };
    };

    return (
        <div
            className={`relative rounded-xl p-5 border cursor-pointer transition-all duration-200 group hover:border-white/50 ${showMenu ? '' : 'hover:scale-[1.02] hover:shadow-lg'}`}
            style={getCustomStyle(color)}
            onClick={onClick}
        >
            {isPinned && (
                <div className="absolute top-2 right-2 text-yellow-400">
                    <Pin size={16} fill="currentColor" />
                </div>
            )}

            <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                    <div
                        className="p-2 rounded-lg"
                        style={{ backgroundColor: `${(availableColors.find(p => p.name === color)?.hex || color)}33` }}
                    >
                        <IconView
                            size={24}
                            style={{ color: (availableColors.find(p => p.name === color)?.hex || color) }}
                        />
                    </div>
                    <div>
                        <h3 className="font-semibold text-white">{title}</h3>
                        {subtitle && <p className="text-sm text-zinc-400 mt-0.5">{subtitle}</p>}
                    </div>
                </div>
                <button
                    onClick={(e) => { e.stopPropagation(); setShowMenu(!showMenu); setShowColorMenu(false); }}
                    className={`p-1.5 rounded-lg hover:bg-white/10 transition-opacity ${showMenu ? 'opacity-100 bg-white/10' : 'opacity-0 group-hover:opacity-100'}`}
                >
                    <MoreVertical size={18} />
                </button>
            </div>

            {showMenu && (
                <div
                    className="absolute right-2 top-12 bg-zinc-900 rounded-lg border border-zinc-700 shadow-xl z-20 overflow-hidden min-w-[200px]"
                    onClick={e => e.stopPropagation()}
                >
                    <button
                        onClick={() => { setShowMenu(false); onPin(); }}
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-zinc-800 w-full text-left text-sm"
                    >
                        {isPinned ? <PinOff size={16} /> : <Pin size={16} />}
                        {isPinned ? 'Unpin' : 'Pin to Top'}
                    </button>

                    <button
                        onClick={() => setShowColorMenu(!showColorMenu)}
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-zinc-800 w-full text-left text-sm"
                    >
                        <Palette size={16} /> Colour
                    </button>

                    {showColorMenu && (
                        <div className="bg-zinc-950 border-t border-zinc-800 p-3">
                            <div className="grid grid-cols-6 gap-2 mb-3">
                                {availableColors.map(c => (
                                    <button
                                        key={c.name}
                                        onClick={() => { onColor(c.name); }}
                                        className={`w-5 h-5 rounded-full hover:scale-110 transition-transform ${color === c.name ? 'ring-2 ring-white ring-offset-1 ring-offset-zinc-950' : ''}`}
                                        style={{ backgroundColor: c.hex }}
                                        title={c.name.charAt(0).toUpperCase() + c.name.slice(1)}
                                    />
                                ))}
                            </div>
                            <div className="pt-2 border-t border-zinc-800">
                                <label className="block w-full cursor-pointer group/picker">
                                    <div className="text-xs text-zinc-400 mb-1.5 group-hover/picker:text-white transition-colors">Custom Color</div>
                                    <div className="relative w-full h-8 rounded-md overflow-hidden border border-zinc-700 group-hover/picker:border-white transition-colors">
                                        <div
                                            className="absolute inset-0 w-full h-full"
                                            style={{ backgroundColor: color.startsWith('#') ? color : (availableColors.find(c => c.name === color)?.hex || '#3b82f6') }}
                                        />
                                        <input
                                            type="color"
                                            className="absolute top-0 left-0 w-full h-full opacity-0 cursor-pointer"
                                            onChange={(e) => { onColor(e.target.value); }}
                                            value={color.startsWith('#') ? color : (availableColors.find(c => c.name === color)?.hex || '#3b82f6')}
                                        />
                                    </div>
                                </label>
                            </div>
                        </div>
                    )}

                    <button
                        onClick={() => { setShowMenu(false); onEdit(); }}
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-zinc-800 w-full text-left text-sm"
                    >
                        <Edit3 size={16} /> Rename
                    </button>
                    <div className="h-px bg-zinc-800 my-1"></div>
                    <button
                        onClick={() => { setShowMenu(false); onDelete(); }}
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-red-900/30 text-red-400 w-full text-left text-sm"
                    >
                        <Trash2 size={16} /> Delete
                    </button>
                </div>
            )}

            {showMenu && (
                <div className="fixed inset-0 z-10 cursor-default" onClick={(e) => { e.stopPropagation(); setShowMenu(false); }} />
            )}
        </div>
    );
});

ItemCard.displayName = 'ItemCard';

// Note card (slightly different style)
const NoteCard = memo(({ title, subtitle, onClick, onDelete, onEdit, onPin, onColor, color = 'green', isPinned }) => {
    const [showMenu, setShowMenu] = useState(false);
    const [showColorMenu, setShowColorMenu] = useState(false);

    const availableColors = [
        { name: 'blue', hex: '#3b82f6' },
        { name: 'purple', hex: '#a855f7' },
        { name: 'green', hex: '#22c55e' },
        { name: 'orange', hex: '#f97316' },
        { name: 'pink', hex: '#ec4899' },
        { name: 'red', hex: '#ef4444' },
        { name: 'cyan', hex: '#06b6d4' },
        { name: 'yellow', hex: '#eab308' },
        { name: 'indigo', hex: '#6366f1' },
        { name: 'rose', hex: '#f43f5e' },
        { name: 'teal', hex: '#14b8a6' },
        { name: 'amber', hex: '#f59e0b' }
    ];

    const colorClasses = {
        blue: 'from-blue-600/20 to-blue-800/10 border-blue-500/30 hover:border-blue-400/50',
        purple: 'from-purple-600/20 to-purple-800/10 border-purple-500/30 hover:border-purple-400/50',
        green: 'from-green-600/20 to-green-800/10 border-green-500/30 hover:border-green-400/50',
        orange: 'from-orange-600/20 to-orange-800/10 border-orange-500/30 hover:border-orange-400/50',
        pink: 'from-pink-600/20 to-pink-800/10 border-pink-500/30 hover:border-pink-400/50',
        red: 'from-red-600/20 to-red-800/10 border-red-500/30 hover:border-red-400/50',
    };

    // Helper to get dynamic styles for custom colors
    const getCustomStyle = (c) => {
        const preset = availableColors.find(ac => ac.name === c);
        const baseColor = preset ? preset.hex : c;

        return {
            background: `linear-gradient(135deg, ${baseColor}33, ${baseColor}1a)`,
            borderColor: `${baseColor}4D`
        };
    };

    return (
        <div
            className={`relative rounded-xl p-4 border cursor-pointer transition-all duration-200 group ${availableColors.find(ac => ac.name === color) ? (colorClasses[color] || colorClasses.green) : 'hover:border-white/50'
                } ${showMenu ? '' : 'hover:scale-[1.02] hover:shadow-lg'}`}
            style={getCustomStyle(color)}
            onClick={onClick}
        >
            {isPinned && (
                <div className="absolute top-2 right-2 text-yellow-400">
                    <Pin size={16} fill="currentColor" />
                </div>
            )}

            <div className="flex items-start justify-between mb-2">
                <div className="flex items-center gap-3">
                    <div
                        className="p-1.5 rounded-lg"
                        style={{ backgroundColor: `${(availableColors.find(p => p.name === color)?.hex || color)}33` }}
                    >
                        <FileText size={20} style={{ color: (availableColors.find(p => p.name === color)?.hex || color) }} />
                    </div>
                </div>
                <button
                    onClick={(e) => { e.stopPropagation(); setShowMenu(!showMenu); setShowColorMenu(false); }}
                    className={`p-1.5 rounded-lg hover:bg-white/10 transition-opacity ${showMenu ? 'opacity-100 bg-white/10' : 'opacity-0 group-hover:opacity-100'}`}
                >
                    <MoreVertical size={16} />
                </button>
            </div>

            <h3 className="font-semibold text-white mb-1 line-clamp-2">{title}</h3>
            {subtitle && <p className="text-xs text-zinc-400">{subtitle}</p>}

            {showMenu && (
                <div
                    className="absolute right-2 top-10 bg-zinc-900 rounded-lg border border-zinc-700 shadow-xl z-20 overflow-hidden min-w-[200px]"
                    onClick={e => e.stopPropagation()}
                >
                    <button
                        onClick={() => { setShowMenu(false); onPin(); }}
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-zinc-800 w-full text-left text-sm"
                    >
                        {isPinned ? <PinOff size={16} /> : <Pin size={16} />}
                        {isPinned ? 'Unpin' : 'Pin to Top'}
                    </button>

                    <button
                        onClick={() => setShowColorMenu(!showColorMenu)}
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-zinc-800 w-full text-left text-sm"
                    >
                        <Palette size={16} /> Colour
                    </button>

                    {showColorMenu && (
                        <div className="bg-zinc-950 border-t border-zinc-800 p-3">
                            <div className="grid grid-cols-6 gap-2 mb-3">
                                {availableColors.map(c => (
                                    <button
                                        key={c.name}
                                        onClick={() => { onColor(c.name); }}
                                        className={`w-5 h-5 rounded-full hover:scale-110 transition-transform ${color === c.name ? 'ring-2 ring-white ring-offset-1 ring-offset-zinc-950' : ''}`}
                                        style={{ backgroundColor: c.hex }}
                                        title={c.name.charAt(0).toUpperCase() + c.name.slice(1)}
                                    />
                                ))}
                            </div>
                            <div className="pt-2 border-t border-zinc-800">
                                <label className="block w-full cursor-pointer group/picker">
                                    <div className="text-xs text-zinc-400 mb-1.5 group-hover/picker:text-white transition-colors">Custom Color</div>
                                    <div className="relative w-full h-8 rounded-md overflow-hidden border border-zinc-700 group-hover/picker:border-white transition-colors">
                                        <div
                                            className="absolute inset-0 w-full h-full"
                                            style={{ backgroundColor: color.startsWith('#') ? color : (availableColors.find(c => c.name === color)?.hex || '#3b82f6') }}
                                        />
                                        <input
                                            type="color"
                                            className="absolute top-0 left-0 w-full h-full opacity-0 cursor-pointer"
                                            onChange={(e) => { onColor(e.target.value); }}
                                            value={color.startsWith('#') ? color : (availableColors.find(c => c.name === color)?.hex || '#3b82f6')}
                                        />
                                    </div>
                                </label>
                            </div>
                        </div>
                    )}

                    <button
                        onClick={() => { setShowMenu(false); onEdit(); }}
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-zinc-800 w-full text-left text-sm"
                    >
                        <Edit3 size={16} /> Rename
                    </button>
                    <div className="h-px bg-zinc-800 my-1"></div>
                    <button
                        onClick={() => { setShowMenu(false); onDelete(); }}
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-red-900/30 text-red-400 w-full text-left text-sm"
                    >
                        <Trash2 size={16} /> Delete
                    </button>
                </div>
            )}

            {showMenu && (
                <div className="fixed inset-0 z-10 cursor-default" onClick={(e) => { e.stopPropagation(); setShowMenu(false); }} />
            )}
        </div>
    );
});

NoteCard.displayName = 'NoteCard';

// Main Notebooks component
const Notebooks = memo(() => {
    const [notebooks, setNotebooks] = useState([]);
    const [currentNotebook, setCurrentNotebook] = useState(null);
    const [currentChapter, setCurrentChapter] = useState(null);
    const [chapters, setChapters] = useState([]);
    const [notes, setNotes] = useState([]);

    // Dialog states
    const [createDialog, setCreateDialog] = useState({ open: false, type: null });
    const [editDialog, setEditDialog] = useState({ open: false, type: null, id: null, value: '' });
    const [deleteDialog, setDeleteDialog] = useState({ open: false, type: null, id: null, name: '' });

    // Load data
    const loadNotebooks = useCallback(() => {
        setNotebooks(getNotebooks());
    }, []);

    const loadChapters = useCallback((notebookId) => {
        setChapters(getChapters(notebookId));
    }, []);

    const loadNotes = useCallback((notebookId, chapterId) => {
        setNotes(getNotes(notebookId, chapterId));
    }, []);

    useEffect(() => {
        // eslint-disable-next-line
        loadNotebooks();
    }, [loadNotebooks]);

    useEffect(() => {
        if (currentNotebook) {
            // eslint-disable-next-line
            loadChapters(currentNotebook.id);
        }
    }, [currentNotebook, loadChapters]);

    useEffect(() => {
        if (currentNotebook && currentChapter) {
            // eslint-disable-next-line
            loadNotes(currentNotebook.id, currentChapter.id);
        }
    }, [currentNotebook, currentChapter, loadNotes]);


    // ── Agent Command Bus ──────────────────────────────────────────────────────
    useEffect(() => {
        const handleCommand = (command) => {
            if (command.type === 'CREATE_NOTE') {
                // 'Create note/notebook' at the top level creates a Notebook
                const name = command.payload.title || 'New Notebook';
                addNotebook(name);
                loadNotebooks();
                setTimeout(() => AgentCommandBus.resolveCurrentCommand(`Notebook "${name}" created successfully.`), 100);
                return true;
            }

            if (command.type === 'OPEN_NOTE') {
                // Search all notebooks → chapters → notes for a matching title
                const hint = (command.payload.title || '').toLowerCase();
                const noteId = command.payload.noteId;
                const allNbs = getNotebooks();
                for (const nb of allNbs) {
                    const chs = getChapters(nb.id);
                    for (const ch of chs) {
                        const ns = getNotes(nb.id, ch.id);
                        const match = noteId
                            ? ns.find(n => n.id === noteId)
                            : ns.find(n => n.title.toLowerCase().includes(hint));
                        if (match) {
                            // Navigate into the notebook/chapter then open the note
                            setCurrentNotebook(nb);
                            setCurrentChapter(ch);
                            setTimeout(() => {
                                const { ipcRenderer } = window.require('electron');
                                ipcRenderer.invoke('open-note-window', {
                                    noteId: match.id,
                                    chapterId: ch.id,
                                    notebookId: nb.id,
                                    title: match.title,
                                    type: match.type,
                                });
                                AgentCommandBus.resolveCurrentCommand(`Opened note "${match.title}" in ${nb.name} / ${ch.name}.`);
                            }, 200);
                            return true;
                        }
                    }
                }
                AgentCommandBus.resolveCurrentCommand(`No note found matching "${hint || noteId}".`);
                return true;
            }

            if (command.type === 'SEARCH_NOTES') {
                const query = (command.payload.query || '').toLowerCase();
                const results = [];
                const allNbs = getNotebooks();
                for (const nb of allNbs) {
                    const chs = getChapters(nb.id);
                    for (const ch of chs) {
                        const ns = getNotes(nb.id, ch.id);
                        for (const n of ns) {
                            if (n.title.toLowerCase().includes(query)) {
                                results.push({ noteId: n.id, title: n.title, notebook: nb.name, chapter: ch.name });
                            }
                        }
                    }
                }
                const summary = results.length
                    ? `Found ${results.length} note(s): ${results.map(r => `"${r.title}" (${r.notebook}/${r.chapter})`).join(', ')}`
                    : `No notes found matching "${query}".`;
                AgentCommandBus.resolveCurrentCommand(summary);
                return true;
            }

            return false;
        };

        const unsubscribe = AgentCommandBus.subscribe(handleCommand);
        return () => unsubscribe();
    }, [loadNotebooks]);

    // Update AgentContext with notebook state
    useEffect(() => {
        AgentContext.set('notebook', {
            view: !currentNotebook ? 'notebooks' : !currentChapter ? 'chapters' : 'notes',
            currentNotebook: currentNotebook ? { id: currentNotebook.id, name: currentNotebook.name } : null,
            currentChapter: currentChapter ? { id: currentChapter.id, name: currentChapter.name } : null,
            notebookCount: notebooks.length,
        });
        return () => AgentContext.clear('notebook');
    }, [currentNotebook, currentChapter, notebooks]);

    // Navigation
    const navigateToNotebook = (notebook) => {
        setCurrentNotebook(notebook);
        setCurrentChapter(null);
    };

    const navigateToChapter = (chapter) => {
        setCurrentChapter(chapter);
    };

    const navigateBack = () => {
        if (currentChapter) {
            setCurrentChapter(null);
        } else if (currentNotebook) {
            setCurrentNotebook(null);
            loadNotebooks();
        }
    };

    // Create handlers
    const handleCreate = (name, noteType) => {
        if (createDialog.type === 'notebook') {
            addNotebook(name);
            loadNotebooks();
        } else if (createDialog.type === 'chapter' && currentNotebook) {
            addChapter(currentNotebook.id, name);
            loadChapters(currentNotebook.id);
        } else if (createDialog.type === 'note' && currentNotebook && currentChapter) {
            addNote(currentNotebook.id, currentChapter.id, name, noteType);
            loadNotes(currentNotebook.id, currentChapter.id);
        }
        setCreateDialog({ open: false, type: null });
    };

    // Pin handler
    const handlePin = (type, item) => {
        const isPinned = !!item.pinnedAt;
        const newPinnedAt = isPinned ? null : new Date().toISOString();

        if (type === 'notebook') {
            updateNotebook(item.id, { pinnedAt: newPinnedAt });
            loadNotebooks();
        } else if (type === 'chapter' && currentNotebook) {
            updateChapter(currentNotebook.id, item.id, { pinnedAt: newPinnedAt });
            loadChapters(currentNotebook.id);
        } else if (type === 'note' && currentNotebook && currentChapter) {
            updateNote(currentNotebook.id, currentChapter.id, item.id, { pinnedAt: newPinnedAt });
            loadNotes(currentNotebook.id, currentChapter.id);
        }
    };

    // Color handler
    const handleColor = (type, item, color) => {
        if (type === 'notebook') {
            updateNotebook(item.id, { color });
            loadNotebooks();
        } else if (type === 'chapter' && currentNotebook) {
            updateChapter(currentNotebook.id, item.id, { color });
            loadChapters(currentNotebook.id);
        } else if (type === 'note' && currentNotebook && currentChapter) {
            updateNote(currentNotebook.id, currentChapter.id, item.id, { color });
            loadNotes(currentNotebook.id, currentChapter.id);
        }
    };

    // Edit handlers
    const handleEdit = (newName) => {
        if (editDialog.type === 'notebook') {
            updateNotebook(editDialog.id, { name: newName });
            loadNotebooks();
        } else if (editDialog.type === 'chapter' && currentNotebook) {
            updateChapter(currentNotebook.id, editDialog.id, { name: newName });
            loadChapters(currentNotebook.id);
        } else if (editDialog.type === 'note' && currentNotebook && currentChapter) {
            updateNote(currentNotebook.id, currentChapter.id, editDialog.id, { title: newName });
            loadNotes(currentNotebook.id, currentChapter.id);
        }
        setEditDialog({ open: false, type: null, id: null, value: '' });
    };

    // Delete handlers
    const handleDelete = () => {
        if (deleteDialog.type === 'notebook') {
            deleteNotebook(deleteDialog.id);
            loadNotebooks();
        } else if (deleteDialog.type === 'chapter' && currentNotebook) {
            deleteChapter(currentNotebook.id, deleteDialog.id);
            loadChapters(currentNotebook.id);
        } else if (deleteDialog.type === 'note' && currentNotebook && currentChapter) {
            deleteNote(currentNotebook.id, currentChapter.id, deleteDialog.id);
            loadNotes(currentNotebook.id, currentChapter.id);
        }
        setDeleteDialog({ open: false, type: null, id: null, name: '' });
    };

    // Open note in separate window
    const openNote = (note) => {
        const { ipcRenderer } = window.require('electron');
        ipcRenderer.invoke('open-note-window', {
            noteId: note.id,
            chapterId: currentChapter.id,
            notebookId: currentNotebook.id,
            title: note.title,
            type: note.type
        });
    };

    // Format date
    const formatDate = (dateStr) => {
        const date = new Date(dateStr);
        return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    };

    // Breadcrumb - render function instead of component to avoid re-creation
    const renderBreadcrumb = () => (
        <div className="flex items-center gap-2 text-sm mb-6">
            <button
                onClick={() => { setCurrentNotebook(null); setCurrentChapter(null); loadNotebooks(); }}
                className={`hover:text-white transition-colors ${!currentNotebook ? 'text-white font-medium' : 'text-zinc-400'}`}
            >
                Notebooks
            </button>
            {currentNotebook && (
                <>
                    <ChevronRight size={16} className="text-zinc-600" />
                    <button
                        onClick={() => setCurrentChapter(null)}
                        className={`hover:text-white transition-colors ${!currentChapter ? 'text-white font-medium' : 'text-zinc-400'}`}
                    >
                        {currentNotebook.name}
                    </button>
                </>
            )}
            {currentChapter && (
                <>
                    <ChevronRight size={16} className="text-zinc-600" />
                    <span className="text-white font-medium">{currentChapter.name}</span>
                </>
            )}
        </div>
    );

    // Render notebooks list
    const renderNotebooks = () => (
        <>
            <div className="flex items-center justify-between mb-6">
                <h1 className="text-2xl font-bold">My Notebooks</h1>
                <button
                    onClick={() => setCreateDialog({ open: true, type: 'notebook' })}
                    className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors"
                >
                    <Plus size={18} /> New Notebook
                </button>
            </div>

            {notebooks.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-zinc-500">
                    <BookOpen size={64} className="mb-4 opacity-50" />
                    <p className="text-lg">No notebooks yet</p>
                    <p className="text-sm mt-1">Create your first notebook to get started</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {notebooks.map((nb) => (
                        <ItemCard
                            key={nb.id}
                            icon={Folder}
                            title={nb.name}
                            subtitle={`${nb.chapters?.length || 0} chapters · Modified ${formatDate(nb.modifiedAt)}`}
                            onClick={() => navigateToNotebook(nb)}
                            onEdit={() => setEditDialog({ open: true, type: 'notebook', id: nb.id, value: nb.name })}
                            onDelete={() => setDeleteDialog({ open: true, type: 'notebook', id: nb.id, name: nb.name })}
                            onPin={() => handlePin('notebook', nb)}
                            onColor={(c) => handleColor('notebook', nb, c)}
                            color={nb.color || 'blue'}
                            isPinned={!!nb.pinnedAt}
                        />
                    ))}
                </div>
            )}
        </>
    );

    // Render chapters list
    const renderChapters = () => (
        <>
            <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-3">
                    <button
                        onClick={navigateBack}
                        className="p-2 rounded-lg hover:bg-zinc-800 transition-colors"
                    >
                        <ArrowLeft size={20} />
                    </button>
                    <h1 className="text-2xl font-bold">{currentNotebook.name}</h1>
                </div>
                <button
                    onClick={() => setCreateDialog({ open: true, type: 'chapter' })}
                    className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 rounded-lg transition-colors"
                >
                    <Plus size={18} /> New Chapter
                </button>
            </div>

            {chapters.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-zinc-500">
                    <Folder size={64} className="mb-4 opacity-50" />
                    <p className="text-lg">No chapters yet</p>
                    <p className="text-sm mt-1">Create your first chapter in this notebook</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {chapters.map((ch) => (
                        <ItemCard
                            key={ch.id}
                            icon={Folder}
                            title={ch.name}
                            subtitle={`${ch.notes?.length || 0} notes · Modified ${formatDate(ch.modifiedAt)}`}
                            onClick={() => navigateToChapter(ch)}
                            onEdit={() => setEditDialog({ open: true, type: 'chapter', id: ch.id, value: ch.name })}
                            onDelete={() => setDeleteDialog({ open: true, type: 'chapter', id: ch.id, name: ch.name })}
                            onPin={() => handlePin('chapter', ch)}
                            onColor={(c) => handleColor('chapter', ch, c)}
                            color={ch.color || 'purple'}
                            isPinned={!!ch.pinnedAt}
                        />
                    ))}
                </div>
            )}
        </>
    );

    // Render notes list
    const renderNotes = () => (
        <>
            <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-3">
                    <button
                        onClick={navigateBack}
                        className="p-2 rounded-lg hover:bg-zinc-800 transition-colors"
                    >
                        <ArrowLeft size={20} />
                    </button>
                    <div>
                        <h1 className="text-2xl font-bold">{currentChapter.name}</h1>
                        <p className="text-sm text-zinc-500">{currentNotebook.name}</p>
                    </div>
                </div>
                <button
                    onClick={() => setCreateDialog({ open: true, type: 'note' })}
                    className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-500 rounded-lg transition-colors"
                >
                    <Plus size={18} /> New Note
                </button>
            </div>

            {notes.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-zinc-500">
                    <FileText size={64} className="mb-4 opacity-50" />
                    <p className="text-lg">No notes yet</p>
                    <p className="text-sm mt-1">Create your first note in this chapter</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                    {notes.map((note) => (
                        <NoteCard
                            key={note.id}
                            title={note.title}
                            subtitle={`Modified ${formatDate(note.modifiedAt)}`}
                            onClick={() => openNote(note)}
                            onDelete={() => setDeleteDialog({ open: true, type: 'note', id: note.id, name: note.title })}
                            onEdit={() => setEditDialog({ open: true, type: 'note', id: note.id, value: note.title })}
                            onPin={() => handlePin('note', note)}
                            onColor={(c) => handleColor('note', note, c)}
                            color={note.color || 'green'}
                            isPinned={!!note.pinnedAt}
                        />
                    ))}
                </div>
            )}
        </>
    );

    return (
        <div className="p-6 max-w-7xl mx-auto">
            {renderBreadcrumb()}

            {!currentNotebook && renderNotebooks()}
            {currentNotebook && !currentChapter && renderChapters()}
            {currentNotebook && currentChapter && renderNotes()}

            {/* Create Dialog */}
            <Dialog
                isOpen={createDialog.open}
                type={createDialog.type}
                title={`Create New ${createDialog.type === 'notebook' ? 'Notebook' : createDialog.type === 'chapter' ? 'Chapter' : 'Note'}`}
                placeholder={`Enter ${createDialog.type} name...`}
                onConfirm={handleCreate}
                onCancel={() => setCreateDialog({ open: false, type: null })}
            />

            {/* Edit Dialog */}
            <Dialog
                isOpen={editDialog.open}
                title={`Rename ${editDialog.type}`}
                placeholder="Enter new name..."
                initialValue={editDialog.value}
                onConfirm={handleEdit}
                onCancel={() => setEditDialog({ open: false, type: null, id: null, value: '' })}
            />

            {/* Delete Confirmation */}
            <ConfirmDialog
                isOpen={deleteDialog.open}
                title={`Delete ${deleteDialog.type}?`}
                message={`Are you sure you want to delete "${deleteDialog.name}"? This action cannot be undone.`}
                onConfirm={handleDelete}
                onCancel={() => setDeleteDialog({ open: false, type: null, id: null, name: '' })}
            />


        </div >
    );
});

Notebooks.displayName = 'Notebooks';

export default Notebooks;

