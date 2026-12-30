import { randomUUID } from 'node:crypto';
import { sql } from '@photobooth/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanUp } from '../src/jobs/cleanup';
import { fileOf, hashToken, sessionBody, startApi, type Api, type Json } from './client';

let api: Api;
beforeAll(async () => {
  api = await startApi();
}, 60_000);
afterAll(() => api.close());

const code = (r: { json: Json | null }) => r.json?.error?.code as string | undefined;
type File = ReturnType<typeof fileOf>;

const allFiles = () => [fileOf('raw', 0), fileOf('strip'), fileOf('web'), fileOf('thumb')];
async function register(files: File[] = allFiles(), changes: Json = {}) {
  const token = randomUUID();
  const body = sessionBody(api.a, {
    qrTokenHash: hashToken(token),
    files: files.map((f) => f.entry),
    ...changes,
  });
  const { json } = await api.call('boothA', 'POST', '/v1/booth/sessions', body);
  return { id: body.id as string, token, body, uploads: json.uploads as Json[], files };
}
const put = (upload: Json, body: Buffer) =>
  api.app.request(upload.url as string, {
    method: 'PUT',
    headers: upload.headers,
    body: new Uint8Array(body),
  });
async function send(s: Awaited<ReturnType<typeof register>>, files: File[]) {
  for (const f of files) {
    const upload = s.uploads.find((u) => u.id === f.entry.id);
    if (upload) expect((await put(upload, f.bytes)).status).toBe(200);
  }
}
const complete = (id: string, files: File[], as = 'boothA') =>
  api.call(as, 'POST', `/v1/booth/sessions/${id}/complete`, {
    files: files.map((f) => f.entry.id),
  });
const guest = (token: string) => api.call(null, 'GET', `/v1/g/${token}`);
async function ready(changes: Json = {}) {
  const s = await register(allFiles(), changes);
  await send(s, s.files);
  expect((await complete(s.id, s.files)).json.status).toBe('ready');
  return s;
}
const rows = async (query: ReturnType<typeof sql>) => {
  const found = (await api.db.execute(query)) as unknown as Json[] | { rows: Json[] };
  return Array.isArray(found) ? found : found.rows;
};

describe('mengirim foto', () => {
  it('tamu bisa membuka galeri sebelum foto satuan selesai', async () => {
    const s = await register();
    const [raw, ...first] = s.files as [File, ...File[]];
    expect((await guest(s.token)).status).toBe(202);
    await send(s, first);
    expect((await complete(s.id, first)).json).toEqual({
      status: 'ready',
      received: expect.arrayContaining(first.map((f) => f.entry.id)) as unknown,
    });
    const early = await guest(s.token);
    expect(early.json.photos.map((p: Json) => p.kind)).toEqual(['strip', 'thumb', 'web']);
    expect(early.json.morePending).toBe(true);

    await send(s, [raw]);
    await complete(s.id, [raw]);
    const full = await guest(s.token);
    expect([full.json.photos.length, full.json.morePending]).toEqual([4, false]);
    for (const photo of full.json.photos as Json[]) {
      const file = s.files.find((f) => f.entry.id === photo.id);
      const opened = await api.app.request(photo.url as string);
      expect(Buffer.from(await opened.arrayBuffer()).equals(file?.bytes ?? Buffer.of())).toBe(true);
    }
  });

  it('permintaan ulang hanya meminta file yang belum diterima', async () => {
    const s = await register();
    const [raw, strip] = s.files as [File, File];
    await send(s, [strip]);
    await complete(s.id, [strip]);
    const again = await api.call('boothA', 'POST', '/v1/booth/sessions', s.body);
    const ids = again.json.uploads.map((u: Json) => u.id);
    expect(ids).toHaveLength(3);
    expect(ids).toContain(raw.entry.id);
    expect(ids).not.toContain(strip.entry.id);
  });

  it('file yang belum datang atau bukan foto tidak dianggap diterima', async () => {
    const text = Buffer.from('<script>alert(1)</script>');
    const fake = fileOf('strip');
    fake.bytes = text;
    fake.entry.bytes = text.length;
    const s = await register([fake]);
    expect((await complete(s.id, s.files)).json).toEqual({ status: 'uploading', received: [] });
    await send(s, s.files);
    expect((await complete(s.id, s.files)).json).toEqual({ status: 'uploading', received: [] });
    expect((await guest(s.token)).status).toBe(202);
  });

  it('booth lain tidak bisa menyelesaikan sesi ini', async () => {
    const s = await register();
    expect((await complete(s.id, s.files, 'boothB')).status).toBe(404);
  });

  it('operator melihat strip di daftar sesi', async () => {
    const s = await ready();
    const list = await api.call('staffA', 'GET', `/v1/events/${api.a.eventId}/sessions?limit=100`);
    const item = list.json.items.find((i: Json) => i.id === s.id);
    expect((await api.app.request(item.thumbUrl as string)).status).toBe(200);
    expect((await api.app.request(item.stripUrl as string)).status).toBe(200);
  });
});

