import React, { useState } from 'react';
import { Plus, Trash2, ChevronRight, Check } from 'lucide-react';

const SyllabusEditor = ({ initialSyllabus, onSave, onDone, onCancel }) => {
    const saveHandler = onSave || onDone;

    const [syllabus, setSyllabus] = useState(() => {
        if (!initialSyllabus || !initialSyllabus.subjects) return { subjects: [] };
        return JSON.parse(JSON.stringify(initialSyllabus));
    });

    const [newSubjectName, setNewSubjectName] = useState('');
    const [expandedIdx, setExpandedIdx] = useState(null);
    const [newChapterNames, setNewChapterNames] = useState({});

    const addSubject = () => {
        if (!newSubjectName.trim()) return;
        setSyllabus(prev => ({
            ...prev,
            subjects: [...prev.subjects, { name: newSubjectName.trim(), chapters: [] }]
        }));
        setNewSubjectName('');
    };

    const removeSubject = (sIdx) => {
        setSyllabus(prev => ({
            ...prev,
            subjects: prev.subjects.filter((_, i) => i !== sIdx)
        }));
        if (expandedIdx === sIdx) setExpandedIdx(null);
    };

    const addChapter = (sIdx) => {
        const name = newChapterNames[sIdx];
        if (!name?.trim()) return;
        setSyllabus(prev => {
            const next = JSON.parse(JSON.stringify(prev));
            next.subjects[sIdx].chapters.push(name.trim());
            return next;
        });
        setNewChapterNames(prev => ({ ...prev, [sIdx]: '' }));
    };

    const removeChapter = (sIdx, cIdx) => {
        setSyllabus(prev => {
            const next = JSON.parse(JSON.stringify(prev));
            next.subjects[sIdx].chapters.splice(cIdx, 1);
            return next;
        });
    };

    const hasSubjectInput = newSubjectName.trim().length > 0;

    return (
        <div
            className="flex flex-col h-full text-white w-full rounded-2xl overflow-hidden"
            style={{
                background: '#2e2e36',
                boxShadow: '0 0 0 1px rgba(255,255,255,0.18), 0 24px 48px rgba(0,0,0,0.7)',
            }}
        >
            {/* Header */}
            <div
                className="flex items-center justify-between px-4 py-3 shrink-0"
                style={{
                    background: '#222228',
                    borderBottom: '1px solid rgba(255,255,255,0.11)'
                }}
            >
                <span className="text-[13px] font-semibold" style={{ color: 'rgba(255,255,255,0.9)' }}>
                    Edit Syllabus
                </span>
                <div className="flex items-center gap-1.5">
                    <button
                        onClick={onCancel}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg transition-all"
                        style={{ color: 'rgba(255,255,255,0.4)', background: 'transparent' }}
                        onMouseOver={e => { e.currentTarget.style.color = 'rgba(255,255,255,0.7)'; e.currentTarget.style.background = 'rgba(255,255,255,0.07)'; }}
                        onMouseOut={e => { e.currentTarget.style.color = 'rgba(255,255,255,0.4)'; e.currentTarget.style.background = 'transparent'; }}
                    >
                        Cancel
                    </button>
                    <button
                        onClick={() => saveHandler(syllabus)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5"
                        style={{ background: '#2563eb', color: '#fff' }}
                        onMouseOver={e => e.currentTarget.style.background = '#1d4ed8'}
                        onMouseOut={e => e.currentTarget.style.background = '#2563eb'}
                    >
                        <Check size={12} strokeWidth={2.5} />
                        Done
                    </button>
                </div>
            </div>

            {/* Subject List */}
            <div className="flex-1 overflow-y-auto px-3 py-2.5 flex flex-col gap-1.5">
                {syllabus.subjects.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center">
                        <p
                            className="text-xs text-center leading-relaxed"
                            style={{ color: 'rgba(255,255,255,0.18)' }}
                        >
                            No subjects yet.<br />Add one below to get started.
                        </p>
                    </div>
                ) : (
                    syllabus.subjects.map((subj, sIdx) => (
                        <div
                            key={sIdx}
                            className="rounded-xl overflow-hidden"
                            style={{
                                background: 'rgba(255,255,255,0.04)',
                                border: '1px solid rgba(255,255,255,0.07)',
                            }}
                        >
                            {/* Subject row */}
                            <div className="flex items-center gap-2 px-3 py-2.5">
                                <button
                                    className="flex-1 flex items-center gap-2 text-left min-w-0"
                                    onClick={() => setExpandedIdx(expandedIdx === sIdx ? null : sIdx)}
                                >
                                    <ChevronRight
                                        size={13}
                                        className="shrink-0 transition-transform duration-200"
                                        style={{
                                            color: 'rgba(255,255,255,0.25)',
                                            transform: expandedIdx === sIdx ? 'rotate(90deg)' : 'rotate(0deg)',
                                        }}
                                    />
                                    <span
                                        className="text-[13px] font-medium truncate"
                                        style={{ color: 'rgba(255,255,255,0.85)' }}
                                    >
                                        {subj.name}
                                    </span>
                                    <span
                                        className="shrink-0 text-[10px] ml-auto"
                                        style={{ color: 'rgba(255,255,255,0.25)' }}
                                    >
                                        {subj.chapters.length} ch
                                    </span>
                                </button>
                                <button
                                    onClick={() => removeSubject(sIdx)}
                                    className="p-1 rounded-md transition-colors shrink-0"
                                    style={{ color: 'rgba(255,255,255,0.18)' }}
                                    onMouseOver={e => e.currentTarget.style.color = '#f87171'}
                                    onMouseOut={e => e.currentTarget.style.color = 'rgba(255,255,255,0.18)'}
                                >
                                    <Trash2 size={12} />
                                </button>
                            </div>

                            {/* Chapters */}
                            {expandedIdx === sIdx && (
                                <div
                                    className="px-3 pb-2.5 pt-2 flex flex-col gap-1"
                                    style={{
                                        borderTop: '1px solid rgba(255,255,255,0.05)',
                                        background: 'rgba(0,0,0,0.18)',
                                    }}
                                >
                                    {subj.chapters.map((chap, cIdx) => (
                                        <div
                                            key={cIdx}
                                            className="flex items-center gap-2 py-1 px-1 rounded group"
                                        >
                                            <span
                                                className="w-1 h-1 rounded-full shrink-0"
                                                style={{ background: 'rgba(255,255,255,0.18)' }}
                                            />
                                            <span
                                                className="flex-1 text-xs"
                                                style={{ color: 'rgba(255,255,255,0.5)' }}
                                            >
                                                {chap}
                                            </span>
                                            <button
                                                onClick={() => removeChapter(sIdx, cIdx)}
                                                className="opacity-0 group-hover:opacity-100 transition-opacity"
                                                style={{ color: 'rgba(255,255,255,0.2)' }}
                                                onMouseOver={e => e.currentTarget.style.color = '#f87171'}
                                                onMouseOut={e => e.currentTarget.style.color = 'rgba(255,255,255,0.2)'}
                                            >
                                                <Trash2 size={11} />
                                            </button>
                                        </div>
                                    ))}

                                    <div className="flex items-center gap-1.5 mt-1.5">
                                        <input
                                            type="text"
                                            placeholder="Add chapter..."
                                            value={newChapterNames[sIdx] || ''}
                                            onChange={e => setNewChapterNames(prev => ({ ...prev, [sIdx]: e.target.value }))}
                                            onKeyDown={e => e.key === 'Enter' && addChapter(sIdx)}
                                            className="flex-1 rounded-lg px-3 py-1.5 text-xs focus:outline-none transition-colors"
                                            style={{
                                                background: 'rgba(255,255,255,0.05)',
                                                border: '1px solid rgba(255,255,255,0.09)',
                                                color: 'rgba(255,255,255,0.75)',
                                            }}
                                            onFocus={e => e.target.style.borderColor = 'rgba(255,255,255,0.2)'}
                                            onBlur={e => e.target.style.borderColor = 'rgba(255,255,255,0.09)'}
                                        />
                                        <button
                                            onClick={() => addChapter(sIdx)}
                                            className="p-1.5 rounded-lg transition-all"
                                            style={{
                                                background: 'rgba(255,255,255,0.07)',
                                                color: 'rgba(255,255,255,0.45)',
                                            }}
                                            onMouseOver={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.13)'; e.currentTarget.style.color = '#fff'; }}
                                            onMouseOut={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.07)'; e.currentTarget.style.color = 'rgba(255,255,255,0.45)'; }}
                                        >
                                            <Plus size={13} />
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>

            {/* Add Subject Footer */}
            <div
                className="px-3 py-2.5 shrink-0"
                style={{
                    background: '#222228',
                    borderTop: '1px solid rgba(255,255,255,0.11)'
                }}
            >
                <div className="flex items-center gap-2">
                    <input
                        type="text"
                        placeholder="New subject..."
                        value={newSubjectName}
                        onChange={e => setNewSubjectName(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && addSubject()}
                        className="flex-1 rounded-xl px-3.5 py-2 text-sm focus:outline-none transition-all"
                        style={{
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.09)',
                            color: 'rgba(255,255,255,0.8)',
                        }}
                        onFocus={e => e.target.style.borderColor = 'rgba(255,255,255,0.2)'}
                        onBlur={e => e.target.style.borderColor = 'rgba(255,255,255,0.09)'}
                    />
                    <button
                        onClick={addSubject}
                        className="px-3.5 py-2 rounded-xl text-sm font-semibold flex items-center gap-1.5 shrink-0 transition-all"
                        style={
                            hasSubjectInput
                                ? { background: '#2563eb', color: '#fff' }
                                : { background: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.3)' }
                        }
                        onMouseOver={e => {
                            if (hasSubjectInput) e.currentTarget.style.background = '#1d4ed8';
                        }}
                        onMouseOut={e => {
                            if (hasSubjectInput) e.currentTarget.style.background = '#2563eb';
                        }}
                    >
                        <Plus size={15} />
                        Add
                    </button>
                </div>
            </div>
        </div>
    );
};

export default SyllabusEditor;
