import { useState, useEffect, useMemo } from 'react';
import { ChevronDown, ChevronRight, CheckCircle2, Circle, Plus, Pencil, Trash2, Save, X, Settings as SettingsIcon } from 'lucide-react';
import { getSyllabus, setSyllabus, getSyllabusConfig, setSyllabusConfig, analyticsDeleteContext } from '../utils/store';

// Predefined color options for subjects
const SUBJECT_COLORS = [
    { id: 'blue', name: 'Blue', class: 'bg-blue-500' },
    { id: 'green', name: 'Green', class: 'bg-green-500' },
    { id: 'purple', name: 'Purple', class: 'bg-purple-500' },
    { id: 'red', name: 'Red', class: 'bg-red-500' },
    { id: 'orange', name: 'Orange', class: 'bg-orange-500' },
    { id: 'amber', name: 'Amber', class: 'bg-amber-500' },
    { id: 'pink', name: 'Pink', class: 'bg-pink-500' },
    { id: 'teal', name: 'Teal', class: 'bg-teal-500' },
];

// Common subject icons
const SUBJECT_ICONS = ['📚', '⚛️', '🧪', '📐', '🧬', '🌍', '💻', '📖', '🎨', '🔬', '📊', '🧮', '✏️', '🎯'];

const Syllabus = () => {
    const [config, setConfig] = useState(getSyllabusConfig());
    const [selectedClass, setSelectedClass] = useState(config.classes?.[0]?.id || 'class11');
    const [syllabusData, setSyllabusData] = useState(getSyllabus());
    const [expandedSubjects, setExpandedSubjects] = useState({});
    const [isAddingChapter, setIsAddingChapter] = useState(null); // Just subject ID now
    const [newChapterName, setNewChapterName] = useState('');

    // Config Modal State
    const [showConfigModal, setShowConfigModal] = useState(false);
    const [newItemName, setNewItemName] = useState('');

    // Session editing state
    const [editingSessionId, setEditingSessionId] = useState(null);
    const [editedSessionName, setEditedSessionName] = useState('');

    // Subject management state
    const [expandedSessionSubjects, setExpandedSessionSubjects] = useState({});
    const [editingSubjectId, setEditingSubjectId] = useState(null);
    const [editedSubjectName, setEditedSubjectName] = useState('');
    const [addingSubjectToSession, setAddingSubjectToSession] = useState(null);
    const [newSubject, setNewSubject] = useState({ name: '', icon: '📚', color: 'blue' });

    // Memoize subjects list to prevent unstable dependency
    const currentClassSubjects = useMemo(() => {
        const currentClassConfig = config.classes.find(c => c.id === selectedClass);
        return currentClassConfig?.subjects || [];
    }, [config.classes, selectedClass]);



    // Persist changes to store
    useEffect(() => {
        setSyllabus(syllabusData);
    }, [syllabusData]);

    const toggleSubject = (subjectId) => {
        // Toggle logic: If strictly false (collapsed), make true. Otherwise (true or undefined), make false.
        setExpandedSubjects((prev) => ({ ...prev, [subjectId]: prev[subjectId] === false ? true : false }));
    };

    const toggleChapterStatus = (subjectId, chapterId, statusKey) => {
        setSyllabusData((prevData) => {
            const newData = { ...prevData };
            // Ensure path exists
            if (!newData[selectedClass]) newData[selectedClass] = {};
            if (!newData[selectedClass][subjectId]) newData[selectedClass][subjectId] = [];

            newData[selectedClass][subjectId] = newData[selectedClass][subjectId]?.map((ch) =>
                ch.id === chapterId
                    ? { ...ch, status: { ...ch.status, [statusKey]: !ch.status[statusKey] } }
                    : ch
            );
            return newData;
        });
    };

    const addChapter = (subjectId) => {
        if (!newChapterName.trim()) return;

        const newChapter = {
            id: `${selectedClass}-${subjectId}-custom-${Date.now()}`,
            name: newChapterName.trim(),
            status: { theory: false, problems: false, pyqs: false, revision: 0 },
            confidence: 0,
        };

        setSyllabusData((prevData) => {
            const newData = { ...prevData };
            if (!newData[selectedClass]) newData[selectedClass] = {};
            if (!newData[selectedClass][subjectId]) newData[selectedClass][subjectId] = [];

            newData[selectedClass][subjectId] = [...newData[selectedClass][subjectId], newChapter];
            return newData;
        });

        setNewChapterName('');
        setIsAddingChapter(null);
    };

    const deleteChapter = async (subjectId, chapterId) => {
        const { ipcRenderer } = window.require('electron');
        const confirmed = await ipcRenderer.invoke('show-confirm-dialog', 'Delete this chapter? This will anonymize it in your study history logs.', 'delete-chapter-analytics');
        if (!confirmed) return;

        // Analytics Migration
        analyticsDeleteContext('chapter', chapterId, subjectId, selectedClass);

        setSyllabusData((prevData) => {
            const newData = { ...prevData };
            if (newData[selectedClass]?.[subjectId]) {
                newData[selectedClass][subjectId] = newData[selectedClass][subjectId].filter(ch => ch.id !== chapterId);
            }
            return newData;
        });
    };

    const editChapterName = (subjectId, chapterId, newName) => {
        setSyllabusData((prevData) => {
            const newData = { ...prevData };
            if (newData[selectedClass]?.[subjectId]) {
                newData[selectedClass][subjectId] = newData[selectedClass][subjectId].map(ch =>
                    ch.id === chapterId ? { ...ch, name: newName } : ch
                );
            }
            return newData;
        });
    };

    // ============================================
    // SESSION MANAGEMENT HANDLERS
    // ============================================

    const handleAddConfigItem = () => {
        if (!newItemName.trim()) return;

        const newConfig = JSON.parse(JSON.stringify(config));
        const id = newItemName.toLowerCase().replace(/\s+/g, '') + Date.now();

        // Default Subjects for new sessions
        const defaultSubjects = [
            { id: 'physics' + Date.now(), name: 'Physics', color: 'blue', icon: '⚛️' },
            { id: 'chemistry' + Date.now() + 1, name: 'Chemistry', color: 'green', icon: '🧪' },
            { id: 'math' + Date.now() + 2, name: 'Mathematics', color: 'purple', icon: '📐' }
        ];

        newConfig.classes.push({ id, name: newItemName.trim(), subjects: defaultSubjects });

        setConfig(newConfig);
        setSyllabusConfig(newConfig);
        setNewItemName('');
        setSyllabusData(getSyllabus()); // Refresh data structure
    };

    const handleRenameSession = (sessionId, newName) => {
        if (!newName.trim()) return;
        const newConfig = JSON.parse(JSON.stringify(config));
        const session = newConfig.classes.find(c => c.id === sessionId);
        if (session) {
            session.name = newName.trim();
            setConfig(newConfig);
            setSyllabusConfig(newConfig);
        }
        setEditingSessionId(null);
        setEditedSessionName('');
    };

    const handleDeleteConfigItem = async (type, id) => {
        const newConfig = JSON.parse(JSON.stringify(config));

        const { ipcRenderer } = window.require('electron');
        // Warning specific to analytics
        const confirmed = await ipcRenderer.invoke('show-confirm-dialog',
            'Are you sure you want to delete this session? This will remove it from your syllabus AND anonymize it in your study analytics history.',
            'delete-session-analytics'
        );
        if (!confirmed) return;

        // Analytics Migration (Anonymize)
        analyticsDeleteContext('session', id);

        newConfig.classes = newConfig.classes.filter(c => c.id !== id);
        if (selectedClass === id) setSelectedClass(newConfig.classes[0]?.id || '');

        setConfig(newConfig);
        setSyllabusConfig(newConfig);

        // Remove from Data Store Permanently
        setSyllabusData(prev => {
            const newData = { ...prev };
            delete newData[id];
            return newData;
        });
    };

    // ============================================
    // SUBJECT MANAGEMENT HANDLERS
    // ============================================

    const handleAddSubject = (sessionId) => {
        if (!newSubject.name.trim()) return;

        const newConfig = JSON.parse(JSON.stringify(config));
        const session = newConfig.classes.find(c => c.id === sessionId);
        if (session) {
            const subjectToAdd = {
                id: newSubject.name.toLowerCase().replace(/\s+/g, '') + Date.now(),
                name: newSubject.name.trim(),
                color: newSubject.color || 'blue',
                icon: newSubject.icon || '📚'
            };
            session.subjects.push(subjectToAdd);
            setConfig(newConfig);
            setSyllabusConfig(newConfig);
            setSyllabusData(getSyllabus()); // Refresh data to include new subject
        }
        setAddingSubjectToSession(null);
        setNewSubject({ name: '', icon: '📚', color: 'blue' });
    };

    const handleRenameSubject = (sessionId, subjectId, newName) => {
        if (!newName.trim()) return;
        const newConfig = JSON.parse(JSON.stringify(config));
        const session = newConfig.classes.find(c => c.id === sessionId);
        if (session) {
            const subject = session.subjects.find(s => s.id === subjectId);
            if (subject) {
                subject.name = newName.trim();
                setConfig(newConfig);
                setSyllabusConfig(newConfig);
            }
        }
        setEditingSubjectId(null);
        setEditedSubjectName('');
    };

    const handleDeleteSubject = async (sessionId, subjectId) => {
        const { ipcRenderer } = window.require('electron');
        const confirmed = await ipcRenderer.invoke(
            'show-confirm-dialog',
            'Are you sure you want to delete this subject? This will permanently delete chapters AND anonymize this subject in your study history.',
            'delete-subject-analytics'
        );
        if (!confirmed) return;

        // Analytics Migration
        analyticsDeleteContext('subject', subjectId, sessionId);

        const newConfig = JSON.parse(JSON.stringify(config));
        const session = newConfig.classes.find(c => c.id === sessionId);
        if (session) {
            session.subjects = session.subjects.filter(s => s.id !== subjectId);
            setConfig(newConfig);
            setSyllabusConfig(newConfig);

            // Remove from Data Store Permanently
            setSyllabusData(prev => {
                const newData = { ...prev };
                if (newData[sessionId]) {
                    // Deep clone the session object to ensure reactivity if needed, 
                    // though delete operator usually works on existing ref if not purely immutable pattern strictness
                    // but safer to shallow copy the session object at least.
                    newData[sessionId] = { ...newData[sessionId] };
                    delete newData[sessionId][subjectId];
                }
                return newData;
            });
        }
    };

    const toggleSessionSubjects = (sessionId) => {
        setExpandedSessionSubjects(prev => ({ ...prev, [sessionId]: !prev[sessionId] }));
    };

    const getCompletedCount = (subjectId) => {
        const chapters = syllabusData[selectedClass]?.[subjectId] || [];
        return chapters.filter(
            (ch) => ch.status.theory && ch.status.problems && ch.status.pyqs
        ).length;
    };

    return (
        <div className="p-8 max-w-7xl mx-auto">
            <div className="mb-8 mt-4 flex justify-between items-start">
                <div>
                    <h1 className="text-3xl font-bold mb-2">Syllabus Tracker</h1>
                    <p className="text-secondary">Track your progress across all chapters</p>
                </div>
                <button
                    onClick={() => setShowConfigModal(true)}
                    className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg text-sm font-medium flex items-center gap-2 transition-colors"
                >
                    <SettingsIcon size={16} />
                    Manage Sessions & Subjects
                </button>
            </div>

            {/* Class Selector */}
            <div className="flex gap-3 mb-6 overflow-x-auto pb-2">
                {config.classes.map((cls) => (
                    <button
                        key={cls.id}
                        onClick={() => setSelectedClass(cls.id)}
                        className={`px-6 py-3 rounded-lg font-medium transition-all whitespace-nowrap ${selectedClass === cls.id
                            ? 'bg-primary text-white shadow-lg shadow-blue-500/20'
                            : 'bg-surface text-secondary hover:bg-zinc-800'
                            }`}
                    >
                        {cls.name}
                    </button>
                ))}
            </div>

            {/* Subjects */}
            <div className="space-y-4">
                {currentClassSubjects.length === 0 && (
                    <div className="text-center py-12 text-secondary bg-surface rounded-xl border border-zinc-800">
                        <p>No subjects in this session yet.</p>
                        <p className="text-sm mt-2">Use "Manage Sessions & Subjects" to add subjects.</p>
                    </div>
                )}
                {currentClassSubjects.map((subject) => (
                    <div
                        key={subject.id}
                        className="bg-surface border border-zinc-800 rounded-xl overflow-hidden"
                    >
                        {/* Subject Header */}
                        <button
                            onClick={() => toggleSubject(subject.id)}
                            className="w-full px-6 py-4 flex items-center justify-between hover:bg-zinc-800/50 transition-colors"
                        >
                            <div className="flex items-center gap-3">
                                {expandedSubjects[subject.id] !== false ? (
                                    <ChevronDown size={20} className="text-secondary" />
                                ) : (
                                    <ChevronRight size={20} className="text-secondary" />
                                )}
                                <span className="text-2xl">{subject.icon}</span>
                                <span className="text-lg font-semibold">{subject.name}</span>
                            </div>
                            <div className="flex items-center gap-4">
                                <span className="text-sm text-secondary">
                                    {getCompletedCount(subject.id)}/{(syllabusData[selectedClass]?.[subject.id] || []).length} Complete
                                </span>
                            </div>
                        </button>

                        {/* Chapters List */}
                        {expandedSubjects[subject.id] !== false && (
                            <div className="border-t border-zinc-800">
                                {(syllabusData[selectedClass]?.[subject.id] || []).map((chapter) => (
                                    <ChapterRow
                                        key={chapter.id}
                                        chapter={chapter}
                                        subjectId={subject.id}
                                        onToggleStatus={toggleChapterStatus}
                                        onDelete={deleteChapter}
                                        onEdit={editChapterName}
                                    />
                                ))}

                                {/* Add Chapter Form */}
                                {isAddingChapter === subject.id ? (
                                    <div className="px-6 py-4 bg-zinc-900/50 flex gap-3">
                                        <input
                                            type="text"
                                            value={newChapterName}
                                            onChange={(e) => setNewChapterName(e.target.value)}
                                            placeholder="Enter chapter name..."
                                            className="flex-1 px-4 py-2 bg-surface border border-zinc-700 rounded-lg text-white placeholder-zinc-500 focus:outline-none focus:border-primary"
                                            autoFocus
                                            onKeyPress={(e) => e.key === 'Enter' && addChapter(subject.id)}
                                        />
                                        <button
                                            onClick={() => addChapter(subject.id)}
                                            className="px-4 py-2 bg-primary hover:bg-blue-600 text-white rounded-lg transition-colors flex items-center gap-2"
                                        >
                                            <Save size={16} />
                                            Save
                                        </button>
                                        <button
                                            onClick={() => {
                                                setIsAddingChapter(null);
                                                setNewChapterName('');
                                            }}
                                            className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg transition-colors"
                                        >
                                            <X size={16} />
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        onClick={() => setIsAddingChapter(subject.id)}
                                        className="w-full px-6 py-3 text-left text-sm text-primary hover:bg-zinc-800/50 transition-colors flex items-center gap-2"
                                    >
                                        <Plus size={16} />
                                        Add Custom Chapter
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                ))}
            </div>

            {/* Configuration Modal */}
            {showConfigModal && (
                <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50">
                    <div className="bg-black border border-zinc-800 rounded-xl w-full max-w-lg overflow-hidden max-h-[85vh] flex flex-col">
                        <div className="p-4 border-b border-zinc-800 flex justify-between items-center">
                            <h2 className="text-xl font-bold">Manage Sessions & Subjects</h2>
                            <button onClick={() => {
                                setShowConfigModal(false);
                                setEditingSessionId(null);
                                setEditingSubjectId(null);
                                setAddingSubjectToSession(null);
                            }} className="text-secondary hover:text-white">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-4 overflow-y-auto flex-1">
                            <p className="text-sm text-zinc-400 mb-4">
                                Manage your academic sessions and subjects. Click on a session to expand and manage its subjects.
                            </p>

                            {/* Sessions List */}
                            <div className="space-y-2 mb-4">
                                {config.classes.map(session => (
                                    <div key={session.id} className="bg-zinc-900 rounded-lg overflow-hidden">
                                        {/* Session Header */}
                                        <div className="flex items-center justify-between p-3">
                                            <div className="flex items-center gap-2 flex-1">
                                                <button
                                                    onClick={() => toggleSessionSubjects(session.id)}
                                                    className="text-zinc-400 hover:text-white"
                                                >
                                                    {expandedSessionSubjects[session.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                                </button>

                                                {editingSessionId === session.id ? (
                                                    <input
                                                        type="text"
                                                        value={editedSessionName}
                                                        onChange={(e) => setEditedSessionName(e.target.value)}
                                                        className="flex-1 px-2 py-1 bg-zinc-800 border border-zinc-600 rounded text-sm focus:outline-none focus:border-primary"
                                                        autoFocus
                                                        onKeyPress={(e) => e.key === 'Enter' && handleRenameSession(session.id, editedSessionName)}
                                                    />
                                                ) : (
                                                    <span className="font-medium">{session.name}</span>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-1">
                                                {editingSessionId === session.id ? (
                                                    <>
                                                        <button
                                                            onClick={() => handleRenameSession(session.id, editedSessionName)}
                                                            className="p-1.5 hover:bg-green-500/20 text-green-500 rounded"
                                                        >
                                                            <Save size={14} />
                                                        </button>
                                                        <button
                                                            onClick={() => { setEditingSessionId(null); setEditedSessionName(''); }}
                                                            className="p-1.5 hover:bg-zinc-700 text-zinc-400 rounded"
                                                        >
                                                            <X size={14} />
                                                        </button>
                                                    </>
                                                ) : (
                                                    <>
                                                        <button
                                                            onClick={() => { setEditingSessionId(session.id); setEditedSessionName(session.name); }}
                                                            className="p-1.5 hover:bg-zinc-700 text-zinc-400 rounded"
                                                            title="Rename session"
                                                        >
                                                            <Pencil size={14} />
                                                        </button>
                                                        <button
                                                            onClick={() => handleDeleteConfigItem('classes', session.id)}
                                                            className="p-1.5 hover:bg-red-500/20 text-red-400 rounded"
                                                            title="Delete session"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        {/* Subjects List (Expandable) */}
                                        {expandedSessionSubjects[session.id] && (
                                            <div className="border-t border-zinc-800 p-3 pt-2 bg-zinc-950/50">
                                                <p className="text-xs text-zinc-500 mb-2">Subjects in this session:</p>
                                                <div className="space-y-1">
                                                    {session.subjects.map(subject => (
                                                        <div key={subject.id} className="flex items-center justify-between p-2 bg-zinc-900 rounded">
                                                            <div className="flex items-center gap-2 flex-1">
                                                                <span className="text-lg">{subject.icon}</span>
                                                                {editingSubjectId === subject.id ? (
                                                                    <input
                                                                        type="text"
                                                                        value={editedSubjectName}
                                                                        onChange={(e) => setEditedSubjectName(e.target.value)}
                                                                        className="flex-1 px-2 py-1 bg-zinc-800 border border-zinc-600 rounded text-sm focus:outline-none focus:border-primary"
                                                                        autoFocus
                                                                        onKeyPress={(e) => e.key === 'Enter' && handleRenameSubject(session.id, subject.id, editedSubjectName)}
                                                                    />
                                                                ) : (
                                                                    <span className="text-sm">{subject.name}</span>
                                                                )}
                                                            </div>

                                                            <div className="flex items-center gap-1">
                                                                {editingSubjectId === subject.id ? (
                                                                    <>
                                                                        <button
                                                                            onClick={() => handleRenameSubject(session.id, subject.id, editedSubjectName)}
                                                                            className="p-1 hover:bg-green-500/20 text-green-500 rounded"
                                                                        >
                                                                            <Save size={12} />
                                                                        </button>
                                                                        <button
                                                                            onClick={() => { setEditingSubjectId(null); setEditedSubjectName(''); }}
                                                                            className="p-1 hover:bg-zinc-700 text-zinc-400 rounded"
                                                                        >
                                                                            <X size={12} />
                                                                        </button>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <button
                                                                            onClick={() => { setEditingSubjectId(subject.id); setEditedSubjectName(subject.name); }}
                                                                            className="p-1 hover:bg-zinc-700 text-zinc-400 rounded"
                                                                            title="Rename subject"
                                                                        >
                                                                            <Pencil size={12} />
                                                                        </button>
                                                                        <button
                                                                            onClick={() => handleDeleteSubject(session.id, subject.id)}
                                                                            className="p-1 hover:bg-red-500/20 text-red-400 rounded"
                                                                            title="Delete subject"
                                                                        >
                                                                            <Trash2 size={12} />
                                                                        </button>
                                                                    </>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ))}

                                                    {/* Add Subject Form */}
                                                    {addingSubjectToSession === session.id ? (
                                                        <div className="p-2 bg-zinc-800/50 rounded space-y-2">
                                                            <input
                                                                type="text"
                                                                value={newSubject.name}
                                                                onChange={(e) => setNewSubject(prev => ({ ...prev, name: e.target.value }))}
                                                                placeholder="Subject name..."
                                                                className="w-full px-3 py-1.5 bg-zinc-900 border border-zinc-700 rounded text-sm focus:outline-none focus:border-primary"
                                                                autoFocus
                                                                onKeyPress={(e) => e.key === 'Enter' && handleAddSubject(session.id)}
                                                            />
                                                            <div className="flex gap-2 items-center">
                                                                <span className="text-xs text-zinc-500">Icon:</span>
                                                                <div className="flex gap-1 flex-wrap">
                                                                    {SUBJECT_ICONS.map(icon => (
                                                                        <button
                                                                            key={icon}
                                                                            onClick={() => setNewSubject(prev => ({ ...prev, icon }))}
                                                                            className={`p-1 rounded ${newSubject.icon === icon ? 'bg-primary/30 ring-1 ring-primary' : 'hover:bg-zinc-700'}`}
                                                                        >
                                                                            {icon}
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                            <div className="flex gap-2 items-center">
                                                                <span className="text-xs text-zinc-500">Color:</span>
                                                                <div className="flex gap-1">
                                                                    {SUBJECT_COLORS.map(color => (
                                                                        <button
                                                                            key={color.id}
                                                                            onClick={() => setNewSubject(prev => ({ ...prev, color: color.id }))}
                                                                            className={`w-5 h-5 rounded-full ${color.class} ${newSubject.color === color.id ? 'ring-2 ring-white ring-offset-1 ring-offset-black' : ''}`}
                                                                        />
                                                                    ))}
                                                                </div>
                                                            </div>
                                                            <div className="flex gap-2">
                                                                <button
                                                                    onClick={() => handleAddSubject(session.id)}
                                                                    className="flex-1 px-3 py-1.5 bg-primary hover:bg-blue-600 text-white rounded text-sm"
                                                                >
                                                                    Add Subject
                                                                </button>
                                                                <button
                                                                    onClick={() => { setAddingSubjectToSession(null); setNewSubject({ name: '', icon: '📚', color: 'blue' }); }}
                                                                    className="px-3 py-1.5 bg-zinc-700 hover:bg-zinc-600 text-white rounded text-sm"
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            onClick={() => setAddingSubjectToSession(session.id)}
                                                            className="w-full p-2 text-left text-xs text-primary hover:bg-zinc-800 rounded flex items-center gap-1"
                                                        >
                                                            <Plus size={12} />
                                                            Add Subject
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {/* Add New Session */}
                            <div className="border-t border-zinc-800 pt-4">
                                <p className="text-xs text-zinc-500 mb-2">Add new session:</p>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={newItemName}
                                        onChange={(e) => setNewItemName(e.target.value)}
                                        placeholder="Type Semester One / Class 11..."
                                        className="flex-1 px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-sm"
                                        onKeyPress={(e) => e.key === 'Enter' && handleAddConfigItem()}
                                    />
                                    <button
                                        onClick={handleAddConfigItem}
                                        className="px-4 py-2 bg-primary hover:bg-blue-600 text-white rounded-lg"
                                    >
                                        <Plus size={20} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

const ChapterRow = ({ chapter, subjectId, onToggleStatus, onDelete, onEdit }) => {
    const [expanded, setExpanded] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editedName, setEditedName] = useState(chapter.name);

    const statusItems = [
        { key: 'theory', label: 'Theory' },
        { key: 'problems', label: 'Problems' },
        { key: 'pyqs', label: 'PYQs' },
    ];

    const completedCount = statusItems.filter((item) => chapter.status[item.key]).length;
    // Allow deleting any chapter for now, or just custom ones if we track that property
    // The id format for custom chapters includes 'custom'

    const handleSaveEdit = () => {
        if (editedName.trim()) {
            onEdit(subjectId, chapter.id, editedName.trim());
            setIsEditing(false);
        }
    };

    return (
        <div className="border-b border-zinc-800 last:border-0">
            <div className="w-full px-6 py-3 flex items-center justify-between hover:bg-zinc-800/30 transition-colors">
                <div className="flex items-center gap-3 flex-1">
                    <button
                        onClick={() => setExpanded(!expanded)}
                        className="flex items-center gap-3"
                    >
                        {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>

                    {isEditing ? (
                        <input
                            type="text"
                            value={editedName}
                            onChange={(e) => setEditedName(e.target.value)}
                            className="flex-1 px-3 py-1 bg-surface border border-zinc-700 rounded text-sm focus:outline-none focus:border-primary"
                            autoFocus
                            onKeyPress={(e) => e.key === 'Enter' && handleSaveEdit()}
                        />
                    ) : (
                        <span className="font-medium">{chapter.name}</span>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    {isEditing ? (
                        <>
                            <button
                                onClick={handleSaveEdit}
                                className="p-1.5 hover:bg-green-500/20 text-green-500 rounded transition-colors"
                            >
                                <Save size={14} />
                            </button>
                            <button
                                onClick={() => {
                                    setEditedName(chapter.name);
                                    setIsEditing(false);
                                }}
                                className="p-1.5 hover:bg-zinc-700 text-zinc-400 rounded transition-colors"
                            >
                                <X size={14} />
                            </button>
                        </>
                    ) : (
                        <>
                            <div className="px-2 py-1 rounded text-xs bg-green-500/10 text-green-400">
                                {completedCount}/3
                            </div>
                            <div className="px-2 py-1 rounded text-xs bg-blue-500/10 text-blue-400">
                                {chapter.status.revision} Rev
                            </div>
                            <button
                                onClick={() => setIsEditing(true)}
                                className="p-1.5 hover:bg-zinc-700 text-zinc-400 rounded transition-colors"
                                title="Edit chapter name"
                            >
                                <Pencil size={14} />
                            </button>
                            <button
                                onClick={() => onDelete(subjectId, chapter.id)}
                                className="p-1.5 hover:bg-red-500/20 text-red-400 rounded transition-colors"
                                title="Delete chapter"
                            >
                                <Trash2 size={14} />
                            </button>
                        </>
                    )}
                </div>
            </div>

            {expanded && (
                <div className="px-6 py-4 bg-zinc-900/50 grid grid-cols-3 gap-4">
                    {statusItems.map((item) => (
                        <button
                            key={item.key}
                            onClick={() => onToggleStatus(subjectId, chapter.id, item.key)}
                            className="flex items-center gap-2 p-3 bg-surface rounded-lg hover:bg-zinc-700 transition-colors"
                        >
                            {chapter.status[item.key] ? (
                                <CheckCircle2 size={18} className="text-green-500" />
                            ) : (
                                <Circle size={18} className="text-zinc-600" />
                            )}
                            <span className="text-sm">{item.label}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

export default Syllabus;
