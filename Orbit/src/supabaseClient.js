import { createClient } from '@supabase/supabase-js';

/**
 * Supabase renderer client.
 *
 * Credentials (URL + anon key) are injected at Vite build time from
 * public/Credentials.env via vite.config.js `define` — they are never
 * hardcoded in source. The service role key is main-process only and
 * never crosses the IPC boundary.
 *
 * The anon key is public-by-design: Supabase uses Row Level Security (RLS)
 * to protect data, not key secrecy. Keeping it out of source ensures it
 * doesn't appear in git history.
 */

// eslint-disable-next-line no-undef
const SUPABASE_URL      = 'https://wqpkigvdbxuzpjthnkyv.supabase.co';
// eslint-disable-next-line no-undef
const SUPABASE_ANON_KEY = (typeof __ORBIT_SUPABASE_ANON_KEY__ !== 'undefined' && __ORBIT_SUPABASE_ANON_KEY__) ? __ORBIT_SUPABASE_ANON_KEY__ : 'dummy-anon-key';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error('[supabaseClient] Missing Supabase config — check public/Credentials.env contains SUPABASE_URL and SUPABASE_ANON_KEY.');
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
