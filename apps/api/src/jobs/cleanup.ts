import { claimCleanup, finishCleanup, withoutOrg, type Database } from '@photobooth/db';
import type { Storage } from '../storage/storage';

/**
 * Menghapus file sesi yang diminta hapus atau masa simpannya habis. Barisnya baru ditandai setelah
 * semua filenya terhapus, jadi job yang berhenti di tengah jalan dilanjutkan pada jadwal berikutnya.
 */
export async function cleanUp(
  db: Database,
  storage: Storage,
  limit: number,
  report: (error: unknown) => void = (error) => {
    console.error('Penghapusan gagal', error);
  },
): Promise<number> {
  const sessions = await withoutOrg(db, (tx) => claimCleanup(tx, limit));
  let done = 0;
  for (const { sessionId, storageKeys } of sessions) {
    try {
      await Promise.all(storageKeys.map((key) => storage.remove(key)));
      await withoutOrg(db, (tx) => finishCleanup(tx, sessionId));
      done += 1;
    } catch (error) {
      report(error);
    }
  }
  return done;
}
