import React from 'react';

const GameTimerDisplay = ({ remainingSeconds, className = '' }) => {
    return (
        <span className={`font-mono text-sm font-bold ${remainingSeconds !== undefined && remainingSeconds < 30 ? 'text-red-400 animate-pulse' : 'text-zinc-400'} ${className}`}>
            {remainingSeconds !== undefined ? `${Math.floor(remainingSeconds / 60)}:${Math.floor(remainingSeconds % 60).toString().padStart(2, '0')}` : '--:--'}
        </span>
    );
};

export default GameTimerDisplay;
