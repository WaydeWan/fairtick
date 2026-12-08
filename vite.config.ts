import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `vite build --mode demo` makes the recorded demo for GitHub Pages: relative paths, saved API
// responses instead of a server (see scripts/demo-export.ts and web/src/api.ts).
export default defineConfig(({ mode }) => ({
  root: 'web',
  base: mode === 'demo' ? './' : '/',
  plugins: [react()],
  define: {
    // Some Solana wallet libraries expect Node's `global`.
    global: 'globalThis',
    'import.meta.env.VITE_DEMO': JSON.stringify(mode === 'demo' ? '1' : ''),
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
    fs: { allow: ['..'] },
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
    },
  },
  build: {
    outDir: mode === 'demo' ? '../dist-demo' : 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1600,
  },
}));
