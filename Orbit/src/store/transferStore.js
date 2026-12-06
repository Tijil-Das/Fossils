/**
 * Global Transfer State Store
 * Persists backup/restore transfer state across navigation.
 * Uses Zustand so state survives component unmount/remount.
 */

import { create } from 'zustand';

export const useTransferStore = create((set) => ({
    // Transfer State
    status: 'idle', // 'idle' | 'backing_up' | 'restoring'
    progress: 0,
    progressStatus: '',
    isPaused: false,
    canPause: false,
    pausedSessionId: null,

    // Pending session from previous app run
    pendingSession: null,

    // Actions
    updateProgress: (progressStatus, progress, canPause) => {
        set({
            progressStatus,
            progress,
            canPause: canPause || false
        });
    },

    setTransferStatus: (status) => {
        set({ status });
    },

    startTransfer: (type) => {
        set({
            status: type === 'backup' ? 'backing_up' : 'restoring',
            progress: 0,
            progressStatus: type === 'backup' ? 'Starting Backup...' : 'Initializing Restore...',
            isPaused: false,
            canPause: false,
            pausedSessionId: null
        });
    },

    pauseTransfer: (sessionId) => {
        set({
            isPaused: true,
            progressStatus: 'Paused',
            pausedSessionId: sessionId
        });
    },

    resumeTransfer: () => {
        set({
            isPaused: false,
            progressStatus: 'Resuming...'
        });
    },

    completeTransfer: () => {
        set({
            status: 'idle',
            progress: 0,
            progressStatus: '',
            isPaused: false,
            canPause: false,
            pausedSessionId: null
        });
    },

    cancelTransfer: () => {
        set({
            status: 'idle',
            progress: 0,
            progressStatus: '',
            isPaused: false,
            canPause: false,
            pausedSessionId: null
        });
    },

    setPendingSession: (session) => {
        set({ pendingSession: session });
    },

    clearPendingSession: () => {
        set({ pendingSession: null });
    },

    // Sync state from an active backend session (for reconnection on nav)
    syncWithActiveSession: (session) => {
        if (!session) return;

        set({
            status: session.type === 'backup' ? 'backing_up' : 'restoring',
            progress: session.progressPercent || 0,
            progressStatus: session.status === 'paused' ? 'Paused' : 'In progress...',
            isPaused: session.status === 'paused',
            canPause: true,
            pausedSessionId: session.status === 'paused' ? session.sessionId : null
        });
    }
}));
