import { randomUUID } from 'node:crypto';
import { sql } from '@photobooth/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Validator } from '@seriousme/openapi-schema-validator';
import { hashToken, newEvent, sessionBody, startApi, type Api, type Json } from './client';

let api: Api;
beforeAll(async () => {
  api = await startApi();
}, 60_000);
afterAll(() => api.close());

const code = (r: { json: Json }) => r.json.error?.code as string | undefined;
const createEvent = async (changes?: Json) =>
  (await api.call('ownerA', 'POST', '/v1/events', newEvent(changes))).json;

describe('event', () => {
  it('dibuat sebagai draft gratis dengan nilai bawaan', async () => {
    const r = await api.call('ownerA', 'POST', '/v1/events', newEvent());
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({
      status: 'draft',
      tier: 'free',
      timezone: 'Asia/Jakarta',
      retentionDays: 30,
      startsAt: '2027-02-14T02:00:00.000Z',
    });
  });

  it.each([
    ['selesai sebelum mulai', { endsAt: '2027-02-14T08:00:00+07:00' }],
    ['retensi terlalu lama', { retentionDays: 91 }],
    ['zona waktu ngawur', { timezone: 'Asia/Jakrta' }],
    ['nama kosong', { name: '   ' }],
    ['mencoba mengisi tier', { tier: 'paid' }],
  ])('ditolak: %s', async (_, changes) => {
    const r = await api.call('ownerA', 'POST', '/v1/events', newEvent(changes));
    expect([r.status, code(r)]).toEqual([422, 'VALIDATION_FAILED']);
  });

  it('diterbitkan hanya setelah punya template, dan hanya sekali', async () => {
    const { id } = await createEvent();
    expect(code(await api.call('ownerA', 'POST', `/v1/events/${id}/publish`))).toBe(
      'EVENT_WITHOUT_TEMPLATE',
    );
    const templateIds = [api.a.templateId];
    const set = await api.call('ownerA', 'PUT', `/v1/events/${id}/templates`, { templateIds });
    expect(set.json.templateIds).toEqual(templateIds);
    const published = await api.call('ownerA', 'POST', `/v1/events/${id}/publish`);
    expect(published.json.status).toBe('published');
    expect(code(await api.call('ownerA', 'POST', `/v1/events/${id}/publish`))).toBe(
      'EVENT_NOT_DRAFT',
    );
  });

  it('perubahan sebagian tidak menimpa yang lain, dan waktu tetap diperiksa', async () => {
    const event = await createEvent({ maxRetakes: 3 });
    const path = `/v1/events/${event.id}`;
    const r = await api.call('ownerA', 'PATCH', path, { name: 'Baru' });
    expect(r.json).toEqual({ ...event, name: 'Baru' });
    // Lebih lambat dari waktu selesai yang sudah tersimpan.
    const late = await api.call('ownerA', 'PATCH', path, { startsAt: '2027-02-15T00:00:00Z' });
    expect(late.status).toBe(422);
    expect((await api.call('ownerA', 'PATCH', path, {})).status).toBe(422);
  });

  it('salinan membawa template, tetapi tidak membawa status berbayar', async () => {
    const source = await createEvent({ maxRetakes: 2 });
    await api.call('ownerA', 'PUT', `/v1/events/${source.id}/templates`, {
      templateIds: [api.a.templateId],
    });
    await api.call('platformAdmin', 'POST', `/v1/admin/activations/${source.id}`, {
      paymentReference: 'TRF-77',
    });
    const copy = await api.call('ownerA', 'POST', `/v1/events/${source.id}/duplicate`, {
      startsAt: '2027-03-01T09:00:00+07:00',
      endsAt: '2027-03-01T12:00:00+07:00',
    });
    expect(copy.status).toBe(201);
    expect(copy.json).toMatchObject({
      status: 'draft',
      tier: 'free',
      activationRequested: false,
      maxRetakes: 2,
      templateIds: [api.a.templateId],
    });
  });

  it('halaman tidak melewatkan atau mengulang event dengan waktu mulai sama', async () => {
    const made = await Promise.all(Array.from({ length: 5 }, () => createEvent()));
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `?limit=2&cursor=${encodeURIComponent(cursor)}` : '?limit=2';
      const r = await api.call('ownerA', 'GET', `/v1/events${query}`);
      expect(r.status).toBe(200);
      seen.push(...r.json.items.map((e: Json) => e.id));
      cursor = r.json.nextCursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual(expect.arrayContaining(made.map((e) => e.id)));
    expect(code(await api.call('ownerA', 'GET', '/v1/events?cursor=ngawur'))).toBe(
      'INVALID_CURSOR',
    );
  });
});

