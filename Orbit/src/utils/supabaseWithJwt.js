/**
 * supabaseWithJwt.js
 *
 * Creates a Supabase client authenticated with a custom JWT.
 * This replaces the removed `supabase.setAuth(jwt)` API from Supabase v1.
 *
 * In Supabase v2, the correct pattern for custom JWTs (e.g. from our CF Worker)
 * is to pass the token in global.headers — not via supabase.auth, which expects
 * a real Supabase session object.
 *
 * Usage:
 *   const session = await CustomAuth.getValidSession();
 *   if (!session) return;
 *   const db = supabaseWithJwt(session.access_token);
 *   const { data } = await db.from('users').select('*').eq('id', userId).single();
 */

import { createClient } from '@supabase/supabase-js';

// Get dynamically from the main process where they are stored securely in the DPAPI vault
const SUPABASE_URL = window.electron.ipcRenderer.sendSync('get-supabase-url') || 'https://placeholder.supabase.co';
const SUPABASE_ANON_KEY = window.electron.ipcRenderer.sendSync('get-supabase-anon-key') || 'placeholder_key';

let cachedClient = null;
let cachedJwt = null;

/**
 * Returns a Supabase client that sends the given JWT as the Authorization header
 * on every request, enforcing RLS as the authenticated user.
 *
 * @param {string} jwt  The access_token from the current CustomAuth session.
 * @returns {import('@supabase/supabase-js').SupabaseClient}
 */
export function supabaseWithJwt(jwt) {
    if (cachedClient && cachedJwt === jwt) {
        return cachedClient;
    }
    
    cachedJwt = jwt;
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: {
            headers: { Authorization: `Bearer ${jwt}` },
        },
        auth: {
            // Disable Supabase's own auth auto-refresh — we manage sessions ourselves via CustomAuth
            autoRefreshToken: false,
            persistSession: false,
            detectSessionInUrl: false,
        },
    });
    
    return cachedClient;
}
