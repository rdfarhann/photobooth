import type { BoothConfig } from '@photobooth/contracts';
import { useSyncExternalStore } from 'react';
import type { SessionStore } from '../session-store/store';

/** Frame milik penyelenggara, siap digambar. Disimpan di laptop supaya tersedia tanpa internet. */
let overlays: ReadonlyMap<string, ImageBitmap> = new Map();
const listeners = new Set<() => void>();

async function add(id: string, blob: Blob): Promise<void> {
  overlays = new Map(overlays).set(id, await createImageBitmap(blob));
  listeners.forEach((notify) => {
    notify();
  });
}

export const overlayOf = (id: string | undefined) => (id ? overlays.get(id) : undefined);

export const useOverlays = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => overlays,
  );

let loading: Promise<void> | undefined;
export function loadOverlays(store: SessionStore): Promise<void> {
  loading ??= (async () => {
    for (const { id, blob } of await store.overlays()) await add(id, blob);
  })();
  return loading;
}

/** Mengunduh frame yang belum ada. Yang gagal dicoba lagi saat data event diperbarui. */
export async function fetchOverlays(store: SessionStore, config: BoothConfig): Promise<void> {
  await loadOverlays(store);
  for (const { frame } of config.templates) {
    if (!frame || overlays.has(frame.id)) continue;
    const blob = await fetch(frame.url).then(
      (response) => (response.ok ? response.blob() : null),
      () => null,
    );
    if (!blob) continue;
    await store.saveOverlay(frame.id, blob);
    await add(frame.id, blob);
  }
}
