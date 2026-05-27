import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';
import { readFileSync } from 'fs';
import { join } from 'path';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  return {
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
  },
  optimizeDeps: {
    exclude: ['hyperswarm', 'sodium-universal', 'sodium-javascript']
  },
  build: {
    rollupOptions: {
      external: ['hyperswarm', 'sodium-universal', 'sodium-javascript', 'crypto']
    }
  }
  }
})
