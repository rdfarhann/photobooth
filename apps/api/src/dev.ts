import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { openLocal } from '@photobooth/db/node';
import { createApp } from './app';
import { createAuthenticator } from './auth/authenticator';
import { createSupabaseVerifier } from './auth/supabase-jwt';
import { DEV_TOKENS, seedDevelopment, withDevTokens } from './dev-seed';
import { memoryLimit } from './http/rate-limit';
import { cleanUp } from './jobs/cleanup';
import { createLocalStorage } from './storage/local';
import { SUPABASE_URL } from './supabase-project';

// Hanya untuk laptop developer. Worker produksi tidak pernah mengimpor file ini.
// Tes E2E memakai database kosong di memori.
const inMemory = process.env.API_DATA === 'memory';
const dataDir = fileURLToPath(new URL('../.data', import.meta.url));
if (!inMemory) mkdirSync(dataDir, { recursive: true });
const { db } = await openLocal(inMemory ? undefined : dataDir);
const files = createLocalStorage(inMemory ? undefined : join(dataDir, 'files'));
await seedDevelopment(db, files.save);

const CLEANUP_MS = 60_000;
const clean = () =>
  cleanUp(db, files.storage, 50).catch((error: unknown) => {
    console.error('Penghapusan gagal', error);
  });
void clean();
setInterval(() => void clean(), CLEANUP_MS);

const port = Number(process.env.API_PORT ?? 8787);
const app = createApp({
  db,
  authenticate: withDevTokens(createAuthenticator(db, createSupabaseVerifier(SUPABASE_URL))),
  pairingLimit: memoryLimit(5, 60_000),
  guessLimit: memoryLimit(60, 60_000),
  storage: files.storage,
  galleryUrl: process.env.GALLERY_URL ?? 'http://localhost:5175',
});
app.route('/', files.routes);
serve(
  {
    fetch: app.fetch,
    port,
    hostname: '127.0.0.1',
  },
  () => {
    console.log(`API lokal: http://localhost:${port}`);
    console.log(`Kontrak:   http://localhost:${port}/openapi.json`);
    console.log(`Token uji: ${Object.keys(DEV_TOKENS).join(', ')}`);
  },
);