describe('aktivasi berbayar', () => {
  it('diajukan operator, lalu diaktifkan platform admin', async () => {
    const { id } = await createEvent();
    const request = `/v1/events/${id}/activation-request`;
    expect((await api.call('ownerA', 'POST', request)).json.activationRequested).toBe(true);
    expect((await api.call('ownerA', 'POST', request)).status).toBe(200);

    const activate = `/v1/admin/activations/${id}`;
    const payment = { paymentReference: 'TRF-0099' };
    expect((await api.call('ownerA', 'POST', activate, payment)).status).toBe(403);
    // Mengaku admin tidak cukup: database memeriksa daftar admin sendiri.
    expect((await api.call('fakeAdmin', 'POST', activate, payment)).status).toBe(403);
    expect((await api.call('platformAdmin', 'POST', activate, payment)).status).toBe(200);
    expect((await api.call('ownerA', 'GET', `/v1/events/${id}`)).json.tier).toBe('paid');
    expect(code(await api.call('platformAdmin', 'POST', activate, payment))).toBe(
      'EVENT_ALREADY_PAID',
    );
    expect(code(await api.call('ownerA', 'POST', request))).toBe('EVENT_ALREADY_PAID');
  });

  it('event yang tidak ada', async () => {
    const r = await api.call('platformAdmin', 'POST', `/v1/admin/activations/${randomUUID()}`, {
      paymentReference: 'TRF-1',
    });
    expect(r.status).toBe(404);
  });
});

describe('template', () => {
  it('menyediakan empat layout bawaan', async () => {
    const r = await api.call('staffA', 'GET', '/v1/layouts');
    expect(r.json.map((l: Json) => l.id)).toEqual(['strip-4', 'strip-3', 'kartu-4', 'kartu-1']);
  });

  it('dibuat dari layout dan muncul di daftar', async () => {
    const text = { value: '{{event.name}}', x: 0.5, y: 0.9, size: 40, color: '#1B1A17' };
    const r = await api.call('ownerA', 'POST', '/v1/templates', {
      name: 'Kartu',
      layoutId: 'kartu-4',
      texts: [text],
    });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ layout: { id: 'kartu-4' }, texts: [{ ...text, font: 'body' }] });
    const list = await api.call('ownerA', 'GET', '/v1/templates');
    expect(list.json.map((t: Json) => t.id)).toContain(r.json.id);
    const unknown = { name: 'x', layoutId: 'tidak-ada' };
    expect((await api.call('ownerA', 'POST', '/v1/templates', unknown)).status).toBe(404);
  });
});

