import { sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type * as schema from './schema';

/** Berlaku untuk PGlite (lokal, tes) dan postgres.js (Supabase). */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

const asApi = sql`set local role app_api`;

/**
 * Satu-satunya jalan API menyentuh data organisasi. Role dan organisasi hanya berlaku di dalam
 * transaksi ini, jadi aman dipakai dengan connection pooling.
 */
export function withOrg<T>(
  db: Database,
  orgId: string,
  run: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(asApi);
    await tx.execute(sql`select set_config('app.org_id', ${orgId}, true)`);
    return run(tx);
  });
}

/** Untuk data tanpa organisasi: katalog layout dan fungsi pencarian token. */
export function withoutOrg<T>(db: Database, run: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(asApi);
    return run(tx);
  });
}
