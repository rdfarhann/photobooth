import { ApiError, type Api } from '@photobooth/api-client';
import { strip4 } from '@photobooth/contracts';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { newSession, SessionStore, type SessionRecord } from '../session-store/store';
import { waitAfter } from './backoff';
import { Uploader } from './uploader';

interface Body {
  id: string;
  files: { id: string; kind: string }[];
}
type Status = 'uploading' | 'ready' | 'deleting';

/** Server tiruan dengan aturan yang sama: file dianggap diterima setelah benar-benar dikirim. */
class FakeServer {
  sessions = new Map<string, Body & { received: Set<string>; status: Status }>();
  stored: string[] = [];
  requests: string[] = [];
  deletions: string[] = [];
  fail: ((request: string) => unknown) | null = null;

  private check(request: string) {
    this.requests.push(request);
    const problem = this.fail?.(request);
    if (problem) throw problem as Error;
  }
  api = ((method: string, path: string, body?: unknown) => {
    try {
      this.check(`${method} ${path.replace(/[\w]{8}-[\w-]{27}/, ':id')}`);
      return Promise.resolve(this.answer(path, body));
    } catch (error) {
      return Promise.reject(error as Error);
    }
  }) as Api;
  put = ({ id }: { id: string }) => {
    try {
      this.check('PUT');
      this.stored.push(id);
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error as Error);
    }
  };
  private answer(path: string, body: unknown) {
    if (path === '/v1/booth/deletions') return { sessionIds: this.deletions };
    if (path === '/v1/booth/sessions') {
      const input = body as Body;
      const session = this.sessions.get(input.id) ?? {
        ...input,
        received: new Set<string>(),
        status: 'uploading' as Status,
      };
      this.sessions.set(input.id, session);
      const missing = input.files.filter((f) => !session.received.has(f.id));
      return { status: session.status, uploads: missing.map((f) => ({ id: f.id })) };
    }
    const session = this.sessions.get(path.split('/')[4] ?? '');
    if (!session) throw new ApiError(404, 'NOT_FOUND', '');
    if (path.endsWith('/deletion')) {
      session.status = 'deleting';
      return { status: 'deleting' };
    }
    for (const id of (body as { files: string[] }).files) {
      if (this.stored.includes(id)) session.received.add(id);
    }
    const ready = session.files.every((f) => f.kind === 'raw' || session.received.has(f.id));
    if (ready && session.status === 'uploading') session.status = 'ready';
    return { status: session.status, received: [...session.received] };
  }
}

const template = { ...strip4, id: '1' };
let store: SessionStore;
let server: FakeServer;
let uploader: Uploader;
let registered: string[];

beforeEach(() => {
  store = new SessionStore('uji', { indexedDB: new IDBFactory(), IDBKeyRange });
  server = new FakeServer();
  registered = [];
  uploader = new Uploader({
    store,
    api: server.api,
    put: server.put,
    shrink: (source, width) => Promise.resolve(new Blob([source, String(width)])),
    onRegistered: (s) => registered.push(s.id),
  });
});

async function finished(changes: Partial<SessionRecord> = {}): Promise<SessionRecord> {
  const s = { ...newSession(null, template, false), eventId: 'event', ...changes };
  for (let i = 0; i < 4; i++) await store.savePhoto(s, i, new Blob([`foto ${i}`]));
  await store.complete(s, new Blob(['strip']));
  return s;
}
async function drain(limit = 40) {
  for (let i = 0; i < limit; i++) if ((await uploader.step()) === 'idle') return;
  throw new Error('Antrean tidak pernah kosong');
}
const kindsOf = (id: string) => {
  const session = server.sessions.get(id);
  return [...(session?.received ?? [])].map((f) => session?.files.find((x) => x.id === f)?.kind);
};
const offline = () => new ApiError(0, 'OFFLINE', '');