describe('booth', () => {
  it('menerima event dan templatenya, dan melaporkan keadaan', async () => {
    const r = await api.call('boothA', 'GET', '/v1/booth/config');
    expect(r.json).toMatchObject({
      booth: { id: api.a.boothId },
      event: { id: api.a.eventId },
      templates: [{ id: api.a.templateId }],
    });
    const health = { appVersion: '0.3.0', cameraOk: true, pendingUploads: 2, freeBytes: null };
    expect((await api.call('boothA', 'POST', '/v1/booth/heartbeat', health)).status).toBe(204);
  });

  it('booth yang belum dihubungkan dengan event tetap mendapat jawaban yang sah', async () => {
    await api.db.execute(
      sql`update app.booths set current_event_id = null where id = ${api.b.boothId}`,
    );
    const r = await api.call('boothB', 'GET', '/v1/booth/config');
    expect(r.json).toMatchObject({ event: null, templates: [] });
  });

  it('pengiriman ulang tidak menggandakan sesi', async () => {
    const body = sessionBody(api.a);
    const first = await api.call('boothA', 'POST', '/v1/booth/sessions', body);
    const again = await api.call('boothA', 'POST', '/v1/booth/sessions', body);
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.json).toEqual(first.json);
  });

  it('dua pengiriman bersamaan tetap menghasilkan satu sesi', async () => {
    const body = sessionBody(api.a);
    const sent = await Promise.all(
      Array.from({ length: 5 }, () => api.call('boothA', 'POST', '/v1/booth/sessions', body)),
    );
    expect(sent.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
  });

  it('ID yang sama dengan isi berbeda ditolak, juga bila milik organisasi lain', async () => {
    const body = sessionBody(api.a);
    await api.call('boothA', 'POST', '/v1/booth/sessions', body);
    const changed = { ...body, qrTokenHash: hashToken('lain') };
    expect(code(await api.call('boothA', 'POST', '/v1/booth/sessions', changed))).toBe(
      'SESSION_CONFLICT',
    );
    const other = sessionBody(api.b, { id: body.id });
    expect(code(await api.call('boothB', 'POST', '/v1/booth/sessions', other))).toBe(
      'SESSION_CONFLICT',
    );
  });

  it('gagal di tengah tidak meninggalkan sesi setengah jadi', async () => {
    const taken = sessionBody(api.a);
    await api.call('boothA', 'POST', '/v1/booth/sessions', taken);
    const body = sessionBody(api.a, { files: taken.files });
    expect((await api.call('boothA', 'POST', '/v1/booth/sessions', body)).status).toBe(409);
    const found = await api.db.execute(sql`select 1 from app.photo_sessions where id = ${body.id}`);
    expect(
      Array.isArray(found) ? found.length : (found as unknown as { rows: [] }).rows.length,
    ).toBe(0);
  });

  it.each([
    ['tanpa strip', { files: [sessionBody({} as never).files[0]] }],
    ['slot ganda', { files: [0, 1].map(() => sessionBody({} as never).files[0]) }],
    ['hash token terlalu pendek', { qrTokenHash: 'abc' }],
  ])('ditolak: %s', async (_, changes) => {
    const r = await api.call('boothA', 'POST', '/v1/booth/sessions', sessionBody(api.a, changes));
    expect(r.status).toBe(422);
  });

  it('hanya untuk event yang terhubung dengan booth dan masih menerima sesi', async () => {
    const { id } = await createEvent();
    const r = await api.call(
      'boothA',
      'POST',
      '/v1/booth/sessions',
      sessionBody(api.a, { eventId: id }),
    );
    expect(r.status).toBe(404);
  });
});

describe('galeri dan QR', () => {
  const send = async (token: string) => {
    const body = sessionBody(api.a, { qrTokenHash: hashToken(token) });
    await api.call('boothA', 'POST', '/v1/booth/sessions', body);
    return body.id as string;
  };
  const markReady = (id: string) =>
    api.db.execute(sql`update app.photo_sessions set status = 'ready' where id = ${id}`);

  it('menunggu selama upload, lalu menampilkan foto', async () => {
    const token = randomUUID();
    const id = await send(token);
    const waiting = await api.call(null, 'GET', `/v1/g/${token}`);
    expect([waiting.status, waiting.json]).toEqual([202, { status: 'processing' }]);
    await markReady(id);
    const ready = await api.call(null, 'GET', `/v1/g/${token}`);
    expect(ready.status).toBe(200);
    expect(ready.json.photos.map((p: Json) => p.kind)).toEqual(['raw', 'strip']);
    expect(ready.headers.get('Cache-Control')).toBe('private, no-store');
    expect(JSON.stringify(ready.json)).not.toContain(api.a.orgId);
  });

  it('foto mentah disembunyikan bila operator mematikannya', async () => {
    const token = randomUUID();
    await markReady(await send(token));
    const path = `/v1/events/${api.a.eventId}`;
    await api.call('ownerA', 'PATCH', path, { shareRawPhotos: false });
    const r = await api.call(null, 'GET', `/v1/g/${token}`);
    expect(r.json.photos.map((p: Json) => p.kind)).toEqual(['strip']);
    await api.call('ownerA', 'PATCH', path, { shareRawPhotos: true });
  });

  it('token tebakan, dihapus, dan tidak ada terlihat sama', async () => {
    const token = randomUUID();
    await markReady(await send(token));
    expect((await api.call(null, 'POST', `/v1/g/${token}/deletion`, {})).status).toBe(202);
    const deleted = await api.call(null, 'GET', `/v1/g/${token}`);
    const guessed = await api.call(null, 'GET', `/v1/g/${randomUUID()}`);
    expect([deleted.status, guessed.status]).toEqual([404, 404]);
    expect({ ...deleted.json.error, requestId: '' }).toEqual({
      ...guessed.json.error,
      requestId: '',
    });
  });

  it('operator menghapus sesi: hilang dari daftar dan QR-nya mati', async () => {
    const token = randomUUID();
    const id = await send(token);
    const list = `/v1/events/${api.a.eventId}/sessions?limit=100`;
    const ids = async () =>
      (await api.call('ownerA', 'GET', list)).json.items.map((s: Json) => s.id as string);
    expect(await ids()).toContain(id);
    expect((await api.call('ownerA', 'DELETE', `/v1/sessions/${id}`)).status).toBe(202);
    expect((await api.call('ownerA', 'DELETE', `/v1/sessions/${id}`)).status).toBe(202);
    expect(await ids()).not.toContain(id);
    expect((await api.call(null, 'GET', `/v1/g/${token}`)).status).toBe(404);
  });
});

