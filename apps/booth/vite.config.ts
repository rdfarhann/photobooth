import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const api = process.env.API_URL ?? 'http://127.0.0.1:8787';
// `/dev-files` adalah pengganti R2 di laptop.
const proxy = { '/v1': api, '/dev-files': api };

export default defineConfig({
  plugins: [
    react(),
    // Semua file aplikasi disimpan di laptop, jadi booth terbuka tanpa internet.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallbackDenylist: [/^\/v1\//, /^\/dev-files\//],
      },
      manifest: {
        name: 'sawostudio booth',
        short_name: 'sawostudio',
        lang: 'id',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#a9cdbd',
        theme_color: '#a9cdbd',
        icons: [192, 512].map((size) => ({
          src: `/icon-${size}.png`,
          sizes: `${size}x${size}`,
          type: 'image/png',
        })),
      },
    }),
  ],
  worker: { format: 'es' },
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 4173, strictPort: true, proxy },
});
