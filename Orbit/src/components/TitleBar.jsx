import { useState, useEffect, memo } from 'react';
import { Minus, Square, X, Copy, User } from 'lucide-react';
import { getCurrentAccount } from '../utils/store';

const TitleBar = memo(() => {
    const [isMaximized, setIsMaximized] = useState(false);
    const [profilePic, setProfilePic] = useState(null);
    const { ipcRenderer } = window.require('electron');

    useEffect(() => {
        const checkMaximized = async () => {
            const maximized = await ipcRenderer.invoke('window-is-maximized');
            setIsMaximized(maximized);
        };
        checkMaximized();

        // Load Profile Pic
        const loadProfile = async () => {
            const acc = getCurrentAccount();
            if (acc) {
                const pic = await ipcRenderer.invoke('get-profile-picture', acc);
                setProfilePic(pic);
            }
        };
        loadProfile();

        // Listen for window state changes
        const handleResize = () => checkMaximized();
        window.addEventListener('resize', handleResize);

        // Listen for profile updates
        const handleProfileUpdate = (_event, { accountName }) => {
            const current = getCurrentAccount();
            if (accountName === current) {
                ipcRenderer.invoke('get-profile-picture', accountName).then(setProfilePic);
            }
        };
        ipcRenderer.on('profile-picture-updated', handleProfileUpdate);

        return () => {
            window.removeEventListener('resize', handleResize);
            ipcRenderer.removeListener('profile-picture-updated', handleProfileUpdate);
        };
    }, [ipcRenderer]);

    const handleMinimize = () => ipcRenderer.send('window-minimize');
    const handleMaximize = () => {
        ipcRenderer.send('window-maximize');
        setIsMaximized(!isMaximized);
    };
    const handleClose = () => ipcRenderer.send('window-close');

    return (
        <div className="h-8 flex items-center justify-between select-none"
            style={{ WebkitAppRegion: 'drag' }}
        >
            {/* Left: Profile Icon */}
            <div className="flex items-center pl-3 h-full gap-2" style={{ WebkitAppRegion: 'no-drag' }}>
                <div className="w-5 h-5 rounded-full bg-zinc-700 flex items-center justify-center overflow-hidden border border-zinc-600">
                    {profilePic ? (
                        <img src={profilePic} alt="Profile" className="w-full h-full object-cover" />
                    ) : (
                        <User size={12} className="text-zinc-400" />
                    )}
                </div>
                <span className="text-[11px] font-medium text-zinc-400">Orbit</span>
            </div>

            {/* Window Controls */}
            <div className="flex h-full" style={{ WebkitAppRegion: 'no-drag' }}>
                <button
                    onClick={handleMinimize}
                    className="w-11 h-full flex items-center justify-center hover:bg-zinc-700 transition-colors"
                    title="Minimize"
                >
                    <Minus size={14} />
                </button>
                <button
                    onClick={handleMaximize}
                    className="w-11 h-full flex items-center justify-center hover:bg-zinc-700 transition-colors"
                    title={isMaximized ? "Restore" : "Maximize"}
                >
                    {isMaximized ? <Copy size={12} className="rotate-180" /> : <Square size={12} />}
                </button>
                <button
                    onClick={handleClose}
                    className="w-11 h-full flex items-center justify-center hover:bg-red-600 transition-colors"
                    title="Close"
                >
                    <X size={16} />
                </button>
            </div>
        </div>
    );
});

TitleBar.displayName = 'TitleBar';

export default TitleBar;
