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
 *   const { data } = await db.from('profiles').select('*').eq('id', userId).single();
 */

import { createClient } from '@supabase/supabase-js';

// eslint-disable-next-line no-undef
const SUPABASE_URL = 'https://wqpkigvdbxuzpjthnkyv.supabase.co';

/**
 * Returns a Supabase client that sends the given JWT as the Authorization header
 * on every request, enforcing RLS as the authenticated user.
 *
 * @param {string} jwt  The access_token from the current CustomAuth session.
 * @returns {import('@supabase/supabase-js').SupabaseClient}
 */
export function supabaseWithJwt(jwt) {
    return createClient(SUPABASE_URL, jwt, {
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
}
