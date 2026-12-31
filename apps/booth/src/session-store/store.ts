import { FREE_PLAN, type BoothConfig, type Template } from '@photobooth/contracts';
import type { Crop, FilterId, FrameId } from '@photobooth/imaging';
import Dexie, { type Table } from 'dexie';

/** Template yang bisa langsung digambar, ditambah ID untuk dilaporkan ke server. */
export type BoothTemplate = Template & { id: string; overlayId?: string | undefined };

export interface SessionRecord {
  id: string;
  /** Null berarti mode coba: booth belum terhubung, dan fotonya tidak disimpan. */
  eventId: string | null;
  /** Salinan, supaya sesi lama tidak ikut berubah saat template diganti di dashboard. */
  template: BoothTemplate;
  capturedAt: string;
  consent: { version: string; galleryOptIn: boolean };
  /** Token untuk QR. Dibuat di booth supaya QR tampil tanpa internet; server hanya tahu hash-nya. */
  qrToken: string;
  frame: FrameId;
  filter: FilterId;
  /** Geseran dan zoom per foto, bila tamu mengaturnya. */
  crops?: readonly (Crop | undefined)[] | undefined;
  /** Frame milik penyelenggara. Menggantikan pilihan frame bawaan. */
  overlayId?: string | undefined;
  watermark: boolean;
  /** `shooting` sampai strip jadi. Baris `deleted` disimpan supaya hitungan sesi tetap benar. */
  status: 'shooting' | 'done' | 'deleted';
  updatedAt: number;
  expiresAt: number;
  /** Kosong untuk sesi yang belum selesai atau tidak perlu urusan lagi dengan server. */
  sync?: 'pending' | 'sent' | 'refused' | 'erasing' | undefined;
  /** Server sudah mencatat sesi ini, jadi sudah masuk hitungan jatah di sana. */
  registered?: boolean;
  /** Tamu sudah bisa membukanya. Foto satuan mungkin masih dikirim. */
  ready?: boolean;
  /** Kegagalan yang bukan karena internet. Sesi bermasalah pindah ke belakang antrean. */
  failures?: number;
}

export interface FileRecord {
  sessionId: string;
  /** `raw-0` sampai `raw-5`, `strip`, `web`, atau `thumb`. */
  name: string;
  id: string;
  blob: Blob;
  sent?: boolean;
}
interface OverlayRecord {
  id: string;
  blob: Blob;
}

const DAY = 86_400_000;
export const CONSENT_VERSION = '2027-01';
/** Sesi yang terputus hanya ditawarkan lagi selama tamunya kemungkinan masih di tempat. */
export const RESUME_MS = 5 * 60_000;

export function retentionDays(config: BoothConfig): number {
  const { event } = config;
  if (!event) return 0;
  return event.tier === 'free'
    ? Math.min(event.retentionDays, FREE_PLAN.retentionDays)
    : event.retentionDays;
}

export class SessionStore {
  private readonly db: Dexie & {
    sessions: Table<SessionRecord, string>;
    files: Table<FileRecord, [string, string]>;
    overlays: Table<OverlayRecord, string>;
  };

  constructor(name = 'sawostudio-booth', options: ConstructorParameters<typeof Dexie>[1] = {}) {
    // `strict`: transaksi baru dianggap selesai setelah tertulis ke disk, bukan ke cache.
    this.db = new Dexie(name, {
      chromeTransactionDurability: 'strict',
      ...options,
    }) as typeof this.db;
    this.db.version(1).stores({
      sessions: 'id, eventId, status, capturedAt, expiresAt',
      files: '[sessionId+name], sessionId',
    });
    this.db
      .version(2)
      .stores({
        sessions: 'id, eventId, status, capturedAt, expiresAt, sync',
        overlays: 'id',
      })
      // Foto dari versi sebelumnya ikut dikirim.
      .upgrade((tx) =>
        tx.table<SessionRecord>('sessions').where({ status: 'done' }).modify({ sync: 'pending' }),
      );
  }