describe('akses', () => {
  it('organisasi B tidak menemukan apa pun milik A', async () => {
    const { a } = api;
    const event = `/v1/events/${a.eventId}`;
    const body = { startsAt: '2027-03-01T01:00:00Z', endsAt: '2027-03-01T02:00:00Z' };
    const attempts = [
      ['GET', event],
      ['PATCH', event, { name: 'x' }],
      ['PUT', `${event}/templates`, { templateIds: [api.b.templateId] }],
      ['POST', `${event}/publish`],
      ['POST', `${event}/duplicate`, body],
      ['POST', `${event}/activation-request`],
      ['GET', `${event}/sessions`],
      ['DELETE', `/v1/sessions/${a.sessionId}`],
    ] as const;
    for (const [method, path, data] of attempts) {
      expect([method, path, (await api.call('ownerB', method, path, data)).status]).toEqual([
        method,
        path,
        404,
      ]);
    }
    const borrowed = await api.call('ownerB', 'PUT', `/v1/events/${api.b.eventId}/templates`, {
      templateIds: [a.templateId],
    });
    expect(borrowed.status).toBe(404);
    const events = await api.call('ownerB', 'GET', '/v1/events?limit=100');
    expect(events.json.items.map((e: Json) => e.id)).toEqual([api.b.eventId]);
    expect((await api.call('boothB', 'POST', '/v1/booth/sessions', sessionBody(a))).status).toBe(
      404,
    );
  });

  it('setiap endpoint berpengaman menolak tanpa login', async () => {
    let checked = 0;
    for (const [path, methods] of Object.entries(api.contract.paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        if (!('security' in operation)) continue;
        const url = path.replace(/\{[^}]+\}/g, randomUUID());
        // Isi yang sah tidak diperlukan: yang penting tidak pernah berhasil.
        const { status } = await api.call(
          null,
          method.toUpperCase(),
          url,
          method === 'get' || method === 'delete' ? undefined : {},
        );
        expect([path, method, [401, 422].includes(status)]).toEqual([path, method, true]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(14);
  });

  it('staff dan booth tidak bisa mengubah event', async () => {
    for (const who of ['staffA', 'boothA', 'platformAdmin']) {
      expect((await api.call(who, 'POST', '/v1/events', newEvent())).status).toBe(403);
    }
    expect((await api.call('ownerA', 'GET', '/v1/booth/config')).status).toBe(403);
  });
});

describe('kesalahan', () => {
  it('JSON rusak, terlalu besar, dan alamat salah memakai bentuk yang sama', async () => {
    const post = (body: string) =>
      api.app.request('/v1/events', {
        method: 'POST',
        headers: { Authorization: 'ownerA', 'Content-Type': 'application/json' },
        body,
      });
    const results = [
      await post('{rusak'),
      await post(JSON.stringify({ name: 'x'.repeat(70_000) })),
      await api.app.request('/v1/tidak-ada'),
    ];
    const seen = [];
    for (const r of results) {
      const { error } = (await r.json()) as Json;
      expect(error.requestId).toBe(r.headers.get('X-Request-Id'));
      seen.push([r.status, error.code]);
    }
    expect(seen).toEqual([
      [400, 'INVALID_JSON'],
      [413, 'BODY_TOO_LARGE'],
      [404, 'NOT_FOUND'],
    ]);
  });
});

describe('kontrak', () => {
  it('dokumen OpenAPI sah', async () => {
    const result = await new Validator().validate(structuredClone(api.contract) as never);
    expect(result.errors ?? null).toBeNull();
    expect(result.valid).toBe(true);
  });

  it('semua endpoint di kontrak sudah diuji, dan tidak ada kesalahan tersembunyi', () => {
    const all = Object.entries(api.contract.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((m) => `${m.toUpperCase()} ${path}`),
    );
    expect([...api.covered].sort()).toEqual(all.sort());
    expect(api.reported).toEqual([]);
  });
});
