import type { Role } from '@photobooth/db';
import { createMiddleware } from 'hono/factory';
import { ApiError, forbidden, unauthorized } from './errors';
import type { Identity } from './identity';
import type { AppEnv } from './router';

/**
 * Penjaga dipasang di definisi route, jadi berjalan sebelum isi permintaan diperiksa. Handler
 * mengambil pelakunya dari `c.var`; tanpa penjaga nilainya kosong dan permintaan gagal.
 */
const signedIn = (identity: Identity | null) => {
  if (!identity) throw unauthorized();
  return identity;
};

const asUser = (identity: Identity | null) => {
  const user = signedIn(identity);
  if (user.type !== 'user') throw forbidden();
  if (user.twoFactorPending) {
    throw new ApiError(403, 'TWO_FACTOR_PENDING', 'Masukkan kode verifikasi dua langkah dulu.');
  }
  return user;
};

export const users = {
  security: [{ operator: [] }],
  middleware: createMiddleware<AppEnv>(async (c, next) => {
    c.set('user', asUser(c.var.identity));
    await next();
  }),
};

export const operators = (...roles: Role[]) => ({
  security: [{ operator: [] }],
  middleware: createMiddleware<AppEnv>(async (c, next) => {
    const { userId, current } = asUser(c.var.identity);
    if (!current) {
      throw new ApiError(403, 'ORGANIZATION_REQUIRED', 'Buat atau pilih organisasi dulu.');
    }
    if (!roles.includes(current.role)) throw forbidden();
    c.set('operator', { type: 'operator', userId, orgId: current.orgId, role: current.role });
    await next();
  }),
});

/** Daftar admin diperiksa oleh database; di sini hanya syarat verifikasi dua langkah. */
export const platformAdmins = {
  security: [{ operator: [] }],
  middleware: createMiddleware<AppEnv>(async (c, next) => {
    const user = asUser(c.var.identity);
    if (!user.twoFactor) {
      throw new ApiError(403, 'TWO_FACTOR_REQUIRED', 'Aktifkan verifikasi dua langkah dulu.');
    }
    c.set('user', user);
    await next();
  }),
};

export const boothsOnly = {
  security: [{ booth: [] }],
  middleware: createMiddleware<AppEnv>(async (c, next) => {
    const booth = signedIn(c.var.identity);
    if (booth.type !== 'booth') throw forbidden();
    c.set('booth', booth);
    await next();
  }),
};