  /** Menyimpan satu foto. Janji selesai hanya setelah fotonya aman di disk. */
  async savePhoto(session: SessionRecord, index: number, blob: Blob): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, this.db.files, async () => {
      await this.db.sessions.put({ ...session, updatedAt: Date.now() });
      const name = `raw-${index}`;
      await this.db.files.put({ sessionId: session.id, name, id: crypto.randomUUID(), blob });
    });
  }

  async saveLook(
    id: string,
    look: Pick<SessionRecord, 'frame' | 'filter' | 'crops'>,
  ): Promise<void> {
    const { frame, filter, crops } = look;
    await this.db.sessions.update(id, { frame, filter, crops, updatedAt: Date.now() });
  }

  async complete(session: SessionRecord, strip: Blob): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, this.db.files, async () => {
      await this.db.files.put({
        sessionId: session.id,
        name: 'strip',
        id: crypto.randomUUID(),
        blob: strip,
      });
      await this.db.sessions.put({
        ...session,
        status: 'done',
        sync: 'pending',
        updatedAt: Date.now(),
      });
    });
  }

  /** Sesi yang belum jadi strip dibuang seluruhnya, karena tamu membatalkannya. */
  async discard(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, this.db.files, async () => {
      await this.db.files.where({ sessionId: id }).delete();
      await this.db.sessions.delete(id);
    });
  }

  /**
   * Menghapus foto yang sudah jadi. Barisnya tetap dihitung ke jatah event. Dengan `tellServer`,
   * salinan di server ikut dihapus begitu ada internet.
   */
  async remove(id: string, tellServer = false): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, this.db.files, async () => {
      await this.db.files.where({ sessionId: id }).delete();
      const session = await this.db.sessions.get(id);
      const sync = tellServer && session?.registered ? ('erasing' as const) : undefined;
      await this.db.sessions.update(id, { status: 'deleted', sync, updatedAt: Date.now() });
    });
  }

  async photos(session: SessionRecord): Promise<Blob[]> {
    const files = await this.db.files.where({ sessionId: session.id }).toArray();
    const photos: Blob[] = [];
    for (let i = 0; i < session.template.slots.length; i++) {
      const file = files.find((f) => f.name === `raw-${i}`);
      if (!file) break;
      photos.push(file.blob);
    }
    return photos;
  }

  async strip(id: string): Promise<Blob | null> {
    return (await this.db.files.get([id, 'strip']))?.blob ?? null;
  }

  unfinished(): Promise<SessionRecord[]> {
    return this.db.sessions.where({ status: 'shooting' }).toArray();
  }

  /** Terbaru lebih dulu. */
  async done(limit: number): Promise<{ total: number; items: SessionRecord[] }> {
    const total = await this.db.sessions.where({ status: 'done' }).count();
    const items = await this.db.sessions
      .orderBy('capturedAt')
      .reverse()
      .filter((s) => s.status === 'done')
      .limit(limit)
      .toArray();
    return { total, items };
  }

  /** Sesi event ini yang belum diketahui server. */
  countForEvent(eventId: string): Promise<number> {
    return this.db.sessions
      .where({ eventId })
      .filter((s) => s.status !== 'shooting' && !s.registered)
      .count();
  }

  /** File yang masih menunggu dikirim ke server. */
  async pendingFiles(): Promise<number> {
    const ids = await this.db.sessions.where({ sync: 'pending' }).primaryKeys();
    return this.db.files
      .where('sessionId')
      .anyOf(ids)
      .filter((f) => !f.sent)
      .count();
  }

  refused(): Promise<number> {
    return this.db.sessions.where({ sync: 'refused' }).count();
  }

  /** Dipakai setelah booth dihubungkan lagi atau operator memintanya. */
  async retryRefused(): Promise<void> {
    await this.db.sessions.where({ sync: 'refused' }).modify({ sync: 'pending', failures: 0 });
  }

  /**
   * Yang dikirim berikutnya. Tamu yang baru selesai didahulukan karena sedang menunggu QR-nya, foto
   * satuan menyusul, dan sesi yang bermasalah tidak menahan yang lain.
   */
  async nextUpload(): Promise<SessionRecord | null> {
    const waiting = await this.db.sessions.where({ sync: 'pending' }).toArray();
    const order = (s: SessionRecord) => [s.failures ?? 0, s.ready ? 1 : 0] as const;
    waiting.sort((a, b) => {
      const [failuresA, readyA] = order(a);
      const [failuresB, readyB] = order(b);
      return failuresA - failuresB || readyA - readyB || b.capturedAt.localeCompare(a.capturedAt);
    });
    return waiting[0] ?? null;
  }

  async nextErasure(): Promise<SessionRecord | null> {
    return (await this.db.sessions.where({ sync: 'erasing' }).first()) ?? null;
  }

  session(id: string): Promise<SessionRecord | undefined> {
    return this.db.sessions.get(id);
  }

  files(id: string): Promise<FileRecord[]> {
    return this.db.files.where({ sessionId: id }).toArray();
  }

  async addFile(sessionId: string, name: string, blob: Blob): Promise<void> {
    await this.db.files.put({ sessionId, name, id: crypto.randomUUID(), blob });
  }

  async markSent(sessionId: string, ids: readonly string[]): Promise<void> {
    await this.db.files
      .where({ sessionId })
      .filter((f) => ids.includes(f.id))
      .modify({ sent: true });
  }

  /** Tidak menghidupkan lagi sesi yang sudah dihapus saat fotonya sedang dikirim. */
  async updateSync(
    id: string,
    changes: Pick<SessionRecord, 'sync' | 'registered' | 'ready' | 'failures'>,
  ): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, async () => {
      const session = await this.db.sessions.get(id);
      if (!session) return;
      if (session.status !== 'deleted') await this.db.sessions.update(id, changes);
      // Terdaftar tepat saat operator menghapusnya: server perlu diberi tahu juga.
      else if (changes.registered && !session.registered) {
        await this.db.sessions.update(id, { registered: true, sync: 'erasing' });
      }
    });
  }

  async doneErasing(id: string): Promise<void> {
    await this.db.sessions.update(id, { sync: undefined });
  }

  overlays(): Promise<OverlayRecord[]> {
    return this.db.overlays.toArray();
  }

  async saveOverlay(id: string, blob: Blob): Promise<void> {
    await this.db.overlays.put({ id, blob });
  }

  /** Menghapus foto yang masa simpannya habis. */
  async purge(now = Date.now()): Promise<void> {
    const old = await this.db.sessions.where('expiresAt').belowOrEqual(now).toArray();
    for (const session of old) {
      if (session.status === 'done') await this.remove(session.id);
    }
  }

  close(): void {
    this.db.close();
  }
}

export function newSession(
  config: BoothConfig | null,
  template: BoothTemplate,
  galleryOptIn: boolean,
): SessionRecord {
  const now = Date.now();
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const qrToken = btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  return {
    id: crypto.randomUUID(),
    eventId: config?.event?.id ?? null,
    template,
    capturedAt: new Date(now).toISOString(),
    consent: { version: CONSENT_VERSION, galleryOptIn },
    qrToken,
    overlayId: template.overlayId,
    frame: 'polos',
    filter: 'warna',
    watermark: config?.limits.watermark ?? false,
    status: 'shooting',
    updatedAt: now,
    expiresAt: now + (config ? retentionDays(config) : 0) * DAY,
  };
}
