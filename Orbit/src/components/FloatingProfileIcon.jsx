import { useState, useEffect, memo } from 'react';
import { User } from 'lucide-react';
import { getCurrentAccount } from '../utils/store';
import { useUIStore } from '../utils/uiStore';

const FloatingProfileIcon = memo(({ setCurrentView }) => {
    const [profilePic, setProfilePic] = useState(null);
    const [imgVersion] = useState(() => Date.now());
    const { setSettingsNavigation } = useUIStore();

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

        return () => {
            ipcRenderer.removeListener('profile-picture-updated', handleProfileUpdate);
        };
    }, []);

    const handleClick = () => {
        const currentAcc = getCurrentAccount();
        setSettingsNavigation({ tab: 'account', expandAccount: currentAcc });
        if (setCurrentView) {
            setCurrentView('settings');
        }
    };

    return (
        <div
            className="fixed top-3 left-3 z-[100]"
            style={{ WebkitAppRegion: 'no-drag' }}
        >
            <button
                onClick={handleClick}
                className="w-12 h-12 rounded-full bg-zinc-800 flex items-center justify-center overflow-hidden border border-zinc-700/50 shadow-md hover:border-primary transition-all active:scale-95 group"
            >
                {/* profilePic will now contain the base64 of custom OR default image from backend */}
                {profilePic ? (
                    <img src={profilePic} alt="Profile" className="w-full h-full object-cover group-hover:opacity-80 transition-opacity" style={{ imageRendering: 'auto' }} />
                ) : (
                    <img src={`./Student.png?v=${imgVersion}`} alt="Profile" className="w-full h-full object-cover group-hover:opacity-80 transition-opacity" style={{ imageRendering: 'auto' }} />
                )}
            </button>
        </div>
    );
});

FloatingProfileIcon.displayName = 'FloatingProfileIcon';

export default FloatingProfileIcon;
