import React, { useState, useEffect } from 'react';
import { X, Bell, Link2, Edit3, Loader2, Clock } from 'lucide-react';
import SyllabusEditor from './SyllabusEditor';
import { getWallClockTime } from '../wallClock.js';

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

const GroupInterface = ({ group, onClose, authProfile }) => {
    if (!group) return null;

    const [localGroup, setLocalGroup] = useState(group);
    const [syllabus, setSyllabus] = useState({ subjects: [] });
    const [activities, setActivities] = useState([]);
    const [userNames, setUserNames] = useState({});
    const [loadingData, setLoadingData] = useState(true);
    
    const [showEditor, setShowEditor] = useState(false);
    const [pendingSyllabus, setPendingSyllabus] = useState(null);
    const [pendingDiff, setPendingDiff] = useState(null);
    const [isUpdating, setIsUpdating] = useState(false);

    // Members list modal state
    const [showMembersList, setShowMembersList] = useState(false);
    const [memberNames, setMemberNames] = useState({});
    const [memberDps, setMemberDps] = useState({});
    const [groupDp, setGroupDp] = useState(null);

    const currentUserId = authProfile?.id || authProfile?.short_code || 'unknown';

    const loadGroupData = async () => {
        if (!window.electron) return;
        setLoadingData(true);
        try {
            // Live fetch group info
            const allGroups = await window.electron.invoke('get-network-groups');
            if (allGroups) {
                const fresh = allGroups.find(g => g.groupId === group.groupId);
                if (fresh) setLocalGroup(fresh);
            }

            const sylRes = await window.electron.invoke('fetch-group-syllabus', group.groupId);
            if (sylRes.success) setSyllabus(sylRes.syllabus);

            const acts = await window.electron.invoke('get-group-activities', group.groupId);
            setActivities(acts || []);

            const uIds = new Set(acts.map(a => a.userId));
            if (uIds.size > 0) {
                const names = await window.electron.invoke('fetch-user-names', Array.from(uIds));
                setUserNames(names || {});
            }

            const dpRes = await window.electron.invoke('fetch-user-dps', [{ userId: group.groupId, size: 104 }]);
            if (dpRes && dpRes[group.groupId]) {
                setGroupDp(dpRes[group.groupId]);
            }
        } catch (e) {
            console.error(e);
        } finally {
            setLoadingData(false);
        }
    };

    useEffect(() => {
        loadGroupData();

        let removeListener = null;
        if (window.electron && window.electron.on) {
            removeListener = window.electron.on('network-unseen-update', () => {
                loadGroupData();
            });
        }
        return () => {
            if (removeListener) removeListener();
        };
    }, [group.groupId]);

    // Fetch member names and DPs when modal opens
    useEffect(() => {
        if (showMembersList && localGroup?.members?.length > 0) {
            window.electron.invoke('fetch-user-names', localGroup.members)
                .then(res => setMemberNames(res || {}));
            
            const dpReqs = localGroup.members.map(id => ({ userId: id, size: 64 }));
            window.electron.invoke('fetch-user-dps', dpReqs)
                .then(res => setMemberDps(res || {}));
        }
    }, [showMembersList, localGroup?.members]);

    const handleEditorDone = (newSyl) => {
        const diff = computeSyllabusDiff(syllabus, newSyl);
        if (!diff) {
            setShowEditor(false); 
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
            
            <div className="fixed z-[999] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[720px] bg-[#3c3c3c] shadow-2xl rounded-[20px] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-white/5">
                
                {/* Header (Matching Provided UI) */}
                <div className="bg-[#2c2c2c] px-6 py-5 flex justify-between items-start shrink-0 relative border-b border-white/5">
                    <button onClick={onClose} className="absolute top-4 right-4 text-white/30 hover:text-white/60 transition-colors">
                        <X size={18} />
                    </button>

                    <div className="flex flex-col gap-3">
                        {/* Row 1: DP and Group Info */}
                        <div className="flex items-center gap-3">
                            {groupDp ? (
                                <img src={groupDp} className="w-[52px] h-[52px] rounded-full object-cover shrink-0 shadow-md" />
                            ) : (
                                <div className="w-[52px] h-[52px] rounded-full bg-[#d1d5db] shrink-0 shadow-md flex items-center justify-center text-gray-500 font-medium">
                                    {(localGroup?.name || group.name || 'G').charAt(0).toUpperCase()}
                                </div>
                            )}
                            
                            <div className="flex items-center gap-2">
                                <span className="text-white text-[17px] tracking-wide font-normal">
                                    Group: {localGroup?.name || group.name}
                                </span>
                                <button 
                                    onClick={() => setShowMembersList(true)}
                                    className="bg-black text-[#e5e5e5] text-[11px] px-3.5 py-1 rounded-full hover:bg-black/70 transition-colors shadow-sm"
                                >
                                    {localGroup?.members?.length || group.members?.length || 0} members
                                </button>
                            </div>
                        </div>
                        
                        {/* Row 2: Search Bar */}
                        <div className="relative">
                            <input 
                                type="text"
                                placeholder="Search the group..."
                                className="w-[280px] bg-[#5c5c5c] text-white/90 text-xs placeholder-white/50 text-center py-2 px-4 rounded-full outline-none border border-transparent focus:border-white/20 transition-all shadow-inner"
                            />
                        </div>
                    </div>

                    {/* Podium right */}
                    <div className="flex items-end gap-1.5 pb-1 mr-6">
                        <div className="flex flex-col items-center gap-1">
                            <div className="w-[22px] h-[22px] bg-[#d1d5db] rounded-full shadow-sm" />
                            <div className="w-6 h-8 bg-[#d1d5db] rounded-t-md shadow-sm" />
                        </div>
                        <div className="flex flex-col items-center gap-1">
                            <div className="w-[22px] h-[22px] bg-[#d1d5db] rounded-full shadow-sm" />
                            <div className="w-[28px] h-12 bg-[#eab308] rounded-t-md shadow-sm" />
                        </div>
                        <div className="flex flex-col items-center gap-1">
                            <div className="w-[22px] h-[22px] bg-[#d1d5db] rounded-full shadow-sm" />
                            <div className="w-6 h-5 bg-[#d97706] rounded-t-md shadow-sm" />
                        </div>
                    </div>
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-y-auto p-6 flex flex-col relative">
                    
                    {/* Members List Modal Overlay */}
                    {showMembersList && (
                        <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-in fade-in">
                            <div className="bg-[#2c2c2c] w-full max-w-sm rounded-xl border border-white/10 shadow-2xl flex flex-col overflow-hidden">
                                <div className="flex justify-between items-center p-4 border-b border-white/5 bg-white/5">
                                    <h3 className="text-white/90 font-medium">Group Members</h3>
                                    <button onClick={() => setShowMembersList(false)} className="text-white/40 hover:text-white transition-colors">
                                        <X size={18} />
                                    </button>
                                </div>
                                <div className="p-2 flex flex-col overflow-y-auto max-h-[320px]">
                                    {localGroup?.members?.map(id => (
                                        <div key={id} className="flex items-center gap-3 p-2 hover:bg-white/5 rounded-lg transition-colors">
                                            {memberDps[id] ? (
                                                <img src={memberDps[id]} className="w-10 h-10 rounded-full object-cover shadow-sm" />
                                            ) : (
                                                <div className="w-10 h-10 bg-white/10 rounded-full shrink-0 shadow-sm" />
                                            )}
                                            <span className="text-white/80 text-sm font-medium">{memberNames[id] || id}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Pending Diff Confirmation */}
                    {pendingDiff && (
                        <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center animate-in fade-in">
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
                        <div className="flex flex-col flex-1">
                            {/* Actions */}
                            <div className="grid grid-cols-2 gap-3 mb-8">
                                <button className="py-3 px-4 bg-white/5 hover:bg-white/10 text-white/80 font-medium text-sm rounded-xl transition-all flex flex-col items-center justify-center gap-1 border border-white/10">
                                    <Bell size={18} className="text-emerald-400" />
                                    Add Notice
                                </button>
                                <button className="py-3 px-4 bg-white/5 hover:bg-white/10 text-white/80 font-medium text-sm rounded-xl transition-all flex flex-col items-center justify-center gap-1 border border-white/10">
                                    <Link2 size={18} className="text-blue-400" />
                                    Add Resource
                                </button>
                                <button 
                                    onClick={() => setShowEditor(true)}
                                    className="col-span-2 py-3 px-4 bg-white/5 hover:bg-white/10 text-white/80 font-medium text-sm rounded-xl transition-all flex items-center justify-center gap-2 border border-white/10"
                                >
                                    <Edit3 size={16} className="text-purple-400" />
                                    Edit Syllabus
                                </button>
                            </div>

                            {/* Recent Activities */}
                            <div className="flex flex-col gap-3">
                                <h3 className="text-xs font-bold text-white/40 uppercase tracking-wider flex items-center gap-2">
                                    <Clock size={14} />
                                    Recent Activities
                                </h3>
                                
                                {loadingData ? (
                                    <div className="flex items-center justify-center py-6">
                                        <Loader2 size={20} className="text-white/30 animate-spin" />
                                    </div>
                                ) : activities.length === 0 ? (
                                    <p className="text-xs text-white/30 italic">No recent activities.</p>
                                ) : (
                                    <div className="flex flex-col gap-2 pb-4">
                                        {activities.map((act) => {
                                            const date = new Date(act.timestamp);
                                            const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                            const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
                                            
                                            return (
                                                <div key={act.timestamp} className="bg-[#2c2c2c] border border-white/5 rounded-xl px-4 py-3 flex flex-col gap-1.5 shadow-sm">
                                                    <span className="text-[10px] text-white/40 font-mono">
                                                        {dateStr} at {timeStr}
                                                    </span>
                                                    <span className="text-sm text-white/80 leading-snug">
                                                        {formatActivity(act, userNames)}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </>
    );
};

export default GroupInterface;
