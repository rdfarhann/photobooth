import type { Template } from '@photobooth/contracts';
import { composeToJpeg, resizeToWebp, type Look } from '@photobooth/imaging';
import { loadFonts } from './fonts';
import type { ComposeResponse, ImagingRequest } from './protocol';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

interface Pending {
  resolve: (blob: Blob) => void;
  reject: (error: Error) => void;
}

const pending = new Map<number, Pending>();
let worker: Worker | null = null;
let nextId = 1;

export const usesWorker = () =>
  typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./compose.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<ComposeResponse>) => {
    const job = pending.get(data.id);
    pending.delete(data.id);
    if (data.ok) job?.resolve(data.blob);
    else job?.reject(new Error(data.message));
  };
  worker.onerror = () => {
    // Worker rusak: gagalkan semua pekerjaan agar sesi tidak menggantung, lalu buat yang baru nanti.
    pending.forEach((job) => {
      job.reject(new Error('Worker komposisi berhenti'));
    });
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

const run = (request: DistributiveOmit<ImagingRequest, 'id'>) =>
  new Promise<Blob>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ ...request, id });
  });

/** Versi kecil untuk galeri. */
export const shrink = (source: Blob, maxWidth: number): Promise<Blob> =>
  usesWorker() ? run({ source, maxWidth }) : resizeToWebp(source, maxWidth);

/** Menyusun strip di worker, atau di thread utama bila browser tidak mendukung. */
export async function compose(
  template: Template,
  photos: Blob[],
  look: Look,
): Promise<{ blob: Blob; ms: number }> {
  const start = performance.now();
  const blob = usesWorker()
    ? await run({ template, photos, look })
    : await loadFonts(document.fonts).then(() => composeToJpeg(template, photos, look));
  return { blob, ms: performance.now() - start };
}
