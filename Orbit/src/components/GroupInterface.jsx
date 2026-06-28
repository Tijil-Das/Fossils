import React, { useState, useEffect, useRef } from 'react';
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
    const [notices, setNotices] = useState([]);
    const [currentNoticeIndex, setCurrentNoticeIndex] = useState(0);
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

    // Draggable and Resizable state — kept in refs to avoid re-renders during drag
    const getInitialPrefs = () => {
        try {
            const saved = localStorage.getItem('orbit_group_panel_prefs');
            if (saved) {
                const parsed = JSON.parse(saved);
                const hasPos = parsed.position && typeof parsed.position.x === 'number';
                const hasDim = parsed.dimensions && typeof parsed.dimensions.w === 'number';
                return {
                    x: hasPos ? parsed.position.x : null,
                    y: hasPos ? parsed.position.y : null,
                    w: hasDim ? parsed.dimensions.w : 477,
                    h: hasDim ? parsed.dimensions.h : 540,
                };
            }
        } catch (e) {}
        return { x: null, y: null, w: 477, h: 540 };
    };

    const initPrefs = getInitialPrefs();
    // These refs hold the live geometry during drag/resize (no re-renders)
    const liveX = useRef(initPrefs.x);
    const liveY = useRef(initPrefs.y);
    const liveW = useRef(initPrefs.w);
    const liveH = useRef(initPrefs.h);
    // React state only for initial render and persisting after interaction ends
    const [position, setPosition] = useState({ x: initPrefs.x, y: initPrefs.y });
    const [dimensions, setDimensions] = useState({ w: initPrefs.w, h: initPrefs.h });
    const panelRef = useRef(null);
    const dragRef = useRef(null); // { startX, startY, initialX, initialY }
    const resizeRef = useRef(null); // { startX, startY, startW, startH, startPosX, startPosY, edge }
    const layoutRef = useRef({ pos: position, dim: dimensions });

    useEffect(() => {
        layoutRef.current = { pos: position, dim: dimensions };
    }, [position, dimensions]);

    // Helper: apply geometry directly to DOM
    const applyGeometry = (x, y, w, h) => {
        const el = panelRef.current;
        if (!el) return;
        el.style.transition = 'none'; // Disables any CSS transitions for snappy dragging
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        el.style.transform = 'none';
    };

    // Position default bottom right on first load
    useEffect(() => {
        if (liveX.current === null || liveY.current === null) {
            const w = liveW.current;
            const h = liveH.current;
            const defaultX = Math.max(0, window.innerWidth - w - 24);
            const defaultY = Math.max(0, window.innerHeight - h - 24);
            liveX.current = defaultX;
            liveY.current = defaultY;
            setPosition({ x: defaultX, y: defaultY });
            applyGeometry(defaultX, defaultY, w, h);
        }
    }, []);

    // Drag handlers — no setState during move
    const handlePointerDown = (e) => {
        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('select') || e.target.closest('.no-drag')) return;
        dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            initialX: liveX.current ?? (window.innerWidth - liveW.current - 24),
            initialY: liveY.current ?? (window.innerHeight - liveH.current - 24),
        };
        e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e) => {
        if (!dragRef.current) return;
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        const w = liveW.current;
        const h = liveH.current;
        const newX = Math.max(0, Math.min(dragRef.current.initialX + dx, window.innerWidth - w));
        const newY = Math.max(0, Math.min(dragRef.current.initialY + dy, window.innerHeight - h));
        liveX.current = newX;
        liveY.current = newY;
        applyGeometry(newX, newY, w, h);
    };

    const handlePointerUp = (e) => {
        if (!dragRef.current) return;
        dragRef.current = null;
        if (panelRef.current) panelRef.current.style.transition = ''; // Restore transition
        const pos = { x: liveX.current, y: liveY.current };
        const dim = { w: liveW.current, h: liveH.current };
        setPosition(pos);
        setDimensions(dim);
        try { localStorage.setItem('orbit_group_panel_prefs', JSON.stringify({ position: pos, dimensions: dim })); } catch(_) {}
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch(_) {}
    };

    // Resize handlers — no setState during move
    const handleResizeDown = (e, edge) => {
        const posX = liveX.current ?? (window.innerWidth - liveW.current - 24);
        const posY = liveY.current ?? (window.innerHeight - liveH.current - 24);
        resizeRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            startW: liveW.current,
            startH: liveH.current,
            startPosX: posX,
            startPosY: posY,
            edge
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.stopPropagation();
    };

    const handleResizeMove = (e) => {
        if (!resizeRef.current) return;
        const dx = e.clientX - resizeRef.current.startX;
        const dy = e.clientY - resizeRef.current.startY;
        const { edge, startW, startH, startPosX, startPosY } = resizeRef.current;
        let newW = startW;
        let newH = startH;
        let newX = startPosX;
        let newY = startPosY;
        const MIN_W = 470;
        const MIN_H = 470;
        
        if (edge.includes('e')) newW = Math.max(MIN_W, startW + dx);
        if (edge.includes('s')) newH = Math.max(MIN_H, startH + dy);
        if (edge.includes('w')) {
            const possibleW = startW - dx;
            newW = Math.max(MIN_W, possibleW);
            newX = startPosX + (startW - newW);
        }
        if (edge.includes('n')) {
            const possibleH = startH - dy;
            newH = Math.max(MIN_H, possibleH);
            newY = startPosY + (startH - newH);
        }
        newX = Math.max(0, newX);
        newY = Math.max(0, newY);
        if (newX + newW > window.innerWidth) newW = window.innerWidth - newX;
        if (newY + newH > window.innerHeight) newH = window.innerHeight - newY;
        liveX.current = newX;
        liveY.current = newY;
        liveW.current = newW;
        liveH.current = newH;
        applyGeometry(newX, newY, newW, newH);
    };

    const handleResizeUp = (e) => {
        if (!resizeRef.current) return;
        resizeRef.current = null;
        if (panelRef.current) panelRef.current.style.transition = ''; // Restore transition
        const pos = { x: liveX.current, y: liveY.current };
        const dim = { w: liveW.current, h: liveH.current };
        setPosition(pos);
        setDimensions(dim);
        try { localStorage.setItem('orbit_group_panel_prefs', JSON.stringify({ position: pos, dimensions: dim })); } catch(_) {}
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch(_) {}
    };


    // Handle window resize bounds
    useEffect(() => {
        const handleWindowResize = () => {
            const { pos, dim } = layoutRef.current;
            if (pos.x === null || pos.y === null) return;
            let newW = dim.w;
            let newH = dim.h;
            if (newW > window.innerWidth - 16) newW = Math.max(470, window.innerWidth - 16);
            if (newH > window.innerHeight - 16) newH = Math.max(470, window.innerHeight - 16);
            let newX = pos.x;
            let newY = pos.y;
            if (newX + newW > window.innerWidth - 8) newX = window.innerWidth - newW - 8;
            if (newY + newH > window.innerHeight - 8) newY = window.innerHeight - newH - 8;
            if (newX < 8) newX = 8;
            if (newY < 8) newY = 8;
            if (newW !== dim.w || newH !== dim.h) setDimensions({ w: newW, h: newH });
            if (newX !== pos.x || newY !== pos.y) setPosition({ x: newX, y: newY });
        };
        window.addEventListener('resize', handleWindowResize);
        return () => window.removeEventListener('resize', handleWindowResize);
    }, []);

    const renderResizeHandles = () => {
        const handleClasses = "absolute z-50 opacity-0 transition-opacity hover:opacity-100 hover:bg-blue-500/50";
        return (
            <>
                <div className={`${handleClasses} top-0 left-2 right-2 h-2 cursor-n-resize`} onPointerDown={e => handleResizeDown(e, 'n')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} bottom-0 left-2 right-2 h-2 cursor-s-resize`} onPointerDown={e => handleResizeDown(e, 's')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} left-0 top-2 bottom-2 w-2 cursor-w-resize`} onPointerDown={e => handleResizeDown(e, 'w')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} right-0 top-2 bottom-2 w-2 cursor-e-resize`} onPointerDown={e => handleResizeDown(e, 'e')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} top-0 left-0 w-3 h-3 cursor-nw-resize`} onPointerDown={e => handleResizeDown(e, 'nw')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} top-0 right-0 w-3 h-3 cursor-ne-resize`} onPointerDown={e => handleResizeDown(e, 'ne')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} bottom-0 left-0 w-3 h-3 cursor-sw-resize`} onPointerDown={e => handleResizeDown(e, 'sw')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} bottom-0 right-0 w-3 h-3 cursor-se-resize`} onPointerDown={e => handleResizeDown(e, 'se')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
            </>
        );
    };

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

            const noticeList = await window.electron.invoke('get-group-notices', group.groupId);
            
            // Filter local active notices as backup in case delete didn't run recently
            const activeNotices = (noticeList || []).filter(n => !n.expiration || n.expiration > Date.now());
            setNotices(activeNotices);

            const uIds = new Set(acts.map(a => a.userId));
            activeNotices.forEach(n => uIds.add(n.userId));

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
        <div 
            ref={panelRef}
            style={{
                left: position.x !== null ? `${position.x}px` : '50%',
                top: position.y !== null ? `${position.y}px` : '50%',
                transform: position.x !== null ? 'none' : 'translate(-50%, -50%)',
                width: `${dimensions.w}px`,
                height: `${dimensions.h}px`,
            }}
            className="fixed z-[999] bg-[#3c3c3c] shadow-2xl rounded-[20px] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-white/5"
        >
            
            {/* Header (Matching Provided UI) */}
            <div 
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{ cursor: 'grab' }}
                className="bg-[#2c2c2c] px-6 py-3 flex justify-between items-start shrink-0 relative border-b border-white/5 select-none"
            >
                <div className="flex flex-col gap-2.5">
                    {/* Row 1: DP and Group Info */}
                    <div className="flex items-center gap-3">
                        {groupDp ? (
                            <img src={groupDp} className="w-11 h-11 rounded-full object-cover shrink-0 shadow-md" />
                        ) : (
                            <div className="w-11 h-11 rounded-full bg-[#d1d5db] shrink-0 shadow-md flex items-center justify-center text-gray-500 font-medium text-sm">
                                {(localGroup?.name || group.name || 'G').charAt(0).toUpperCase()}
                            </div>
                        )}
                        
                        <div className="flex items-center gap-2">
                            <span className="text-white text-[16px] tracking-wide font-normal">
                                Group: {localGroup?.name || group.name}
                            </span>
                            <button 
                                onClick={() => setShowMembersList(true)}
                                onPointerDown={e => e.stopPropagation()}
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
                            onPointerDown={e => e.stopPropagation()}
                            className="w-[280px] bg-[#5c5c5c] text-white/90 text-xs placeholder-white/50 text-center py-1.5 px-4 rounded-full outline-none border border-transparent focus:border-white/20 transition-all shadow-inner"
                        />
                    </div>
                </div>

                {/* Podium right */}
                <div className="flex items-end gap-1.5 pb-1 mr-2 no-drag" onPointerDown={e => e.stopPropagation()}>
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
                        <div className="w-6 h-10 bg-[#d1d5db] rounded-t-md shadow-sm" />
                    </div>
                </div>
            </div>

            {/* Scrollable Container (Fills remaining height) */}
            <div className="flex-1 overflow-y-auto p-6 bg-[#323232]">
                {!showMembersList && notices.length > 0 && (
                    <div className="mb-6 rounded-2xl overflow-hidden border border-blue-500/30 flex flex-col shadow-lg shadow-blue-500/10 shrink-0">
                        {/* Notice Header */}
                        <div className="bg-blue-900/80 px-4 py-2.5 flex justify-between items-center border-b border-blue-500/30">
                            <span className="text-white font-semibold text-sm truncate" style={{ maxWidth: '300px' }}>
                                {notices[currentNoticeIndex].heading}
                            </span>
                            <div className="flex items-center gap-2 bg-black/30 rounded-full px-2 py-1 text-xs text-blue-200">
                                <button 
                                    onClick={() => setCurrentNoticeIndex(prev => prev > 0 ? prev - 1 : notices.length - 1)}
                                    className="hover:text-white transition-colors p-0.5"
                                >
                                    &lt;
                                </button>
                                <span className="font-mono">{currentNoticeIndex + 1}/{notices.length}</span>
                                <button 
                                    onClick={() => setCurrentNoticeIndex(prev => prev < notices.length - 1 ? prev + 1 : 0)}
                                    className="hover:text-white transition-colors p-0.5"
                                >
                                    &gt;
                                </button>
                            </div>
                        </div>
                        {/* Notice Body */}
                        <div className="bg-blue-500/10 px-4 py-4 min-h-[100px] flex flex-col justify-between">
                            <p className="text-white/80 text-sm mb-4 break-words whitespace-pre-wrap">
                                {notices[currentNoticeIndex].body}
                            </p>
                            <div className="flex justify-between items-center mt-auto">
                                <span className="text-[10px] text-blue-300/60 font-mono flex items-center gap-1">
                                    <Clock size={10} /> 
                                    {new Date(notices[currentNoticeIndex].timestamp).toLocaleString()}
                                </span>
                                <span className="text-[11px] text-blue-300/80 font-medium tracking-wide">
                                    -{userNames[notices[currentNoticeIndex].userId] || notices[currentNoticeIndex].userId} orBit
                                </span>
                            </div>
                        </div>
                    </div>
                )}

                {showMembersList ? (
                    <div className="flex flex-col gap-4">
                        <div className="flex justify-between items-center">
                            <h3 className="text-white/90 font-medium">Group Members</h3>
                            <button onClick={() => setShowMembersList(false)} className="text-white/40 hover:text-white transition-colors">
                                Back to Syllabus
                            </button>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            {localGroup?.members?.map(id => (
                                <div key={id} className="bg-[#2c2c2c] border border-white/5 rounded-2xl p-4 flex items-center gap-3">
                                    {memberDps[id] ? (
                                        <img src={memberDps[id]} className="w-9 h-9 rounded-full object-cover shrink-0 shadow-md" />
                                    ) : (
                                        <div className="w-9 h-9 rounded-full bg-[#3c3c3c] shrink-0 shadow-md flex items-center justify-center text-white/40 text-xs">
                                            {id.slice(0,2).toUpperCase()}
                                        </div>
                                    )}
                                    <div className="flex flex-col overflow-hidden">
                                        <span className="text-sm font-semibold truncate text-white/90">
                                            {memberNames[id] || id}
                                        </span>
                                        <span className="text-[10px] text-white/30 font-mono truncate">
                                            ID: {id}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col gap-8">
                        {/* Current Syllabus Tracker */}
                        <div className="flex flex-col gap-4">
                            <div className="flex justify-between items-center">
                                <h3 className="text-xs font-bold text-white/40 uppercase tracking-wider">
                                    Current Syllabus
                                </h3>
                                <span className="text-[10px] text-emerald-400 font-medium bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/20">
                                    Active
                                </span>
                            </div>

                            {syllabus?.subjects?.length === 0 ? (
                                <div className="border border-white/5 bg-[#2c2c2c] rounded-2xl p-8 text-center">
                                    <p className="text-sm text-white/40">No syllabus loaded for this group.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-4">
                                    {syllabus.subjects.map((subj) => (
                                        <div key={subj.name} className="border border-white/5 bg-[#2c2c2c] rounded-2xl p-5 shadow-sm">
                                            <h4 className="text-sm font-bold text-white/90 mb-3 tracking-wide">
                                                {subj.name}
                                            </h4>
                                            
                                            {subj.chapters?.length === 0 ? (
                                                <p className="text-xs text-white/30 italic">No chapters in this subject.</p>
                                            ) : (
                                                <div className="flex flex-wrap gap-2">
                                                    {subj.chapters.map((chap) => (
                                                        <span key={chap} className="bg-white/5 border border-white/5 text-white/70 px-3 py-1.5 rounded-xl text-xs font-medium tracking-wide">
                                                            {chap}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Editor Trigger Overlay if active */}
                        {showEditor && (
                            <div className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-sm p-4 animate-in fade-in flex items-center justify-center">
                                <div className="relative w-full max-w-sm h-[70vh] min-h-[550px] max-h-[800px]">
                                    <button 
                                        onClick={() => setShowEditor(false)}
                                        className="absolute -top-12 right-0 p-2 text-white/50 hover:text-white bg-white/5 hover:bg-white/10 rounded-full transition-colors"
                                    >
                                        <X size={20} />
                                    </button>
                                    <SyllabusEditor 
                                        initialSyllabus={syllabus}
                                        onSave={handleEditorDone}
                                    />
                                </div>
                            </div>
                        )}

                        {/* Diff Confirmation Overlay if active */}
                        {pendingDiff && (
                            <div className="fixed inset-0 z-[1001] bg-black/90 backdrop-blur-md p-6 flex items-center justify-center animate-in fade-in">
                                <div className="bg-[#18181b] border border-white/10 p-6 rounded-3xl w-full max-w-sm shadow-2xl flex flex-col gap-6">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                                            <Bell size={20} className="text-emerald-400" />
                                        </div>
                                        <div className="flex flex-col">
                                            <span className="font-bold text-white text-base">Verify Updates</span>
                                            <span className="text-xs text-white/40">These changes will sync to everyone</span>
                                        </div>
                                    </div>

                                    <div className="bg-white/5 border border-white/5 p-4 rounded-2xl flex flex-col gap-2">
                                        <span className="text-xs font-semibold text-white/40 uppercase tracking-wider">
                                            System Log Preview
                                        </span>
                                        <p className="text-sm text-white/90 leading-relaxed font-medium">
                                            {formatActivity({
                                                userId: currentUserId,
                                                code: pendingDiff.code,
                                                meta: pendingDiff.meta
                                            }, userNames)}
                                        </p>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <button 
                                            disabled={isUpdating}
                                            onClick={() => { setPendingSyllabus(null); setPendingDiff(null); }}
                                            className="py-3 px-4 rounded-xl bg-white/5 hover:bg-white/10 text-white font-semibold text-sm transition-all border border-white/10"
                                        >
                                            Discard
                                        </button>
                                        <button 
                                            disabled={isUpdating}
                                            onClick={confirmUpdate}
                                            className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center"
                                        >
                                            {isUpdating ? <Loader2 size={16} className="animate-spin" /> : "Confirm"}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Actions Quick Grid */}
                        <div className="grid grid-cols-3 gap-3">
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
            {renderResizeHandles()}
        </div>
    );
};

export default GroupInterface;
