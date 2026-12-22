import { sql } from 'drizzle-orm';
import type { Transaction } from './client';

const rowsOf = (result: unknown) =>
  (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as Record<
    string,
    unknown
  >[];

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** Mencari pemilik token QR. Token yang salah, dicabut, dan kedaluwarsa tidak dibedakan. */
export async function resolveQr(tx: Transaction, tokenHash: Uint8Array) {
  const [row] = rowsOf(
    await tx.execute(sql`select * from app.resolve_qr(decode(${hex(tokenHash)}, 'hex'))`),
  );
  return row ? { orgId: String(row.org_id), sessionId: String(row.session_id) } : null;
}

export type ActivationResult = 'activated' | 'already_active' | 'not_found' | 'forbidden';

/** Dijalankan lintas organisasi. Fungsi di database memeriksa sendiri bahwa pelakunya admin. */
export async function activateEvent(
  tx: Transaction,
  input: { eventId: string; adminId: string; reference: string; auditId: string },
): Promise<ActivationResult> {
  const [row] = rowsOf(
    await tx.execute(
      sql`select app.activate_event(${input.eventId}::uuid, ${input.adminId}::uuid, ${input.reference}, ${input.auditId}::uuid) as result`,
    ),
  );
  return row?.result as ActivationResult;
}
