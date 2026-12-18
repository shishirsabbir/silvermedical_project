import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: { '/fonts': fileURLToPath(new URL('../storefront/public/fonts', import.meta.url)) },
  },
  esbuild: { jsx: 'automatic' },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api/v1': {target: process.env.API_URL ?? 'http://127.0.0.1:4100'} },
  },
});
