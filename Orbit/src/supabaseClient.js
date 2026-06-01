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

import { createClient } from '@supabase/supabase-js';

// Get dynamically from the main process where they are stored securely in the DPAPI vault
const SUPABASE_URL = window.electron.ipcRenderer.sendSync('get-supabase-url');
const SUPABASE_ANON_KEY = window.electron.ipcRenderer.sendSync('get-supabase-anon-key');

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.warn('[supabaseClient] Supabase config not yet available (user not logged in). Dynamic fetch will be used when needed.');
}

// We still export a client for existing imports, but it might be initialized with dummy values 
// if accessed before login. If true dynamic behavior is needed, use supabaseWithJwt instead.
export const supabase = createClient(SUPABASE_URL || 'https://dummy.supabase.co', SUPABASE_ANON_KEY || 'dummy-anon-key');
