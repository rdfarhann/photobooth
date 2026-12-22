import { forbidden, unauthorized } from './errors';

export type Role = 'owner' | 'admin' | 'staff';

export type Identity =
  | { type: 'operator'; userId: string; orgId: string; role: Role }
  | { type: 'booth'; boothId: string; orgId: string }
  | { type: 'platform_admin'; userId: string };

/**
 * Mengubah permintaan menjadi identitas, atau null bila tidak dikenal. Diisi dari luar supaya
 * API tidak pernah punya jalan pintas masuk: versi produksinya dibuat di fase 3.
 */
export type Authenticate = (request: Request) => Promise<Identity | null>;

type Operator = Extract<Identity, { type: 'operator' }>;
type Booth = Extract<Identity, { type: 'booth' }>;
type PlatformAdmin = Extract<Identity, { type: 'platform_admin' }>;

export function requireOperator(identity: Identity | null, ...roles: Role[]): Operator {
  if (!identity) throw unauthorized();
  if (identity.type !== 'operator' || !roles.includes(identity.role)) throw forbidden();
  return identity;
}

export function requireBooth(identity: Identity | null): Booth {
  if (!identity) throw unauthorized();
  if (identity.type !== 'booth') throw forbidden();
  return identity;
}

export function requirePlatformAdmin(identity: Identity | null): PlatformAdmin {
  if (!identity) throw unauthorized();
  if (identity.type !== 'platform_admin') throw forbidden();
  return identity;
}
