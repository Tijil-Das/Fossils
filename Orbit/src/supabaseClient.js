import { createClient } from '@supabase/supabase-js';

/**
 * Supabase client — credentials come from main process (Credentials.env) via IPC,
 * never hardcoded in renderer source. Client is lazily initialised on first use.
 */
let _supabase = null;

async function _init() {
    if (_supabase) return _supabase;
    const cfg = await window.electron.invoke('get-supabase-config');
    if (!cfg?.url || !cfg?.anonKey) {
        console.error('[supabaseClient] Missing Supabase config from main process.');
        return null;
    }
    _supabase = createClient(cfg.url, cfg.anonKey);
    return _supabase;
}

/**
 * A proxy object that behaves like a real Supabase client.
 * Every property access on `supabase.*` returns a lazy wrapper that
 * calls _init() first so callers need no changes at their usage sites.
 */
export const supabase = new Proxy({}, {
    get(_, prop) {
        return new Proxy(() => {}, {
            // supabase.auth.getSession() etc — chain support
            get(__, innerProp) {
                return async (...args) => {
                    const client = await _init();
                    if (!client) return { data: null, error: new Error('Supabase not configured') };
                    return client[prop][innerProp](...args);
                };
            },
            // supabase.from('table').select() etc
            apply(__, ___, args) {
                let _pending = null;
                const getClient = async () => { _pending = _pending || _init(); return _pending; };
                return new Proxy({}, {
                    get(___, method) {
                        return async (...mArgs) => {
                            const client = await getClient();
                            if (!client) return { data: null, error: new Error('Supabase not configured') };
                            return client[prop](...args)[method](...mArgs);
                        };
                    }
                });
            }
        });
    }
});

