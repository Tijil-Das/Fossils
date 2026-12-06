import { useState, useEffect } from 'react';
import { calculateAndConvertGameplayTime } from '../utils/store';

export const useGameAccess = () => {
    // TEMPORARY: Bypassed for testing P2P
    const initialGameplaySeconds = 999999;
    const isStudySessionActive = false;

    return { initialGameplaySeconds, isStudySessionActive };
};
