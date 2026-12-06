import { useState, useEffect } from 'react';
import { setGameplayBalance } from '../utils/store';

export const useGameTimer = (initialSeconds, isGameReady, isGameActive) => {
    const [remainingSeconds, setRemainingSeconds] = useState(initialSeconds);
    const [gameEnded, setGameEnded] = useState(false);

    useEffect(() => {
        if (initialSeconds === 0 || gameEnded || !isGameReady || !isGameActive) return;

        const interval = setInterval(() => {
            setRemainingSeconds(prev => {
                const newVal = Math.max(0, prev - 1);
                // TEMPORARY: Disabled for P2P testing to avoid overwriting database
                // setGameplayBalance(newVal);

                if (newVal === 0) {
                    setGameEnded(true);
                }
                return newVal;
            });
        }, 1000);

        return () => clearInterval(interval);
    }, [initialSeconds, gameEnded, isGameReady, isGameActive]);

    return { remainingSeconds, gameEnded };
};
