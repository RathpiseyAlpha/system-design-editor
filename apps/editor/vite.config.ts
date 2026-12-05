import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { offline } from './offline.ts';

// The editor is a static single-page app (SPEC section 10). It reads the shared design tokens and icons from ../../design,
// so the dev server may serve files from the repository root. `base: './'` lets the build run from any folder (GitHub Pages).
const repo = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  base: './',
  plugins: [react(), offline()],
  server: { fs: { allow: [repo] } },
  // Icons stay separate files (loaded only when shown) instead of being inlined into the script.
  // Public home and sign-in pages; the editor at /app/; the host-driven view at /embed/.
  build: {
    target: 'es2022',
    sourcemap: true,
    assetsInlineLimit: (file) => (file.endsWith('.svg') ? false : undefined),
    rollupOptions: { input: { home: fileURLToPath(new URL('index.html', import.meta.url)), main: fileURLToPath(new URL('app/index.html', import.meta.url)), signin: fileURLToPath(new URL('signin/index.html', import.meta.url)), embed: fileURLToPath(new URL('embed/index.html', import.meta.url)) } },
  },
});
