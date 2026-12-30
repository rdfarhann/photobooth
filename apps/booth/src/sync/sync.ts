import { ApiError } from '@photobooth/api-client';
import { boothApi, countRegistered, currentConfig, isLinked } from '../booth-link/store';
import { shrink } from '../imaging-client/compose';
import { recount, safely, setStalled, store } from '../session-store/booth-store';
import { LONGEST_WAIT_MS, waitAfter } from './backoff';
import { Uploader, type StepResult } from './uploader';

const PUT_TIMEOUT_MS = 120_000;

const uploader = new Uploader({
  store,
  api: boothApi,
  shrink,
  onRegistered: ({ eventId }) => {
    countRegistered(eventId);
  },
  async put({ url, headers }, blob) {
    let response: Response;
    try {
      const signal = AbortSignal.timeout(PUT_TIMEOUT_MS);
      response = await fetch(url, { method: 'PUT', headers, body: blob, signal });
    } catch {
      throw new ApiError(0, 'OFFLINE', 'Penyimpanan tidak bisa dihubungi.');
    }
    if (!response.ok) throw new Error(`Penyimpanan menjawab ${response.status}`);
  },
});

let wake: (() => void) | undefined;
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
    wake = finish;
  });

/** Kirim sekarang, tanpa menunggu jeda yang sedang berjalan. */
export function sendNow(): void {
  wake?.();
}

async function step(): Promise<StepResult> {
  try {
    return await uploader.step();
  } catch (error) {
    console.error('Kiriman gagal', error instanceof Error ? error.name : error);
    return 'later';
  }
}

async function run(signal: AbortSignal): Promise<void> {
  let failures = 0;
  while (!signal.aborted) {
    const result = isLinked() ? await step() : 'idle';
    failures = result === 'later' ? failures + 1 : 0;
    if (result !== 'idle') {
      setStalled(failures > 0);
      await recount(currentConfig());
    }
    if (result !== 'worked') {
      await pause(failures > 0 ? waitAfter(failures) : LONGEST_WAIT_MS, signal);
    }
  }
}

/** Kunci browser memastikan hanya satu tab yang mengirim. */
export function startSync(): () => void {
  const stop = new AbortController();
  void navigator.locks
    .request('sawostudio-kirim', { signal: stop.signal }, () => run(stop.signal))
    .catch(() => undefined);
  return () => {
    stop.abort();
  };
}

export async function onOnline(): Promise<void> {
  sendNow();
  try {
    await uploader.applyDeletions();
    await recount(currentConfig());
  } catch (error) {
    // Dicoba lagi pada laporan berikutnya.
    if (!(error instanceof ApiError)) throw error;
  }
}

export async function retryRefused(): Promise<void> {
  await safely(() => store.retryRefused());
  await recount(currentConfig());
  sendNow();
}
