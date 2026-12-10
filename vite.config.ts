import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config.ts'

export default defineConfig({
  plugins: [crx({ manifest })],
  resolve: {
    alias: {
      // heic-to only exports a build that spawns a blob: worker (blocked by the extension CSP).
      'libheif-csp': fileURLToPath(
        new URL('./node_modules/heic-to/src/lib/libheif-without-unsafe-eval.js', import.meta.url),
      ),
    },
  },
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      input: {
        sidepanel: 'src/sidepanel/index.html',
        options: 'src/options/index.html',
      },
    },
  },
  // Scaffolding + sb3-player sandbox live under public/ (classic scripts; no Vite rewrite).
  publicDir: 'public',
})
