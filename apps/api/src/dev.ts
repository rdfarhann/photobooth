import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { openLocal } from '@photobooth/db/node';
import { createApp } from './app';
import { DEV_TOKENS, devAuthenticate, seedDevelopment } from './dev-seed';

// Hanya untuk laptop developer. Worker produksi tidak pernah mengimpor file ini.
const dataDir = fileURLToPath(new URL('../.data', import.meta.url));
mkdirSync(dataDir, { recursive: true });
const { db } = await openLocal(dataDir);
await seedDevelopment(db);

serve(
  {
    fetch: createApp({ db, authenticate: devAuthenticate }).fetch,
    port: 8787,
    hostname: '127.0.0.1',
  },
  () => {
    console.log('API lokal: http://localhost:8787');
    console.log('Kontrak:   http://localhost:8787/openapi.json');
    console.log(`Token uji: ${Object.keys(DEV_TOKENS).join(', ')}`);
  },
);
