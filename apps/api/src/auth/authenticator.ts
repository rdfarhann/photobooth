import {
  hasSecondFactor,
  membershipsOf,
  resolveBooth,
  withoutOrg,
  type Database,
} from '@photobooth/db';
import { sha256 } from '../http/crypto';
import { chooseMembership, type Authenticate } from '../http/identity';
import type { VerifyJwt } from './supabase-jwt';

export const BOOTH_TOKEN_PREFIX = 'booth_';

/** Keanggotaan dan status booth dibaca setiap kali, jadi pencabutan langsung berlaku. */
export function createAuthenticator(db: Database, verifyJwt: VerifyJwt): Authenticate {
  return async (request) => {
    const token = /^Bearer (\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
    if (!token) return null;

    if (token.startsWith(BOOTH_TOKEN_PREFIX)) {
      const hash = await sha256(token);
      const booth = await withoutOrg(db, (tx) => resolveBooth(tx, hash));
      return booth && { type: 'booth', ...booth };
    }

    const claims = await verifyJwt(token);
    if (!claims) return null;
    const { memberships, twoFactorPending } = await withoutOrg(db, async (tx) => ({
      memberships: await membershipsOf(tx, claims.userId),
      twoFactorPending: !claims.twoFactor && (await hasSecondFactor(tx, claims.userId)),
    }));
    const current = chooseMembership(memberships, request.headers.get('X-Org-Id'));
    return { type: 'user', ...claims, twoFactorPending, memberships, current };
  };
}
