import { openPostgres } from '@photobooth/db/postgres';
import { createApp } from './app';

interface Bindings {
  HYPERDRIVE: { connectionString: string };
}

export default {
  async fetch(
    request: Request,
    env: Bindings,
    ctx: { waitUntil: (promise: Promise<unknown>) => void },
  ): Promise<Response> {
    const { db, close } = openPostgres(env.HYPERDRIVE.connectionString, 1);
    try {
      const app = createApp({
        db,
        // Login operator dan token booth dibuat di fase 3. Sampai saat itu semua ditolak.
        authenticate: () => Promise.resolve(null),
      });
      return await app.fetch(request);
    } finally {
      ctx.waitUntil(close());
    }
  },
};
