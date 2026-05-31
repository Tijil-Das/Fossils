import { useState, useEffect } from 'react';
import { calculateAndConvertGameplayTime } from '../utils/store';

export const useGameAccess = () => {
    const [initialGameplaySeconds] = useState(() => {
        const t = calculateAndConvertGameplayTime();
        return (Number.isFinite(t) && t > 0) ? t : 0;
    });
    
    const [isStudySessionActive, setIsStudySessionActive] = useState(false);

    useEffect(() => {
        if (!window.electron) return;

        window.electron.invoke('get-session-status').then(status => {
            setIsStudySessionActive(status);
        });

        const unsubscribe = window.electron.on('session-status-changed', (status) => {
            setIsStudySessionActive(status);
        });

        const pollInterval = setInterval(() => {
            window.electron.invoke('get-session-status').then(status => {
                setIsStudySessionActive(status);
            });
        }, 10000);

        return () => {
            if (unsubscribe) unsubscribe();
            clearInterval(pollInterval);
        };
    }, []);

    return { initialGameplaySeconds, isStudySessionActive };
};
