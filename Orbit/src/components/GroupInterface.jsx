import React, { useState, useEffect } from 'react';
import { X, Bell, Link2, Edit3, Loader2, Clock } from 'lucide-react';
import SyllabusEditor from './SyllabusEditor';
import { getWallClockTime } from '../wallClock.js';
import { getUserProfile } from '../utils/store';

const computeSyllabusDiff = (oldSyl, newSyl) => {
    let addedSubjects = 0;
    let addedChaptersToExisting = 0;
    let addedChaptersToNew = 0;
    let lastAddedSubjectName = '';
    let lastAddedChapterName = '';
    let subjectsWithAddedChapters = new Set();

    const oldSubjMap = {};
    if (oldSyl && oldSyl.subjects) {
        oldSyl.subjects.forEach(s => oldSubjMap[s.name] = s.chapters || []);
    }

    if (newSyl && newSyl.subjects) {
        newSyl.subjects.forEach(newSubj => {
            if (!oldSubjMap[newSubj.name]) {
                addedSubjects++;
                lastAddedSubjectName = newSubj.name;
                if (newSubj.chapters && newSubj.chapters.length > 0) {
                    addedChaptersToNew += newSubj.chapters.length;
                }
            } else {
                const oldChaps = new Set(oldSubjMap[newSubj.name]);
                let chapsAddedHere = 0;
                newSubj.chapters.forEach(c => {
                    if (!oldChaps.has(c)) {
                        chapsAddedHere++;
                        lastAddedChapterName = c;
                    }
                });
                if (chapsAddedHere > 0) {
                    addedChaptersToExisting += chapsAddedHere;
                    subjectsWithAddedChapters.add(newSubj.name);
                    lastAddedSubjectName = newSubj.name;
                }
            }
        });
    }

    const totalChaptersAdded = addedChaptersToExisting + addedChaptersToNew;

    if (addedSubjects === 0 && totalChaptersAdded === 0) return null;
    if (addedSubjects === 0 && totalChaptersAdded === 1) return { code: '60.3', meta: { chapter: lastAddedChapterName, subject: lastAddedSubjectName } };
    if (addedSubjects === 0 && totalChaptersAdded > 1 && subjectsWithAddedChapters.size === 1) return { code: '60.1', meta: { count: totalChaptersAdded, subject: lastAddedSubjectName } };
    if (addedSubjects === 0 && totalChaptersAdded > 1 && subjectsWithAddedChapters.size > 1) return { code: '60.2', meta: { count: totalChaptersAdded, subjCount: subjectsWithAddedChapters.size } };
    if (addedSubjects === 1 && totalChaptersAdded === 0) return { code: '60.5', meta: { subject: lastAddedSubjectName } };
    if (addedSubjects > 1 && totalChaptersAdded === 0) return { code: '60.4', meta: { count: addedSubjects } };
    return { code: '60.6', meta: { subjCount: addedSubjects, chapCount: totalChaptersAdded } };
};

const formatActivity = (act, userNames) => {
    if (act.humanReadable) return act.humanReadable;

    const name = userNames[act.userId] || act.userId || "Unknown User";
    const meta = act.meta || {};
    // Check if it's the group creation default activity
    if (act.code == '1') return `${name} created the group.`;

    switch(act.code) {
        case '60.1': return `${name} added ${meta.count} chapters to ${meta.subject}`;
        case '60.2': return `${name} added ${meta.count} chapters to ${meta.subjCount} subjects`;
        case '60.3': return `${name} added a chapter '${meta.chapter}' to ${meta.subject}`;
        case '60.4': return `${name} added ${meta.count} subjects`;
        case '60.5': return `${name} added a subject: ${meta.subject}`;
        case '60.6': return `${name} added ${meta.subjCount} subjects and ${meta.chapCount} chapters`;
        default: return `${name} made an update.`;
    }
};

