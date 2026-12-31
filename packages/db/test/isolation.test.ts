import { randomUUID } from 'node:crypto';
import { getTableColumns, getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  activateOrder,
  resolveQr,
  schema,
  withOrg,
  withoutOrg,
  type Transaction,
} from '../src/index';
import type { Connection } from '../src/postgres';
import { openTestDatabase, seedTenant, sha256, type Tenant } from './fixture';

const tables = Object.values(schema).filter((t) => is(t, PgTable));
const names = tables.map((t) => getTableName(t));
/** Tabel yang memang bukan milik satu organisasi. Tabel lain wajib lolos semua tes di bawah. */
const shared = ['photo_layouts', 'plans', 'platform_admins'];
const tenantTables = names.filter((n) => !shared.includes(n));
const orgColumn = (table: string) => sql.identifier(table === 'organizations' ? 'id' : 'org_id');
const ref = (table: string) => sql`app.${sql.identifier(table)}`;

const rows = (result: unknown) =>
  (Array.isArray(result) ? [...result] : (result as { rows: unknown[] }).rows) as Record<
    string,
    unknown
  >[];

let connection: Connection;
let a: Tenant;
let b: Tenant;

beforeAll(async () => {
  connection = await openTestDatabase();
  a = await seedTenant(connection.db, 'a');
  b = await seedTenant(connection.db, 'b');
}, 60_000);
afterAll(() => connection.close());

class Rollback extends Error {}

/**
 * Membuka semua hak tabel di dalam transaksi, lalu membatalkannya. Dengan begitu yang diuji adalah
 * RLS-nya, bukan kebetulan role belum diberi hak.
 */
