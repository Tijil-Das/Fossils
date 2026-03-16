import React, { useState, Suspense } from 'react';
import { Music, Gamepad2, ArrowLeft } from 'lucide-react';
import MusicLibrary from './MusicLibrary';

const UnwindSection = () => {
    const [view, setView] = useState('menu'); // 'menu', 'music'

    if (view === 'music') {
        return (
            <div className="h-full flex flex-col">
                <div className="flex-1 overflow-hidden">
                    <MusicLibrary onBack={() => setView('menu')} />
                </div>
            </div>
        );
    }

    const handleLaunchGame = () => {
        try {
            const { ipcRenderer } = window.require('electron');
            ipcRenderer.invoke('open-game-window');
        } catch (error) {
            console.error('Failed to launch game window:', error);
        }
    };

    return (
        <div className="h-full w-full p-8 flex flex-col items-center justify-center relative overflow-hidden">
            {/* Background Ambience handled by global app theme now, removed custom overrides for consistency */}

            <h1 className="text-5xl font-bold mb-12 text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-400 drop-shadow-lg z-10 font-outfit">
                Take a Break
            </h1>

            <div className="flex flex-wrap justify-center gap-8 z-10 max-w-5xl w-full">
                {/* Music Card */}
                <button
                    onClick={() => setView('music')}
                    className="group relative w-[400px] h-64 rounded-3xl overflow-hidden border border-zinc-800 bg-surface hover:border-primary transition-all duration-500 hover:scale-105 hover:shadow-2xl hover:shadow-blue-500/20 flex flex-col items-center justify-center gap-6"
                >
                    <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                    <div className="p-6 bg-primary/10 rounded-full group-hover:bg-primary/20 transition-colors duration-500">
                        <Music size={48} className="text-primary transition-colors" />
                    </div>
                    <span className="text-2xl font-medium text-white tracking-wide">
                        Music
                    </span>
                </button>

                {/* Game Card */}
                <button
                    onClick={handleLaunchGame}
                    className="group relative w-[400px] h-64 rounded-3xl overflow-hidden border border-zinc-800 bg-surface hover:border-purple-500 transition-all duration-500 hover:scale-105 hover:shadow-2xl hover:shadow-purple-500/20 flex flex-col items-center justify-center gap-6"
                >
                    <div className="absolute inset-0 bg-purple-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                    <div className="p-6 bg-purple-500/10 rounded-full group-hover:bg-purple-500/20 transition-colors duration-500">
                        <Gamepad2 size={48} className="text-purple-400 transition-colors" />
                    </div>
                    <span className="text-2xl font-medium text-white tracking-wide">
                        Game
                    </span>
                </button>
            </div>

            <p className="mt-12 text-zinc-500 text-sm z-10">
                Choose an activity to relax and recharge.
            </p>
        </div>
    );
};

export default UnwindSection;
