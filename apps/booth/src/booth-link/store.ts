import { ApiError, createApi } from '@photobooth/api-client';
import {
  boothConfigSchema,
  type BoothConfig,
  type Heartbeat,
  type PairedBooth,
} from '@photobooth/contracts';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';
import { boothTime, closedReason, type BoothClock, type ClosedReason } from './access';
import { hashPin } from './pin';

const KEY = 'booth.link';
const HEARTBEAT_MS = 60_000;
export const APP_VERSION = '0.9.0';

const linkSchema = z.object({
  token: z.string(),
  salt: z.string(),
  /** Kosong selama PIN belum dibuat. */
  pinHash: z.string(),
  config: boothConfigSchema,
  clock: z.object({ server: z.number(), local: z.number(), seen: z.number() }),
});
type Link = z.infer<typeof linkSchema>;

export interface BoothLink {
  hasPin: boolean;
  /** Disimpan di laptop, jadi booth tetap tahu eventnya saat internet mati. */
  config: BoothConfig | null;
  online: boolean;
  /** Aksesnya dicabut atau kedaluwarsa. Booth perlu dihubungkan lagi. */
  revoked: boolean;
}

const unlimitedAccess = (): BoothConfig['access'] => ({
  suspended: false,
  until: null,
  paidUntil: null,
  offlineDays: null,
  serverTime: new Date().toISOString(),
});

/** Data dari versi sebelumnya belum punya beberapa isian ini. Nilainya datang pada pembaruan pertama. */
function upgrade(saved: unknown): unknown {
  const old = saved as {
    config?: {
      galleryUrl?: string;
      event?: { retentionDays?: number } | null;
      templates?: object[];
      limits?: object;
      access?: object;
    };
    clock?: BoothClock;
  } | null;
  if (!old?.config) return saved;
  const now = Date.now();
  return {
    clock: { server: now, local: now, seen: now },
    ...old,
    config: {
      galleryUrl: '',
      access: unlimitedAccess(),
      ...old.config,
      limits: { limitedUntil: null, ...old.config.limits },
      event: old.config.event && {
        sessionLimit: 'retakes',
        sessionMinutes: 3,
        kind: 'event',
        plan: null,
        requestedPlan: null,
        photoAgain: true,
        ...old.config.event,
        retentionDays: Math.min(old.config.event.retentionDays ?? 30, 30),
      },
      templates: old.config.templates?.map((template) => ({ frame: null, ...template })),
    },
  };
}

function load(): Link | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const parsed = linkSchema.safeParse(upgrade(saved));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

let link = load();
let state: BoothLink = {
  hasPin: Boolean(link?.pinHash),
  config: link?.config ?? null,
  online: false,
  revoked: false,
};
const listeners = new Set<() => void>();

function update(changes: Partial<BoothLink>) {
  state = { ...state, ...changes };
  listeners.forEach((notify) => {
    notify();
  });
}

function save(next: Link | null) {
  link = next;
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
  else localStorage.removeItem(KEY);
}

export const boothApi = createApi({
  headers: () =>
    Promise.resolve(
      link ? { Authorization: `Bearer ${link.token}` } : ({} as Record<string, string>),
    ),
});

export function useBoothLink(): BoothLink {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => state,
  );
}

export const currentEvent = () => state.config?.event ?? null;
export const currentConfig = () => state.config;

/**
 * Menukar kode dengan token. Token lama ikut dikirim supaya booth ini tetap dikenali. PIN lama hanya
 * dipertahankan bila panelnya sedang terbuka; kalau lupa, PIN dibuat lagi.
 */
export async function pair(code: string, keepPin: boolean): Promise<void> {
  const { token } = await boothApi<PairedBooth>('POST', '/v1/booth/pair', { code });
  // Token lama sudah tidak berlaku sejak titik ini, jadi yang baru disimpan lebih dulu.
  const placeholder: BoothConfig = {
    booth: { id: crypto.randomUUID(), name: 'Booth' },
    event: null,
    templates: [],
    limits: { maxSessions: null, sessionsUsed: 0, watermark: false, limitedUntil: null },
    access: unlimitedAccess(),
    galleryUrl: '',
  };
  const now = Date.now();
  save({
    clock: link?.clock ?? { server: now, local: now, seen: now },
    token,
    salt: link?.salt ?? crypto.randomUUID(),
    pinHash: keepPin ? (link?.pinHash ?? '') : '',
    config: link?.config ?? placeholder,
  });
  update({ hasPin: Boolean(link?.pinHash), config: link?.config ?? null, revoked: false });
  await refresh();
  await report();
}