async function withAllGrants(orgId: string, run: (tx: Transaction) => Promise<void>) {
  await connection.db
    .transaction(async (tx) => {
      await tx.execute(sql`grant all on all tables in schema app to app_api`);
      await tx.execute(sql`set local role app_api`);
      await tx.execute(sql`select set_config('app.org_id', ${orgId}, true)`);
      await run(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

/** Kesalahan Postgres dibungkus Drizzle; pesan aslinya ada di `cause`. */
const reason = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 'berhasil';
  } catch (error) {
    return String((error as Error).cause ?? error);
  }
};

describe('struktur', () => {
  it('RLS aktif di setiap tabel, termasuk yang baru ditambahkan', async () => {
    const found = rows(
      await connection.db.execute(
        sql`select c.relname as name, c.relrowsecurity as rls from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'app' and c.relkind = 'r' order by 1`,
      ),
    );
    expect(found.map((r) => r.name)).toEqual([...names].sort());
    expect(found.filter((r) => r.rls !== true)).toEqual([]);
  });

  it('role API tidak bisa melewati RLS dan bukan pemilik tabel', async () => {
    const [role] = rows(
      await connection.db.execute(
        sql`select rolbypassrls, rolsuper, rolcanlogin from pg_roles where rolname = 'app_api'`,
      ),
    );
    expect(role).toEqual({ rolbypassrls: false, rolsuper: false, rolcanlogin: false });
    const owned = rows(
      await connection.db.execute(sql`select 1 from pg_tables where tableowner = 'app_api'`),
    );
    expect(owned).toEqual([]);
  });

  it('setiap tabel tenant punya kolom organisasi', () => {
    const missing = tables.filter(
      (t) =>
        tenantTables.includes(getTableName(t)) &&
        getTableName(t) !== 'organizations' &&
        !('orgId' in getTableColumns(t)),
    );
    expect(missing).toEqual([]);
  });

  it('tidak ada fungsi yang bisa dijalankan sembarang role', async () => {
    const open = rows(
      await connection.db.execute(
        sql`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and has_function_privilege('public', p.oid, 'execute')`,
      ),
    );
    expect(open).toEqual([]);
  });
});

describe.each(tenantTables)('isolasi %s', (table) => {
  it('organisasi A hanya melihat datanya sendiri', async () => {
    await withAllGrants(a.orgId, async (tx) => {
      const seen = rows(
        await tx.execute(sql`select ${orgColumn(table)} as org from ${ref(table)}`),
      );
      expect(seen.length).toBeGreaterThan(0);
      expect(new Set(seen.map((r) => r.org))).toEqual(new Set([a.orgId]));
    });
  });

  it('tanpa organisasi tidak ada baris yang terlihat', async () => {
    await withAllGrants('', async (tx) => {
      expect(rows(await tx.execute(sql`select 1 from ${ref(table)}`))).toEqual([]);
    });
  });

  it('A tidak bisa mengubah, menghapus, atau menyisipkan data milik B', async () => {
    const column = orgColumn(table);
    await withAllGrants(a.orgId, async (tx) => {
      const changed = rows(
        await tx.execute(
          sql`update ${ref(table)} set ${column} = ${column} where ${column} = ${b.orgId} returning 1`,
        ),
      );
      expect(changed).toEqual([]);
      const removed = rows(
        await tx.execute(sql`delete from ${ref(table)} where ${column} = ${b.orgId} returning 1`),
      );
      expect(removed).toEqual([]);
    });
    // Baris A dipindahkan ke B: harus ditolak WITH CHECK, bukan sekadar tidak menemukan baris.
    const moved = reason(
      withAllGrants(a.orgId, async (tx) => {
        await tx.execute(sql`update ${ref(table)} set ${column} = ${b.orgId}`);
      }),
    );
    await expect(moved).resolves.toContain('row-level security');
  });
});

describe('hak role API', () => {
  const asA = (query: ReturnType<typeof sql>) =>
    reason(withOrg(connection.db, a.orgId, (tx) => tx.execute(query)));

  it.each([
    ['menaikkan event menjadi berbayar', sql`update app.events set tier = 'paid'`],
    ['menghapus event', sql`delete from app.events`],
    ['mengubah audit log', sql`update app.audit_logs set action = 'x'`],
    ['menghapus audit log', sql`delete from app.audit_logs`],
    ['mengaktifkan sendiri', sql`update app.orders set status = 'active'`],
    ['memperpanjang masa aktif', sql`update app.events set paid_until = now()`],
    ['menambah batas laptop', sql`update app.events set max_devices = 9`],
    ['mengubah harga paket', sql`update app.plans set price = 0`],
    ['membuka blokir sendiri', sql`update app.organizations set suspended_at = null`],
    ['mengubah katalog layout', sql`update app.photo_layouts set name = 'x'`],
    ['membaca daftar platform admin', sql`select * from app.platform_admins`],
    [
      'membaca kunci perangkat lewat pengubahan',
      sql`update app.booths set device_token_hash = null`,
    ],
  ])('ditolak: %s', async (_, query) => {
    await expect(asA(query)).resolves.toContain('permission denied');
  });

  it('ditolak: membuat event yang langsung berbayar', async () => {
    const insert = sql`insert into app.events
      (id, org_id, name, tier, starts_at, ends_at, timezone, retention_days, max_retakes, share_raw_photos, branding)
      values (${randomUUID()}, ${a.orgId}, 'x', 'paid', now(), now() + interval '1 hour', 'UTC', 1, 1, true, '{}')`;
    await expect(asA(insert)).resolves.toContain('row-level security');
  });

  it('ditolak: membuat event gratis dengan masa aktif atau batas laptop sendiri', async () => {
    for (const [column, value] of [
      ['max_devices', sql`5`],
      ['plan_id', sql`'yearly'`],
    ] as const) {
      const insert = sql`insert into app.events
        (id, org_id, name, starts_at, ends_at, timezone, retention_days, max_retakes, share_raw_photos, branding, ${sql.identifier(column)})
        values (${randomUUID()}, ${a.orgId}, 'x', now(), now() + interval '1 hour', 'UTC', 1, 1, true, '{}', ${value})`;
      await expect(asA(insert)).resolves.toContain('row-level security');
    }
  });

  it('ditolak: mengajukan paket yang langsung aktif', async () => {
    const insert = sql`insert into app.orders
      (id, org_id, event_id, plan_id, plan_name, price, days, devices, status, requested_by, decided_at, payment_reference, ends_at)
      values (${randomUUID()}, ${a.orgId}, ${a.eventId}, 'yearly', 'x', 0, 365, 1, 'active', ${a.userId}, now(), 'x', now())`;
    await expect(asA(insert)).resolves.toContain('row-level security');
  });

  it('role dan organisasi tidak terbawa ke query berikutnya', async () => {
    await withOrg(connection.db, a.orgId, (tx) => tx.execute(sql`select 1`));
    const [after] = rows(
      await connection.db.execute(
        sql`select current_user as who, nullif(current_setting('app.org_id', true), '') as org`,
      ),
    );
    expect(after?.who).not.toBe('app_api');
    expect(after?.org).toBeNull();
  });
});

describe('foreign key antar organisasi', () => {
  const asOwner = (query: ReturnType<typeof sql>) => reason(connection.db.execute(query));

  it.each([
    [
      'template A di event B',
      () =>
        sql`insert into app.event_templates values (${b.orgId}, ${b.eventId}, ${a.templateId}, 1)`,
    ],
    [
      'booth A di event B',
      () => sql`insert into app.event_booths values (${b.orgId}, ${b.eventId}, ${a.boothId})`,
    ],
    [
      'booth A menjalankan event B',
      () => sql`update app.booths set current_event_id = ${b.eventId} where id = ${a.boothId}`,
    ],
    [
      'sesi A pindah ke event B',
      () => sql`update app.photo_sessions set event_id = ${b.eventId} where id = ${a.sessionId}`,
    ],
    [
      'sesi A memakai template B',
      () =>
        sql`update app.photo_sessions set template_id = ${b.templateId} where id = ${a.sessionId}`,
    ],
  ])('ditolak: %s', async (_, query) => {
    await expect(asOwner(query())).resolves.toContain('foreign key');
  });
});

describe('resolve_qr', () => {
  const find = (token: string) => withoutOrg(connection.db, (tx) => resolveQr(tx, sha256(token)));

  it('menemukan sesi hanya dengan token yang tepat', async () => {
    await expect(find(b.qrToken)).resolves.toEqual({ orgId: b.orgId, sessionId: b.sessionId });
    await expect(find('salah')).resolves.toBeNull();
  });

  it('menolak token yang dicabut atau kedaluwarsa', async () => {
    const c = await seedTenant(connection.db, 'c');
    await connection.db.execute(
      sql`update app.qr_access set revoked_at = now() where session_id = ${c.sessionId}`,
    );
    await expect(find(c.qrToken)).resolves.toBeNull();
    const d = await seedTenant(connection.db, 'd');
    await connection.db.execute(
      sql`update app.qr_access set expires_at = now() where session_id = ${d.sessionId}`,
    );
    await expect(find(d.qrToken)).resolves.toBeNull();
  });
});

describe('activate_order', () => {
  const activate = (orderId: string, adminId: string) =>
    withoutOrg(connection.db, (tx) =>
      activateOrder(tx, { orderId, adminId, reference: 'TRF-001', auditId: randomUUID() }),
    );

  it('hanya untuk platform admin, dan aman diulang', async () => {
    const admin = randomUUID();
    await connection.db.insert(schema.platformAdmins).values({ userId: admin });
    const [order] = rows(
      await connection.db.execute(sql`select id from app.orders where event_id = ${a.eventId}`),
    );
    const id = String(order?.id);
    await expect(activate(id, a.userId)).resolves.toBe('forbidden');
    await expect(activate(randomUUID(), admin)).resolves.toBe('not_found');
    await expect(activate(id, admin)).resolves.toBe('done');
    await expect(activate(id, admin)).resolves.toBe('already_decided');
    const [event] = rows(
      await connection.db.execute(sql`select tier from app.events where id = ${a.eventId}`),
    );
    expect(event?.tier).toBe('paid');
    // Menggeser jadwal event yang masa aktifnya sudah berjalan ditolak database sendiri.
    const move = sql`update app.events set starts_at = starts_at + interval '1 hour'`;
    await expect(
      reason(withOrg(connection.db, a.orgId, (tx) => tx.execute(move))),
    ).resolves.toContain('paid_event_started');
  });
});
