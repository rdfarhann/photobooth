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

const isoTime = (value: unknown) => new Date(value as string | Date).toISOString();

/** Kosong bila pemanggilnya bukan platform admin. */
export async function pendingActivations(tx: Transaction, adminId: string) {
  const found = await rows(tx, sql`select * from app.pending_activations(${adminId}::uuid)`);
  return found.map((r) => ({
    eventId: String(r.event_id),
    eventName: String(r.event_name),
    organizationName: String(r.org_name),
    startsAt: isoTime(r.starts_at),
    requestedAt: isoTime(r.requested_at),
    requestedBy: String(r.requested_by),
  }));
}

/** Menukar kode sekali pakai dengan token. Null bila kode salah, kedaluwarsa, atau sudah dipakai. */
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
  return row ? { orgId: String(row.paired_org), boothId: String(row.paired_booth) } : null;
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

export type ActivationResult = 'activated' | 'already_active' | 'not_found' | 'forbidden';

/** Dijalankan lintas organisasi. Fungsi di database memeriksa sendiri bahwa pelakunya admin. */
export async function activateEvent(
  tx: Transaction,
  input: { eventId: string; adminId: string; reference: string; auditId: string },
): Promise<ActivationResult> {
  const [row] = await rows(
    tx,
    sql`select app.activate_event(${input.eventId}::uuid, ${input.adminId}::uuid,
      ${input.reference}, ${input.auditId}::uuid) as result`,
  );
  return row?.result as ActivationResult;
}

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
