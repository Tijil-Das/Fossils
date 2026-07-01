import React, { useState, useEffect, useRef } from 'react';
import { X, Bell, Link2, Edit3, Loader2, Clock, ChevronLeft, ChevronRight, FileText, Plus, Shield, Lock, UserPlus, UserMinus, Check, Pencil, Users, Home } from 'lucide-react';
import { CustomAuth } from '../utils/CustomAuth';
import SyllabusEditor from './SyllabusEditor';
import UserFinder from './UserFinder';
import ProfilePictureCropper from './ProfilePictureCropper';
import GroupResourceViewer from './GroupResourceViewer';
import { getWallClockTime } from '../wallClock.js';

const computeSyllabusDiff = (oldSyl, newSyl) => {
    let addedSubjects = 0;
    let addedChaptersToExisting = 0;
    let addedChaptersToNew = 0;
    let removedSubjects = 0;
    let removedChapters = 0;
    let lastAddedSubjectName = '';
    let lastAddedChapterName = '';
    let subjectsWithAddedChapters = new Set();

    const oldSubjMap = {};
    if (oldSyl && oldSyl.subjects) {
        oldSyl.subjects.forEach(s => oldSubjMap[s.name] = s.chapters || []);
    }

    const newSubjMap = {};
    if (newSyl && newSyl.subjects) {
        newSyl.subjects.forEach(newSubj => {
            newSubjMap[newSubj.name] = newSubj.chapters || [];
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

    if (oldSyl && oldSyl.subjects) {
        oldSyl.subjects.forEach(oldSubj => {
            if (!newSubjMap[oldSubj.name]) {
                removedSubjects++;
            } else {
                const newChaps = new Set(newSubjMap[oldSubj.name]);
                oldSubj.chapters?.forEach(c => {
                    if (!newChaps.has(c)) {
                        removedChapters++;
                    }
                });
            }
        });
    }

    const totalChaptersAdded = addedChaptersToExisting + addedChaptersToNew;
    const totalChanges = addedSubjects + totalChaptersAdded + removedSubjects + removedChapters;

    if (totalChanges === 0) return null;
    if (removedSubjects > 0 || removedChapters > 0) {
        if (addedSubjects === 0 && totalChaptersAdded === 0) {
            return { code: '60.7', meta: { removedSubj: removedSubjects, removedChap: removedChapters } };
        }
        return { code: '60.8', meta: {} }; // complex update
    }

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

    switch (act.code) {
        case '10.1': return `${name} changed the group name from '${meta.old_name}' to '${meta.new_name}'`;
        case '10.2': return `${name} changed the group profile picture`;
        case '10.3': return `${name} changed the group name and profile picture`;
        case '10.4': return `${name} added member(s) to the group`;
        case '10.5': return `${name} removed member(s) from the group`;
        case '50.3': return `${name} posted a new notice`;
        case '60.1': return `${name} added ${meta.count} chapters to ${meta.subject}`;
        case '60.2': return `${name} added ${meta.count} chapters to ${meta.subjCount} subjects`;
        case '60.3': return `${name} added a chapter '${meta.chapter}' to ${meta.subject}`;
        case '60.4': return `${name} added ${meta.count} subjects`;
        case '60.5': return `${name} added a subject: ${meta.subject}`;
        case '60.6': return `${name} added ${meta.subjCount} subjects and ${meta.chapCount} chapters`;
        case '60.7': return `${name} removed items from the syllabus`;
        case '60.8': return `${name} updated the syllabus`;
        default: return `${name} made an update.`;
    }
};

const GroupInterface = ({ group, onClose, authProfile }) => {
    if (!group) return null;

    const [localGroup, setLocalGroup] = useState(group);
    const [syllabus, setSyllabus] = useState({ subjects: [] });
    const [selectedSyllabusSubj, setSelectedSyllabusSubj] = useState(null);
    const [activities, setActivities] = useState([]);
    const [notices, setNotices] = useState([]);
    const [currentNoticeIndex, setCurrentNoticeIndex] = useState(0);
    const [userNames, setUserNames] = useState({});
    const [loadingData, setLoadingData] = useState(true);

    const [showNoticeModal, setShowNoticeModal] = useState(false);
    const [noticeHeading, setNoticeHeading] = useState('');
    const [noticeBody, setNoticeBody] = useState('');
    const [noticeExpiration, setNoticeExpiration] = useState('');

    const [showEditor, setShowEditor] = useState(false);
    const [pendingSyllabus, setPendingSyllabus] = useState(null);
    const [pendingDiff, setPendingDiff] = useState(null);
    const [isUpdating, setIsUpdating] = useState(false);

    // Members list modal state
    const [showMembersList, setShowMembersList] = useState(false);
    const [memberNames, setMemberNames] = useState({});
    const [memberShortCodes, setMemberShortCodes] = useState({});
    const [memberDps, setMemberDps] = useState({});
    const [groupDp, setGroupDp] = useState(null);

    // Resources View state
    const [showResourcesView, setShowResourcesView] = useState(false);
    const [groupResources, setGroupResources] = useState([]);
    const [resourceViewMode, setResourceViewMode] = useState('Syllabus');
    const [selectedSubject, setSelectedSubject] = useState(null);
    const [selectedChapter, setSelectedChapter] = useState(null);
    const tabsScrollRef = useRef(null);
    const [activeHeaderSection, setActiveHeaderSection] = useState('Home');
    const [showAddDropdown, setShowAddDropdown] = useState(false);

    // Resources Upload state
    const [showResourceUpload, setShowResourceUpload] = useState(false);
    const [uploadResName, setUploadResName] = useState('');
    const [uploadResType, setUploadResType] = useState('file'); // 'file' | 'link'
    const [uploadResFile, setUploadResFile] = useState(null);
    const [uploadResLink, setUploadResLink] = useState('');
    const [uploadResIsClasswork, setUploadResIsClasswork] = useState(false);
    const [uploadResChapter, setUploadResChapter] = useState('');
    const [isUploadingRes, setIsUploadingRes] = useState(false);

    // Settings page state
    const [settingsChecking, setSettingsChecking] = useState(false);   // spinner for quick Turso fetch
    const [settingsFreshInfo, setSettingsFreshInfo] = useState(null);   // fresh data from Turso
    const [settingsEditMode, setSettingsEditMode] = useState(null);     // null | 'edit-profile' | 'add-member' | 'remove-member'
    const [settingsPermDenied, setSettingsPermDenied] = useState(null); // null | { action, adminId, adminName }
    const [showSeeHowBox, setShowSeeHowBox] = useState(false);
    const [editGroupName, setEditGroupName] = useState('');
    const [editGroupDp, setEditGroupDp] = useState(null);
    const [showDpCropper, setShowDpCropper] = useState(false);
    const [isSavingProfile, setIsSavingProfile] = useState(false);
    const [removeSelections, setRemoveSelections] = useState(new Set());
    const [isUpdatingMembers, setIsUpdatingMembers] = useState(false);
    const [showAddMemberFinder, setShowAddMemberFinder] = useState(false);
    const [settingsMemberNames, setSettingsMemberNames] = useState({});
    const [settingsMemberShortCodes, setSettingsMemberShortCodes] = useState({});
    const [settingsMemberDps, setSettingsMemberDps] = useState({});
    const [adminToggles, setAdminToggles] = useState({
        canJoin: !!localGroup?.canOthJoinOth,
        canRem: !!localGroup?.canOthRemOth,
        canChng: !!localGroup?.canOthChngGrpNamAndDp
    });
    const [isSavingToggles, setIsSavingToggles] = useState(false);

    // Resource viewer state
    const [viewingResource, setViewingResource] = useState(null);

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
        } catch (e) { }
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
    const dropdownRef = useRef(null);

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

    // Position constraint on load + window resize handler
    useEffect(() => {
        const constrainGeometry = () => {
            const w = liveW.current;
            const h = liveH.current;
            let x = liveX.current;
            let y = liveY.current;

            if (x === null || y === null) {
                x = Math.max(0, window.innerWidth - w - 24);
                y = Math.max(0, window.innerHeight - h - 24);
            } else {
                x = Math.max(0, Math.min(x, window.innerWidth - w));
                y = Math.max(0, Math.min(y, window.innerHeight - h));
            }

            liveX.current = x;
            liveY.current = y;
            setPosition({ x, y });
            applyGeometry(x, y, w, h);
        };

        constrainGeometry();

        window.addEventListener('resize', constrainGeometry);
        return () => window.removeEventListener('resize', constrainGeometry);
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
        try { localStorage.setItem('orbit_group_panel_prefs', JSON.stringify({ position: pos, dimensions: dim })); } catch (_) { }
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (_) { }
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
        try { localStorage.setItem('orbit_group_panel_prefs', JSON.stringify({ position: pos, dimensions: dim })); } catch (_) { }
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (_) { }
    };


    // Handle clicking outside the dropdown to close it
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setShowAddDropdown(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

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

    // ── Group Settings View ───────────────────────────────────────────────────
    const renderSettingsView = () => {
        const currentInfo = settingsFreshInfo || localGroup;
        const isAdmin = (currentInfo?.currAdmId || localGroup?.currAdmId) === currentUserId;
        const adminId = currentInfo?.currAdmId || localGroup?.currAdmId;
        const currentMembers = currentInfo?.members || localGroup?.members || [];
        const currentName = currentInfo?.name || localGroup?.name || group.name;

        // Quick-fetch + open a settings action
        const openAction = async (action) => {
            setSettingsPermDenied(null);
            setSettingsChecking(true);
            let fresh = null;
            try {
                if (window.electron) {
                    const res = await window.electron.invoke('quick-fetch-group-info', group.groupId);
                    if (res.success) {
                        fresh = res;
                        setSettingsFreshInfo(res);
                        setAdminToggles({
                            canJoin: !!res.canOthJoinOth,
                            canRem: !!res.canOthRemOth,
                            canChng: !!res.canOthChngGrpNamAndDp
                        });
                    }
                }
            } catch (_) { }
            setSettingsChecking(false);

            const info = fresh || localGroup;
            const admId = info?.currAdmId || adminId;
            const isCurrAdmin = admId === currentUserId;

            if (action === 'edit-profile') {
                const allowed = isCurrAdmin || !!(info?.canOthChngGrpNamAndDp ?? localGroup?.canOthChngGrpNamAndDp);
                if (!allowed) {
                    // Fetch admin name
                    let admName = admId;
                    if (window.electron) {
                        try {
                            const nm = await window.electron.invoke('fetch-user-names', [admId]);
                            if (nm && nm[admId]) admName = nm[admId];
                        } catch (_) { }
                    }
                    setSettingsPermDenied({ action, adminId: admId, adminName: admName });
                    return;
                }
                setEditGroupName(currentName);
                setEditGroupDp(null);
                setSettingsEditMode('edit-profile');
            } else if (action === 'add-member') {
                const allowed = isCurrAdmin || !!(info?.canOthJoinOth ?? localGroup?.canOthJoinOth);
                if (!allowed) {
                    let admName = admId;
                    if (window.electron) {
                        try {
                            const nm = await window.electron.invoke('fetch-user-names', [admId]);
                            if (nm && nm[admId]) admName = nm[admId];
                        } catch (_) { }
                    }
                    setSettingsPermDenied({ action, adminId: admId, adminName: admName });
                    return;
                }
                setShowAddMemberFinder(true);
            } else if (action === 'remove-member') {
                const allowed = isCurrAdmin || !!(info?.canOthRemOth ?? localGroup?.canOthRemOth);
                if (!allowed) {
                    let admName = admId;
                    if (window.electron) {
                        try {
                            const nm = await window.electron.invoke('fetch-user-names', [admId]);
                            if (nm && nm[admId]) admName = nm[admId];
                        } catch (_) { }
                    }
                    setSettingsPermDenied({ action, adminId: admId, adminName: admName });
                    return;
                }
                setRemoveSelections(new Set());
                setSettingsEditMode('remove-member');
            }
        };

        const handleSaveProfile = async () => {
            if (!editGroupName.trim()) return;
            setIsSavingProfile(true);
            try {
                const utcDateStr = await getWallClockTime();
                const utcTimestamp = new Date(utcDateStr).getTime();
                const res = await window.electron.invoke('update-group-profile', {
                    groupId: group.groupId,
                    editorId: currentUserId,
                    newName: editGroupName.trim(),
                    newDpBase64: editGroupDp || undefined,
                    oldName: currentName,
                    utcTimestamp
                });
                if (!res.success) throw new Error(res.error);
                setSettingsEditMode(null);
                await loadGroupData();
            } catch (e) {
                alert('Failed to update profile: ' + e.message);
            } finally {
                setIsSavingProfile(false);
            }
        };

        const handleConfirmRemove = async () => {
            if (removeSelections.size === 0) return;
            setIsUpdatingMembers(true);
            try {
                const removedIds = Array.from(removeSelections);
                const newMemberIds = currentMembers.filter(id => !removeSelections.has(id));
                const utcDateStr = await getWallClockTime();
                const utcTimestamp = new Date(utcDateStr).getTime();
                const res = await window.electron.invoke('update-group-members', {
                    groupId: group.groupId,
                    actorId: currentUserId,
                    newMemberIds,
                    removedIds,
                    utcTimestamp
                });
                if (!res.success) throw new Error(res.error);
                setSettingsEditMode(null);
                setRemoveSelections(new Set());
                await loadGroupData();
            } catch (e) {
                alert('Failed to remove members: ' + e.message);
            } finally {
                setIsUpdatingMembers(false);
            }
        };

        const handleAddMembers = async (selectedUsers) => {
            setShowAddMemberFinder(false);
            if (!selectedUsers || selectedUsers.length === 0) return;
            setIsUpdatingMembers(true);
            try {
                const addedIds = selectedUsers.map(u => u.id || u.short_code || u.userId || u);
                const newMemberIds = [...new Set([...currentMembers, ...addedIds])];
                const utcDateStr = await getWallClockTime();
                const utcTimestamp = new Date(utcDateStr).getTime();
                const res = await window.electron.invoke('update-group-members', {
                    groupId: group.groupId,
                    actorId: currentUserId,
                    newMemberIds,
                    addedIds,
                    utcTimestamp
                });
                if (!res.success) throw new Error(res.error);
                await loadGroupData();
            } catch (e) {
                alert('Failed to add members: ' + e.message);
            } finally {
                setIsUpdatingMembers(false);
            }
        };

        const handleToggleSave = async (key, val) => {
            if (!isAdmin) return;
            const next = { ...adminToggles, [key]: val };
            setAdminToggles(next);
            setIsSavingToggles(true);
            try {
                await window.electron.invoke('update-group-settings', {
                    groupId: group.groupId,
                    canJoin: next.canJoin,
                    canRem: next.canRem,
                    canChng: next.canChng
                });
            } catch (e) {
                console.error('update-group-settings error:', e);
            } finally {
                setIsSavingToggles(false);
            }
        };

        return (
            <div className="flex flex-col gap-5 pb-4">
                {/* ── 1. Profile Block ──────────────────────────────────── */}
                <div className="bg-[#1a1a1f] border border-white/5 rounded-2xl p-4 flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-white/40 uppercase tracking-wider">Group Profile</span>
                        <button
                            onClick={() => openAction('edit-profile')}
                            disabled={settingsChecking}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/8 text-white/60 hover:text-white transition-all text-xs font-medium disabled:opacity-50"
                        >
                            {settingsChecking && settingsEditMode === null && settingsPermDenied === null
                                ? <><Loader2 size={11} className="animate-spin" /><span>Checking...</span></>
                                : <><Pencil size={11} /><span>Edit</span></>}
                        </button>
                    </div>

                    <div className="flex items-center gap-4">
                        {editGroupDp || groupDp ? (
                            <img src={editGroupDp || groupDp} className="w-16 h-16 rounded-full object-cover shrink-0 shadow-md ring-2 ring-white/10" />
                        ) : (
                            <div className="w-16 h-16 rounded-full bg-[#2a2a2f] shrink-0 shadow-md ring-2 ring-white/10 flex items-center justify-center text-white/40 font-bold text-xl">
                                {(currentName || 'G').charAt(0).toUpperCase()}
                            </div>
                        )}
                        <div>
                            <p className="text-white font-semibold text-base tracking-wide">{currentName}</p>
                            <p className="text-white/30 text-xs mt-0.5 font-mono">{currentMembers.length} members</p>
                        </div>
                    </div>

                    {/* Edit Profile Form */}
                    {settingsEditMode === 'edit-profile' && (
                        <div className="flex flex-col gap-3 mt-2 border-t border-white/5 pt-3 animate-in fade-in slide-in-from-top-2 duration-200">
                            {/* DP Picker */}
                            <div className="flex items-center gap-3">
                                <button
                                    onClick={() => setShowDpCropper(true)}
                                    className="w-14 h-14 rounded-full bg-[#111113] border-2 border-dashed border-white/20 hover:border-blue-500/60 flex items-center justify-center text-white/40 hover:text-blue-400 transition-all shrink-0 overflow-hidden relative group"
                                >
                                    {editGroupDp ? (
                                        <>
                                            <img src={editGroupDp} className="w-full h-full object-cover" />
                                            <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                <Pencil size={14} className="text-white" />
                                            </div>
                                        </>
                                    ) : (
                                        <Pencil size={14} />
                                    )}
                                </button>
                                <span className="text-xs text-white/40">Click to change group picture</span>
                            </div>
                            {/* Name Input */}
                            <input
                                type="text"
                                value={editGroupName}
                                onChange={e => setEditGroupName(e.target.value.slice(0, 15))}
                                maxLength={15}
                                placeholder="Group name..."
                                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-all"
                                onPointerDown={e => e.stopPropagation()}
                            />
                            <div className="flex gap-2">
                                <button
                                    onClick={() => { setSettingsEditMode(null); setEditGroupDp(null); }}
                                    className="flex-1 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/60 text-xs font-medium transition-all border border-white/8"
                                >Cancel</button>
                                <button
                                    onClick={handleSaveProfile}
                                    disabled={isSavingProfile}
                                    className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-all shadow-lg shadow-blue-500/20 flex items-center justify-center gap-1.5"
                                >
                                    {isSavingProfile ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                                    {isSavingProfile ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Permission Denied Message */}
                    {settingsPermDenied && (
                        <div className="mt-2 border-t border-white/5 pt-3 animate-in fade-in slide-in-from-top-2 duration-200">
                            <p className="text-sm text-white/70 leading-relaxed">
                                The Admin ({settingsPermDenied.adminName}) has disabled the option to let other members edit group profile picture or group name. You might want to become an administrator{' '}
                                <button
                                    onClick={() => setShowSeeHowBox(true)}
                                    className="text-blue-400 hover:text-blue-300 underline decoration-blue-400/40 transition-colors"
                                >See how</button>.
                            </p>
                            <button
                                onClick={() => setSettingsPermDenied(null)}
                                className="mt-2 text-xs text-white/30 hover:text-white/60 transition-colors"
                            >Dismiss</button>
                            {/* See How Popover */}
                            {showSeeHowBox && (
                                <div className="mt-3 bg-[#111113] border border-blue-500/20 rounded-xl p-4 text-xs text-white/50 leading-relaxed relative">
                                    <button
                                        onClick={() => setShowSeeHowBox(false)}
                                        className="absolute top-2 right-2 text-white/20 hover:text-white/60 transition-colors"
                                    ><X size={13} /></button>
                                    <p className="text-white/30 italic">Information coming soon.</p>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* ── 2. Admin Block ───────────────────────────────────── */}
                <div className="bg-[#1a1a1f] border border-white/5 rounded-2xl px-4 py-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-yellow-500/15 border border-yellow-500/25 flex items-center justify-center shrink-0">
                        <Shield size={14} className="text-yellow-400" />
                    </div>
                    <div>
                        <p className="text-[10px] font-bold text-white/30 uppercase tracking-wider">Group Admin</p>
                        <p className="text-white/90 font-semibold text-sm">
                            {userNames[adminId] || settingsMemberNames[adminId] || adminId || 'Unknown'}
                        </p>
                    </div>
                    {isAdmin && (
                        <span className="ml-auto text-[10px] px-2 py-0.5 rounded-full bg-yellow-500/10 border border-yellow-500/25 text-yellow-400 font-semibold">You</span>
                    )}
                </div>

                {/* ── 3. Members List ─────────────────────────────────── */}
                <div className="bg-[#1a1a1f] border border-white/5 rounded-2xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-white/40 uppercase tracking-wider flex items-center gap-1.5">
                            <Users size={12} />Members
                        </span>
                        <div className="flex items-center gap-2">
                            {/* Add Member */}
                            <button
                                onClick={() => openAction('add-member')}
                                disabled={settingsChecking || isUpdatingMembers}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 text-emerald-400 transition-all text-xs font-medium disabled:opacity-50"
                            >
                                <UserPlus size={12} />
                                {settingsChecking ? '...' : 'Add'}
                            </button>
                            {/* Remove Member */}
                            {settingsEditMode !== 'remove-member' ? (
                                <button
                                    onClick={() => openAction('remove-member')}
                                    disabled={settingsChecking || isUpdatingMembers}
                                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 transition-all text-xs font-medium disabled:opacity-50"
                                >
                                    <UserMinus size={12} />Remove
                                </button>
                            ) : (
                                <button
                                    onClick={handleConfirmRemove}
                                    disabled={removeSelections.size === 0 || isUpdatingMembers}
                                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 border border-red-600 text-white transition-all text-xs font-semibold disabled:opacity-50"
                                >
                                    {isUpdatingMembers ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                                    Confirm
                                </button>
                            )}
                            {settingsEditMode === 'remove-member' && (
                                <button
                                    onClick={() => { setSettingsEditMode(null); setRemoveSelections(new Set()); }}
                                    className="px-2.5 py-1.5 rounded-lg bg-white/5 text-white/40 hover:text-white/70 text-xs transition-all"
                                >Cancel</button>
                            )}
                        </div>
                    </div>

                    {/* Scrollable member rows */}
                    <div className="flex flex-col gap-2 max-h-44 overflow-y-auto pr-1">
                        {currentMembers.map(id => (
                            <div
                                key={id}
                                onClick={() => {
                                    if (settingsEditMode === 'remove-member' && id !== currentUserId) {
                                        setRemoveSelections(prev => {
                                            const next = new Set(prev);
                                            if (next.has(id)) next.delete(id); else next.add(id);
                                            return next;
                                        });
                                    }
                                }}
                                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all ${settingsEditMode === 'remove-member' && id !== currentUserId
                                        ? removeSelections.has(id)
                                            ? 'bg-red-500/15 border border-red-500/30 cursor-pointer'
                                            : 'bg-white/3 border border-white/5 hover:bg-red-500/8 cursor-pointer'
                                        : 'bg-white/3 border border-white/5'
                                    }`}
                            >
                                {settingsEditMode === 'remove-member' && id !== currentUserId && (
                                    <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all ${removeSelections.has(id) ? 'bg-red-500 border-red-500' : 'border-white/20'
                                        }`}>
                                        {removeSelections.has(id) && <Check size={10} className="text-white" />}
                                    </div>
                                )}
                                {settingsMemberDps[id] ? (
                                    <img src={settingsMemberDps[id]} className="w-7 h-7 rounded-full object-cover shrink-0" />
                                ) : (
                                    <div className="w-7 h-7 rounded-full bg-[#111113] shrink-0 flex items-center justify-center text-white/30 text-[10px] font-bold">
                                        {(settingsMemberNames[id] || id || '?').charAt(0).toUpperCase()}
                                    </div>
                                )}
                                <div className="flex flex-col overflow-hidden">
                                    <span className="text-xs font-semibold text-white/85 truncate">
                                        {settingsMemberNames[id] || userNames[id] || id}
                                        {id === currentUserId && <span className="ml-1.5 text-[9px] text-blue-400 font-normal">You</span>}
                                        {id === adminId && <span className="ml-1.5 text-[9px] text-yellow-400 font-normal">Admin</span>}
                                    </span>
                                    <span className="text-[9px] text-white/25 font-mono truncate">{settingsMemberShortCodes[id] || id}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* ── 4. Admin Control Panel ───────────────────────────── */}
                <div className="bg-[#1a1a1f] border border-white/5 rounded-2xl p-4 flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-white/40 uppercase tracking-wider flex items-center gap-1.5">
                            <Shield size={12} />Admin Controls
                        </span>
                        {!isAdmin && (
                            <span className="flex items-center gap-1 text-[10px] text-white/25">
                                <Lock size={10} />Admin only
                            </span>
                        )}
                        {isSavingToggles && <Loader2 size={12} className="text-white/30 animate-spin" />}
                    </div>

                    {[
                        { key: 'canChng', label: 'Others can edit name & DP' },
                        { key: 'canJoin', label: 'Others can add members' },
                        { key: 'canRem', label: 'Others can remove members' }
                    ].map(({ key, label }) => (
                        <div key={key} className="flex items-center justify-between">
                            <span className={`text-sm ${isAdmin ? 'text-white/75' : 'text-white/35'}`}>{label}</span>
                            <button
                                disabled={!isAdmin || isSavingToggles}
                                onClick={() => handleToggleSave(key, !adminToggles[key])}
                                className={`relative w-10 h-5 rounded-full transition-all duration-200 outline-none ${adminToggles[key] ? 'bg-blue-500' : 'bg-white/10'
                                    } ${!isAdmin ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                                    }`}
                            >
                                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-md transition-all duration-200 ${adminToggles[key] ? 'left-5' : 'left-0.5'
                                    }`} />
                            </button>
                        </div>
                    ))}
                </div>
            </div>
        );
    };

    const handleUploadResource = async () => {
        if (!uploadResName.trim()) return alert('Please provide a name');
        if (uploadResType === 'file' && !uploadResFile) return alert('Please select a file');
        if (uploadResType === 'link' && !uploadResLink.trim()) return alert('Please provide a link');

        setIsUploadingRes(true);
        try {
            const session = await CustomAuth.getValidSession();
            const res = await window.electron.invoke('submit-group-resource', {
                groupId: localGroup?.groupId || group?.groupId,
                userId: currentUserId,
                accessToken: session?.access_token || '',
                resourceName: uploadResName,
                type: uploadResType,
                filePath: uploadResType === 'file' ? uploadResFile.filePath : null,
                link: uploadResType === 'link' ? uploadResLink : null,
                chapterId: uploadResChapter || null,
                utcTimestamp: Date.now(),
                isClasswork: uploadResIsClasswork
            });
            if (res && res.success) {
                setShowResourceUpload(false);
                setUploadResName('');
                setUploadResFile(null);
                setUploadResLink('');
                setUploadResChapter('');
                setUploadResIsClasswork(false);
                loadGroupData();
            } else {
                alert(res?.error || 'Failed to upload resource');
            }
        } catch (e) {
            alert('Error: ' + e.message);
        } finally {
            setIsUploadingRes(false);
        }
    };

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

    const renderResourceCard = (res) => (
        <div
            key={res.resId || res.id || res.created_at || Math.random()}
            className="bg-[#1a1a1f] border border-white/5 rounded-xl p-3 flex flex-col gap-2 hover:bg-white/5 transition-all cursor-pointer"
            onClick={() => setViewingResource(res)}
        >
            <div className="flex items-start justify-between">
                <FileText size={20} className="text-blue-400 opacity-80" />
                <span className="text-[9px] text-white/30 font-mono">
                    {new Date(res.timestamp || res.created_at || Date.now()).toLocaleDateString()}
                </span>
            </div>
            <div>
                <h5 className="text-xs font-semibold text-white/90 leading-snug line-clamp-2">{res.resName || res.title || res.name || 'Untitled'}</h5>
                {resourceViewMode !== 'Creator' && (
                    <p className="text-[10px] text-white/40 mt-1 truncate">By {userNames[res.userId || res.publisher_id] || res.userId || 'Unknown'}</p>
                )}
                {res.resType && res.resType !== 'link' && (
                    <span className="text-[9px] text-white/25 uppercase font-mono">{res.resType}</span>
                )}
            </div>
        </div>
    );

    const renderResourcesView = () => {
        let content;
        if (resourceViewMode === 'Syllabus') {
            if (selectedSubject && selectedChapter) {
                const filtered = groupResources.filter(r => (r.metadata?.subject || r.subject) === selectedSubject && (r.metadata?.chapter || r.chapter) === selectedChapter);
                content = (
                    <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-right-4 duration-300">
                        <div className="flex items-center gap-2 mb-2">
                            <button onClick={() => setSelectedChapter(null)} className="text-white/50 hover:text-white transition-colors p-1">
                                <ChevronLeft size={16} />
                            </button>
                            <h4 className="text-sm font-bold text-white/90">{selectedChapter}</h4>
                            <span className="text-xs text-white/40 border border-white/10 px-2 rounded-full">{filtered.length}</span>
                        </div>
                        {filtered.length === 0 ? (
                            <p className="text-xs text-white/30 italic px-4">No resources.</p>
                        ) : (
                            <div className="grid grid-cols-2 gap-3">
                                {filtered.map(res => renderResourceCard(res))}
                            </div>
                        )}
                    </div>
                );
            } else {
                const sylData = syllabus?.subjects || [];
                const subjectsWithResources = sylData.map(subj => {
                    const validChapters = (subj.chapters || []).filter(chap => {
                        return groupResources.some(r => {
                            let rSubj = r.metadata?.subject || r.subject;
                            let rChap = r.metadata?.chapter || r.chapter;
                            if (!rSubj && r.chapterId) {
                                try { const parsed = JSON.parse(r.chapterId); rSubj = parsed.subject; rChap = parsed.chapter; } catch (e) {}
                            }
                            return rSubj === subj.name && rChap === chap;
                        });
                    });
                    return { ...subj, validChapters };
                }).filter(s => s.validChapters.length > 0);

                if (subjectsWithResources.length === 0) {
                    content = <p className="text-xs text-white/40 text-center py-8">No syllabus-mapped resources found.</p>;
                } else {
                    content = (
                        <div className="flex flex-col gap-4">
                            {subjectsWithResources.map(subj => (
                                <div key={subj.name} className="border border-white/5 bg-[#1a1a1f] rounded-2xl p-4 shadow-sm animate-in fade-in">
                                    <h4 className="text-sm font-bold text-white/90 mb-3 tracking-wide">{subj.name}</h4>
                                    <div className="flex flex-col gap-2">
                                        {subj.validChapters.map(chap => {
                                            const count = groupResources.filter(r => {
                                                let rSubj = r.metadata?.subject || r.subject;
                                                let rChap = r.metadata?.chapter || r.chapter;
                                                if (!rSubj && r.chapterId) {
                                                    try { const parsed = JSON.parse(r.chapterId); rSubj = parsed.subject; rChap = parsed.chapter; } catch (e) {}
                                                }
                                                return rSubj === subj.name && rChap === chap;
                                            }).length;
                                            return (
                                                <div
                                                    key={chap}
                                                    onClick={() => { setSelectedSubject(subj.name); setSelectedChapter(chap); }}
                                                    className="flex items-center justify-between bg-white/5 hover:bg-white/10 border border-white/5 rounded-xl px-4 py-2.5 cursor-pointer transition-all group"
                                                >
                                                    <span className="text-xs font-medium text-white/80 group-hover:text-white transition-colors">{chap}</span>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[10px] text-blue-300/80 bg-blue-500/10 px-2 py-0.5 rounded-full border border-blue-500/20">{count} resource{count !== 1 && 's'}</span>
                                                        <ChevronRight size={14} className="text-white/20 group-hover:text-white/60 transition-colors" />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    );
                }
            }
        } else {
            let sortedResources = [...groupResources];

            if (resourceViewMode === 'Date added') {
                sortedResources.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
            } else if (resourceViewMode === 'Name') {
                sortedResources.sort((a, b) => (a.title || a.name || '').localeCompare(b.title || b.name || ''));
            } else if (resourceViewMode === 'Creator') {
                sortedResources.sort((a, b) => {
                    const nameA = userNames[a.userId || a.publisher_id] || a.userId || '';
                    const nameB = userNames[b.userId || b.publisher_id] || b.userId || '';
                    return nameA.localeCompare(nameB);
                });
            }

            if (resourceViewMode === 'Creator') {
                const grouped = {};
                sortedResources.forEach(res => {
                    const creator = userNames[res.userId || res.publisher_id] || res.userId || 'Unknown';
                    if (!grouped[creator]) grouped[creator] = [];
                    grouped[creator].push(res);
                });
                content = (
                    <div className="flex flex-col gap-6">
                        {Object.entries(grouped).map(([creator, resList]) => (
                            <div key={creator} className="flex flex-col gap-3 animate-in fade-in">
                                <h4 className="text-xs font-bold text-white/50 uppercase tracking-wider pl-1 border-b border-white/5 pb-1">{creator}</h4>
                                <div className="grid grid-cols-2 gap-3">
                                    {resList.map(res => renderResourceCard(res))}
                                </div>
                            </div>
                        ))}
                    </div>
                );
            } else {
                content = (
                    <div className="grid grid-cols-2 gap-3 animate-in fade-in">
                        {sortedResources.map(res => renderResourceCard(res))}
                    </div>
                );
            }
        }

        return (
            <div className="flex flex-col gap-5">
                <div className="flex justify-between items-center">
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setShowResourcesView(false)}
                            className="text-white/40 hover:text-white transition-colors p-1 -ml-1 rounded-full hover:bg-white/5"
                        >
                            <ChevronLeft size={18} />
                        </button>
                        <h3 className="text-sm font-bold text-white/90">Group Resources</h3>
                    </div>

                    <div className="flex items-center gap-2">
                        <span className="text-[10px] text-white/40 uppercase tracking-wider font-semibold">Show by:</span>
                        <select
                            value={resourceViewMode}
                            onChange={(e) => {
                                setResourceViewMode(e.target.value);
                                setSelectedSubject(null);
                                setSelectedChapter(null);
                            }}
                            className="bg-[#1a1a1f] text-xs font-medium text-white/80 border border-white/10 rounded-lg px-2 py-1 outline-none focus:border-white/30 cursor-pointer shadow-sm"
                        >
                            <option value="Syllabus">Syllabus</option>
                            <option value="Creator">Creator</option>
                            <option value="Date added">Date added</option>
                            <option value="Name">Name</option>
                        </select>
                    </div>
                </div>

                {groupResources.length === 0 ? (
                    <div className="border border-white/5 bg-[#1a1a1f] rounded-2xl p-8 text-center mt-4 shadow-sm flex flex-col items-center gap-2">
                        <p className="text-sm text-white/40">No resources available for this group.</p>
                        <button 
                            onClick={() => setShowResourceUpload(true)}
                            className="text-blue-500 hover:text-blue-400 cursor-pointer underline text-sm transition-colors mt-2"
                        >
                            Add resources
                        </button>
                    </div>
                ) : (
                    content
                )}
            </div>
        );
    };

    const renderHistoryView = () => (
        <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-right-4 duration-300">
            <h3 className="text-xs font-bold text-white/40 uppercase tracking-wider flex items-center gap-2 mb-2">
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
                            <div key={act.timestamp} className="bg-[#1a1a1f] border border-white/5 rounded-xl px-4 py-3 flex flex-col gap-1.5 shadow-sm">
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
    );

    const loadGroupData = async () => {
        if (!window.electron) return;
        setLoadingData(true);
        try {
            // Live fetch group info
            const allGroups = await window.electron.invoke('get-network-groups');
            if (allGroups) {
                const fresh = allGroups.find(g => g.groupId === group.groupId);
                setLocalGroup(fresh || group);
            }

            const sylRes = await window.electron.invoke('fetch-group-syllabus', group.groupId);
            if (sylRes.success) {
                setSyllabus(sylRes.syllabus);
                if (sylRes.syllabus?.subjects?.length > 0 && !selectedSyllabusSubj) {
                    setSelectedSyllabusSubj(sylRes.syllabus.subjects[0].name);
                }
            }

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

            const dpRes = await window.electron.invoke('fetch-user-dps', [{ userId: group.groupId, size: 104, isGroup: true, userName: localGroup?.name || group.name }]);
            if (dpRes && dpRes[group.groupId]) {
                setGroupDp(dpRes[group.groupId]);
            }

            const resList = await window.electron.invoke('get-group-resources', group.groupId);
            setGroupResources(resList || []);
        } catch (e) {
            console.error(e);
        } finally {
            setLoadingData(false);
        }
    };

    useEffect(() => {
        setLocalGroup(group);
        setRemoveSelections(new Set());
        setSettingsEditMode(null);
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
            window.electron.invoke('fetch-user-short-codes', localGroup.members)
                .then(res => setMemberShortCodes(res || {}));

            const dpReqs = localGroup.members.map(id => ({ userId: id, size: 64 }));
            window.electron.invoke('fetch-user-dps', dpReqs)
                .then(res => setMemberDps(res || {}));
        }
    }, [showMembersList, localGroup?.members]);

    // Fetch member names and DPs for the Settings page
    useEffect(() => {
        const fetchNames = async () => {
            if (!localGroup) return;
            const uIds = localGroup.members || [];

            const nMap = await window.electron.invoke('fetch-user-names', uIds);
            if (nMap) setSettingsMemberNames(nMap);

            const sMap = await window.electron.invoke('fetch-user-short-codes', uIds);
            if (sMap) setSettingsMemberShortCodes(sMap);

            const dps = await window.electron.invoke('fetch-user-dps', uIds.map(id => ({ userId: id, size: 50 })));
            if (dps) setSettingsMemberDps(dps);
        };
        fetchNames();
    }, [localGroup]);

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
            if (pendingSyllabus?.subjects?.length > 0 && (!selectedSyllabusSubj || !pendingSyllabus.subjects.find(s => s.name === selectedSyllabusSubj))) {
                setSelectedSyllabusSubj(pendingSyllabus.subjects[0].name);
            } else if (!pendingSyllabus?.subjects || pendingSyllabus.subjects.length === 0) {
                setSelectedSyllabusSubj(null);
            }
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

    const handleAddNotice = async () => {
        if (!noticeHeading || noticeHeading.trim().length === 0) {
            alert("Please provide a heading.");
            return;
        }
        if (noticeHeading.length > 40) {
            alert("Notice heading must not exceed 40 characters.");
            return;
        }
        if (!noticeBody || noticeBody.trim().length === 0) {
            alert("Please provide a notice body.");
            return;
        }
        const maxBodyLength = 180 - noticeHeading.length;
        if (noticeBody.length > maxBodyLength) {
            alert(`Notice body must not exceed ${maxBodyLength} characters.`);
            return;
        }
        if (!noticeExpiration) {
            alert("Please provide a notice expiration date.");
            return;
        }
        const expDate = new Date(noticeExpiration + 'T23:59:59');
        if (expDate <= new Date()) {
            alert("Expiration date must be in the future.");
            return;
        }

        try {
            const res = await window.electron.invoke('submit-chat-notice', {
                chatUserId: group.groupId,
                userId: currentUserId,
                heading: noticeHeading,
                body: noticeBody,
                utcTimestamp: Date.now(),
                expiration: noticeExpiration + 'T23:59:59'
            });

            if (!res.success) throw new Error(res.error);

            setShowNoticeModal(false);
            setNoticeHeading('');
            setNoticeBody('');
            setNoticeExpiration('');

            loadGroupData();
        } catch (e) {
            console.error(e);
            alert("Failed to post notice: " + e.message);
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
            className="fixed z-[999] bg-[#18181b] shadow-2xl rounded-[20px] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-white/5"
        >
            {/* Resource Upload Modal */}
            {showResourceUpload && (
                <div className="absolute inset-0 z-[1010] bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-in fade-in">
                    <div className="bg-[#1a1a1f] p-6 rounded-2xl border border-white/10 shadow-2xl w-full">
                        <h3 className="text-lg font-bold text-white mb-4">Upload {uploadResIsClasswork ? 'Classwork' : 'Resource'}</h3>

                        <div className="flex flex-col gap-4 mb-6">
                            <div>
                                <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">Name</label>
                                <input
                                    type="text"
                                    value={uploadResName}
                                    onChange={e => setUploadResName(e.target.value)}
                                    placeholder="Resource Name..."
                                    className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors"
                                />
                            </div>

                            <div className="flex items-center gap-4">
                                <label className="flex items-center gap-2 cursor-pointer text-sm text-white">
                                    <input type="radio" name="resType" checked={uploadResType === 'file'} onChange={() => setUploadResType('file')} className="accent-blue-500" />
                                    File
                                </label>
                                <label className="flex items-center gap-2 cursor-pointer text-sm text-white">
                                    <input type="radio" name="resType" checked={uploadResType === 'link'} onChange={() => setUploadResType('link')} className="accent-blue-500" />
                                    Link
                                </label>
                                <label className="flex items-center gap-2 cursor-pointer text-sm text-blue-400 ml-auto font-medium">
                                    <input type="checkbox" checked={uploadResIsClasswork} onChange={e => setUploadResIsClasswork(e.target.checked)} className="accent-blue-500" />
                                    Is Classwork?
                                </label>
                            </div>

                            {syllabus?.subjects?.length > 0 && (
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">Syllabus Mapping (Optional)</label>
                                    <select
                                        value={uploadResChapter}
                                        onChange={e => setUploadResChapter(e.target.value)}
                                        className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors cursor-pointer"
                                    >
                                        <option value="">None</option>
                                        {syllabus.subjects.map(subj => (
                                            <optgroup key={subj.name} label={subj.name}>
                                                {(subj.chapters || []).map(chap => (
                                                    <option key={chap} value={JSON.stringify({ subject: subj.name, chapter: chap })}>
                                                        {chap}
                                                    </option>
                                                ))}
                                            </optgroup>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {uploadResType === 'file' ? (
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">Select File</label>
                                    <button
                                        onClick={async () => {
                                            if (window.electron?.pickFiles) {
                                                const { canceled, files } = await window.electron.pickFiles();
                                                if (!canceled && files && files.length > 0) {
                                                    setUploadResFile(files[0]);
                                                    if (!uploadResName) setUploadResName(files[0].fileName.replace(/\.[^/.]+$/, ""));
                                                }
                                            } else {
                                                alert("File picker not available.");
                                            }
                                        }}
                                        className="w-full text-sm text-white/80 py-2.5 px-4 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition-all cursor-pointer flex items-center justify-between"
                                    >
                                        <span className="truncate">{uploadResFile ? uploadResFile.fileName : 'Choose a file...'}</span>
                                        {uploadResFile && <span className="text-[10px] text-zinc-500 font-mono ml-2">{(uploadResFile.fileSize / 1024 / 1024).toFixed(2)} MB</span>}
                                    </button>
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">URL Link</label>
                                    <input
                                        type="text"
                                        value={uploadResLink}
                                        onChange={e => setUploadResLink(e.target.value)}
                                        placeholder="https://..."
                                        className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors"
                                    />
                                </div>
                            )}
                        </div>

                        <div className="flex gap-3 justify-end mt-4">
                            <button
                                onClick={() => setShowResourceUpload(false)}
                                className="px-5 py-2 rounded-xl text-sm font-semibold text-white/70 hover:text-white hover:bg-white/5 transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleUploadResource}
                                disabled={isUploadingRes}
                                className={`px-5 py-2 rounded-xl text-sm font-bold shadow-md transition-all ${isUploadingRes ? 'bg-blue-500/50 text-white/50 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-500 text-white'}`}
                            >
                                {isUploadingRes ? 'Uploading...' : 'Submit'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Notice Modal */}
            {showNoticeModal && (
                <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-in fade-in">
                    <div className="bg-[#1a1a1f] p-6 rounded-2xl border border-white/10 shadow-2xl w-full">
                        <h3 className="text-lg font-bold text-white mb-4">Add Notice</h3>

                        <div className="mb-4">
                            <div className="flex justify-between items-center mb-2">
                                <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider">Heading</label>
                                <span className="text-[10px] text-zinc-500 font-mono">{noticeHeading.length}/40</span>
                            </div>
                            <input
                                type="text"
                                value={noticeHeading}
                                onChange={e => setNoticeHeading(e.target.value)}
                                maxLength={40}
                                placeholder="Notice heading..."
                                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors"
                            />
                        </div>

                        <div className="mb-6">
                            <div className="flex justify-between items-center mb-2">
                                <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider">Body</label>
                                <span className="text-[10px] text-zinc-500 font-mono">{noticeBody.length}/{180 - noticeHeading.length}</span>
                            </div>
                            <textarea
                                value={noticeBody}
                                onChange={e => setNoticeBody(e.target.value)}
                                maxLength={180 - noticeHeading.length}
                                placeholder="Notice details..."
                                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors resize-none h-24"
                            />
                        </div>

                        <div className="mb-6">
                            <label className="block text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">Expiration Date</label>
                            <input
                                type="date"
                                min={(() => {
                                    const localDate = new Date();
                                    const year = localDate.getFullYear();
                                    const month = String(localDate.getMonth() + 1).padStart(2, '0');
                                    const day = String(localDate.getDate()).padStart(2, '0');
                                    return `${year}-${month}-${day}`;
                                })()}
                                value={noticeExpiration}
                                onChange={e => setNoticeExpiration(e.target.value)}
                                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors"
                            />
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={() => setShowNoticeModal(false)}
                                className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleAddNotice}
                                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-colors"
                            >
                                Post Notice
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Settings – DP Cropper Overlay */}
            {showDpCropper && (
                <ProfilePictureCropper
                    isOpen={showDpCropper}
                    onClose={() => setShowDpCropper(false)}
                    onSave={(b64) => { setEditGroupDp(b64); setShowDpCropper(false); }}
                    themeColor="#3b82f6"
                    initialImage={null}
                />
            )}

            {/* Settings – Add Member UserFinder Overlay */}
            {showAddMemberFinder && (
                <div className="absolute inset-0 z-[1100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
                    <div className="relative w-full max-w-sm h-[70vh] min-h-[550px] max-h-[800px]">
                        <button
                            onClick={() => setShowAddMemberFinder(false)}
                            className="absolute -top-12 right-0 p-2 text-white/50 hover:text-white bg-white/5 hover:bg-white/10 rounded-full transition-colors"
                        >
                            <X size={20} />
                        </button>
                        <UserFinder
                            authProfile={authProfile}
                            maxSelection={54}
                            minSelection={1}
                            onRecipientsSelected={async (selectedUsers) => {
                                setShowAddMemberFinder(false);
                                if (!selectedUsers || selectedUsers.length === 0) return;
                                setIsUpdatingMembers(true);
                                try {
                                    const currentInfo = settingsFreshInfo || localGroup;
                                    const currentMembers = currentInfo?.members || localGroup?.members || [];
                                    const addedIds = selectedUsers.map(u => u.id || u.short_code || u.userId || u);
                                    const newMemberIds = [...new Set([...currentMembers, ...addedIds])];
                                    const utcDateStr = await getWallClockTime();
                                    const utcTimestamp = new Date(utcDateStr).getTime();
                                    const res = await window.electron.invoke('update-group-members', {
                                        groupId: group.groupId,
                                        actorId: currentUserId,
                                        newMemberIds,
                                        addedIds,
                                        utcTimestamp
                                    });
                                    if (!res.success) throw new Error(res.error);
                                    await loadGroupData();
                                } catch (e) {
                                    alert('Failed to add members: ' + e.message);
                                } finally {
                                    setIsUpdatingMembers(false);
                                }
                            }}
                        />
                    </div>
                </div>
            )}


            {/* Header (Matching Provided UI) */}
            <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{ cursor: 'grab' }}
                className="bg-[#0f0f11] pl-[15px] pr-6 pt-4 pb-0 flex justify-between items-end shrink-0 relative border-b border-white/5 select-none"
            >
                {/* Row 1: DP and Group Info */}
                <div className="flex flex-col gap-2.5 justify-center">
                    <div className="flex items-center gap-3">
                        {groupDp ? (
                            <img src={groupDp} className="w-11 h-11 rounded-full object-cover shrink-0 shadow-md" />
                        ) : (
                            <div className="w-11 h-11 rounded-full bg-[#d1d5db] shrink-0 shadow-md flex items-center justify-center text-gray-500 font-medium text-sm">
                                {(localGroup?.name || group.name || 'G').charAt(0).toUpperCase()}
                            </div>
                        )}

                        <div className="flex flex-col justify-center h-11 gap-0.5 items-start">
                            <div className="flex items-center gap-1.5">
                                <span className="text-white text-[15px] tracking-wide font-normal leading-tight">
                                    Group: {localGroup?.name || group.name}
                                </span>
                                <div className="relative" ref={dropdownRef}>
                                    <button
                                        onClick={() => setShowAddDropdown(!showAddDropdown)}
                                        onPointerDown={e => e.stopPropagation()}
                                        className="w-[22px] h-[22px] bg-white/10 hover:bg-white/20 text-white border border-white/10 rounded flex items-center justify-center transition-colors cursor-pointer select-none"
                                    >
                                        <Plus size={13} />
                                    </button>

                                    {showAddDropdown && (
                                        <div className="absolute top-7 left-0 z-[1001] w-32 bg-[#121214] border border-white/10 rounded-lg shadow-xl py-1 flex flex-col no-drag" onPointerDown={e => e.stopPropagation()}>
                                            <button onClick={() => { setShowAddDropdown(false); setUploadResIsClasswork(false); setShowResourceUpload(true); }} className="px-3 py-1.5 text-center text-xs text-white/80 hover:text-white hover:bg-white/5 transition-all select-none">Add resource</button>
                                            <button onClick={() => { setShowAddDropdown(false); setUploadResIsClasswork(true); setShowResourceUpload(true); }} className="px-3 py-1.5 text-center text-xs text-white/80 hover:text-white hover:bg-white/5 transition-all select-none">Add classwork</button>
                                            <button onClick={() => setShowAddDropdown(false)} className="px-3 py-1.5 text-center text-xs text-white/80 hover:text-white hover:bg-white/5 transition-all select-none">Add notice</button>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <button
                                onClick={() => setShowMembersList(true)}
                                onPointerDown={e => e.stopPropagation()}
                                className="text-white/60 hover:text-blue-400 hover:font-bold hover:underline text-[11px] select-none transition-all cursor-pointer leading-tight"
                            >
                                {localGroup?.members?.length || group.members?.length || 0} members
                            </button>
                        </div>
                    </div>

                    {/* Tabs below aligned with the left edge of DP */}
                    <div className="flex items-center gap-6 -mb-[1px] no-drag" onPointerDown={e => e.stopPropagation()}>
                        {['Home', 'Syllabus', 'Doubts', 'History', 'Settings'].map((sec) => {
                            const isActive = activeHeaderSection === sec;
                            return (
                                <button
                                    key={sec}
                                    onClick={() => setActiveHeaderSection(sec)}
                                    className={`text-[12px] select-none transition-all cursor-pointer border-b-2 pb-0.5 ${isActive
                                            ? 'text-blue-400 border-blue-400 font-bold'
                                            : 'text-white/60 border-transparent hover:text-white/85 font-medium'
                                        } flex items-center justify-center`}
                                >
                                    {sec === 'Home' ? <Home size={15} className={`transition-colors ${isActive ? 'text-blue-400' : 'text-white/60'}`} /> : sec}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Podium right */}
                <div className="flex items-end gap-1.5 pb-1 mr-2 no-drag" onPointerDown={e => e.stopPropagation()}>
                    <div className="flex flex-col items-center gap-1">
                        <div className="w-[22px] h-[22px] bg-[#d1d5db] rounded-full shadow-sm" />
                        <div className="w-6 h-6 bg-[#d1d5db] rounded-t-md shadow-sm" />
                    </div>
                    <div className="flex flex-col items-center gap-1">
                        <div className="w-[22px] h-[22px] bg-[#d1d5db] rounded-full shadow-sm" />
                        <div className="w-[28px] h-9 bg-[#eab308] rounded-t-md shadow-sm" />
                    </div>
                    <div className="flex flex-col items-center gap-1">
                        <div className="w-[22px] h-[22px] bg-[#d1d5db] rounded-full shadow-sm" />
                        <div className="w-6 h-4 bg-[#b87333] rounded-t-md shadow-sm" />
                    </div>
                </div>
            </div>


            {/* Scrollable Container (Fills remaining height) */}
            <div className={`flex-1 overflow-y-auto px-6 pb-6 bg-[#111113] ${showMembersList || showResourcesView || activeHeaderSection === 'Settings' ? 'pt-6' : 'pt-4'
                }`}>
                {activeHeaderSection === 'History' && renderHistoryView()}

                {activeHeaderSection === 'Settings' ? (
                    renderSettingsView()
                ) : showResourcesView ? (
                    renderResourcesView()
                ) : showMembersList ? (
                    <div className="flex flex-col gap-4">
                        <div className="flex justify-between items-center">
                            <h3 className="text-white/90 font-medium">Group Members</h3>
                            <button onClick={() => setShowMembersList(false)} className="text-white/40 hover:text-white transition-colors">
                                Back to Syllabus
                            </button>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            {localGroup?.members?.map(id => (
                                <div key={id} className="bg-[#1a1a1f] border border-white/5 rounded-2xl p-4 flex items-center gap-3">
                                    {memberDps[id] ? (
                                        <img src={memberDps[id]} className="w-9 h-9 rounded-full object-cover shrink-0 shadow-md" />
                                    ) : (
                                        <div className="w-9 h-9 rounded-full bg-[#111113] shrink-0 shadow-md flex items-center justify-center text-white/40 text-xs">
                                            {id.slice(0, 2).toUpperCase()}
                                        </div>
                                    )}
                                    <div className="flex flex-col overflow-hidden">
                                        <span className="text-sm font-medium text-white/90">
                                            {memberNames[id] || memberShortCodes[id] || id}
                                        </span>
                                        <span className="text-[10px] text-white/30 font-mono truncate">
                                            ID: {memberShortCodes[id] || id}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ) : activeHeaderSection === 'Home' ? (
                    <div className="flex flex-col gap-8">
                        {/* Notices Banner (Moved inside scroll) */}
                        {notices.length > 0 ? (
                            <div className="-mx-4 rounded-2xl overflow-hidden border border-blue-500/30 flex flex-col shadow-sm">
                                {/* Notice Header */}
                                <div className="bg-blue-900/80 px-4 py-1.5 flex justify-center items-center border-b border-blue-500/30 relative">
                                    <span className="text-white font-semibold text-xs truncate text-center" style={{ maxWidth: '240px' }}>
                                        {notices[currentNoticeIndex].heading}
                                    </span>
                                    {notices.length > 1 && (
                                        <div className="absolute right-4 flex items-center gap-2 bg-black/35 rounded-full px-2 py-0.5 text-[10px] text-blue-200 select-none">
                                            <button
                                                onClick={() => setCurrentNoticeIndex(prev => prev > 0 ? prev - 1 : notices.length - 1)}
                                                className="hover:text-white transition-colors p-0.5"
                                            >
                                                &lt;
                                            </button>
                                            <span className="font-mono text-[10px]">{currentNoticeIndex + 1}/{notices.length}</span>
                                            <button
                                                onClick={() => setCurrentNoticeIndex(prev => prev < notices.length - 1 ? prev + 1 : 0)}
                                                className="hover:text-white transition-colors p-0.5"
                                            >
                                                &gt;
                                            </button>
                                        </div>
                                    )}
                                </div>
                                {/* Notice Body */}
                                <div className="bg-blue-500/10 px-4 pt-3 pb-2 flex flex-col justify-between">
                                    <p className="text-white/80 text-xs mb-2 break-words whitespace-pre-wrap leading-relaxed">
                                        {notices[currentNoticeIndex].body}
                                    </p>
                                    <div className="flex justify-between items-center mt-auto">
                                        <span className="text-[10px] text-blue-300/60 font-mono flex items-center gap-1">
                                            {new Date(notices[currentNoticeIndex].timestamp).toLocaleString([], { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                                        </span>
                                        <span className="text-[11px] text-blue-300/80 font-medium tracking-wide">
                                            -{userNames[notices[currentNoticeIndex].userId] || notices[currentNoticeIndex].userId}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="-mx-4 rounded-2xl overflow-hidden border border-blue-500/30 flex flex-col shadow-sm">
                                <div className="bg-blue-900/80 px-4 py-1.5 flex justify-center items-center">
                                    <span className="text-white font-semibold text-xs">
                                        Notices: nothing yet. <button onClick={() => setShowNoticeModal(true)} className="text-blue-300 hover:text-white underline decoration-blue-300/40 hover:decoration-white transition-colors ml-1">Add one!</button>
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                ) : activeHeaderSection === 'Syllabus' ? (
                    <div className="flex flex-col gap-8">
                        {/* Current Syllabus Tracker */}
                        <div className="flex flex-col gap-4">
                            {syllabus?.subjects?.length === 0 ? (
                                <div className="border border-white/5 bg-[#1a1a1f] rounded-2xl p-8 text-center mt-2">
                                    <p className="text-sm text-white/40">No syllabus defined for the group yet. <span onClick={() => setShowEditor(true)} className="text-blue-500 hover:text-blue-400 cursor-pointer underline">Get started</span></p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-2 mt-2">
                                    {syllabus.subjects.map((subj, sIdx) => {
                                        const isExpanded = selectedSyllabusSubj === subj.name || (!selectedSyllabusSubj && sIdx === 0);
                                        return (
                                            <div
                                                key={subj.name}
                                                className="rounded-xl overflow-hidden"
                                                style={{
                                                    background: 'rgba(255,255,255,0.04)',
                                                    border: '1px solid rgba(255,255,255,0.07)',
                                                }}
                                            >
                                                {/* Subject row */}
                                                <button
                                                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left"
                                                    onClick={() => setSelectedSyllabusSubj(isExpanded ? null : subj.name)}
                                                >
                                                    <ChevronRight
                                                        size={13}
                                                        className="shrink-0 transition-transform duration-200"
                                                        style={{
                                                            color: 'rgba(255,255,255,0.25)',
                                                            transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                                                        }}
                                                    />
                                                    <span
                                                        className="flex-1 text-[13px] font-medium truncate"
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

                                                {/* Chapters */}
                                                {isExpanded && (
                                                    <div
                                                        className="px-3 pb-2.5 pt-2 flex flex-col gap-1"
                                                        style={{
                                                            borderTop: '1px solid rgba(255,255,255,0.05)',
                                                            background: 'rgba(0,0,0,0.18)',
                                                        }}
                                                    >
                                                        {subj.chapters.length === 0 ? (
                                                            <p className="text-xs py-1 px-1 italic" style={{ color: 'rgba(255,255,255,0.25)' }}>No chapters yet.</p>
                                                        ) : (
                                                            subj.chapters.map((chap, cIdx) => (
                                                                <div key={cIdx} className="flex items-center gap-2 py-1 px-1">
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
                                                                </div>
                                                            ))
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Editor Trigger Overlay if active */}
                        {showEditor && (
                            <div className="absolute inset-0 z-[1000] bg-black/70 backdrop-blur-sm animate-in fade-in flex items-center justify-center p-4">
                                <div className="w-full max-w-[395px]" style={{ maxHeight: '530px', height: '100%' }}>
                                    <SyllabusEditor
                                        initialSyllabus={syllabus}
                                        onSave={handleEditorDone}
                                        onCancel={() => setShowEditor(false)}
                                    />
                                </div>
                            </div>
                        )}

                        {/* Diff Confirmation Overlay if active */}
                        {pendingDiff && (
                            <div className="absolute inset-0 z-[1001] bg-black/90 backdrop-blur-md p-6 flex items-center justify-center animate-in fade-in">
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
                    </div>
                ) : null}
            </div>

            {/* Resources and Class Work Buttons */}
            {!showMembersList && !showResourcesView && activeHeaderSection !== 'Settings' && (
                <div className="bg-[#111113] px-4 pb-2 pt-1 grid grid-cols-2 gap-3 shrink-0">
                    <div
                        onClick={() => setShowResourcesView(true)}
                        className="bg-[#1a1a1f] border border-white/5 rounded-xl py-3 px-4 flex items-center justify-center text-xs font-semibold text-white/80 hover:bg-white/5 hover:border-white/10 transition-all cursor-pointer shadow-sm"
                    >
                        All Resources
                    </div>
                    <div className="bg-[#1a1a1f] border border-white/5 rounded-xl py-3 px-4 flex items-center justify-center text-xs font-semibold text-white/80 hover:bg-white/5 hover:border-white/10 transition-all cursor-pointer shadow-sm">
                        Class Work
                    </div>
                </div>
            )}

            {/* Bottom Search Bar */}
            <div className="bg-[#111113] px-3 pb-3 pt-1 shrink-0">
                <div className="relative w-full">
                    <input
                        type="text"
                        placeholder="Search the group..."
                        onPointerDown={e => e.stopPropagation()}
                        className="w-full bg-[#5c5c5c]/60 text-white/90 text-xs placeholder-white/50 text-center py-2 px-4 rounded-full outline-none border border-transparent focus:border-white/20 transition-all shadow-inner"
                    />
                </div>
            </div>

            {/* Resource Viewer overlay — shown when a resource card is clicked */}
            {viewingResource && (
                <div
                    className="absolute inset-0 z-[200] overflow-hidden rounded-2xl"
                    style={{ background: '#111113' }}
                >
                    <GroupResourceViewer
                        res={viewingResource}
                        onClose={() => setViewingResource(null)}
                    />
                </div>
            )}

            {renderResizeHandles()}
        </div>
    );
};

export default GroupInterface;
