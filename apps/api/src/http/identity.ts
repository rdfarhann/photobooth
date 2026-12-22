import type { Membership, Role } from '@photobooth/db';

export interface User {
  type: 'user';
  userId: string;
  email: string;
  /** Sesi ini sudah melewati verifikasi dua langkah. */
  twoFactor: boolean;
  /** Akun memasang verifikasi dua langkah, tetapi sesi ini baru memakai kata sandi. */
  twoFactorPending: boolean;
  memberships: Membership[];
  /** Organisasi yang dipilih. Null bila belum punya, atau punya lebih dari satu dan belum memilih. */
  current: Membership | null;
}
export interface Booth {
  type: 'booth';
  boothId: string;
  orgId: string;
}
export interface Operator {
  type: 'operator';
  userId: string;
  orgId: string;
  role: Role;
}
export type Identity = User | Booth;
/** Pelaku yang dicatat di audit log. */
export type Actor = Operator | Booth | { type: 'guest' };

/** Mengubah permintaan menjadi identitas, atau null bila tidak dikenal. */
export type Authenticate = (request: Request) => Promise<Identity | null>;

export function chooseMembership(memberships: Membership[], requested: string | null) {
  if (requested) return memberships.find((m) => m.orgId === requested) ?? null;
  return memberships.length === 1 ? (memberships[0] ?? null) : null;
}
