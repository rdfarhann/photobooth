import { defineConfig } from '@playwright/test';
import { BUSY_CAMERA } from './e2e/busy-camera';

// Diisi hanya bila Chromium sudah terpasang di luar Playwright.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const API_URL = 'http://127.0.0.1:8799';
const app = (name: string, port: number) => ({
  command: `pnpm --filter @photobooth/${name} exec vite preview`,
  url: `http://localhost:${port}`,
  env: { API_URL },
  reuseExistingServer: false,
});

/** Semua aplikasi berjalan bersama API sungguhan dan database kosong di memori. */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/busy-camera.ts',
  timeout: 90_000,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  use: {
    baseURL: 'http://localhost:4174',
    viewport: { width: 1280, height: 800 },
    locale: 'id-ID',
    timezoneId: 'America/New_York',
    permissions: ['camera'],
    trace: 'retain-on-failure',
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-video-capture=${BUSY_CAMERA}`,
      ],
    },
  },
  webServer: [
    {
      command: 'tsx e2e/fake-supabase.ts',
      url: 'http://localhost:9999/auth/v1/.well-known/jwks.json',
      reuseExistingServer: false,
    },
    {
      command: 'pnpm --filter @photobooth/api exec tsx src/dev.ts',
      url: `${API_URL}/health`,
      env: {
        API_DATA: 'memory',
        API_PORT: '8799',
        SUPABASE_URL: 'http://localhost:9999',
        GALLERY_URL: 'http://localhost:4175',
      },
      reuseExistingServer: false,
    },
    {
      command:
        'vite build --mode e2e --outDir dist-e2e --logLevel warn && vite preview --outDir dist-e2e',
      url: 'http://localhost:4174',
      env: { API_URL },
      reuseExistingServer: false,
    },
    app('booth', 4173),
    app('gallery', 4175),
    app('landing', 4176),
  ],
});
