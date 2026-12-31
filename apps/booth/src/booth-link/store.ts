import { ApiError, createApi } from '@photobooth/api-client';
import {
  boothConfigSchema,
  type BoothConfig,
  type Heartbeat,
  type PairedBooth,
} from '@photobooth/contracts';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { hashPin } from './pin';

const KEY = 'booth.link';
const HEARTBEAT_MS = 60_000;
export const APP_VERSION = '0.8.2';

const linkSchema = z.object({
  token: z.string(),
  salt: z.string(),
  /** Kosong selama PIN belum dibuat. */
  pinHash: z.string(),
  config: boothConfigSchema,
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

/** Data dari versi sebelumnya belum punya beberapa isian ini. Nilainya datang pada pembaruan pertama. */
function upgrade(saved: unknown): unknown {
  const old = saved as {
    config?: { galleryUrl?: string; event?: object | null; templates?: object[] };
  } | null;
  if (!old?.config) return saved;
  return {
    ...old,
    config: {
      galleryUrl: '',
      ...old.config,
      event: old.config.event && {
        sessionLimit: 'retakes',
        sessionMinutes: 3,
        ...old.config.event,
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
    limits: { maxSessions: null, sessionsUsed: 0, watermark: false },
    galleryUrl: '',
  };
  save({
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
    save({ ...link, config });
    update({ config });
  });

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
  const now = () => void report();
  // Kamera butuh waktu untuk siap; laporan pertama menunggunya sebentar.
  const first = setTimeout(now, 3_000);
  const timer = setInterval(now, HEARTBEAT_MS);
  window.addEventListener('online', now);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
    window.removeEventListener('online', now);
  };
}
