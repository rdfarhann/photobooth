import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { Database } from './client';
import * as schema from './schema';

export interface Connection {
  db: Database;
  close: () => Promise<void>;
}

/** Dipakai Worker lewat Hyperdrive, serta tes dan migrasi di Node. */
export function openPostgres(url: string, maxConnections = 5): Connection {
  const client = postgres(url, {
    max: maxConnections,
    // Tidak ada tipe array khusus, jadi satu query tambahan saat tersambung bisa dihindari.
    fetch_types: false,
    onnotice: () => undefined,
  });
  return { db: drizzle(client, { schema }), close: () => client.end() };
}
