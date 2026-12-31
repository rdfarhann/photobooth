import type { BoothConfig } from '@photobooth/contracts';

const DAY = 86_400_000;

/** Waktu terakhir yang diketahui pasti, disimpan bersama data booth. */
export interface BoothClock {
  /** Jam server saat terakhir terhubung. */
  server: number;
  /** Jam laptop pada saat yang sama. */
  local: number;
  /** Waktu paling akhir yang pernah dicapai booth ini. */
  seen: number;
}

/**
 * Jam laptop bisa diundurkan supaya paket tidak pernah habis. Karena itu waktu booth tidak pernah
 * mundur, dan tetap bertambah selama booth menyala (`elapsed`).
 */
export const boothTime = (clock: BoothClock, local: number, elapsed: number) =>
  Math.max(clock.seen + elapsed, clock.server + (local - clock.local));

export type ClosedReason = 'full' | 'expired' | 'suspended' | 'offline';

/** Mengapa booth tidak menerima tamu baru. Sesi yang sudah berjalan tidak pernah dihentikan. */
export function closedReason(
  { limits, access }: Pick<BoothConfig, 'limits' | 'access'>,
  used: number,
  now: number,
  lastContact: number,
): ClosedReason | null {
  if (access.suspended) return 'suspended';
  if (access.until !== null && now >= Date.parse(access.until)) return 'expired';
  if (access.offlineDays !== null && now - lastContact >= access.offlineDays * DAY) {
    return 'offline';
  }
  const limited = limits.limitedUntil === null || now < Date.parse(limits.limitedUntil);
  if (limits.maxSessions !== null && limited && used >= limits.maxSessions) return 'full';
  return null;
}
