import React, { useState, useEffect, useCallback } from 'react';
import { X, Pin, PinOff, Trash2, BellRing, Files, Clock, FileDown, CheckCheck, BookOpen } from 'lucide-react';

export default function NotificationPanel({ isOpen, onClose, onPublisherNotifCount }) {
    const [notifications, setNotifications] = useState([]);
    const [publisherNotifications, setPublisherNotifications] = useState([]);
    const [networkNotifications, setNetworkNotifications] = useState([]);
    const [readReceipts, setReadReceipts] = useState(new Set());
    const [isLoading, setIsLoading] = useState(false);
    const [isNostrSyncing, setIsNostrSyncing] = useState(false);

    const fetchNotifications = async () => {
        if (!window.notifications) return;
        setIsLoading(true);
        try {
            const res = await window.notifications.list({ undismissedOnly: true });
            if (res.success) {
                setNotifications(res.notifications);
            }
        } catch (err) {
            console.error('[NotificationPanel] fetch error:', err);
        } finally {
            setIsLoading(false);
        }
    };

    const dismissPublisherNotif = useCallback((id) => {
        setPublisherNotifications(prev => prev.filter(n => n._id !== id));
    }, []);

    const dismissNetworkNotif = useCallback((id) => {
        setNetworkNotifications(prev => prev.filter(n => n._id !== id));
    }, []);

    useEffect(() => {
        if (isOpen) {
            fetchNotifications();
        }
        
        const onReceiptReceived = (e) => {
            const { shareId } = e.detail;
            setReadReceipts(prev => {
                const next = new Set(prev);
                next.add(shareId);
                return next;
            });
        };
        
        const onSyncStatus = (e) => setIsNostrSyncing(e.detail);

        const onPublisherNotif = (e) => {
            const data = e.detail;
            setPublisherNotifications(prev => {
                // Deduplicate by resource_id
                if (prev.some(n => n.resource_id === data.resource_id)) return prev;
                const updated = [{ ...data, _id: crypto.randomUUID(), _at: Date.now() }, ...prev];
                // Notify the badge counter in FloatingProfileIcon
                window.dispatchEvent(new Event('notifications-updated'));
                return updated;
            });
        };

        let removeNetworkNotifListener = null;
        if (window.electron && window.electron.on) {
            removeNetworkNotifListener = window.electron.on('network-notification', (msg) => {
                setNetworkNotifications(prev => {
                    const updated = [{ msg, _id: crypto.randomUUID(), _at: Date.now() }, ...prev];
                    window.dispatchEvent(new Event('notifications-updated'));
                    return updated;
                });
            });
        }
        
        window.addEventListener('nostr-read-receipt', onReceiptReceived);
        window.addEventListener('nostr-sync-status', onSyncStatus);
        window.addEventListener('nostr-publisher-notification', onPublisherNotif);
        
        return () => {
            window.removeEventListener('nostr-read-receipt', onReceiptReceived);
            window.removeEventListener('nostr-sync-status', onSyncStatus);
            window.removeEventListener('nostr-publisher-notification', onPublisherNotif);
            if (removeNetworkNotifListener) removeNetworkNotifListener();
        };
    }, [isOpen]);

    const handleClearAll = async () => {
        if (!window.notifications) return;
        try {
            await window.notifications.deleteAllDismissed(); // Optional cleanup
            
            // Dismiss all unpinned
            const unpinned = notifications.filter(n => !n.pinned);
            for (const n of unpinned) {
                await window.notifications.dismiss(n.id);
            }
            fetchNotifications();
            window.dispatchEvent(new Event('notifications-updated'));
        } catch (err) {
            console.error('[NotificationPanel] clear all error:', err);
        }
    };

    const handleDismiss = async (e, id) => {
        e.stopPropagation();
        if (!window.notifications) return;
        try {
            await window.notifications.dismiss(id);
            fetchNotifications();
            window.dispatchEvent(new Event('notifications-updated'));
        } catch (err) {
            console.error('[NotificationPanel] dismiss error:', err);
        }
    };

    const handleTogglePin = async (e, n) => {
        e.stopPropagation();
        if (!window.notifications) return;
        try {
            if (n.pinned) {
                await window.notifications.unpin(n.id);
            } else {
                await window.notifications.pin(n.id);
            }
            fetchNotifications();
        } catch (err) {
            console.error('[NotificationPanel] pin error:', err);
        }
    };

    const formatExpiry = (expiresAt, fileCount) => {
        if (!expiresAt) return null;
        const expiryDate = new Date(expiresAt);
        const now = new Date();
        
        // Remove time portion for comparison
        const d1 = new Date(expiryDate.getFullYear(), expiryDate.getMonth(), expiryDate.getDate());
        const d2 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        
        const diffDays = Math.ceil((d1 - d2) / (1000 * 60 * 60 * 24));
        const prefix = fileCount > 1 ? 'Files' : 'File';

        const formatter = new Intl.DateTimeFormat('en-GB', { 
            day: 'numeric', month: 'short', year: '2-digit' 
        });

        if (diffDays < 0) {
            return `${prefix} expired on ${formatter.format(expiryDate)}`;
        } else if (diffDays === 0) {
            return `${prefix} expires today`;
        } else {
            return `${prefix} expires on ${formatter.format(expiryDate)}`;
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[150] pointer-events-none flex justify-start items-start">
            {/* Click-away backdrop */}
            <div 
                className="absolute inset-0 pointer-events-auto bg-black/20 backdrop-blur-[2px]"
                onClick={onClose}
            />

            {/* Notification Panel (Windows 11 clipboard style floating panel) */}
            <div 
                className="absolute top-[70px] left-3 w-[360px] max-h-[80vh] flex flex-col bg-[#1c1c1e]/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl pointer-events-auto overflow-hidden animate-in slide-in-from-top-4 slide-in-from-left-4 fade-in duration-200"
            >
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-white/5 bg-white/[0.02]">
                    <div className="flex items-center gap-2 text-white font-semibold">
                        <BellRing size={16} className="text-indigo-400" />
                        <span>Notifications</span>
                    </div>
                    <div className="flex items-center gap-1">
                        <button 
                            onClick={handleClearAll}
                            className="text-xs font-medium text-gray-400 hover:text-white px-2 py-1 rounded-md hover:bg-white/10 transition-colors"
                        >
                            Clear all
                        </button>
                    </div>
                </div>

                {/* List */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-2">
                    {/* Nostr Sync Indicator */}
                    {isNostrSyncing && (
                        <div className="flex items-center justify-center gap-2 py-2 mb-2 bg-indigo-500/5 rounded-xl border border-indigo-500/10 animate-pulse">
                            <div className="w-3 h-3 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
                            <span className="text-xs font-medium text-indigo-400">Syncing read receipts...</span>
                        </div>
                    )}

                    {isLoading ? (
                        <div className="flex justify-center py-8">
                            <div className="w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                        </div>
                    ) : (notifications.length === 0 && publisherNotifications.length === 0 && networkNotifications.length === 0) ? (
                        <div className="flex flex-col items-center justify-center py-12 text-gray-500">
                            <BellRing size={32} className="opacity-20 mb-3" />
                            <p className="text-sm font-medium">No new notifications</p>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-1.5">
                            {/* Network / General System Notifications */}
                            {networkNotifications.map(n => (
                                <div
                                    key={n._id}
                                    className="group relative flex flex-col p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 transition-all"
                                >
                                    <button
                                        onClick={() => dismissNetworkNotif(n._id)}
                                        className="absolute top-2 right-2 p-1.5 text-gray-400 hover:text-red-400 rounded-md hover:bg-red-500/10 transition-colors opacity-0 group-hover:opacity-100"
                                        title="Dismiss"
                                    >
                                        <X size={14} />
                                    </button>
                                    <div className="flex items-start gap-3 pr-8">
                                        <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 bg-blue-500/20">
                                            <BellRing size={14} className="text-blue-400" />
                                        </div>
                                        <div className="flex flex-col min-w-0">
                                            <h4 className="text-sm font-semibold text-gray-100 flex items-center gap-1.5">
                                                {n.msg}
                                            </h4>
                                            <p className="text-[11px] text-blue-500/80 font-medium mt-1">Network Update</p>
                                        </div>
                                    </div>
                                </div>
                            ))}

                            {/* Publisher notifications — arrive via Nostr */}
                            {publisherNotifications.map(n => (
                                <div
                                    key={n._id}
                                    className="group relative flex flex-col p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 transition-all"
                                >
                                    <button
                                        onClick={() => dismissPublisherNotif(n._id)}
                                        className="absolute top-2 right-2 p-1.5 text-gray-400 hover:text-red-400 rounded-md hover:bg-red-500/10 transition-colors opacity-0 group-hover:opacity-100"
                                        title="Dismiss"
                                    >
                                        <X size={14} />
                                    </button>
                                    <div className="flex items-start gap-3 pr-8">
                                        <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 bg-emerald-500/20">
                                            <BookOpen size={14} className="text-emerald-400" />
                                        </div>
                                        <div className="flex flex-col min-w-0">
                                            <h4 className="text-sm font-semibold text-gray-100 truncate">
                                                {n.publisher_name || 'A publisher'} Published a Resource
                                            </h4>
                                            {n.resource_title && (
                                                <p className="text-xs text-gray-400 mt-0.5 truncate">{n.resource_title}</p>
                                            )}
                                            <p className="text-[11px] text-emerald-500/80 font-medium mt-1">New in Resource Library</p>
                                        </div>
                                    </div>
                                </div>
                            ))}

                            {notifications.map(n => {
                                const fileNames = n.fileNames || [];
                                const isExpired = n.expiresAt && new Date(n.expiresAt) < new Date();
                                
                                return (
                                    <div 
                                        key={n.id}
                                        className={`group relative flex flex-col p-3 rounded-xl transition-all ${
                                            n.pinned 
                                                ? 'bg-indigo-500/10 border border-indigo-500/20' 
                                                : 'bg-white/[0.03] hover:bg-white/[0.06] border border-transparent'
                                        }`}
                                    >
                                        {/* Action buttons (Pin & Cross) - show on hover */}
                                        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity bg-[#1c1c1e] pl-2 rounded-l-lg">
                                            <button 
                                                onClick={(e) => handleTogglePin(e, n)}
                                                className={`p-1.5 rounded-md transition-colors ${
                                                    n.pinned 
                                                        ? 'text-indigo-400 hover:bg-indigo-500/20' 
                                                        : 'text-gray-400 hover:text-white hover:bg-white/10'
                                                }`}
                                                title={n.pinned ? "Unpin" : "Pin"}
                                            >
                                                {n.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                                            </button>
                                            <button 
                                                onClick={(e) => handleDismiss(e, n.id)}
                                                className="p-1.5 text-gray-400 hover:text-red-400 rounded-md hover:bg-red-500/10 transition-colors"
                                                title="Dismiss"
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>

                                        {/* Content */}
                                        <div className="flex items-start gap-3 pr-12">
                                            <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${
                                                isExpired ? 'bg-red-500/15' : 'bg-indigo-500/20'
                                            }`}>
                                                <FileDown size={14} className={isExpired ? 'text-red-400' : 'text-indigo-400'} />
                                            </div>
                                            <div className="flex flex-col min-w-0">
                                                <h4 className="text-sm font-semibold text-gray-100 truncate flex items-center gap-1.5">
                                                    {n.senderName || 'Someone'} shared with you
                                                    {readReceipts.has(n.id) && (
                                                        <CheckCheck size={14} className="text-blue-400" title="Read" />
                                                    )}
                                                </h4>
                                                
                                                {/* Files preview */}
                                                <div className="flex items-center gap-1.5 text-xs text-gray-400 mt-1 mb-1.5">
                                                    <Files size={12} className="flex-shrink-0" />
                                                    <span className="truncate">
                                                        {fileNames.length > 0 ? fileNames[0] : 'Unknown file'}
                                                        {fileNames.length > 1 && ` +${fileNames.length - 1}`}
                                                    </span>
                                                </div>

                                                {/* Expiry */}
                                                <div className={`flex items-center gap-1.5 text-[11px] font-medium ${
                                                    isExpired ? 'text-red-400/80' : 'text-gray-500'
                                                }`}>
                                                    <Clock size={11} />
                                                    {formatExpiry(n.expiresAt, n.fileCount)}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
