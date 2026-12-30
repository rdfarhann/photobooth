import { openPostgres } from '@photobooth/db/postgres';
import { createApp } from './app';
import { createAuthenticator } from './auth/authenticator';
import type { RateLimit } from './http/rate-limit';
import { cleanUp } from './jobs/cleanup';
import { createS3Storage } from './storage/s3';
import { createSupabaseVerifier, type VerifyJwt } from './auth/supabase-jwt';

interface Limiter {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
}
interface Bindings {
  HYPERDRIVE: { connectionString: string };
  SUPABASE_URL: string;
  PAIRING_LIMIT: Limiter;
  GUESS_LIMIT: Limiter;
  GALLERY_URL: string;
  R2_ENDPOINT: string;
  R2_BUCKET: string;
  // Dua ini rahasia, diisi lewat `wrangler secret put`.
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
}
interface Context {
  waitUntil: (promise: Promise<unknown>) => void;
}

/** Worker gratis dibatasi 50 permintaan keluar per jalan; satu sesi paling banyak 9 file. */
const SESSIONS_PER_RUN = 5;

const storageOf = (env: Bindings) =>
  createS3Storage({
    endpoint: env.R2_ENDPOINT,
    bucket: env.R2_BUCKET,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  });
const limitOf =
  (limiter: Limiter): RateLimit =>
  async (key) =>
    (await limiter.limit({ key })).success;

/** Disimpan antar permintaan, supaya kunci publik Supabase tidak diunduh berulang kali. */
let verifier: VerifyJwt | undefined;

export default {
  async fetch(request: Request, env: Bindings, ctx: Context): Promise<Response> {
    verifier ??= createSupabaseVerifier(env.SUPABASE_URL);
    const { db, close } = openPostgres(env.HYPERDRIVE.connectionString, 1);
    try {
      const app = createApp({
        db,
        authenticate: createAuthenticator(db, verifier),
        pairingLimit: limitOf(env.PAIRING_LIMIT),
        guessLimit: limitOf(env.GUESS_LIMIT),
        storage: storageOf(env),
        galleryUrl: env.GALLERY_URL,
      });
      return await app.fetch(request);
    } finally {
      ctx.waitUntil(close());
    }
  },

  /** Jadwalnya ada di wrangler.jsonc. */
  async scheduled(_event: unknown, env: Bindings, ctx: Context): Promise<void> {
    const { db, close } = openPostgres(env.HYPERDRIVE.connectionString, 1);
    try {
      await cleanUp(db, storageOf(env), SESSIONS_PER_RUN);
    } finally {
      ctx.waitUntil(close());
    }
  },
};
