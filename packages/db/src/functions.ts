import type { AdminOrder, AdminSummary, Customer, CustomerDetail } from '@photobooth/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { Transaction } from './client';

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const bytes = (value: Uint8Array) => sql`decode(${hex(value)}, 'hex')`;

/** PGlite membungkus baris dalam `rows`, postgres.js mengembalikannya langsung. */
async function rows(tx: Transaction, query: SQL): Promise<Record<string, unknown>[]> {
  const result: unknown = await tx.execute(query);
  return (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as Record<
    string,
    unknown
  >[];
}

/** Mencari pemilik token QR. Token yang salah, dicabut, dan kedaluwarsa tidak dibedakan. */
export async function resolveQr(tx: Transaction, tokenHash: Uint8Array) {
  const [row] = await rows(tx, sql`select * from app.resolve_qr(${bytes(tokenHash)})`);
  return row ? { orgId: String(row.org_id), sessionId: String(row.session_id) } : null;
}

export async function resolveBooth(tx: Transaction, tokenHash: Uint8Array) {
  const [row] = await rows(tx, sql`select * from app.resolve_booth(${bytes(tokenHash)})`);
  return row ? { orgId: String(row.org_id), boothId: String(row.booth_id) } : null;
}

export type Role = 'owner' | 'admin' | 'staff';
export interface Membership {
  orgId: string;
  orgName: string;
  role: Role;
}

export async function membershipsOf(tx: Transaction, userId: string): Promise<Membership[]> {
  const found = await rows(tx, sql`select * from app.memberships_of(${userId}::uuid)`);
  return found.map((r) => ({
    orgId: String(r.org_id),
    orgName: String(r.org_name),
    role: r.role as Role,
  }));
}

export async function isPlatformAdmin(tx: Transaction, userId: string): Promise<boolean> {
  const [row] = await rows(tx, sql`select app.is_platform_admin(${userId}::uuid) as yes`);
  return row?.yes === true;
}

/** Akun ini sudah memasang verifikasi dua langkah di Supabase. */
export async function hasSecondFactor(tx: Transaction, userId: string): Promise<boolean> {
  const [row] = await rows(tx, sql`select app.has_second_factor(${userId}::uuid) as yes`);
  return row?.yes === true;
}

/** Menukar kode sekali pakai dengan token. Null bila kode salah, kedaluwarsa, atau sudah dipakai. `boothId` null bila jumlah laptopnya sudah penuh. */
export async function pairBooth(
  tx: Transaction,
  input: {
    codeHash: Uint8Array;
    tokenHash: Uint8Array;
    tokenExpiresAt: Date;
    newBoothId: string;
    currentBoothId: string | null;
    auditId: string;
  },
) {
  const [row] = await rows(
    tx,
    sql`select * from app.pair_booth(${bytes(input.codeHash)}, ${bytes(input.tokenHash)},
      ${input.tokenExpiresAt.toISOString()}::timestamptz, ${input.newBoothId}::uuid,
      ${input.currentBoothId}::uuid, ${input.auditId}::uuid)`,
  );
  return row
    ? {
        orgId: String(row.paired_org),
        boothId: row.paired_booth === null ? null : String(row.paired_booth),
      }
    : null;
}

export type InvitationResult =
  | { result: 'joined'; orgId: string }
  | { result: 'not_found' }
  | { result: 'wrong_email' }
  | { result: 'already_member' };

export async function acceptInvitation(
  tx: Transaction,
  input: { tokenHash: Uint8Array; userId: string; email: string; auditId: string },
): Promise<InvitationResult> {
  const [row] = await rows(
    tx,
    sql`select * from app.accept_invitation(${bytes(input.tokenHash)}, ${input.userId}::uuid,
      ${input.email}, ${input.auditId}::uuid)`,
  );
  if (row?.result === 'joined') return { result: 'joined', orgId: String(row.joined_org) };
  return { result: row?.result as 'not_found' | 'wrong_email' | 'already_member' };
}

export type AdminResult =
  'done' | 'forbidden' | 'not_found' | 'already_decided' | 'wrong_plan' | 'invalid_period';

/** Fungsi-fungsi di bawah berjalan lintas organisasi dan memeriksa sendiri bahwa pelakunya pemilik. */
async function adminAction(tx: Transaction, call: SQL): Promise<AdminResult> {
  const [row] = await rows(tx, sql`select ${call} as result`);
  return row?.result as AdminResult;
}

export const activateOrder = (
  tx: Transaction,
  i: { orderId: string; adminId: string; reference: string; auditId: string },
) =>
  adminAction(
    tx,
    sql`app.activate_order(${i.orderId}::uuid, ${i.adminId}::uuid, ${i.reference}, ${i.auditId}::uuid)`,
  );

export const rejectOrder = (
  tx: Transaction,
  i: { orderId: string; adminId: string; reason: string; auditId: string },
) =>
  adminAction(
    tx,
    sql`app.reject_order(${i.orderId}::uuid, ${i.adminId}::uuid, ${i.reason}, ${i.auditId}::uuid)`,
  );

export const adjustPlan = (
  tx: Transaction,
  i: {
    eventId: string;
    adminId: string;
    planId: string;
    until: string;
    devices: number;
    eventStartsAt: string | null;
    reason: string;
    auditId: string;
  },
) =>
  adminAction(
    tx,
    sql`app.adjust_plan(${i.eventId}::uuid, ${i.adminId}::uuid, ${i.planId}, ${i.until}::timestamptz,
      ${i.devices}::int, ${i.eventStartsAt}::timestamptz, ${i.reason}, ${i.auditId}::uuid)`,
  );

export const setSuspension = (
  tx: Transaction,
  i: { orgId: string; adminId: string; suspended: boolean; reason: string; auditId: string },
) =>
  adminAction(
    tx,
    sql`app.set_suspension(${i.orgId}::uuid, ${i.adminId}::uuid, ${i.suspended}::boolean,
      ${i.reason}, ${i.auditId}::uuid)`,
  );

export const savePlan = (
  tx: Transaction,
  i: {
    adminId: string;
    planId: string;
    name: string;
    price: number;
    days: number;
    devices: number;
    offered: boolean;
  },
) =>
  adminAction(
    tx,
    sql`app.save_plan(${i.adminId}::uuid, ${i.planId}, ${i.name}, ${i.price}::int, ${i.days}::int,
      ${i.devices}::int, ${i.offered}::boolean)`,
  );

/** Bentuk JSON-nya dicocokkan dengan kontrak di tes. Null: bukan pemilik, atau datanya tidak ada. */
async function adminRead<T>(tx: Transaction, call: SQL): Promise<T | null> {
  const [row] = await rows(tx, sql`select ${call} as data`);
  const data = row?.data ?? null;
  // Drizzle mematikan pengurai JSON di postgres.js, sedangkan PGlite tetap mengurainya.
  return (typeof data === 'string' ? JSON.parse(data) : data) as T | null;
}

export const adminSummary = (tx: Transaction, adminId: string) =>
  adminRead<AdminSummary>(tx, sql`app.admin_summary(${adminId}::uuid)`);
export const adminOrders = (tx: Transaction, adminId: string, open: boolean) =>
  adminRead<AdminOrder[]>(
    tx,
    sql`app.admin_orders(${adminId}::uuid, null::uuid, ${open}::boolean)`,
  );
export const adminCustomers = (tx: Transaction, adminId: string, search: string) =>
  adminRead<Customer[]>(tx, sql`app.admin_customers(${adminId}::uuid, null::uuid, ${search})`);
export const adminCustomer = (tx: Transaction, adminId: string, orgId: string) =>
  adminRead<CustomerDetail>(tx, sql`app.admin_customer(${adminId}::uuid, ${orgId}::uuid)`);

/** Null bila galerinya tidak ada atau ditutup. */
export async function resolveGallery(tx: Transaction, slug: string) {
  const [row] = await rows(tx, sql`select * from app.resolve_gallery(${slug})`);
  return row
    ? {
        orgId: String(row.org_id),
        eventId: String(row.event_id),
        passcodeHash: row.passcode_hash === null ? null : String(row.passcode_hash),
      }
    : null;
}

/** Sesi yang filenya harus dihapus sekarang, termasuk yang masa simpannya baru habis. */
export async function claimCleanup(tx: Transaction, limit: number) {
  const found = await rows(tx, sql`select * from app.claim_cleanup(${limit}::int)`);
  return found.map((r) => ({
    sessionId: String(r.session_id),
    storageKeys: r.storage_keys as string[],
  }));
}

export async function finishCleanup(tx: Transaction, sessionId: string): Promise<void> {
  await tx.execute(sql`select app.finish_cleanup(${sessionId}::uuid)`);
}