describe('Uploader', () => {
  it('mengirim strip dan versi galeri dulu, foto satuan menyusul', async () => {
    const s = await finished();
    expect(await store.pendingFiles()).toBe(5);
    expect(await uploader.step()).toBe('worked');
    expect(kindsOf(s.id).sort()).toEqual(['strip', 'thumb', 'web']);
    expect(await store.session(s.id)).toMatchObject({ ready: true, sync: 'pending' });
    expect(await store.pendingFiles()).toBe(4);
    await drain();
    expect(kindsOf(s.id)).toHaveLength(7);
    expect(await store.session(s.id)).toMatchObject({ sync: 'sent' });
    expect(await store.pendingFiles()).toBe(0);
    // Salinan di laptop tetap ada, dan sesi hanya dihitung sekali.
    expect(await store.photos(s)).toHaveLength(4);
    expect([registered, await store.countForEvent('event')]).toEqual([[s.id], 0]);
  });

  it('tamu yang baru selesai didahulukan dari foto satuan sesi sebelumnya', async () => {
    const old = await finished({ capturedAt: '2027-01-01T00:00:00.000Z' });
    await uploader.step();
    const next = await finished({ capturedAt: '2027-01-01T00:05:00.000Z' });
    await uploader.step();
    expect((await store.session(next.id))?.ready).toBe(true);
    expect((await store.session(old.id))?.sync).toBe('pending');
    await drain();
  });

  it('internet putus di titik mana pun: semua foto tetap sampai, masing-masing sekali jadi', async () => {
    // Gagalkan permintaan ke-n, untuk setiap n sampai satu putaran tanpa gangguan selesai.
    for (let n = 1; ; n++) {
      const s = await finished();
      let count = 0;
      server.fail = () => (++count === n ? offline() : null);
      await drain();
      expect(kindsOf(s.id)).toHaveLength(7);
      expect((await store.session(s.id))?.sync).toBe('sent');
      if (count < n) {
        expect(n).toBeGreaterThan(10);
        break;
      }
    }
    expect(new Set(registered).size).toBe(registered.length);
  });

  it('jawaban server yang hilang tidak menggandakan apa pun', async () => {
    const s = await finished();
    const { api } = server;
    let lost = false;
    const flaky = (async (method: string, path: string, body?: unknown) => {
      const answer = await api(method, path, body);
      if (path.endsWith('/complete') && !lost) {
        lost = true;
        throw offline();
      }
      return answer;
    }) as Api;
    uploader = new Uploader({ ...uploader['options'], api: flaky });
    expect(await uploader.step()).toBe('later');
    await drain();
    expect(new Set(server.stored).size).toBe(server.stored.length);
    expect(await store.session(s.id)).toMatchObject({ sync: 'sent' });
  });

  it('sesi yang ditolak server tidak menahan sesi lain, dan bisa dikirim ulang', async () => {
    const bad = await finished();
    server.fail = (r) => (r === 'POST /v1/booth/sessions' ? new ApiError(409, 'X', '') : null);
    expect(await uploader.step()).toBe('worked');
    expect([await store.refused(), (await store.session(bad.id))?.sync]).toEqual([1, 'refused']);
    server.fail = null;
    const good = await finished();
    await drain();
    expect((await store.session(good.id))?.sync).toBe('sent');
    await store.retryRefused();
    await drain();
    expect((await store.session(bad.id))?.sync).toBe('sent');
  });

  it('file yang ditolak penyimpanan memindahkan sesinya ke belakang antrean', async () => {
    const bad = await finished({ capturedAt: '2027-01-02T00:00:00.000Z' });
    let broken = true;
    server.fail = (r) => (r === 'PUT' && broken ? new Error('403') : null);
    expect(await uploader.step()).toBe('later');
    expect((await store.session(bad.id))?.failures).toBe(1);
    broken = false;
    const good = await finished({ capturedAt: '2027-01-01T00:00:00.000Z' });
    await uploader.step();
    expect((await store.session(good.id))?.ready).toBe(true);
    await drain();
    expect((await store.session(bad.id))?.sync).toBe('sent');
  });

  it('satu file yang gagal tidak membuat file lain dikirim ulang', async () => {
    const s = await finished();
    let failed = false;
    server.fail = (r) => {
      if (r !== 'PUT' || failed) return null;
      failed = true;
      return offline();
    };
    expect(await uploader.step()).toBe('later');
    await drain();
    expect(server.stored).toHaveLength(7);
    expect(kindsOf(s.id)).toHaveLength(7);
  });

  it('penghapusan berjalan dua arah', async () => {
    const [here, there] = [await finished(), await finished()];
    await drain();
    await store.remove(here.id, true);
    server.deletions = [there.id];
    await uploader.applyDeletions();
    await drain();
    expect(server.sessions.get(here.id)?.status).toBe('deleting');
    expect(await store.strip(there.id)).toBeNull();
    expect((await store.done(10)).total).toBe(0);
  });

  it('sesi yang dihapus sebelum terkirim tidak pernah sampai ke server', async () => {
    const s = await finished();
    await store.remove(s.id, true);
    await drain();
    expect(server.requests).toEqual([]);
    expect(await store.countForEvent('event')).toBe(1);
  });

  it('sesi yang dihapus tepat saat dikirim ikut dihapus di server', async () => {
    const s = await finished();
    server.fail = (r) => {
      if (r === 'POST /v1/booth/sessions') void store.remove(s.id, true);
      return null;
    };
    await drain();
    expect((await store.session(s.id))?.status).toBe('deleted');
    expect(server.sessions.get(s.id)?.status).toBe('deleting');
  });
});

it('jeda antar percobaan bertambah sampai satu menit', () => {
  const middle = () => 0.5;
  expect([1, 2, 3, 6, 20].map((n) => waitAfter(n, middle))).toEqual([
    2000, 4000, 8000, 60_000, 60_000,
  ]);
});
