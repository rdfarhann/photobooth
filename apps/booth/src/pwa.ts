import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

let waiting = false;
const listeners = new Set<() => void>();

/**
 * Menyimpan aplikasi di laptop supaya booth terbuka tanpa internet. Versi baru tidak pernah dipasang
 * sendiri: halaman yang memuat ulang di tengah event bisa memutus sesi tamu.
 */
const applyUpdate = registerSW({
  onNeedRefresh() {
    waiting = true;
    listeners.forEach((notify) => {
      notify();
    });
  },
});

export const installUpdate = () => void applyUpdate(true);
export const useUpdateWaiting = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => waiting,
  );
