import { ApiError, type Api } from '@photobooth/api-client';
import type {
  BoothDeletions,
  CompletedSession,
  CreatedSession,
  Upload,
} from '@photobooth/contracts';
import type { FileRecord, SessionRecord, SessionStore } from '../session-store/store';

const WEB_WIDTH = 1080;
const THUMB_WIDTH = 320;
const PARALLEL = 3;

export interface UploaderOptions {
  store: SessionStore;
  api: Api;
  /** Mengirim satu file. Melempar error bila penyimpanan menolak atau tidak terjangkau. */
  put: (upload: Upload, blob: Blob) => Promise<void>;
  shrink: (source: Blob, maxWidth: number) => Promise<Blob>;
  onRegistered: (session: SessionRecord) => void;
}

/** `later`: internet atau server sedang bermasalah, coba lagi setelah jeda. */
export type StepResult = 'worked' | 'idle' | 'later';

const isRaw = (file: FileRecord) => file.name.startsWith('raw-');

async function tokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

const describeFile = (file: FileRecord) => {
  const [kind, slot] = file.name.split('-');
  return {
    id: file.id,
    kind,
    ...(slot === undefined ? {} : { slotIndex: Number(slot) }),
    bytes: file.blob.size,
    contentType: kind === 'web' || kind === 'thumb' ? 'image/webp' : 'image/jpeg',
  };
};

/**
 * Mengirim foto dari laptop ke server, satu langkah setiap kali. Setiap langkah aman diulang dari
 * awal, jadi booth boleh mati atau kehilangan internet kapan saja.
 */
export class Uploader {
  constructor(private readonly options: UploaderOptions) {}

  async step(): Promise<StepResult> {
    const { store } = this.options;
    const erasure = await store.nextErasure();
    if (erasure) return this.guard(erasure, () => this.erase(erasure));
    const session = await store.nextUpload();
    if (session) return this.guard(session, () => this.send(session));
    return 'idle';
  }

  /** Menghapus salinan di laptop untuk sesi yang dihapus tamu, dashboard, atau masa simpan. */
  async applyDeletions(): Promise<void> {
    const { store, api } = this.options;
    const { sessionIds } = await api<BoothDeletions>('GET', '/v1/booth/deletions');
    for (const id of sessionIds) {
      const session = await store.session(id);
      if (session?.status === 'done') await store.remove(id);
    }
  }

  private async guard(session: SessionRecord, work: () => Promise<void>): Promise<StepResult> {
    const { store } = this.options;
    try {
      await work();
      return 'worked';
    } catch (error) {
      const status = error instanceof ApiError ? error.status : null;
      if (status === 0 || status === 401 || status === 429 || (status !== null && status >= 500)) {
        return 'later';
      }
      if (status !== null) {
        // Permintaannya sendiri yang ditolak, misalnya eventnya sudah lama selesai.
        if (session.sync === 'erasing') await store.doneErasing(session.id);
        else await store.updateSync(session.id, { sync: 'refused' });
        return 'worked';
      }
      await store.updateSync(session.id, { failures: (session.failures ?? 0) + 1 });
      return 'later';
    }
  }

  private async erase(session: SessionRecord): Promise<void> {
    await this.options.api('POST', `/v1/booth/sessions/${session.id}/deletion`);
    await this.options.store.doneErasing(session.id);
  }

  private async send(session: SessionRecord): Promise<void> {
    const { store, api, put, onRegistered } = this.options;
    const files = await this.prepare(session);
    const created = await api<CreatedSession>('POST', '/v1/booth/sessions', {
      id: session.id,
      eventId: session.eventId,
      templateId: session.template.id,
      templateVersion: session.template.version,
      capturedAt: session.capturedAt,
      consent: session.consent,
      qrTokenHash: await tokenHash(session.qrToken),
      files: files.map(describeFile),
    });
    if (!session.registered) {
      await store.updateSync(session.id, { registered: true });
      onRegistered(session);
    }
    if (created.status === 'deleting' || created.status === 'deleted') {
      await store.remove(session.id);
      return;
    }

    const waiting = new Map(created.uploads.map((upload) => [upload.id, upload]));
    // Strip dan versi galeri lebih dulu, supaya QR tamu cepat terbuka.
    const batch = files.filter((f) => waiting.has(f.id) && isRaw(f) === Boolean(session.ready));
    const queue = [...batch];
    const problems: unknown[] = [];
    const worker = async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        const upload = waiting.get(file.id);
        if (!upload) continue;
        try {
          await put(upload, file.blob);
        } catch (error) {
          problems.push(error);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));

    const { status, received } = await api<CompletedSession>(
      'POST',
      `/v1/booth/sessions/${session.id}/complete`,
      { files: (batch.length > 0 ? batch : files).map((f) => f.id) },
    );
    if (status === 'deleting' || status === 'deleted') {
      await store.remove(session.id);
      return;
    }
    await store.markSent(session.id, received);
    const all = files.every((f) => received.includes(f.id));
    await store.updateSync(session.id, {
      ready: status === 'ready',
      sync: all ? 'sent' : 'pending',
    });
    // Yang sudah sampai dicatat dulu, jadi percobaan berikutnya hanya mengirim sisanya.
    if (problems.length > 0) throw problems[0];
    if (batch.some((f) => !received.includes(f.id))) throw new Error('Server belum menerima file');
  }

  /** Versi galeri dibuat dari strip, sekali saja, lalu disimpan bersama foto lain. */
  private async prepare(session: SessionRecord): Promise<FileRecord[]> {
    const { store, shrink } = this.options;
    const files = await store.files(session.id);
    const strip = files.find((f) => f.name === 'strip');
    if (!strip) throw new Error('Strip tidak ada');
    const sizes = [
      ['web', WEB_WIDTH],
      ['thumb', THUMB_WIDTH],
    ] as const;
    const missing = sizes.filter(([name]) => !files.some((f) => f.name === name));
    if (missing.length === 0) return files;
    for (const [name, width] of missing) {
      await store.addFile(session.id, name, await shrink(strip.blob, width));
    }
    return store.files(session.id);
  }
}
