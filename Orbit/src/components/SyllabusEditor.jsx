import React, { useState } from 'react';
import { Plus, Check, ChevronRight, BookOpen, FileText } from 'lucide-react';

const SyllabusEditor = ({ initialSyllabus, onDone, onCancel }) => {
    // Ensure shape: { subjects: [ { name: "Subj", chapters: ["Chap1"] } ] }
    const [syllabus, setSyllabus] = useState(() => {
        if (!initialSyllabus || !initialSyllabus.subjects) {
            return { subjects: [] };
        }
        return JSON.parse(JSON.stringify(initialSyllabus));
    });

    const [newSubjectName, setNewSubjectName] = useState('');
    const [expandedSubjectIndex, setExpandedSubjectIndex] = useState(null);
    const [newChapterNames, setNewChapterNames] = useState({}); // { subjectIndex: "chapter name" }

    const handleAddSubject = () => {
        if (!newSubjectName.trim()) return;
        setSyllabus(prev => ({
            ...prev,
            subjects: [...prev.subjects, { name: newSubjectName.trim(), chapters: [] }]
        }));
        setNewSubjectName('');
    };

    const handleAddChapter = (subjIndex) => {
        const chapName = newChapterNames[subjIndex];
        if (!chapName || !chapName.trim()) return;
        
        setSyllabus(prev => {
            const next = { ...prev };
            next.subjects[subjIndex].chapters.push(chapName.trim());
            return next;
        });

        setNewChapterNames(prev => ({ ...prev, [subjIndex]: '' }));
    };

    return (
        <div className="flex flex-col h-full bg-[#111113] overflow-hidden text-white w-full">
            <div className="flex items-center justify-between p-4 border-b border-white/10 flex-shrink-0">
                <h3 className="text-lg font-bold text-blue-400">Edit Syllabus</h3>
                <div className="flex items-center gap-2">
                    <button 
                        onClick={onCancel}
                        className="px-3 py-1.5 text-xs font-medium text-white/50 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                    >
                        Cancel
                    </button>
                    <button 
                        onClick={() => onDone(syllabus)}
                        className="px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors flex items-center gap-1"
                    >
                        <Check size={14} />
                        Done
                    </button>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
                {syllabus.subjects.map((subj, sIdx) => (
                    <div key={sIdx} className="bg-white/5 border border-white/10 rounded-xl overflow-hidden">
                        <div 
                            className="flex items-center justify-between p-3 cursor-pointer hover:bg-white/5 transition-colors"
                            onClick={() => setExpandedSubjectIndex(expandedSubjectIndex === sIdx ? null : sIdx)}
                        >
                            <div className="flex items-center gap-2">
                                <BookOpen size={16} className="text-blue-400" />
                                <span className="font-semibold text-sm">{subj.name}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-white/40">{subj.chapters.length} chapters</span>
                                <ChevronRight 
                                    size={16} 
                                    className={`text-white/40 transition-transform ${expandedSubjectIndex === sIdx ? 'rotate-90' : ''}`}
                                />
                            </div>
                        </div>

                        {expandedSubjectIndex === sIdx && (
                            <div className="p-3 pt-0 border-t border-white/5 bg-black/20 flex flex-col gap-2">
                                {subj.chapters.map((chap, cIdx) => (
                                    <div key={cIdx} className="flex items-center gap-2 pl-4 py-1.5 text-sm text-zinc-300">
                                        <FileText size={14} className="text-emerald-500 opacity-60" />
                                        {chap}
                                    </div>
                                ))}
                                
                                <div className="flex items-center gap-2 pl-4 mt-2">
                                    <input 
                                        type="text"
                                        placeholder="New chapter name..."
                                        value={newChapterNames[sIdx] || ''}
                                        onChange={e => setNewChapterNames(prev => ({ ...prev, [sIdx]: e.target.value }))}
                                        onKeyDown={e => e.key === 'Enter' && handleAddChapter(sIdx)}
                                        className="flex-1 bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-blue-500/50"
                                    />
                                    <button 
                                        onClick={() => handleAddChapter(sIdx)}
                                        className="p-1.5 bg-blue-600/20 hover:bg-blue-600/40 text-blue-400 rounded-lg transition-colors"
                                    >
                                        <Plus size={14} />
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                ))}

                <div className="flex items-center gap-2 mt-2">
                    <input 
                        type="text"
                        placeholder="Add a new subject..."
                        value={newSubjectName}
                        onChange={e => setNewSubjectName(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleAddSubject()}
                        className="flex-1 bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500/50"
                    />
                    <button 
                        onClick={handleAddSubject}
                        className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl transition-colors flex items-center gap-1 text-sm"
                    >
                        <Plus size={16} />
                        Add Subject
                    </button>
                </div>
            </div>
        </div>
    );
};

export default SyllabusEditor;