describe('menghapus foto', () => {
  const keysOf = async (id: string) =>
    (await rows(sql`select storage_key from app.photos where session_id = ${id}`)).map(
      (r) => r.storage_key as string,
    );
  const stored = async (keys: string[]) =>
    (await Promise.all(keys.map((k) => api.storage.inspect(k)))).filter(Boolean).length;
  const later = () =>
    api.db.execute(
      sql`update app.deletion_requests set files_deleted_at = files_deleted_at - interval '21 minutes'`,
    );
  const statusOf = async (id: string) =>
    (await rows(sql`select status from app.photo_sessions where id = ${id}`))[0]?.status as string;

  it('permintaan tamu: file hilang dari penyimpanan, juga yang datang belakangan', async () => {
    const s = await register();
    const [raw, ...first] = s.files as [File, ...File[]];
    await send(s, first);
    await complete(s.id, first);
    const keys = await keysOf(s.id);
    const opened = (await guest(s.token)).json.photos[0].url as string;
    expect((await api.app.request(opened)).status).toBe(200);

    await api.call(null, 'POST', `/v1/g/${s.token}/deletion`, {});
    await cleanUp(api.db, api.storage, 50);
    expect(await stored(keys)).toBe(0);
    // Alamat yang sudah terlanjur dibuka tamu ikut mati.
    expect((await api.app.request(opened)).status).toBe(404);

    // Unggahan yang sudah berjalan bisa selesai setelah penghapusan pertama.
    await send(s, [raw]);
    expect(await stored(keys)).toBe(1);
    expect((await complete(s.id, [raw])).json).toEqual({ status: 'deleting', received: [] });
    await cleanUp(api.db, api.storage, 50);
    expect(await statusOf(s.id)).toBe('deleting');
    await later();
    await cleanUp(api.db, api.storage, 50);
    expect(await stored(keys)).toBe(0);
    expect([await statusOf(s.id), await keysOf(s.id)]).toEqual(['deleted', []]);

    const repeat = await api.call('boothA', 'POST', '/v1/booth/sessions', s.body);
    // Barisnya sengaja tersisa, jadi kiriman ulang tidak menghidupkan sesi ini lagi.
    expect([repeat.status, repeat.json.uploads ?? []]).toEqual([409, []]);
    const list = await api.call('boothA', 'GET', '/v1/booth/deletions');
    expect(list.json.sessionIds).toContain(s.id);
    const other = await api.call('boothB', 'GET', '/v1/booth/deletions');
    expect(other.json.sessionIds).not.toContain(s.id);
  });

  it('operator menghapus dari panel booth, booth lain tidak bisa', async () => {
    const s = await ready();
    const path = `/v1/booth/sessions/${s.id}/deletion`;
    expect((await api.call('boothB', 'POST', path)).status).toBe(404);
    expect((await api.call('boothA', 'POST', path)).status).toBe(202);
    expect((await guest(s.token)).status).toBe(404);
  });

  it('masa simpan habis: dihapus tanpa ada yang meminta', async () => {
    const s = await ready();
    const kept = await ready();
    const keys = await keysOf(s.id);
    await api.db.execute(
      sql`update app.photo_sessions set expires_at = now() - interval '1 minute' where id = ${s.id}`,
    );
    await cleanUp(api.db, api.storage, 50);
    expect(await stored(keys)).toBe(0);
    expect(await stored(await keysOf(kept.id))).toBe(4);
    const [request] = await rows(
      sql`select requested_by from app.deletion_requests where session_id = ${s.id}`,
    );
    expect(request?.requested_by).toBe('retention');
  });

  it('penyimpanan yang sedang gagal dicoba lagi pada jadwal berikutnya', async () => {
    const s = await ready();
    const keys = await keysOf(s.id);
    await api.call('ownerA', 'DELETE', `/v1/sessions/${s.id}`);
    const problems: unknown[] = [];
    const broken = { ...api.storage, remove: () => Promise.reject(new Error('R2 mati')) };
    await cleanUp(api.db, broken, 50, (e) => problems.push(e));
    expect(problems.length).toBeGreaterThan(0);
    expect(await stored(keys)).toBe(4);
    await cleanUp(api.db, api.storage, 50);
    expect(await stored(keys)).toBe(0);
  });
});

