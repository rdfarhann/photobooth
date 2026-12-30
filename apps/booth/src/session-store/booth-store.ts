import type { BoothConfig } from '@photobooth/contracts';
import { useSyncExternalStore } from 'react';
import { compose } from '../imaging-client/compose';
import { lookOf } from '../edit/look';
import { loadOverlays } from '../edit/overlays';
import { RESUME_MS, SessionStore, type SessionRecord } from './store';

export const store = new SessionStore();

export interface StorageState {
  /** Sesi event yang sedang terhubung dan belum diketahui server. */
  localSessions: number;
  pendingFiles: number;
  /** Sesi yang ditolak server dan perlu dilihat operator. */
  refused: number;
  /** Kiriman terakhir gagal dan sedang menunggu dicoba lagi. */
  stalled: boolean;
  /** Bertambah setiap kali keadaan kiriman berubah. */
  revision: number;
  /** Penyimpanan laptop menolak foto. Sesi tamu tetap jalan, tetapi operator harus tahu. */
  problem: boolean;
  /** Sesi yang terputus dan masih layak dilanjutkan. */
  interrupted: SessionRecord | null;
}
let state: StorageState = {
  localSessions: 0,
  pendingFiles: 0,
  refused: 0,
  stalled: false,
  revision: 0,
  problem: false,
  interrupted: null,
};
const listeners = new Set<() => void>();
function update(changes: Partial<StorageState>) {
  state = { ...state, ...changes };
  listeners.forEach((notify) => {
    notify();
  });
}
export const useStorage = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => state,
  );
export const pendingFiles = () => state.pendingFiles;

export const setStalled = (stalled: boolean) => {
  if (stalled !== state.stalled) update({ stalled });
};

/** Kegagalan menyimpan tidak boleh menghentikan tamu, tetapi tidak boleh juga diam-diam. */
export async function safely(work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error('Penyimpanan foto gagal', error instanceof Error ? error.name : error);
    update({ problem: true });
  }
}

export async function recount(config: BoothConfig | null): Promise<void> {
  await safely(async () => {
    const eventId = config?.event?.id;
    const [localSessions, files, refused] = await Promise.all([
      eventId ? store.countForEvent(eventId) : 0,
      store.pendingFiles(),
      store.refused(),
    ]);
    update({ localSessions, pendingFiles: files, refused, revision: state.revision + 1 });
  });
}

/** Menyusun strip dari sesi yang ditinggalkan tamu. Foto yang belum lengkap tidak bisa disusun. */
export async function settle(session: SessionRecord): Promise<void> {
  if (state.interrupted?.id === session.id) update({ interrupted: null });
  await safely(async () => {
    const photos = await store.photos(session);
    if (photos.length < session.template.slots.length) {
      await store.discard(session.id);
      return;
    }
    const { blob } = await compose(session.template, photos, lookOf(session));
    await store.complete(session, blob);
  });
}

export const resumed = () => {
  update({ interrupted: null });
};

/** Dijalankan sekali saat aplikasi dibuka. */
export async function recover(now = Date.now()): Promise<void> {
  await safely(async () => {
    // Meminta browser tidak menghapus foto saat disk hampir penuh.
    await navigator.storage.persist().catch(() => false);
    await store.purge(now);
    await loadOverlays(store);
    const unfinished = (await store.unfinished()).sort((a, b) => b.updatedAt - a.updatedAt);
    const [latest, ...older] = unfinished;
    for (const session of older) await settle(session);
    if (!latest) return;
    if (now - latest.updatedAt < RESUME_MS) update({ interrupted: latest });
    else await settle(latest);
  });
}
