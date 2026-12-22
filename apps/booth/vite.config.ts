import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const proxy = { '/v1': process.env.API_URL ?? 'http://127.0.0.1:8787' };

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 4173, strictPort: true, proxy },
});
