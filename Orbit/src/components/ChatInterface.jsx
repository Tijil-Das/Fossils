import React, { useState, useEffect } from 'react';
import { X, Link2, Loader2, Clock } from 'lucide-react';
import { getWallClockTime } from '../wallClock.js';

const ChatInterface = ({ chat, onClose, authProfile }) => {
    if (!chat) return null;

    const [activities, setActivities] = useState([]);
    const [resources, setResources] = useState([]);
    const [notices, setNotices] = useState([]);
    const [doubts, setDoubts] = useState([]);
    const [answers, setAnswers] = useState([]);
    const [userNames, setUserNames] = useState({});
    const [loadingData, setLoadingData] = useState(true);
    
    const [showResourceModal, setShowResourceModal] = useState(false);
    const [resType, setResType] = useState('file');
    const [resName, setResName] = useState('');
    const [resLink, setResLink] = useState('');
    const [resFile, setResFile] = useState(null);
    const [isUploading, setIsUploading] = useState(false);

    const [showNoticeModal, setShowNoticeModal] = useState(false);
    const [noticeHeading, setNoticeHeading] = useState('');
    const [noticeBody, setNoticeBody] = useState('');
    const [noticeExpiration, setNoticeExpiration] = useState('');

    const [showDoubtModal, setShowDoubtModal] = useState(false);
    const [activeDoubtResource, setActiveDoubtResource] = useState(null);
    const [doubtValue, setDoubtValue] = useState('');

    const [showAnswerModal, setShowAnswerModal] = useState(false);
    const [activeAnswerDoubt, setActiveAnswerDoubt] = useState(null);
    const [answerValue, setAnswerValue] = useState('');

    const currentUserId = authProfile?.id || authProfile?.short_code || 'unknown';

    const loadChatData = async () => {
        if (!window.electron) return;
        setLoadingData(true);
        try {
            const acts = await window.electron.invoke('get-group-activities', chat.userId);
            setActivities(acts || []);

            const resList = await window.electron.invoke('get-group-resources', `chat:${chat.userId}`);
            setResources(resList || []);

            const noticeList = await window.electron.invoke('get-group-notices', chat.userId);
            setNotices(noticeList || []);

            const dbtList = await window.electron.invoke('get-group-doubts', chat.userId);
            setDoubts(dbtList || []);

            const ansList = await window.electron.invoke('get-group-answers', chat.userId);
            setAnswers(ansList || []);

            const uIds = new Set(acts.map(a => a.userId));
            uIds.add(chat.userId);
            dbtList?.forEach(d => uIds.add(d.userId));
            ansList?.forEach(a => uIds.add(a.userId));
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
        loadChatData();
    }, [chat.userId]);

    const formatActivity = (act) => {
        if (act.humanReadable) return act.humanReadable;

        const name = userNames[act.userId] || act.userId || "Unknown User";
        const meta = act.meta || {};

        if (act.code === '50.4') {
            const res = resources.find(r => r.resId === meta.res_id);
            if (!res) return null;
            return `${name} shared a resource '${res.resName}'`;
        }

        if (act.code === '50.3') {
            const noti = notices.find(n => n.noticeId === meta.notice_id);
            if (!noti) return null;
            return `${name} put up a notice: ${noti.heading}`;
        }

        if (act.code === '50.1') {
            const dbt = doubts.find(d => d.dbtId === meta.dbt_id);
            if (!dbt) return null;
            return `${name} asked a doubt: ${dbt.dbtValue}`;
        }

        if (act.code === '50.2') {
            const ans = answers.find(a => a.ansId === meta.ans_id);
            if (!ans) return null;
            const dbt = doubts.find(d => d.dbtId === ans.dbtId);
            if (!dbt) return null;
            const askerName = userNames[dbt.userId] || dbt.userId || 'someone';
            return `${name} answered ${askerName}'s doubt: ${ans.ansValue}`;
        }

        return `${name} made an update.`;
    };

    const handleSelectFile = async () => {
        const res = await window.electron.invoke('open-file-picker-for-sharing');
        if (res.cancelled) return;
        if (!res.success) {
            alert(res.error);
            return;
        }
        setResFile(res);
        if (!resName) {
            let baseName = res.fileName;
            if (baseName.length > 70) baseName = baseName.substring(0, 70);
            setResName(baseName);
        }
    };

    const handleAddResource = async () => {
        if (!resName || resName.length > 70) {
            alert("Please provide a resource name (max 70 characters).");
            return;
        }
        if (resType === 'link' && !resLink) {
            alert("Please provide a link.");
            return;
        }
        if (resType === 'file' && !resFile) {
            alert("Please select a file.");
            return;
        }

        setIsUploading(true);
        try {
            const utcDateStr = await getWallClockTime();
            const ts = new Date(utcDateStr).getTime();

            const res = await window.electron.invoke('submit-chat-resource', {
                chatUserId: chat.userId,
                userId: currentUserId,
                accessToken: authProfile?.session?.access_token || '',
                resourceName: resName,
                type: resType,
                filePath: resType === 'file' ? resFile.filePath : null,
                link: resType === 'link' ? resLink : null,
                utcTimestamp: ts
            });

            if (!res.success) throw new Error(res.error);

            setShowResourceModal(false);
            setResName('');
            setResLink('');
            setResFile(null);
            
            loadChatData();
        } catch (e) {
            console.error(e);
            alert("Failed to add resource: " + e.message);
        } finally {
            setIsUploading(false);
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

        setIsUploading(true);
        try {
            const utcDateStr = await getWallClockTime();
            const ts = new Date(utcDateStr).getTime();

            const res = await window.electron.invoke('submit-chat-notice', {
                chatUserId: chat.userId,
                userId: currentUserId,
                heading: noticeHeading,
                body: noticeBody,
                utcTimestamp: ts,
                expiration: noticeExpiration + 'T23:59:59'
            });

            if (!res.success) throw new Error(res.error);

            setShowNoticeModal(false);
            setNoticeHeading('');
            setNoticeBody('');
            setNoticeExpiration('');
            
            loadChatData();
        } catch (e) {
            console.error(e);
            alert("Failed to add notice: " + e.message);
        } finally {
            setIsUploading(false);
        }
    };

    const handleAddDoubt = async () => {
        if (!doubtValue.trim()) return;
        setIsUploading(true);
        try {
            const utcDateStr = await getWallClockTime();
            const ts = new Date(utcDateStr).getTime();

            const res = await window.electron.invoke('submit-chat-doubt', {
                chatUserId: chat.userId,
                resourceId: activeDoubtResource.resId,
                userId: currentUserId,
                dbtValue: doubtValue,
                utcTimestamp: ts
            });
            if (!res.success) throw new Error(res.error);

            setShowDoubtModal(false);
            setDoubtValue('');
            loadChatData();
        } catch (e) {
            console.error(e);
            alert("Failed to post doubt: " + e.message);
        } finally {
            setIsUploading(false);
        }
    };

    const handleAddAnswer = async () => {
        if (!answerValue.trim()) return;
        setIsUploading(true);
        try {
            const utcDateStr = await getWallClockTime();
            const ts = new Date(utcDateStr).getTime();

            const res = await window.electron.invoke('submit-chat-answer', {
                chatUserId: chat.userId,
                dbtId: activeAnswerDoubt.dbtId,
                userId: currentUserId,
                ansValue: answerValue,
                utcTimestamp: ts
            });
            if (!res.success) throw new Error(res.error);

            setShowAnswerModal(false);
            setAnswerValue('');
            loadChatData();
        } catch (e) {
            console.error(e);
            alert("Failed to post answer: " + e.message);
        } finally {
            setIsUploading(false);
        }
    };

    return (
        <>
            <div className="fixed inset-0 z-[998] bg-black/40 backdrop-blur-sm" onClick={onClose} />
            
            <div className="fixed z-[999] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] h-[650px] bg-[#09090b] border border-white/10 shadow-2xl rounded-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                
                {/* Loader */}
                {isUploading && (
                    <div className="absolute inset-0 z-[60] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center animate-in fade-in">
                        <Loader2 size={40} className="text-blue-500 animate-spin mb-4" />
                        <p className="text-white font-medium animate-pulse">Uploading resource...</p>
                    </div>
                )}

                {/* Resource Modal */}
                {showResourceModal && (
                    <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-in fade-in">
                        <div className="bg-[#121214] p-6 rounded-2xl border border-white/10 shadow-2xl w-full">
                            <h3 className="text-lg font-bold text-white mb-4">Add Resource</h3>
                            
                            <div className="mb-4">
                                <label className="block text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">Type</label>
                                <div className="flex gap-2">
                                    <button 
                                        onClick={() => setResType('file')}
                                        className={`flex-1 py-2 rounded-xl text-sm font-medium transition-colors ${resType === 'file' ? 'bg-blue-600 text-white' : 'bg-white/10 text-zinc-300 hover:bg-white/20'}`}
                                    >File</button>
                                    <button 
                                        onClick={() => setResType('link')}
                                        className={`flex-1 py-2 rounded-xl text-sm font-medium transition-colors ${resType === 'link' ? 'bg-blue-600 text-white' : 'bg-white/10 text-zinc-300 hover:bg-white/20'}`}
                                    >Link</button>
                                </div>
                            </div>

                            <div className="mb-4">
                                <label className="block text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">Name (Max 70 chars)</label>
                                <input 
                                    type="text"
                                    value={resName}
                                    onChange={e => setResName(e.target.value)}
                                    placeholder="Resource name..."
                                    className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors"
                                    maxLength={70}
                                />
                            </div>

                            {resType === 'link' ? (
                                <div className="mb-6">
                                    <label className="block text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">Link URL</label>
                                    <input 
                                        type="text"
                                        value={resLink}
                                        onChange={e => setResLink(e.target.value)}
                                        placeholder="https://..."
                                        className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors"
                                    />
                                </div>
                            ) : (
                                <div className="mb-6">
                                    <label className="block text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">File (.docx, .pptx, .html, .md, .pdf)</label>
                                    <button 
                                        onClick={handleSelectFile}
                                        className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-zinc-300 hover:bg-white/5 transition-colors flex items-center justify-center border-dashed"
                                    >
                                        {resFile ? <span className="text-white font-medium truncate">{resFile.fileName}</span> : 'Click to select file...'}
                                    </button>
                                </div>
                            )}

                            <div className="flex gap-3">
                                <button 
                                    onClick={() => setShowResourceModal(false)}
                                    className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                                <button 
                                    onClick={handleAddResource}
                                    className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-colors shadow-lg shadow-blue-500/20"
                                >
                                    Confirm Upload
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Notice Modal */}
                {showNoticeModal && (
                    <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-in fade-in">
                        <div className="bg-[#121214] p-6 rounded-2xl border border-white/10 shadow-2xl w-full">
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

                {/* Doubt Modal */}
                {showDoubtModal && (
                    <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-in fade-in">
                        <div className="bg-[#121214] p-6 rounded-2xl border border-white/10 shadow-2xl w-full">
                            <h3 className="text-lg font-bold text-white mb-2">Ask a Doubt</h3>
                            <p className="text-xs text-zinc-400 mb-4 truncate">On: {activeDoubtResource?.resName}</p>
                            
                            <textarea 
                                value={doubtValue}
                                onChange={e => setDoubtValue(e.target.value)}
                                placeholder="What's your doubt?"
                                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors resize-none h-24 mb-6"
                            />

                            <div className="flex gap-3">
                                <button 
                                    onClick={() => setShowDoubtModal(false)}
                                    className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                                <button 
                                    onClick={handleAddDoubt}
                                    className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-semibold transition-colors"
                                >
                                    Post Doubt
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Answer Modal */}
                {showAnswerModal && (
                    <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-in fade-in">
                        <div className="bg-[#121214] p-6 rounded-2xl border border-white/10 shadow-2xl w-full">
                            <h3 className="text-lg font-bold text-white mb-2">Answer Doubt</h3>
                            <p className="text-xs text-zinc-400 mb-4 line-clamp-2 italic">"{activeAnswerDoubt?.dbtValue}"</p>
                            
                            <textarea 
                                value={answerValue}
                                onChange={e => setAnswerValue(e.target.value)}
                                placeholder="Your answer..."
                                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors resize-none h-24 mb-6"
                            />

                            <div className="flex gap-3">
                                <button 
                                    onClick={() => setShowAnswerModal(false)}
                                    className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                                <button 
                                    onClick={handleAddAnswer}
                                    className="flex-1 py-2.5 rounded-xl bg-green-600 hover:bg-green-500 text-white font-semibold transition-colors"
                                >
                                    Post Answer
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-black/40 flex-shrink-0">
                    <h2 className="text-lg font-bold text-indigo-400 truncate pr-4">
                        Chat: {userNames[chat.userId] || chat.userId}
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
                        <button 
                            onClick={() => setShowResourceModal(true)}
                            className="py-3 px-4 bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 font-medium text-sm rounded-xl transition-all flex items-center justify-center gap-2 border border-blue-500/20"
                        >
                            <Link2 size={18} />
                            Add Resource
                        </button>
                        <button 
                            onClick={() => setShowNoticeModal(true)}
                            className="py-3 px-4 bg-purple-600/20 hover:bg-purple-600/30 text-purple-400 font-medium text-sm rounded-xl transition-all flex items-center justify-center gap-2 border border-purple-500/20"
                        >
                            <Clock size={18} />
                            Add Notice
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
                                    const formatted = formatActivity(act);
                                    if (!formatted) return null;

                                    const date = new Date(act.timestamp);
                                    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                    const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
                                    
                                    return (
                                        <div key={act.timestamp} className="bg-white/5 border border-white/5 rounded-lg px-3 py-2 flex flex-col gap-1">
                                            <span className="text-[10px] text-zinc-500 font-mono">
                                                {dateStr} at {timeStr}
                                            </span>
                                            <span className="text-xs text-zinc-300 leading-snug">
                                                {formatted}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Resources & Q&A */}
                    <div className="flex flex-col gap-3 mt-8">
                        <h3 className="text-sm font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-2">
                            <Link2 size={14} />
                            Resources & Q&A
                        </h3>
                        
                        {resources.length === 0 ? (
                            <p className="text-xs text-zinc-600 italic">No resources shared yet.</p>
                        ) : (
                            <div className="flex flex-col gap-4">
                                {resources.map((res) => (
                                    <div key={res.resId} className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col gap-3">
                                        <div className="flex items-start justify-between">
                                            <div className="cursor-pointer flex-1" onClick={() => {
                                                if (res.resType !== 'link') {
                                                    window.dispatchEvent(new CustomEvent('orbit-open-resource-viewer', { detail: { ...res, _groupId: chat.userId, _currentUserId: currentUserId, _isChannel: true } }));
                                                }
                                            }}>
                                                <h4 className="text-sm font-bold text-white mb-1">{res.resName}</h4>
                                                <p className="text-[10px] text-zinc-500">Shared by {userNames[res.userId] || res.userId}</p>
                                            </div>
                                            <button 
                                                onClick={() => {
                                                    setActiveDoubtResource(res);
                                                    setShowDoubtModal(true);
                                                }}
                                                className="text-[10px] uppercase tracking-wider font-bold text-orange-400 bg-orange-400/10 hover:bg-orange-400/20 px-2 py-1 rounded transition-colors"
                                            >
                                                Ask Doubt
                                            </button>
                                        </div>

                                        {/* Doubts for this resource */}
                                        {doubts.filter(d => d.resId === res.resId).map(dbt => (
                                            <div key={dbt.dbtId} className="bg-black/30 rounded-lg p-3 border border-orange-500/10">
                                                <div className="flex items-start justify-between mb-2">
                                                    <p className="text-xs text-zinc-300"><span className="text-orange-400 font-semibold">{userNames[dbt.userId] || dbt.userId}:</span> {dbt.dbtValue}</p>
                                                    <button 
                                                        onClick={() => {
                                                            setActiveAnswerDoubt(dbt);
                                                            setShowAnswerModal(true);
                                                        }}
                                                        className="text-[10px] font-semibold text-green-400 hover:text-green-300 transition-colors shrink-0 ml-2"
                                                    >
                                                        Reply
                                                    </button>
                                                </div>
                                                
                                                {/* Answers for this doubt */}
                                                <div className="flex flex-col gap-1.5 pl-3 border-l-2 border-white/5">
                                                    {answers.filter(a => a.dbtId === dbt.dbtId).map(ans => (
                                                        <p key={ans.ansId} className="text-[11px] text-zinc-400">
                                                            <span className="text-green-500 font-medium">{userNames[ans.userId] || ans.userId}:</span> {ans.ansValue}
                                                        </p>
                                                    ))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </>
    );
};

export default ChatInterface;