describe('galeri bersama', () => {
  const path = () => `/v1/events/${api.a.eventId}/gallery`;
  const slugOf = (r: { json: Json }) => (r.json.url as string).split('/e/')[1] ?? '';
  const open = (slug: string, galleryCode?: string) =>
    api.call(
      null,
      'GET',
      `/v1/e/${slug}?limit=100`,
      undefined,
      galleryCode ? { 'X-Gallery-Code': galleryCode } : {},
    );

  it('hanya berisi sesi yang diizinkan tamunya, dan bisa dikunci atau ditutup', async () => {
    const consent = { version: '2026-12', galleryOptIn: true };
    const shared = await ready({ consent });
    const hidden = await ready();
    const gone = await ready({ consent });
    await api.call('ownerA', 'DELETE', `/v1/sessions/${gone.id}`);

    const slug = slugOf(await api.call('ownerA', 'PUT', path(), { visibility: 'link' }));
    const list = await open(slug);
    const ids = list.json.items.map((i: Json) => i.id);
    expect(ids).toContain(shared.id);
    expect(ids).not.toContain(hidden.id);
    expect(ids).not.toContain(gone.id);

    const locked = await api.call('ownerA', 'PUT', path(), { visibility: 'passcode' });
    const secret = locked.json.code as string;
    expect(secret).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(code(await open(slug))).toBe('CODE_REQUIRED');
    expect(code(await open(slug, 'AAAA-AAAA'))).toBe('WRONG_CODE');
    expect((await open(slug, secret.toLowerCase().replace('-', ' '))).status).toBe(200);
    // Kode hanya terlihat sekali.
    expect((await api.call('staffA', 'GET', path())).json.code).toBeNull();
    const renewed = await api.call('ownerA', 'PUT', path(), {
      visibility: 'passcode',
      newCode: true,
    });
    expect((await open(slug, secret)).status).toBe(403);
    expect((await open(slug, renewed.json.code as string)).status).toBe(200);

    await api.call('ownerA', 'PUT', path(), { visibility: 'private' });
    expect((await open(slug, renewed.json.code as string)).status).toBe(404);
  });

  it('organisasi lain tidak bisa mengaturnya', async () => {
    expect((await api.call('ownerB', 'GET', path())).status).toBe(404);
    expect((await api.call('ownerB', 'PUT', path(), { visibility: 'link' })).status).toBe(404);
  });
});

it('terlalu banyak tebakan ditolak, tautan yang benar tetap terbuka', async () => {
  const s = await ready();
  api.allowGuess(false);
  expect((await guest(randomUUID())).status).toBe(429);
  expect((await guest(s.token)).status).toBe(200);
  api.allowGuess(true);
  expect((await guest(randomUUID())).status).toBe(404);
});

describe('frame sendiri', () => {
  const png = (width: number, height: number) => {
    const head = Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1');
    const size = Buffer.alloc(8);
    size.writeUInt32BE(width, 0);
    size.writeUInt32BE(height, 4);
    return Buffer.concat([head, size, Buffer.from(randomUUID())]);
  };
  const upload = async (bytes: Buffer, layoutId = 'strip-4') => {
    const created = await api.call('ownerA', 'POST', '/v1/frames', {
      name: 'Wisuda',
      layoutId,
      bytes: bytes.length,
    });
    expect(created.status).toBe(201);
    await put(created.json, bytes);
    return created.json.id as string;
  };
  const finish = (id: string, as = 'ownerA') => api.call(as, 'POST', `/v1/frames/${id}/complete`);

  it('dipakai di template dan sampai ke booth', async () => {
    const id = await upload(png(600, 1800));
    const template = { name: 'Dengan frame', layoutId: 'strip-4', frameId: id };
    // Belum diperiksa, jadi belum boleh dipakai.
    expect((await api.call('ownerA', 'POST', '/v1/templates', template)).status).toBe(404);
    expect((await finish(id, 'ownerB')).status).toBe(404);
    expect((await finish(id)).json).toMatchObject({ id, width: 600, height: 1800 });
    const saved = await api.call('ownerA', 'POST', '/v1/templates', template);
    expect(saved.json.frame.id).toBe(id);
    await api.call('ownerA', 'PUT', `/v1/events/${api.a.eventId}/templates`, {
      templateIds: [saved.json.id, api.a.templateId],
    });
    const config = await api.call('boothA', 'GET', '/v1/booth/config');
    expect((await api.app.request(config.json.templates[0].frame.url as string)).status).toBe(200);
    const mismatch = { ...template, layoutId: 'kartu-4' };
    expect((await api.call('ownerA', 'POST', '/v1/templates', mismatch)).status).toBe(409);
    expect((await api.call('ownerB', 'POST', '/v1/templates', template)).status).toBe(404);
  });

  it('ukuran salah atau bukan PNG ditolak dan filenya dibuang', async () => {
    for (const bytes of [png(601, 1800), Buffer.from('bukan gambar sama sekali, hanya teks')]) {
      const id = await upload(bytes);
      expect(code(await finish(id))).toBe('WRONG_FRAME');
      expect(code(await finish(id))).toBe('FILE_MISSING');
    }
  });
});
