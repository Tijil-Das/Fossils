import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

// Parse Credentials.env to inject variables into renderer
const envPath = join(__dirname, 'public/Credentials.env');
const envVars = {};
if (existsSync(envPath)) {
  const content = readFileSync(envPath, 'utf-8');
  content.split(/\r?\n/).forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx !== -1) {
      envVars[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
    }
  });
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  return {
    define: {
      __ORBIT_SUPABASE_ANON_KEY__: JSON.stringify(envVars.SUPABASE_ANON_KEY || 'dummy-anon-key'),
      global: 'window'
    },
    plugins: [
    react(),
    wasm(),
    topLevelAwait(),
    nodePolyfills({
      include: ['util', 'events', 'stream', 'buffer', 'process'],
      globals: {
        Buffer: true,
        global: true,
        process: true
      }
    })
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
  },
  optimizeDeps: {
    exclude: ['hyperswarm', 'sodium-universal', 'sodium-javascript', 'node-datachannel']
  },
  build: {
    rollupOptions: {
      external: ['hyperswarm', 'sodium-universal', 'sodium-javascript', 'crypto', 'node-datachannel']
    }
  }
  }
})
