import React, { useEffect } from 'react';
import { BookOpen } from 'lucide-react';

const GameAccessBlocker = ({ isStudySessionActive, gameEnded, onBack }) => {
    useEffect(() => {
        // Ensure loader is hidden if we are blocking the game mount
        if (typeof window.hideNoteLoader === 'function') {
            window.hideNoteLoader();
        }
    }, []);

    const handleExit = () => {
        if (onBack) {
            onBack();
            return;
        }
        try {
            const { ipcRenderer } = window.require('electron');
            ipcRenderer.send('go-to-study');
        } catch (e) {
            console.error('IPC error', e);
            window.close(); // Fallback
        }
    };

    return (
        <div className="min-h-screen bg-gradient-to-br from-zinc-900 to-black flex items-center justify-center p-4 absolute inset-0 z-50">
            <div className="text-center max-w-md">
                <div className="w-24 h-24 mx-auto mb-6 bg-zinc-800/50 rounded-full flex items-center justify-center">
                    <BookOpen size={48} className="text-primary" />
                </div>
                <h2 className="text-2xl font-bold mb-3 text-white">
                    {isStudySessionActive
                        ? "Active Study Session"
                        : (gameEnded ? "Time's Up!" : "Study More to Play")
                    }
                </h2>
                <p className="text-zinc-400 mb-6">
                    {isStudySessionActive
                        ? "You can't Play the Game during an active Study session. Either Stop or Complete the Study Session to play the Game"
                        : (gameEnded
                            ? "Your gameplay time has run out. Complete more study sessions to earn more game time!"
                            : "You don't have any gameplay time available. Start a study session to earn game time!"
                        )
                    }
                </p>

                <button
                    onClick={handleExit}
                    className="px-6 py-3 bg-primary hover:bg-blue-600 text-white rounded-xl font-medium transition-colors"
                >
                    {onBack ? "Go Back" : "Go Back to Study Session"}
                </button>
            </div>
        </div>
    );
};

export default GameAccessBlocker;
