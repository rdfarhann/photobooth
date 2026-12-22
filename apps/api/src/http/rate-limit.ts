import { createMiddleware } from 'hono/factory';
import { ApiError } from './errors';
import type { AppEnv } from './router';

/** Mengembalikan false bila batasnya terlampaui. */
export type RateLimit = (key: string) => Promise<boolean>;

/** Kode pairing pendek, jadi tebakan dibatasi per alamat IP. */
export const limitPairing = createMiddleware<AppEnv>(async (c, next) => {
  // Header ini diisi Cloudflare. X-Forwarded-For tidak dipakai karena bisa dipalsukan.
  const ip = c.req.header('CF-Connecting-IP') ?? 'lokal';
  if (!(await c.var.pairingLimit(ip))) {
    c.header('Retry-After', '60');
    throw new ApiError(429, 'TOO_MANY_REQUESTS', 'Terlalu banyak percobaan. Tunggu satu menit.');
  }
  await next();
});

/** Untuk server lokal dan tes. Produksi memakai rate limit Cloudflare. */
export function memoryLimit(limit: number, periodMs: number, now = Date.now): RateLimit {
  const windows = new Map<string, { start: number; count: number }>();
  return (key) => {
    const current = windows.get(key);
    const window =
      current && now() - current.start < periodMs ? current : { start: now(), count: 0 };
    window.count += 1;
    windows.set(key, window);
    return Promise.resolve(window.count <= limit);
  };
}
