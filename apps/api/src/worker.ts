import { openPostgres } from '@photobooth/db/postgres';
import { createApp } from './app';
import { createAuthenticator } from './auth/authenticator';
import { createSupabaseVerifier, type VerifyJwt } from './auth/supabase-jwt';

interface Bindings {
  HYPERDRIVE: { connectionString: string };
  SUPABASE_URL: string;
  PAIRING_LIMIT: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
}

/** Disimpan antar permintaan, supaya kunci publik Supabase tidak diunduh berulang kali. */
let verifier: VerifyJwt | undefined;

export default {
  async fetch(
    request: Request,
    env: Bindings,
    ctx: { waitUntil: (promise: Promise<unknown>) => void },
  ): Promise<Response> {
    verifier ??= createSupabaseVerifier(env.SUPABASE_URL);
    const { db, close } = openPostgres(env.HYPERDRIVE.connectionString, 1);
    try {
      const app = createApp({
        db,
        authenticate: createAuthenticator(db, verifier),
        pairingLimit: async (key) => (await env.PAIRING_LIMIT.limit({ key })).success,
      });
      return await app.fetch(request);
    } finally {
      ctx.waitUntil(close());
    }
  },
};
