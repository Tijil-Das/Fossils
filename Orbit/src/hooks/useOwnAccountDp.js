import { useState, useEffect, useCallback } from 'react';
import { generateAvatarSVG } from '../utils/avatarUtils';

/**
 * useOwnAccountDp({ userId, userName, size, accountName })
 *
 * Local-first DP hook. Per-account, per-user cache isolation.
 *
 * Returns:
 *   { type: 'image', src: string }   → use as <img src={src} />
 *   { type: 'svg',   svg: string }   → use dangerouslySetInnerHTML
 *   loading: bool
 *   refetch: () => void              → call after a successful upload to refresh
 */
export function useOwnAccountDp({ userId, userName, size, accountName }) {
    const [dpState, setDpState] = useState({
        type:    'svg',
        svg:     generateAvatarSVG(userName ?? '', size),
        loading: true,
    });

    const fetch = useCallback(async () => {
        if (!userId) {
            setDpState({ type: 'svg', svg: generateAvatarSVG(userName ?? '', size), loading: false });
            return;
        }

        setDpState(prev => ({ ...prev, loading: true }));

        try {
            const result = await window.orbit.dp.load(userId, size, accountName);
            if (result?.dataUrl) {
                setDpState({ type: 'image', src: result.dataUrl, loading: false });
            } else {
                setDpState({ type: 'svg', svg: generateAvatarSVG(userName ?? '', size), loading: false });
            }
        } catch (err) {
            console.warn('[useOwnAccountDp] Fetch failed, using avatar fallback:', err?.message);
            setDpState({ type: 'svg', svg: generateAvatarSVG(userName ?? '', size), loading: false });
        }
    }, [userId, userName, size, accountName]);

    useEffect(() => { fetch(); }, [fetch]);

    useEffect(() => {
        const handleDpUpdated = (e) => {
            if (e.detail?.userId === userId && e.detail?.accountName === accountName) {
                fetch();
            }
        };
        window.addEventListener('dp-updated', handleDpUpdated);
        return () => window.removeEventListener('dp-updated', handleDpUpdated);
    }, [userId, accountName, fetch]);

    return { ...dpState, refetch: fetch };
}
