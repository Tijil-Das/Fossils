import React, { useState } from 'react';
import { ChevronRight, X, Check } from 'lucide-react';
import taxonomyData from '../config/taxonomy.json';

export default function TaxonomyPicker({ selectedTags = [], onChange }) {
  const [activeSubject, setActiveSubject] = useState(null);
  const [activeSubcategory, setActiveSubcategory] = useState(null);

  const subjects = Object.keys(taxonomyData);

  const toggleTag = (tag) => {
    if (selectedTags.includes(tag)) {
        onChange(selectedTags.filter(t => t !== tag));
    } else {
        onChange([...selectedTags, tag]);
    }
  };

  const removeTag = (tag) => {
    onChange(selectedTags.filter(t => t !== tag));
  };

  // Prevent seeing more than 10 options at any single level by employing scrolling,
  // but standard grid UI can show it nicely.

  return (
    <div className="w-full flex flex-col gap-4">
        {/* Selected Tags Area */}
        <div className="min-h-[46px] w-full bg-black border border-zinc-800 rounded-lg p-2 focus-within:border-blue-500/60 transition-colors flex flex-wrap gap-2 items-center">
            {selectedTags.length === 0 ? (
                <span className="text-zinc-600 text-sm px-2">No tags selected...</span>
            ) : (
                selectedTags.map(tag => (
                    <span key={`sel-${tag}`} className="bg-blue-600/20 text-blue-400 px-2.5 py-1 rounded-md text-xs flex items-center gap-1.5 border border-blue-500/30">
                        {tag}
                        <button
                            type="button"
                            onClick={() => removeTag(tag)}
                            className="hover:text-red-400 text-blue-400/70 transition-colors focus:outline-none"
                        >
                            <X size={12} />
                        </button>
                    </span>
                ))
            )}
        </div>

        {/* 3-Level Picker Interface */}
        <div className="flex flex-col sm:flex-row gap-3 h-[240px]">
            {/* Level 1: Subjects */}
            <div className="flex-1 bg-zinc-900/50 border border-zinc-800 rounded-lg overflow-y-auto">
                <div className="sticky top-0 bg-zinc-900 border-b border-zinc-800 p-2 z-10">
                    <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider pl-1">Subjects</span>
                </div>
                <div className="p-1.5 flex flex-col gap-0.5">
                    {subjects.map(subj => {
                        const isActive = activeSubject === subj;
                        return (
                            <button
                                key={subj}
                                type="button"
                                onClick={() => { setActiveSubject(subj); setActiveSubcategory(null); }}
                                className={`text-left text-sm px-3 py-2 rounded-md transition-colors flex items-center justify-between ${
                                    isActive ? 'bg-zinc-800 text-white font-medium' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                                }`}
                            >
                                <span className="truncate pr-2">{subj}</span>
                                {isActive && <ChevronRight size={14} className="text-zinc-500 flex-shrink-0" />}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Level 2: Subcategories */}
            <div className="flex-1 bg-zinc-900/50 border border-zinc-800 rounded-lg overflow-y-auto">
                <div className="sticky top-0 bg-zinc-900 border-b border-zinc-800 p-2 z-10">
                    <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider pl-1">Subcategory</span>
                </div>
                {activeSubject ? (
                    <div className="p-1.5 flex flex-col gap-0.5">
                        {Object.keys(taxonomyData[activeSubject]).map(sub => {
                            const isActive = activeSubcategory === sub;
                            return (
                                <button
                                    key={sub}
                                    type="button"
                                    onClick={() => setActiveSubcategory(sub)}
                                    className={`text-left text-sm px-3 py-2 rounded-md transition-colors flex items-center justify-between ${
                                        isActive ? 'bg-zinc-800 text-white font-medium' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                                    }`}
                                >
                                    <span className="truncate pr-2">{sub}</span>
                                    {isActive && <ChevronRight size={14} className="text-zinc-500 flex-shrink-0" />}
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="h-full flex items-center justify-center p-4">
                        <span className="text-xs text-zinc-600 text-center">Select a subject first</span>
                    </div>
                )}
            </div>

            {/* Level 3: Tags */}
            <div className="flex-1 bg-zinc-900/50 border border-zinc-800 rounded-lg overflow-y-auto">
                <div className="sticky top-0 bg-zinc-900 border-b border-zinc-800 p-2 z-10">
                    <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider pl-1">Tags</span>
                </div>
                {activeSubject && activeSubcategory ? (
                    <div className="p-1.5 flex flex-col gap-0.5">
                        {taxonomyData[activeSubject][activeSubcategory].map(tag => {
                            const isSelected = selectedTags.includes(tag);
                            return (
                                <button
                                    key={tag}
                                    type="button"
                                    onClick={() => toggleTag(tag)}
                                    className={`text-left text-sm px-3 py-2 rounded-md transition-colors flex items-center justify-between ${
                                        isSelected 
                                            ? 'bg-blue-600/10 text-blue-400 font-medium border border-blue-500/20' 
                                            : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200 border border-transparent'
                                    }`}
                                >
                                    <span className="truncate pr-2">{tag}</span>
                                    {isSelected && <Check size={14} className="text-blue-500 flex-shrink-0" />}
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="h-full flex items-center justify-center p-4">
                        <span className="text-xs text-zinc-600 text-center">Select a subcategory</span>
                    </div>
                )}
            </div>
        </div>
    </div>
  );
}
