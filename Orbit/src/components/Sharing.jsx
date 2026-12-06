import React, { useState, useEffect } from 'react';
import { Plus, MessageSquarePlus, Users, X, Loader2, User, ImageIcon, Phone } from 'lucide-react';
import UserFinder from './UserFinder';
import OnlineFriendsPanel from './OnlineFriendsPanel';
import callManager from '../call/callManager';
import { getUserProfile } from '../utils/store';
import { getWallClockTime } from '../wallClock.js';
import ProfilePictureCropper from './ProfilePictureCropper';
import GroupInterface from './GroupInterface';
import ChatInterface from './ChatInterface';

const Sharing = ({ authProfile }) => {
    const [showAddMenu, setShowAddMenu] = useState(false);
    const [showUserFinder, setShowUserFinder] = useState(false);
    const [creationMode, setCreationMode] = useState(null); // 'chat' or 'group'
    const [loading, setLoading] = useState(false);
    const [loadingMsg, setLoadingMsg] = useState('');
    
    const [chats, setChats] = useState([]);
    const [groups, setGroups] = useState([]);
    const [userNames, setUserNames] = useState({});
    const [unseenChatIds, setUnseenChatIds] = useState(new Set());
    const [unseenGroupIds, setUnseenGroupIds] = useState(new Set());
    const [entityDps, setEntityDps] = useState({});

    // Call panel state
    const [showCallPanel, setShowCallPanel] = useState(false);

    // Group Details State
    const [showGroupDetails, setShowGroupDetails] = useState(false);
    const [groupMembers, setGroupMembers] = useState([]);
    const [groupName, setGroupName] = useState('');
    const [groupDp, setGroupDp] = useState(null);
    const [showCropper, setShowCropper] = useState(false);

    // Active Group UI State
    const [activeGroup, setActiveGroup] = useState(null);
    const [activeChat, setActiveChat] = useState(null);


    const loadData = async () => {
        if (!window.electron) return;
        try {
            const chatData = await window.electron.invoke('get-network-chats');
            setChats(chatData || []);
            
            const groupData = await window.electron.invoke('get-network-groups');
            setGroups(groupData || []);

            // Load unseen state
            const unseenData = await window.electron.invoke('get-unseen-ids');
            setUnseenChatIds(new Set(unseenData?.chatIds || []));
            setUnseenGroupIds(new Set(unseenData?.groupIds || []));

            // Collect all unique user IDs to fetch names
            const allIds = new Set((chatData || []).map(c => c.userId));
            (groupData || []).forEach(g => {
                g.members.forEach(m => allIds.add(m));
            });

            if (allIds.size > 0) {
                const names = await window.electron.invoke('fetch-user-names', Array.from(allIds));
                setUserNames(names || {});
            }

            // Fetch DPs for chats and groups
            const dpReqs = [];
            (chatData || []).forEach(c => dpReqs.push({ userId: c.userId, size: 64 }));
            (groupData || []).forEach(g => dpReqs.push({ userId: g.groupId, size: 64, isGroup: true, userName: g.name }));
            
            if (dpReqs.length > 0) {
                const dps = await window.electron.invoke('fetch-user-dps', dpReqs);
                setEntityDps(dps || {});
            }
        } catch (error) {
            console.error('Failed to load network data:', error);
        }
    };

    useEffect(() => {
        loadData();

        // Listen for unseen update events from the backend sync
        let removeListener = null;
        if (window.electron && window.electron.on) {
            removeListener = window.electron.on('network-unseen-update', () => {
                loadData();
            });
        }
        return () => {
            if (removeListener) removeListener();
        };
    }, []);

    const handleCreateChat = () => {
        setCreationMode('chat');
        setShowAddMenu(false);
        setShowUserFinder(true);
    };

    const handleCreateGroup = () => {
        setCreationMode('group');
        setShowAddMenu(false);
        setShowUserFinder(true);
    };

    const handleUserSelected = async (selectedIds) => {
        if (!selectedIds || selectedIds.length === 0) return;
        
        setShowUserFinder(false);

        if (creationMode === 'chat') {
            await finalizeCreateChat(selectedIds[0]);
        } else if (creationMode === 'group') {
            const requesterId = authProfile?.id || authProfile?.short_code || 'unknown';
            const proposedMembers = new Set([requesterId, ...selectedIds]);

            if (proposedMembers.size > 55) {
                alert("A group cannot have more than 55 members (including you).");
                return;
            }

            const duplicateGroup = groups.find(g => {
                if (g.members.length !== proposedMembers.size) return false;
                return g.members.every(m => proposedMembers.has(m));
            });

            if (duplicateGroup) {
                alert("You already have a group with these exact members.");
                return;
            }

            setGroupMembers(selectedIds);
            setGroupName('');
            setGroupDp(null);
            setShowGroupDetails(true);
        }
    };

    const finalizeCreateChat = async (targetUserId) => {
        const requesterId = authProfile?.id || authProfile?.short_code || 'unknown';
        setLoadingMsg('Setting up chat request...');
        setLoading(true);

        try {
            if (!window.electron) throw new Error("Electron API not available");

            const reqResult = await window.electron.invoke('add-chat-request', {
                userId: targetUserId,
                requesterId: requesterId
            });

            if (!reqResult.success) {
                throw new Error(reqResult.error || "Failed to create chat request in cloud");
            }

            // Pass resSharingLocation returned by add-chat-request (the one we generated)
            await window.electron.invoke('add-network-chat', {
                userId: targetUserId,
                resSharingLocation: reqResult.resSharingLocation || null
            });
            await loadData();
        } catch (error) {
            console.error('Error creating chat:', error);
            alert(`Error: ${error.message}`);
        } finally {
            setLoading(false);
        }
    };

    const handleCreateGroupFinal = async () => {
        if (!groupName.trim()) {
            alert("Please provide a group name");
            return;
        }
        if (groupName.trim().length > 15) {
            alert("Group name cannot exceed 15 characters");
            return;
        }

        const requesterId = authProfile?.id || authProfile?.short_code || 'unknown';
        const allMembers = [requesterId, ...groupMembers];

        setShowGroupDetails(false);
        setLoadingMsg('Creating group...');
        setLoading(true);

        try {
            const utcDateStr = await getWallClockTime();
            const utcTimestamp = new Date(utcDateStr).getTime();
            const groupId = crypto.randomUUID();

            const res = await window.electron.invoke('create-group', {
                groupId,
                groupName,
                groupDp,
                memberIds: allMembers,
                utcTimestamp,
                requesterId
            });

            if (!res.success) throw new Error(res.error || "Failed to create group");

            await loadData();
        } catch (error) {
            console.error('Error creating group:', error);
            alert(`Error: ${error.message}`);
        } finally {
            setLoading(false);
        }
    };

    // Called when user clicks 📞 or 🎥 inside the online-friends panel
    const handleCallFriend = (friend, callType) => {
        callManager.initiateCall(
            friend.deviceId,
            friend.userId,
            friend.userName,
            callType   // 'audio' | 'video'
        ).catch(e => console.error('[Call] initiateCall failed:', e));
    };

    return (
        <div className="p-8 max-w-7xl mx-auto text-white relative h-full overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between mb-8">
                <h1 className="text-3xl font-bold">My Network</h1>
                
                <div className="flex items-center gap-3">
                    {/* Start a Call button */}
                    <button
                        id="start-call-btn"
                        onClick={() => setShowCallPanel(true)}
                        className="flex items-center gap-2 bg-emerald-600/15 hover:bg-emerald-600/25
                                   border border-emerald-500/25 hover:border-emerald-500/40
                                   text-emerald-400 hover:text-emerald-300
                                   px-4 py-2 rounded-xl transition-all font-medium text-sm
                                   shadow-lg shadow-emerald-500/5"
                    >
                        <Phone size={15} />
                        Start a Call
                    </button>

                    <div className="relative">
                        <button 
                            onClick={() => setShowAddMenu(!showAddMenu)}
                            className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-xl transition-colors font-medium shadow-lg shadow-indigo-500/20"
                        >
                            <Plus size={18} />
                            Add
                        </button>

                        {/* Add Dropdown Menu */}
                        {showAddMenu && (
                            <div className="absolute top-full right-0 mt-2 w-56 bg-[#131118] border border-white/10 rounded-xl shadow-2xl py-2 z-50 animate-in fade-in slide-in-from-top-2">
                                <button 
                                    onClick={handleCreateChat}
                                    className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-white/5 transition-colors text-sm font-medium"
                                >
                                    <MessageSquarePlus size={16} className="text-indigo-400" />
                                    Create a new chat
                                </button>
                                <button 
                                    onClick={handleCreateGroup}
                                    className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-white/5 transition-colors text-sm font-medium"
                                >
                                    <Users size={16} className="text-emerald-400" />
                                    Create a new group
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Chat List */}
            <h2 className="text-xl font-semibold mb-4 text-zinc-300">Chats</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-10">
                {chats.length === 0 ? (
                    <div className="col-span-full py-8 flex flex-col items-center justify-center text-zinc-500 bg-black/20 rounded-2xl border border-white/5">
                        <MessageSquarePlus size={24} className="mb-2 opacity-20" />
                        <p className="text-sm">No chats yet.</p>
                    </div>
                ) : (
                    chats.map(chat => {
                    const userId = chat.userId;
                    return (
                        <div 
                            key={userId} 
                            onClick={async () => {
                                if (unseenChatIds.has(userId)) {
                                    await window.electron.invoke('clear-chat-unseen', userId);
                                    setUnseenChatIds(prev => { const n = new Set(prev); n.delete(userId); return n; });
                                }
                                setActiveChat(chat);
                            }}
                            className={`relative bg-zinc-900 border rounded-2xl p-4 flex items-center gap-4 hover:border-indigo-500/30 transition-colors cursor-pointer group ${
                                unseenChatIds.has(userId)
                                    ? 'border-indigo-500/60 shadow-[0_0_16px_rgba(99,102,241,0.15)]'
                                    : 'border-zinc-800'
                            }`}
                        >
                            {/* Unseen badge */}
                            {unseenChatIds.has(userId) && (
                                <span className="absolute top-2.5 right-3 flex items-center gap-1.5">
                                    <span className="w-2 h-2 bg-indigo-400 rounded-full animate-pulse" />
                                    <span className="text-[10px] text-indigo-400 font-semibold">New</span>
                                </span>
                            )}
                            {entityDps[userId] ? (
                                <img src={entityDps[userId]} className="w-10 h-10 rounded-full object-cover flex-shrink-0 group-hover:scale-105 transition-transform" alt="DP" />
                            ) : (
                                <div className="w-10 h-10 rounded-full bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                                    <User size={18} className="text-indigo-400" />
                                </div>
                            )}
                            <div className="flex flex-col overflow-hidden">
                                <span className="font-semibold truncate">
                                    {userNames[userId] || 'Loading Name...'}
                                </span>
                                <span className="text-xs text-zinc-500 font-mono truncate">
                                    ID: {userId}
                                </span>
                            </div>
                        </div>
                    );
                })
                )}
            </div>

            {/* Group List */}
            <h2 className="text-xl font-semibold mb-4 text-zinc-300">Groups</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pb-20">
                {groups.length === 0 ? (
                    <div className="col-span-full py-8 flex flex-col items-center justify-center text-zinc-500 bg-black/20 rounded-2xl border border-white/5">
                        <Users size={24} className="mb-2 opacity-20" />
                        <p className="text-sm">No groups yet.</p>
                    </div>
                ) : (
                    groups.map(g => (
                        <div 
                            key={g.groupId} 
                            onClick={async () => {
                                if (unseenGroupIds.has(g.groupId)) {
                                    await window.electron.invoke('clear-group-unseen', g.groupId);
                                    setUnseenGroupIds(prev => { const n = new Set(prev); n.delete(g.groupId); return n; });
                                }
                                setActiveGroup(g);
                            }}
                            className={`relative bg-zinc-900 border rounded-2xl p-4 flex flex-col gap-3 hover:border-emerald-500/30 transition-colors cursor-pointer group ${
                                unseenGroupIds.has(g.groupId)
                                    ? 'border-emerald-500/60 shadow-[0_0_16px_rgba(52,211,153,0.12)]'
                                    : 'border-zinc-800'
                            }`}
                        >
                            {/* Unseen badge */}
                            {unseenGroupIds.has(g.groupId) && (
                                <span className="absolute top-2.5 right-3 flex items-center gap-1.5">
                                    <span className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
                                    <span className="text-[10px] text-emerald-400 font-semibold">New</span>
                                </span>
                            )}
                            <div className="flex items-center gap-3">
                                {entityDps[g.groupId] ? (
                                    <img src={entityDps[g.groupId]} className="w-10 h-10 rounded-full object-cover flex-shrink-0 group-hover:scale-105 transition-transform shadow-md" alt="DP" />
                                ) : (
                                    <div className="w-10 h-10 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                                        <Users size={18} className="text-emerald-400" />
                                    </div>
                                )}
                                <div className="flex flex-col overflow-hidden">
                                    <span className="font-semibold truncate">{g.name}</span>
                                    <span className="text-xs text-zinc-500 font-mono truncate">
                                        {g.members.length} members
                                    </span>
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-1">
                                {g.members.slice(0, 5).map(mId => (
                                    <div key={mId} className="px-2 py-0.5 bg-white/5 rounded-md text-[10px] text-zinc-400 font-medium truncate max-w-[80px]">
                                        {userNames[mId] || mId}
                                    </div>
                                ))}
                                {g.members.length > 5 && (
                                    <div className="px-2 py-0.5 bg-white/5 rounded-md text-[10px] text-zinc-400 font-medium">
                                        +{g.members.length - 5}
                                    </div>
                                )}
                            </div>
                        </div>
                    ))
                )}
            </div>

            {/* UserFinder Modal */}
            {showUserFinder && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
                    <div className="relative w-full max-w-sm h-[70vh] min-h-[550px] max-h-[800px]">
                        <button 
                            onClick={() => setShowUserFinder(false)}
                            className="absolute -top-12 right-0 p-2 text-white/50 hover:text-white bg-white/5 hover:bg-white/10 rounded-full transition-colors"
                        >
                            <X size={20} />
                        </button>
                        <UserFinder 
                            authProfile={authProfile}
                            maxSelection={creationMode === 'chat' ? 1 : 54}
                            minSelection={creationMode === 'chat' ? 1 : 2}
                            onRecipientsSelected={handleUserSelected}
                        />
                    </div>
                </div>
            )}

            {/* Group Details Modal */}
            {showGroupDetails && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
                    <div className="bg-[#131118] border border-white/10 rounded-3xl p-6 w-full max-w-sm shadow-2xl relative">
                        <button 
                            onClick={() => setShowGroupDetails(false)}
                            className="absolute top-4 right-4 p-2 text-white/50 hover:text-white bg-white/5 hover:bg-white/10 rounded-full transition-colors"
                        >
                            <X size={16} />
                        </button>

                        <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
                            <Users size={20} className="text-emerald-400" />
                            Group Details
                        </h2>

                        <div className="flex flex-col items-center mb-6">
                            <div 
                                onClick={() => setShowCropper(true)}
                                className="w-24 h-24 rounded-full border-2 border-dashed border-white/20 hover:border-emerald-500/50 flex flex-col items-center justify-center bg-white/5 cursor-pointer transition-colors relative overflow-hidden group"
                            >
                                {groupDp ? (
                                    <>
                                        <img src={groupDp} alt="Group DP" className="w-full h-full object-cover" />
                                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                            <ImageIcon size={24} className="text-white" />
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <ImageIcon size={24} className="text-zinc-500 mb-1" />
                                        <span className="text-[10px] text-zinc-500 font-medium">Set DP</span>
                                    </>
                                )}
                            </div>
                        </div>

                        <div className="mb-6">
                            <label className="block text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">
                                Group Name
                            </label>
                            <input 
                                type="text"
                                value={groupName}
                                onChange={e => setGroupName(e.target.value.slice(0, 15))}
                                maxLength={15}
                                placeholder="Enter group name..."
                                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
                                autoFocus
                            />
                        </div>

                        <div className="bg-white/5 rounded-xl p-3 mb-6">
                            <span className="text-xs text-zinc-400 font-medium">
                                {groupMembers.length} members selected (plus you)
                            </span>
                        </div>

                        <button 
                            onClick={handleCreateGroupFinal}
                            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-all shadow-lg shadow-emerald-500/20 active:scale-[0.98]"
                        >
                            Create Group
                        </button>
                    </div>
                </div>
            )}

            {/* Profile Cropper */}
            {showCropper && (
                <ProfilePictureCropper
                    isOpen={showCropper}
                    onClose={() => setShowCropper(false)}
                    onSave={(b64) => { setGroupDp(b64); setShowCropper(false); }}
                    themeColor="#10b981" // emerald-500
                    initialImage={null}
                />
            )}

            {/* Active Group Interface */}
            <GroupInterface 
                group={activeGroup} 
                onClose={() => setActiveGroup(null)} 
                authProfile={authProfile}
            />

            {/* Active Chat Interface */}
            <ChatInterface 
                chat={activeChat} 
                onClose={() => setActiveChat(null)} 
                authProfile={authProfile}
            />

            {/* Online Friends / Call Panel */}
            {showCallPanel && (
                <OnlineFriendsPanel
                    onClose={() => setShowCallPanel(false)}
                    onCallFriend={handleCallFriend}
                />
            )}

            {/* Fullscreen Loader */}
            {loading && (
                <div className="fixed inset-0 z-[110] flex flex-col items-center justify-center bg-black/80 backdrop-blur-md animate-in fade-in">
                    <Loader2 size={48} className="text-indigo-500 animate-spin mb-4" />
                    <p className="text-lg font-medium text-white animate-pulse">{loadingMsg}</p>
                </div>
            )}

        </div>
    );
};

export default Sharing;
