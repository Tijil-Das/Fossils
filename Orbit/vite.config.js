import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';
import { loadEnv } from 'vite';
import { readFileSync } from 'fs';
import { join } from 'path';

// Parse public/Credentials.env (already gitignored) at build time so
// the renderer gets Supabase credentials without them being hardcoded
// in source. Only the anon key is injected — the service role key stays
// in the main process exclusively.
function parseCredentialsEnv(root) {
  const result = {};
  try {
    const content = readFileSync(join(root, 'public/Credentials.env'), 'utf-8');
    content.split(/\r?\n/).forEach(line => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) result[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
      }
    });
  } catch (e) {
    console.warn('[vite.config] Could not read Credentials.env:', e.message);
  }
  return result;
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const creds = parseCredentialsEnv(process.cwd());
  return {
    define: {
      '__ORBIT_NOSTR_SALT__':      JSON.stringify(env.ORBIT_NOSTR_SALT || 'orbit_nostr_salt_v1'),
      '__ORBIT_SUPABASE_URL__':    JSON.stringify(creds.SUPABASE_URL    || ''),
      '__ORBIT_SUPABASE_ANON_KEY__': JSON.stringify(creds.SUPABASE_ANON_KEY || ''),
    },
    plugins: [
    react(),
    wasm(),
    topLevelAwait()
  ],
  worker: {
    format: 'es',
    plugins: () => [
      wasm(),
      topLevelAwait()
    ]
  },
  base: './',
  server: {
    port: 5174,
    strictPort: true
  }
  }
})
