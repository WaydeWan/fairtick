import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  define: {
    // Some Solana wallet libraries expect Node's `global`.
    global: 'globalThis',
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
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1600,
  },
});
