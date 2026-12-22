import { FREE_PLAN, type BoothConfig, type Template } from '@photobooth/contracts';
import type { FilterId, FrameId } from '@photobooth/imaging';
import Dexie, { type Table } from 'dexie';

/** Template yang bisa langsung digambar, ditambah ID untuk dilaporkan ke server. */
export type BoothTemplate = Template & { id: string };

export interface SessionRecord {
  id: string;
  /** Null berarti mode coba: booth belum terhubung, dan fotonya tidak disimpan. */
  eventId: string | null;
  /** Salinan, supaya sesi lama tidak ikut berubah saat template diganti di dashboard. */
  template: BoothTemplate;
  capturedAt: string;
  consent: { version: string; galleryOptIn: boolean };
  /** Token untuk QR di Phase 6. Server hanya akan menyimpan hash-nya. */
  qrToken: string;
  frame: FrameId;
  filter: FilterId;
  watermark: boolean;
  /** `shooting` sampai strip jadi. Baris `deleted` disimpan supaya hitungan sesi tetap benar. */
  status: 'shooting' | 'done' | 'deleted';
  updatedAt: number;
  expiresAt: number;
}

interface FileRecord {
  sessionId: string;
  /** `raw-0` sampai `raw-5`, atau `strip`. */
  name: string;
  id: string;
  blob: Blob;
}

const DAY = 86_400_000;
export const CONSENT_VERSION = '2026-12';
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
  }

  /** Menyimpan satu foto. Janji selesai hanya setelah fotonya aman di disk. */
  async savePhoto(session: SessionRecord, index: number, blob: Blob): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, this.db.files, async () => {
      await this.db.sessions.put({ ...session, updatedAt: Date.now() });
      const name = `raw-${index}`;
      await this.db.files.put({ sessionId: session.id, name, id: crypto.randomUUID(), blob });
    });
  }

  async saveLook(id: string, look: Pick<SessionRecord, 'frame' | 'filter'>): Promise<void> {
    await this.db.sessions.update(id, { ...look, updatedAt: Date.now() });
  }

  async complete(session: SessionRecord, strip: Blob): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, this.db.files, async () => {
      await this.db.files.put({
        sessionId: session.id,
        name: 'strip',
        id: crypto.randomUUID(),
        blob: strip,
      });
      await this.db.sessions.put({ ...session, status: 'done', updatedAt: Date.now() });
    });
  }

  /** Sesi yang belum jadi strip dibuang seluruhnya, karena tamu membatalkannya. */
  async discard(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, this.db.files, async () => {
      await this.db.files.where({ sessionId: id }).delete();
      await this.db.sessions.delete(id);
    });
  }

  /** Menghapus foto yang sudah jadi. Barisnya tetap dihitung ke jatah event. */
  async remove(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.sessions, this.db.files, async () => {
      await this.db.files.where({ sessionId: id }).delete();
      await this.db.sessions.update(id, { status: 'deleted', updatedAt: Date.now() });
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
      .filter((s) => s.status !== 'shooting')
      .count();
  }

  /** File yang masih menunggu dikirim ke server. */
  async pendingFiles(): Promise<number> {
    const ids = await this.db.sessions.where({ status: 'done' }).primaryKeys();
    return this.db.files.where('sessionId').anyOf(ids).count();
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
    frame: 'polos',
    filter: 'warna',
    watermark: config?.limits.watermark ?? false,
    status: 'shooting',
    updatedAt: now,
    expiresAt: now + (config ? retentionDays(config) : 0) * DAY,
  };
}
