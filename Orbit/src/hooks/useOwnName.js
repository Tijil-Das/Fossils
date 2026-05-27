import { useState, useEffect } from 'react';
import { getCachedOwnName } from '../utils/ownNameManager';

/**
 * useOwnName()
 * React hook to reactively get the user's display name from local cache.
 */
export function useOwnName() {
    const [name, setName] = useState(getCachedOwnName());

    useEffect(() => {
        const handleUpdate = (e) => {
            if (e.detail) {
                setName(e.detail);
            }
        };

        window.addEventListener('orbit-own-name-updated', handleUpdate);
        
        // Ensure we are synced on mount in case it updated before hook attached
        setName(getCachedOwnName());

        return () => window.removeEventListener('orbit-own-name-updated', handleUpdate);
    }, []);

    return name;
}