const GroupInterface = ({ group, onClose }) => {
    if (!group) return null;

    const [syllabus, setSyllabus] = useState({ subjects: [] });
    const [activities, setActivities] = useState([]);
    const [userNames, setUserNames] = useState({});
    const [loadingData, setLoadingData] = useState(true);
    
    const [showEditor, setShowEditor] = useState(false);
    const [pendingSyllabus, setPendingSyllabus] = useState(null);
    const [pendingDiff, setPendingDiff] = useState(null);
    const [isUpdating, setIsUpdating] = useState(false);

    const authProfile = getUserProfile();
    const currentUserId = authProfile?.id || authProfile?.short_code || 'unknown';

    const loadGroupData = async () => {
        if (!window.electron) return;
        setLoadingData(true);
        try {
            const sylRes = await window.electron.invoke('fetch-group-syllabus', group.groupId);
            if (sylRes.success) setSyllabus(sylRes.syllabus);

            const acts = await window.electron.invoke('get-group-activities', group.groupId);
            setActivities(acts || []);

            // Fetch names for activities
            const uIds = new Set(acts.map(a => a.userId));
            if (uIds.size > 0) {
                const names = await window.electron.invoke('fetch-user-names', Array.from(uIds));
                setUserNames(names || {});
            }
        } catch (e) {
            console.error(e);
        } finally {
            setLoadingData(false);
        }
    };

    useEffect(() => {
        loadGroupData();
    }, [group.groupId]);

    const handleEditorDone = (newSyl) => {
        const diff = computeSyllabusDiff(syllabus, newSyl);
        if (!diff) {
            setShowEditor(false); // No changes
            return;
        }
        setPendingSyllabus(newSyl);
        setPendingDiff(diff);
    };

    const confirmUpdate = async () => {
        setIsUpdating(true);
        try {
            const utcDateStr = await getWallClockTime();
            const ts = new Date(utcDateStr).getTime();
            
            // Format human readable before sending
            const mockAct = {
                code: pendingDiff.code,
                userId: currentUserId,
                meta: pendingDiff.meta
            };
            const hrString = formatActivity(mockAct, userNames);

            const payload = {
                [ts]: {
                    code: pendingDiff.code,
                    user_id: currentUserId,
                    meta: pendingDiff.meta,
                    human_readable: hrString
                }
            };

            const res = await window.electron.invoke('update-group-syllabus', {
                groupId: group.groupId,
                syllabusObj: pendingSyllabus,
                activityPayload: payload
            });

            if (!res.success) throw new Error(res.error);

            setSyllabus(pendingSyllabus);
            setPendingSyllabus(null);
            setPendingDiff(null);
            setShowEditor(false);
            
            // Reload activities
            loadGroupData();
        } catch (e) {
            console.error(e);
            alert("Failed to update syllabus: " + e.message);
        } finally {
            setIsUpdating(false);
        }
    };

    return (
        <>
            <div className="fixed inset-0 z-[998] bg-black/40 backdrop-blur-sm" onClick={onClose} />
            
            <div className="fixed z-[999] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] h-[650px] bg-[#111113] border border-white/10 shadow-2xl rounded-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                
                {/* Pending Diff Confirmation Overlay */}
                {pendingDiff && (
                    <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center animate-in fade-in">
                        <div className="bg-[#1a1a1f] p-6 rounded-2xl border border-white/10 shadow-2xl">
                            <h3 className="text-lg font-bold text-white mb-2">Confirm Syllabus Changes</h3>
                            <p className="text-sm text-zinc-400 mb-6">
                                Please revise and confirm the syllabus. It's going to be uploaded to the group and visible to everyone.
                            </p>
                            <div className="flex gap-3 w-full">
                                <button 
                                    onClick={() => { setPendingDiff(null); setPendingSyllabus(null); }}
                                    className="flex-1 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                                <button 
                                    onClick={confirmUpdate}
                                    className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors"
                                >
                                    Upload
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Updating Loader Overlay */}
                {isUpdating && (
                    <div className="absolute inset-0 z-[60] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in">
                        <Loader2 size={40} className="text-emerald-500 animate-spin mb-4" />
                        <p className="text-white font-medium animate-pulse">Updating syllabus...</p>
                    </div>
                )}

                {showEditor ? (
                    <SyllabusEditor 
                        initialSyllabus={syllabus} 
                        onDone={handleEditorDone} 
                        onCancel={() => setShowEditor(false)} 
                    />
                ) : (
                    <>
                        {/* Header */}
                        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-white/5 flex-shrink-0">
                            <h2 className="text-lg font-bold text-emerald-400 truncate pr-4">
                                {group.name}
                            </h2>
                            <button 
                                onClick={onClose}
                                className="p-1.5 hover:bg-white/10 rounded-full transition-colors text-white/50 hover:text-white flex-shrink-0"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Content Area */}
                        <div className="flex-1 flex flex-col p-6 overflow-y-auto">
                            
                            {/* Actions */}
                            <div className="grid grid-cols-2 gap-3 mb-8">
                                <button className="py-3 px-4 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 font-medium text-sm rounded-xl transition-all flex flex-col items-center justify-center gap-1 border border-emerald-500/20">
                                    <Bell size={18} />
                                    Add Notice
                                </button>
                                <button className="py-3 px-4 bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 font-medium text-sm rounded-xl transition-all flex flex-col items-center justify-center gap-1 border border-blue-500/20">
                                    <Link2 size={18} />
                                    Add Resource
                                </button>
                                <button 
                                    onClick={() => setShowEditor(true)}
                                    className="col-span-2 py-3 px-4 bg-purple-600/20 hover:bg-purple-600/30 text-purple-400 font-medium text-sm rounded-xl transition-all flex items-center justify-center gap-2 border border-purple-500/20"
                                >
                                    <Edit3 size={16} />
                                    Edit Syllabus
                                </button>
                            </div>

                            {/* Recent Activities */}
                            <div className="flex flex-col gap-3">
                                <h3 className="text-sm font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-2">
                                    <Clock size={14} />
                                    Recent Activities
                                </h3>
                                
                                {loadingData ? (
                                    <div className="flex items-center justify-center py-6">
                                        <Loader2 size={20} className="text-zinc-500 animate-spin" />
                                    </div>
                                ) : activities.length === 0 ? (
                                    <p className="text-xs text-zinc-600 italic">No recent activities.</p>
                                ) : (
                                    <div className="flex flex-col gap-2">
                                        {activities.map((act) => {
                                            const date = new Date(act.timestamp);
                                            const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                            const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
                                            
                                            return (
                                                <div key={act.timestamp} className="bg-white/5 border border-white/5 rounded-lg px-3 py-2 flex flex-col gap-1">
                                                    <span className="text-[10px] text-zinc-500 font-mono">
                                                        {dateStr} at {timeStr}
                                                    </span>
                                                    <span className="text-xs text-zinc-300 leading-snug">
                                                        {formatActivity(act, userNames)}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </div>
        </>
    );
};

export default GroupInterface;