export async function setPin(pin: string): Promise<void> {
  if (!link) return;
  const salt = crypto.randomUUID();
  save({ ...link, salt, pinHash: await hashPin(pin, salt) });
  update({ hasPin: true });
}

export async function checkPin(pin: string): Promise<boolean> {
  return link !== null && (await hashPin(pin, link.salt)) === link.pinHash;
}

export function unpair(): void {
  save(null);
  update({ hasPin: false, config: null, online: false, revoked: false });
}

async function contact(work: () => Promise<void>): Promise<void> {
  try {
    await work();
    update({ online: true });
  } catch (error) {
    const revoked = error instanceof ApiError && error.status === 401;
    update({ online: false, ...(revoked ? { revoked } : {}) });
    if (!(error instanceof ApiError)) throw error;
  }
}

export const isLinked = () => link !== null && !state.revoked;

/** Sesi yang baru dicatat server sudah tidak ikut hitungan lokal, jadi pindah ke sini. */
export function countRegistered(eventId: string | null): void {
  if (!link || !state.config || state.config.event?.id !== eventId) return;
  const { limits } = state.config;
  const config = {
    ...state.config,
    limits: { ...limits, sessionsUsed: limits.sessionsUsed + 1 },
  };
  save({ ...link, config });
  update({ config });
}

/** Mengambil perubahan event dari dashboard. Gagal berarti memakai data terakhir. */
export const refresh = () =>
  contact(async () => {
    if (!link) return;
    const config = boothConfigSchema.parse(await boothApi<BoothConfig>('GET', '/v1/booth/config'));
    const server = Date.parse(config.access.serverTime);
    startedAt = performance.now();
    save({ ...link, config, clock: { server, local: Date.now(), seen: server } });
    update({ config });
  });

/** Kapan `clock.seen` terakhir disimpan, menurut jam yang tidak bisa diubah. */
let startedAt = performance.now();
const now = () => (link ? boothTime(link.clock, Date.now(), performance.now() - startedAt) : 0);

/** Disimpan tiap menit, supaya waktu yang sudah berjalan tidak hilang saat booth ditutup. */
function rememberTime(): void {
  if (!link) return;
  const seen = now();
  startedAt = performance.now();
  save({ ...link, clock: { ...link.clock, seen } });
}

export function closedNow(localSessions: number): ClosedReason | null {
  if (!link || !state.config) return null;
  const { config } = state;
  const used = config.limits.sessionsUsed + localSessions;
  return closedReason(config, used, now(), link.clock.server);
}

const CHECK_MS = 10_000;

/** Diperiksa berkala, karena masa aktif bisa habis saat layar sedang terbuka. */
export function useClosed(localSessions: number): ClosedReason | null {
  useBoothLink();
  const [, check] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      check((n) => n + 1);
    }, CHECK_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return closedNow(localSessions);
}

export async function freeBytes(): Promise<number | null> {
  try {
    const { quota, usage } = await navigator.storage.estimate();
    return quota === undefined ? null : Math.max(0, quota - (usage ?? 0));
  } catch {
    return null;
  }
}

interface Condition {
  cameraOk: () => boolean;
  pendingUploads: () => number;
  /** Dipanggil setiap kali server terjangkau. */
  onOnline: () => void;
}
let condition: Condition = {
  cameraOk: () => false,
  pendingUploads: () => 0,
  onOnline: () => undefined,
};

async function report(): Promise<void> {
  rememberTime();
  if (!link || state.revoked) return;
  const health: Heartbeat = {
    appVersion: APP_VERSION,
    cameraOk: condition.cameraOk(),
    pendingUploads: condition.pendingUploads(),
    freeBytes: await freeBytes(),
  };
  await contact(() => boothApi('POST', '/v1/booth/heartbeat', health));
  if (!state.online) return;
  await refresh();
  condition.onOnline();
}

/** Melapor setiap menit, sekaligus mengambil perubahan event. */
export function startReporting(current: Condition): () => void {
  condition = current;
  const tell = () => void report();
  // Kamera butuh waktu untuk siap; laporan pertama menunggunya sebentar.
  const first = setTimeout(tell, 3_000);
  const timer = setInterval(tell, HEARTBEAT_MS);
  window.addEventListener('online', tell);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
    window.removeEventListener('online', tell);
  };
}
