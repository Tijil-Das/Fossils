import { useState, useEffect, memo } from 'react';
import { User, Bell } from 'lucide-react';
import { getCurrentAccount } from '../utils/store';
import { useUIStore } from '../utils/uiStore';
import NotificationPanel from './NotificationPanel';

const FloatingProfileIcon = memo(({ setCurrentView }) => {
    const { setSettingsNavigation } = useUIStore();
    
    // Profile pic state
    const [profilePic, setProfilePic] = useState(null);
    const [imgVersion] = useState(() => Date.now());

    // Notification states
    const [isHovered, setIsHovered] = useState(false);
    const [unreadCount, setUnreadCount] = useState(0);
    const [publisherNotifCount, setPublisherNotifCount] = useState(0);
    const [isPanelOpen, setIsPanelOpen] = useState(false);

    // Fetch unread count
    const fetchUnreadCount = async () => {
        if (!window.notifications) return;
        try {
            const res = await window.notifications.count({ unreadOnly: true });
            if (res.success) {
                setUnreadCount(res.count);
            }
        } catch (err) {
            console.error('[FloatingProfile] Error counting unread:', err);
        }
    };

    useEffect(() => {
        // Load Profile Pic
        const loadProfile = async () => {
            if (!window.electron) return;
            const acc = getCurrentAccount();
            if (acc) {
                const pic = await window.electron.invoke('get-profile-picture', acc);
                setProfilePic(pic);
            }
        };
        loadProfile();

        // Listen for profile updates
        const { ipcRenderer } = window.require('electron');
        const handleProfileUpdate = (_event, { accountName }) => {
            const current = getCurrentAccount();
            if (accountName === current) {
                ipcRenderer.invoke('get-profile-picture', accountName).then(setProfilePic);
            }
        };
        ipcRenderer.on('profile-picture-updated', handleProfileUpdate);

        // Fetch initial unread count
        fetchUnreadCount();
        
        // Listen for new file-share notifications
        const handleNotifUpdate = () => fetchUnreadCount();
        window.addEventListener('notifications-updated', handleNotifUpdate);

        // Listen for publisher notifications to bump the badge
        const seenPublisherResources = new Set();
        const handlePublisherNotif = (e) => {
            const rid = e.detail?.resource_id;
            if (rid && seenPublisherResources.has(rid)) return;
            if (rid) seenPublisherResources.add(rid);
            setPublisherNotifCount(prev => prev + 1);
        };
        window.addEventListener('nostr-publisher-notification', handlePublisherNotif);

        return () => {
            ipcRenderer.removeListener('profile-picture-updated', handleProfileUpdate);
            window.removeEventListener('notifications-updated', handleNotifUpdate);
            window.removeEventListener('nostr-publisher-notification', handlePublisherNotif);
        };
    }, []);

    const handleProfileClick = () => {
        const currentAcc = getCurrentAccount();
        setSettingsNavigation({ tab: 'account', expandAccount: currentAcc });
        if (setCurrentView) {
            setCurrentView('settings');
        }
    };

    const handleBellClick = async () => {
        if (window.notifications && unreadCount > 0) {
            await window.notifications.markAllRead();
            setUnreadCount(0);
        }
        setPublisherNotifCount(0); // reset publisher badge on open
        setIsPanelOpen(true);
    };

    const totalBadge = unreadCount + publisherNotifCount;

    return (
        <>
            <div
                className="fixed top-3 left-3 z-50 flex items-center"
                style={{ WebkitAppRegion: 'no-drag' }}
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => setIsHovered(false)}
            >
                {/* The pill wrapper that expands on hover */}
                <div 
                    className={`flex items-center bg-zinc-800/90 backdrop-blur-md rounded-full border border-zinc-700/50 shadow-md transition-all duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                        isHovered ? 'w-[104px]' : 'w-12'
                    } h-12 overflow-hidden`}
                >
                    {/* Profile Picture (always visible, left aligned) */}
                    <button
                        onClick={handleProfileClick}
                        className="w-12 h-12 flex-shrink-0 flex items-center justify-center hover:opacity-80 transition-opacity outline-none rounded-full overflow-hidden bg-zinc-800"
                        title="Settings"
                    >
                        {profilePic ? (
                            <img src={profilePic} alt="Profile" className="w-full h-full object-cover" style={{ imageRendering: 'auto' }} />
                        ) : (
                            <img src={`./Student.png?v=${imgVersion}`} alt="Profile" className="w-full h-full object-cover" style={{ imageRendering: 'auto' }} />
                        )}
                    </button>

                    {/* Bell Icon (slides in from the right) */}
                    <div 
                        className={`flex-1 flex justify-center items-center transition-opacity duration-200 ${
                            isHovered ? 'opacity-100' : 'opacity-0'
                        }`}
                    >
                        <button
                            onClick={handleBellClick}
                            className="relative p-2 rounded-full text-zinc-300 hover:text-white hover:bg-white/10 transition-colors outline-none"
                            title="Notifications"
                        >
                            <Bell size={20} />
                            {totalBadge > 0 && (
                                <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-zinc-800 shadow-sm"></span>
                            )}
                        </button>
                    </div>
                </div>
            </div>

            {/* Notification Panel Modal */}
            <NotificationPanel 
                isOpen={isPanelOpen} 
                onClose={() => setIsPanelOpen(false)} 
            />
        </>
    );
});

FloatingProfileIcon.displayName = 'FloatingProfileIcon';

export default FloatingProfileIcon;
