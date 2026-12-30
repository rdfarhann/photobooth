import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.API_URL ?? 'http://127.0.0.1:8787';
// `/dev-files` adalah pengganti R2 di laptop.
// Hanya jalur tamu yang diteruskan, karena `pnpm dev:hp` membuka galeri ini ke Wi-Fi. Kuncinya regex
// yang ketat, supaya `..` tidak bisa dipakai menuju jalur lain.
const proxy = {
  '^/v1/[ge]/[\\w/-]+(\\?.*)?$': api,
  '^/dev-files/([\\w-]+/)*[\\w-]+\\.\\w+\\?': api,
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5175, strictPort: true, proxy, host: process.env.GALLERY_HOST ?? 'localhost' },
  preview: { port: 4175, strictPort: true, proxy },
});
