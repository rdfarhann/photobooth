import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { ApiError } from './errors';
import type { AppEnv } from './router';

/** Mengembalikan false bila batasnya terlampaui. */
export type RateLimit = (key: string) => Promise<boolean>;

// Header ini diisi Cloudflare. X-Forwarded-For tidak dipakai karena bisa dipalsukan.
const addressOf = (c: Context<AppEnv>) => c.req.header('CF-Connecting-IP') ?? 'lokal';

async function spend(c: Context<AppEnv>, limit: RateLimit): Promise<void> {
  if (await limit(addressOf(c))) return;
  c.header('Retry-After', '60');
  throw new ApiError(429, 'TOO_MANY_REQUESTS', 'Terlalu banyak percobaan. Tunggu satu menit.');
}

/** Kode pairing pendek, jadi tebakan dibatasi per alamat IP. */
export const limitPairing = createMiddleware<AppEnv>(async (c, next) => {
  await spend(c, c.var.pairingLimit);
  await next();
});

/**
 * Hanya tebakan yang salah yang dihitung. Tamu di satu lokasi memakai alamat IP yang sama, jadi
 * tautan yang benar tidak boleh ikut terblokir.
 */
export const countWrongGuess = (c: Context<AppEnv>) => spend(c, c.var.guessLimit);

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
