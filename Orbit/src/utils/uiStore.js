import { create } from 'zustand';
import { getCacheSize, clearCache } from './store'; // utilizing existing API wrappers

export const useUIStore = create((set, get) => ({
    cacheSize: null,
    isClearingCache: false,
    cacheStatus: 'idle', // idle, clearing, success, error
    settingsNavigation: null, // { tab: string, expandAccount: string | null }
    hasDriveTokens: null, // null = unknown, true/false = known

    setHasDriveTokens: (val) => set({ hasDriveTokens: val }),
    setSettingsNavigation: (nav) => set({ settingsNavigation: nav }),

    fetchCacheSize: async () => {
        // Don't fetch if already clearing to avoid race conditions or lag
        if (get().isClearingCache) return;

        const size = await getCacheSize();
        set({ cacheSize: size });
    },

    triggerClearCache: async () => {
        set({ isClearingCache: true, cacheStatus: 'clearing' });

        // Optimize: Don't wait for size calculation to show "Clearing"
        // Perform clear
        const result = await clearCache();

        if (result.success) {
            set({
                isClearingCache: false,
                cacheStatus: 'success',
                cacheSize: 0 // Optimistic update since we know it's cleared
            });

            // Double check size in background after a moment
            setTimeout(() => {
                get().fetchCacheSize();
            }, 2000);

            // Reset success status after a delay
            setTimeout(() => {
                set({ cacheStatus: 'idle' });
            }, 3000);
        } else {
            set({ isClearingCache: false, cacheStatus: 'error' });
            setTimeout(() => set({ cacheStatus: 'idle' }), 3000);
        }
    }
}));
