import React, { useState, useEffect } from 'react';
import { BookOpen, Clock } from 'lucide-react';
import { calculateAndConvertGameplayTime, setGameplayBalance } from '../utils/store';

/**
 * GameGate - A wrapper component that checks gameplay balance before loading a game.
 * If the user has no gameplay time available, it shows a "Study more" message.
 */
const GameGate = ({ children, GameComponent }) => {
    // Calculate gameplay time immediately on mount
    // Note: We access store directly to avoid async delay, assuming store is sync
    const [initialGameplaySeconds] = useState(() => {
        const t = calculateAndConvertGameplayTime();
        return (Number.isFinite(t) && t > 0) ? t : 0;
    });
    const [remainingSeconds, setRemainingSeconds] = useState(initialGameplaySeconds);
    const [gameEnded, setGameEnded] = useState(false);
    const [isGameReady, setIsGameReady] = useState(false);
    const [isGameActive, setIsGameActive] = useState(false);
    const [isStudySessionActive, setIsStudySessionActive] = useState(false);

    // Check for active study session (PRIORITY 1)
    useEffect(() => {
        if (!window.electron) return;

        // Check status on mount
        window.electron.invoke('get-session-status').then(status => {
            setIsStudySessionActive(status);
        });

        // Listen for status changes
        const unsubscribe = window.electron.on('session-status-changed', (status) => {
            setIsStudySessionActive(status);
        });

        // Poll every 10 seconds to catch sessions started after game launch
        const pollInterval = setInterval(() => {
            window.electron.invoke('get-session-status').then(status => {
                setIsStudySessionActive(status);
            });
        }, 10000); // 10 seconds

        return () => {
            if (unsubscribe) unsubscribe();
            clearInterval(pollInterval);
        };
    }, []);

    // Countdown timer - Only runs when game is ready AND active
    useEffect(() => {
        if (initialGameplaySeconds === 0 || gameEnded || !isGameReady || !isGameActive) return;

        const interval = setInterval(() => {
            setRemainingSeconds(prev => {
                const newVal = Math.max(0, prev - 1);
                // Persist balance every second
                setGameplayBalance(newVal);

                if (newVal === 0) {
                    setGameEnded(true);
                }
                return newVal;
            });
        }, 1000);

        return () => clearInterval(interval);
    }, [initialGameplaySeconds, gameEnded, isGameReady, isGameActive]);



    // 1. PRIORITY: Active study session check (always blocks)
    // 2. Secondary check: No gameplay time available OR Game Ended
    const isBlocked = isStudySessionActive || initialGameplaySeconds < 1 || gameEnded;

    useEffect(() => {
        if (isBlocked) {
            // Ensure loader is hidden if we are blocking the game mount
            if (typeof window.hideNoteLoader === 'function') {
                window.hideNoteLoader();
            }
        }
    }, [isBlocked]);

    if (isBlocked) {
        const handleExit = () => {
            try {
                const { ipcRenderer } = window.require('electron');
                ipcRenderer.send('go-to-study');
            } catch (e) {
                console.error('IPC error', e);
                window.close(); // Fallback
            }
        };

        return (
            <div className="min-h-screen bg-gradient-to-br from-zinc-900 to-black flex items-center justify-center p-4">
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
                        Go Back to Study Session
                    </button>
                </div>
            </div>
        );
    }

    // 2. Has gameplay time - render game
    // We pass setIsGameReady to the child so it can tell us when loading finishes
    // We also pass remainingSeconds so the game can display it in its own UI
    return (
        <div className="relative">
            {/* Render the actual game with callback */}
            {GameComponent ? <GameComponent
                onGameReady={() => setIsGameReady(true)}
                onGameActivityChange={setIsGameActive}
                remainingSeconds={remainingSeconds}
            /> : children}
        </div>
    );
};

export default GameGate;
