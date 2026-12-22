import { defineConfig } from '@playwright/test';
import { FAKE_CAMERA } from './e2e/fake-camera';

// Diisi hanya bila Chromium sudah terpasang di luar Playwright.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: './e2e',
  // Uji ketahanan 100 sesi dijalankan terpisah lewat `pnpm test:soak`.
  testIgnore: process.env.SOAK ? [] : ['**/soak.spec.ts'],
  globalSetup: './e2e/fake-camera.ts',
  timeout: 60_000,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1366, height: 768 },
    permissions: ['camera'],
    trace: 'retain-on-failure',
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-video-capture=${FAKE_CAMERA}`,
      ],
    },
  },
  webServer: [
    {
      command: 'pnpm preview',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
    },
    {
      // Memuat modul gambar langsung dari sumbernya, untuk golden.spec.ts.
      command: 'vite --port 4180',
      url: 'http://localhost:4180',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
