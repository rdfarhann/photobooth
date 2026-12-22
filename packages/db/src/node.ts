import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { builtinLayouts } from '@photobooth/contracts';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Database } from './client';
import type { Connection } from './postgres';
import * as schema from './schema';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

/** Postgres di dalam proses Node: tidak perlu memasang apa pun. Tanpa folder, data di memori. */
export async function openLocal(dataDir?: string): Promise<Connection> {
  const client = await PGlite.create(dataDir ? { dataDir } : {});
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder });
  await syncLayouts(db);
  return { db, close: () => client.close() };
}

export async function migratePostgresUrl(url: string): Promise<void> {
  const client = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const db = drizzlePostgres(client, { schema });
    await migratePostgres(db, { migrationsFolder });
    await syncLayouts(db);
  } finally {
    await client.end();
  }
}

/** Katalog layout mengikuti kode, jadi layout baru tidak butuh migrasi. */
async function syncLayouts(db: Database): Promise<void> {
  await db
    .insert(schema.photoLayouts)
    .values(builtinLayouts.map((layout, sortOrder) => ({ ...layout, sortOrder })))
    .onConflictDoUpdate({
      target: schema.photoLayouts.id,
      set: {
        version: sql`excluded.version`,
        name: sql`excluded.name`,
        canvas: sql`excluded.canvas`,
        slots: sql`excluded.slots`,
        sortOrder: sql`excluded.sort_order`,
      },
    });
}
