import { strip4 } from '@photobooth/contracts';
import Dexie from 'dexie';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { newSession, SessionStore, type SessionRecord } from './store';

let indexedDB: IDBFactory;
const open = () => new SessionStore('uji', { indexedDB, IDBKeyRange });
const template = { ...strip4, id: '1' };
const session = (changes: Partial<SessionRecord> = {}): SessionRecord => ({
  ...newSession(null, template, false),
  eventId: 'event',
  expiresAt: Date.now() + 1000,
  ...changes,
});
const photo = (text: string) => new Blob([text]);

beforeEach(() => {
  indexedDB = new IDBFactory();
});

describe('SessionStore', () => {
  it('foto dari versi 0.6 tetap ada dan ikut dikirim', async () => {
    const old = new Dexie('uji', { indexedDB, IDBKeyRange });
    old.version(1).stores({
      sessions: 'id, eventId, status, capturedAt, expiresAt',
      files: '[sessionId+name], sessionId',
    });
    const done = session({ status: 'done' });
    await old.table('sessions').bulkAdd([done, session({ status: 'shooting' })]);
    await old
      .table('files')
      .add({ sessionId: done.id, name: 'strip', id: 'f', blob: photo('strip lama') });
    old.close();

    const store = open();
    expect((await store.nextUpload())?.id).toBe(done.id);
    expect(await (await store.strip(done.id))?.text()).toBe('strip lama');
    expect(await store.unfinished()).toHaveLength(1);
    expect(await store.pendingFiles()).toBe(1);
  });

  it('foto yang tersimpan masih ada setelah aplikasi dibuka ulang', async () => {
    const s = session();
    const first = open();
    await first.savePhoto(s, 0, photo('a'));
    await first.savePhoto(s, 1, photo('b'));
    await first.saveLook(s.id, { frame: 'tirai', filter: 'sepia' });
    first.close();

    const store = open();
    const [found] = await store.unfinished();
    expect(found).toMatchObject({ id: s.id, frame: 'tirai', filter: 'sepia' });
    const photos = await store.photos(found as SessionRecord);
    expect(await Promise.all(photos.map((p) => p.text()))).toEqual(['a', 'b']);
  });

  it('foto ulang menggantikan foto di urutan yang sama', async () => {
    const store = open();
    const s = session();
    for (const [i, text] of ['a', 'b', 'c', 'd'].entries())
      await store.savePhoto(s, i, photo(text));
    await store.savePhoto(s, 1, photo('baru'));
    const photos = await store.photos(s);
    expect(await Promise.all(photos.map((p) => p.text()))).toEqual(['a', 'baru', 'c', 'd']);
  });

  it('sesi yang dihapus tetap memakai jatah event, yang dibatalkan tidak', async () => {
    const store = open();
    const [kept, removed, cancelled] = [session(), session(), session()];
    for (const s of [kept, removed, cancelled]) await store.savePhoto(s, 0, photo('x'));
    await store.complete(kept, photo('strip'));
    await store.complete(removed, photo('strip'));
    await store.remove(removed.id);
    await store.discard(cancelled.id);
    expect(await store.countForEvent('event')).toBe(2);
    expect((await store.done(10)).items.map((s) => s.id)).toEqual([kept.id]);
    expect(await store.strip(removed.id)).toBeNull();
    expect(await store.pendingFiles()).toBe(2);
  });

  it('foto dihapus setelah masa simpannya habis, tetapi sesi berjalan tidak', async () => {
    const store = open();
    const [old, fresh, running] = [
      session({ expiresAt: 10 }),
      session(),
      session({ expiresAt: 10 }),
    ];
    for (const s of [old, fresh, running]) await store.savePhoto(s, 0, photo('x'));
    await store.complete(old, photo('strip'));
    await store.complete(fresh, photo('strip'));
    await store.purge();
    expect((await store.done(10)).total).toBe(1);
    expect(await store.unfinished()).toHaveLength(1);
  });
});
