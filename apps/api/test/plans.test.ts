import { randomUUID } from 'node:crypto';
import { eq, schema, sql } from '@photobooth/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newEvent, sessionBody, startApi, type Api, type Json } from './client';

let api: Api;
beforeAll(async () => {
  api = await startApi();
}, 60_000);
afterAll(() => api.close());

const DAY = 86_400_000;
const code = (r: { json: Json | null }) => r.json?.error?.code as string | undefined;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const daysLeft = (iso: string) => (Date.parse(iso) - Date.now()) / DAY;
const get = async (who: string, path: string) => (await api.call(who, 'GET', path)).json;
const event = (id: string) => get('ownerA', `/v1/events/${id}`);

const create = async (changes: Json = {}) => {
  const { id } = (await api.call('ownerA', 'POST', '/v1/events', newEvent(changes))).json;
  const templateIds = [api.a.templateId];
  await api.call('ownerA', 'PUT', `/v1/events/${id}/templates`, { templateIds });
  return id as string;
};
const fixedBooth = () =>
  create({ kind: 'booth', name: 'Photobox', startsAt: inDays(-1), endsAt: null });
const order = (id: string, planId: string) =>
  api.call('ownerA', 'POST', `/v1/events/${id}/orders`, { planId });
/** Memundurkan masa aktif, seolah waktunya sudah berlalu. */
const age = (id: string, days: number) =>
  api.db
    .execute(sql`update app.events set paid_from = paid_from - make_interval(days => ${days}::int),
    paid_until = paid_until - make_interval(days => ${days}::int) where id = ${id}`);
const connect = async (id: string, as: string | null = null) => {
  const path = `/v1/events/${id}/pairing-codes`;
  const made = await api.call('ownerA', 'POST', path, { boothName: 'Booth' });
  if (made.status !== 201) return made;
  return api.call(as, 'POST', '/v1/booth/pair', { code: made.json.code });
};

describe('katalog', () => {
  it('memakai harga perkenalan yang disetujui', async () => {
    const plans = await get('staffA', '/v1/plans');
    expect(plans.map((p: Json) => [p.name, p.price, p.days, p.devices, p.offered])).toEqual([
      ['Event Pass 3 hari', 79_000, 3, 1, true],
      ['Event Pass 7 hari', 129_000, 7, 1, true],
      ['Photobox Bulanan', 199_000, 30, 1, true],
      ['Photobox Tahunan', 1_990_000, 365, 1, true],
      ['Custom', 0, 30, 1, false],
    ]);
  });

  it('harga diubah pemilik tanpa mengubah pengajuan yang sudah ada', async () => {
    const id = await create();
    await order(id, 'event-7');
    const plan = { name: 'Event Pass 7 hari', price: 199_000, days: 7, devices: 1, offered: true };
    const path = '/v1/admin/plans/event-7';
    expect((await api.call('platformAdmin', 'PUT', path, plan)).json.price).toBe(199_000);
    const mine = (await get('ownerA', '/v1/orders')).find((o: Json) => o.eventId === id);
    expect(mine).toMatchObject({ price: 129_000, status: 'requested' });
    await api.call('platformAdmin', 'PUT', path, { ...plan, price: 129_000 });
    const custom = { ...plan, name: 'Custom', offered: true };
    // Custom selalu lewat pembicaraan, jadi tidak bisa dibuka untuk diajukan.
    const saved = await api.call('platformAdmin', 'PUT', '/v1/admin/plans/custom', custom);
    expect(saved.json.offered).toBe(false);
    expect((await order(id, 'custom')).status).toBe(404);
  });
});

describe('Event Pass', () => {
  it('dihitung sejak event mulai, bukan sejak dibayar', async () => {
    const id = await create();
    expect((await event(id)).plan).toBeNull();
    await order(id, 'event-3');
    expect((await event(id)).requestedPlan).toBe('Event Pass 3 hari');
    await api.buy('ownerA', id, 'event-3');
    expect(await event(id)).toMatchObject({
      tier: 'paid',
      requestedPlan: null,
      plan: {
        name: 'Event Pass 3 hari',
        state: 'scheduled',
        startsAt: '2027-02-14T02:00:00.000Z',
        endsAt: '2027-02-17T02:00:00.000Z',
        usableUntil: '2027-02-17T02:00:00.000Z',
        devices: 1,
      },
    });
  });

  it('mengajukan lagi mengganti pilihan, tidak menumpuk', async () => {
    const id = await create();
    await Promise.all([order(id, 'event-3'), order(id, 'event-7'), order(id, 'event-3')]);
    const mine = (await get('ownerA', '/v1/orders')).filter((o: Json) => o.eventId === id);
    expect(mine).toHaveLength(1);
  });

  it('paket yang terlalu pendek atau salah jenis ditolak', async () => {
    const long = await create({ endsAt: '2027-02-19T09:00:00+07:00' });
    expect(code(await order(long, 'event-3'))).toBe('PLAN_TOO_SHORT');
    expect((await order(long, 'event-7')).status).toBe(201);
    expect(code(await order(long, 'monthly'))).toBe('WRONG_PLAN');
    expect(code(await order(await fixedBooth(), 'event-7'))).toBe('WRONG_PLAN');
    expect(code(await order(api.a.eventId, 'tidak-ada'))).toBe('NOT_FOUND');
  });

  it('sebelum mulai, jadwal boleh dipindah dan masa aktifnya ikut', async () => {
    const id = await create();
    await api.buy('ownerA', id, 'event-3');
    const path = `/v1/events/${id}`;
    const moved = await api.call('ownerA', 'PATCH', path, {
      startsAt: '2027-03-01T02:00:00Z',
      endsAt: '2027-03-01T10:00:00Z',
    });
    expect(moved.json.plan).toMatchObject({
      startsAt: '2027-03-01T02:00:00.000Z',
      endsAt: '2027-03-04T02:00:00.000Z',
    });
    const longer = await api.call('ownerA', 'PATCH', path, { endsAt: '2027-03-06T10:00:00Z' });
    expect(code(longer)).toBe('EVENT_LONGER_THAN_PLAN');
  });

  it('setelah mulai, tanggal tidak bisa dipakai memperpanjang paket', async () => {
    const id = await create({ startsAt: inDays(-0.1), endsAt: inDays(1) });
    await api.buy('ownerA', id, 'event-3');
    const path = `/v1/events/${id}`;
    const { plan } = await event(id);
    expect(plan.state).toBe('active');
    const later = { startsAt: inDays(5), endsAt: inDays(6) };
    expect(code(await api.call('ownerA', 'PATCH', path, later))).toBe('PAID_EVENT_STARTED');
    expect(code(await api.call('ownerA', 'PATCH', path, { endsAt: inDays(9) }))).toBe(
      'EVENT_LONGER_THAN_PLAN',
    );
    expect((await api.call('ownerA', 'PATCH', path, { name: 'Ganti' })).json.plan).toEqual(plan);
  });

  it('acara yang diundur dipindahkan pemilik sawostudio', async () => {
    const id = await create({ startsAt: inDays(-0.1), endsAt: inDays(0.2) });
    await api.buy('ownerA', id, 'event-3');
    const change = {
      planId: 'event-3',
      devices: 2,
      eventStartsAt: '2027-05-01T02:00:00Z',
      endsAt: '2027-05-04T02:00:00Z',
      reason: 'Acara diundur karena hujan',
    };
    const path = `/v1/admin/events/${id}/plan`;
    expect((await api.call('ownerA', 'PUT', path, change)).status).toBe(403);
    expect((await api.call('fakeAdmin', 'PUT', path, change)).status).toBe(403);
    expect((await api.call('platformAdmin', 'PUT', path, change)).status).toBe(204);
    expect(await event(id)).toMatchObject({
      startsAt: '2027-05-01T02:00:00.000Z',
      plan: { state: 'scheduled', endsAt: '2027-05-04T02:00:00.000Z', devices: 2 },
    });
    const wrong = { ...change, planId: 'monthly' };
    expect(code(await api.call('platformAdmin', 'PUT', path, wrong))).toBe('WRONG_PLAN');
    const backwards = { ...change, endsAt: '2027-04-01T00:00:00Z' };
    expect((await api.call('platformAdmin', 'PUT', path, backwards)).status).toBe(422);
  });

  it('laptop dibatasi, tetapi laptop yang sama boleh dihubungkan lagi', async () => {
    const id = await create({ startsAt: inDays(-0.1), endsAt: inDays(1) });
    await api.buy('ownerA', id, 'event-3');
    await api.call('ownerA', 'POST', `/v1/events/${id}/publish`);
    const first = await connect(id);
    expect(first.status).toBe(201);
    expect(code(await connect(id))).toBe('DEVICE_LIMIT');
    const again = await connect(id, first.json.token);
    expect(again.json.boothId).toBe(first.json.boothId);
    await api.call('ownerA', 'DELETE', `/v1/booths/${first.json.boothId as string}`);
    expect((await connect(id)).status).toBe(201);
  });

  it('booth boleh dicoba sebelum event mulai dengan jumlah sesi terbatas', async () => {
    const id = await create();
    await api.buy('ownerA', id, 'event-3');
    await api.call('ownerA', 'POST', `/v1/events/${id}/publish`);
    const { token } = (await connect(id)).json;
    expect((await get(token, '/v1/booth/config')).limits).toEqual({
      maxSessions: 30,
      sessionsUsed: 0,
      watermark: false,
      limitedUntil: '2027-02-14T02:00:00.000Z',
    });
  });
});

describe('booth tetap', () => {
  it('butuh paket aktif sebelum terbit, lalu berjalan tanpa waktu selesai', async () => {
    const id = await fixedBooth();
    expect(await event(id)).toMatchObject({ kind: 'booth', endsAt: null, photoAgain: false });
    const publish = () => api.call('ownerA', 'POST', `/v1/events/${id}/publish`);
    expect(code(await publish())).toBe('PLAN_REQUIRED');
    await api.buy('ownerA', id, 'monthly');
    expect((await publish()).status).toBe(200);
    const { token } = (await connect(id)).json;
    const config = await get(token, '/v1/booth/config');
    expect(config.limits).toMatchObject({ maxSessions: null, watermark: false });
    expect(config.access).toMatchObject({ suspended: false, offlineDays: 7 });
    expect(daysLeft(config.access.paidUntil)).toBeCloseTo(30, 1);
    expect(daysLeft(config.access.until)).toBeCloseTo(33, 1);
  });

  it('perpanjangan menyambung masa lama, juga saat tenggang; setelah habis dihitung dari nol', async () => {
    const id = await fixedBooth();
    await api.buy('ownerA', id, 'monthly');
    await api.buy('ownerA', id, 'monthly');
    expect(daysLeft((await event(id)).plan.endsAt)).toBeCloseTo(60, 1);

    await age(id, 62);
    expect((await event(id)).plan.state).toBe('grace');
    await api.buy('ownerA', id, 'monthly');
    expect(daysLeft((await event(id)).plan.endsAt)).toBeCloseTo(28, 1);

    await age(id, 40);
    expect((await event(id)).plan.state).toBe('expired');
    expect(code(await api.call('ownerA', 'POST', `/v1/events/${id}/publish`))).toBe(
      'PLAN_REQUIRED',
    );
    await api.buy('ownerA', id, 'yearly');
    expect(daysLeft((await event(id)).plan.endsAt)).toBeCloseTo(365, 1);
  });

  it('setelah habis: tidak bisa menghubungkan booth, foto terlambat tetap diterima 7 hari', async () => {
    const id = await fixedBooth();
    await api.buy('ownerA', id, 'monthly');
    await api.call('ownerA', 'POST', `/v1/events/${id}/publish`);
    const { token } = (await connect(id)).json;
    const send = () =>
      api.call(token, 'POST', '/v1/booth/sessions', sessionBody(api.a, { eventId: id }));
    await age(id, 34);
    expect(code(await connect(id))).toBe('PLAN_EXPIRED');
    expect((await send()).status).toBe(201);
    await age(id, 7);
    expect(code(await send())).toBe('EVENT_CLOSED');
  });

  it('jenisnya tidak bisa ditukar lewat waktu selesai, dan tidak bisa diduplikasi', async () => {
    const id = await fixedBooth();
    const path = `/v1/events/${id}`;
    expect((await api.call('ownerA', 'PATCH', path, { endsAt: inDays(3) })).status).toBe(422);
    const plain = await create();
    const open = await api.call('ownerA', 'PATCH', `/v1/events/${plain}`, { endsAt: null });
    expect(open.status).toBe(422);
    const copy = { startsAt: inDays(1), endsAt: inDays(2) };
    expect(code(await api.call('ownerA', 'POST', `${path}/duplicate`, copy))).toBe(
      'BOOTH_NOT_COPYABLE',
    );
    const wrong = newEvent({ kind: 'booth' });
    expect((await api.call('ownerA', 'POST', '/v1/events', wrong)).status).toBe(422);
  });
});

describe('pemilik sawostudio', () => {
  it('melihat pengajuan, dan hanya bisa memutuskannya sekali', async () => {
    const id = await create({ name: 'Ajukan' });
    const { id: orderId } = (await order(id, 'event-7')).json;
    const [first] = (await get('platformAdmin', '/v1/admin/orders')).filter(
      (o: Json) => o.id === orderId,
    );
    expect(first).toMatchObject({
      eventName: 'Ajukan',
      requestedBy: 'a@contoh.test',
      price: 129_000,
    });
    const path = `/v1/admin/orders/${orderId as string}`;
    const payment = { paymentReference: 'TRF-9' };
    expect((await api.call('fakeAdmin', 'POST', `${path}/activation`, payment)).status).toBe(403);
    const results = await Promise.all([
      api.call('platformAdmin', 'POST', `${path}/rejection`, { reason: 'Belum dibayar' }),
      api.call('platformAdmin', 'POST', `${path}/activation`, payment),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    const missing = `/v1/admin/orders/${randomUUID()}/activation`;
    expect((await api.call('platformAdmin', 'POST', missing, payment)).status).toBe(404);
  });

  it('alasan penolakan terlihat penyewa, dan paket bisa diajukan lagi', async () => {
    const id = await create();
    const { id: orderId } = (await order(id, 'event-7')).json;
    await api.call('platformAdmin', 'POST', `/v1/admin/orders/${orderId as string}/rejection`, {
      reason: 'Transfer tidak ditemukan',
    });
    const mine = (await get('ownerA', '/v1/orders')).find((o: Json) => o.id === orderId);
    expect(mine).toMatchObject({ status: 'rejected', note: 'Transfer tidak ditemukan' });
    expect((await order(id, 'event-7')).status).toBe(201);
  });

  it('menemukan pelanggan dan melihat rinciannya tanpa foto tamu', async () => {
    const all = await get('platformAdmin', '/v1/admin/customers');
    expect(all.map((o: Json) => o.id)).toEqual(expect.arrayContaining([api.a.orgId, api.b.orgId]));
    const found = await get('platformAdmin', '/v1/admin/customers?search=B%40CONTOH.test');
    expect(found.map((o: Json) => o.id)).toEqual([api.b.orgId]);
    expect(await get('platformAdmin', '/v1/admin/customers?search=%25')).toEqual([]);

    const path = `/v1/admin/customers/${api.a.orgId}`;
    const detail = await get('platformAdmin', path);
    expect(detail).toMatchObject({ ownerEmail: 'a@contoh.test', suspended: false });
    expect(detail.events.length).toBeGreaterThan(3);
    expect(detail.history[0]).toHaveProperty('action');
    const text = JSON.stringify(detail);
    for (const secret of [api.a.sessionId, 'photo/', '/dev-files/', 'https://']) {
      expect(text).not.toContain(secret);
    }
    const unknown = `/v1/admin/customers/${randomUUID()}`;
    expect((await api.call('platformAdmin', 'GET', unknown)).status).toBe(404);
  });

  it('pemilik sawostudio tidak bisa membuka sesi, galeri, atau foto penyewa', async () => {
    const { eventId, orgId } = api.a;
    for (const path of ['sessions', 'gallery', 'booths']) {
      const url = `/v1/events/${eventId}/${path}`;
      const r = await api.call('platformAdmin', 'GET', url, undefined, { 'X-Org-Id': orgId });
      expect(r.status).toBe(403);
    }
  });

  it('menghentikan sementara: booth diberi tahu, foto lama tetap bisa dibuka', async () => {
    const path = `/v1/admin/customers/${api.b.orgId}/suspension`;
    const access = async () => (await get('boothB', '/v1/booth/config')).access.suspended;
    const change = (suspended: boolean) =>
      api.call('platformAdmin', 'PUT', path, { suspended, reason: 'Tagihan belum dibayar' });
    expect(await access()).toBe(false);
    expect((await change(true)).status).toBe(204);
    expect(await access()).toBe(true);
    expect((await get('ownerB', '/v1/summary')).suspended).toBe('Tagihan belum dibayar');
    const pairing = `/v1/events/${api.b.eventId}/pairing-codes`;
    expect(code(await api.call('ownerB', 'POST', pairing, { boothName: 'x' }))).toBe(
      'ORGANIZATION_SUSPENDED',
    );
    const list = await api.call('ownerB', 'GET', `/v1/events/${api.b.eventId}/sessions`);
    expect(list.status).toBe(200);
    // Foto yang sudah diambil tidak pernah ditolak.
    const late = await api.call('boothB', 'POST', '/v1/booth/sessions', sessionBody(api.b));
    expect(late.status).toBe(201);
    await change(false);
    expect(await access()).toBe(false);
    expect((await get('ownerB', '/v1/summary')).suspended).toBeNull();
  });

  it('ringkasan menghitung pendapatan bulan ini dan yang perlu ditangani', async () => {
    const before = await get('platformAdmin', '/v1/admin/summary');
    const id = await fixedBooth();
    await api.buy('ownerA', id, 'monthly');
    const waiting = await create();
    await order(waiting, 'event-3');
    const after = await get('platformAdmin', '/v1/admin/summary');
    expect(after.revenueThisMonth - before.revenueThisMonth).toBe(199_000);
    expect(after.revenueByMonth).toHaveLength(6);
    expect(after.pendingOrders - before.pendingOrders).toBe(1);
    await age(id, 26);
    const soon = await get('platformAdmin', '/v1/admin/summary');
    expect(soon.attention.map((x: Json) => x.kind)).toEqual(
      expect.arrayContaining(['order', 'expiring']),
    );
  });
});

describe('ringkasan penyewa', () => {
  it('hanya menghitung miliknya sendiri', async () => {
    const before = await get('ownerA', '/v1/summary');
    await api.call('boothA', 'POST', '/v1/booth/sessions', sessionBody(api.a));
    await api.call('boothB', 'POST', '/v1/booth/sessions', sessionBody(api.b));
    await api.call('boothA', 'POST', '/v1/booth/heartbeat', {
      appVersion: '0.9.0',
      cameraOk: true,
      pendingUploads: 0,
      freeBytes: null,
    });
    const after = await get('ownerA', '/v1/summary');
    expect(after.sessionsToday - before.sessionsToday).toBe(1);
    expect(after.sessionsByDay).toHaveLength(7);
    expect(after.boothsOnline).toBe(1);
    expect(after.events.map((e: Json) => e.id)).not.toContain(api.b.eventId);
    expect(JSON.stringify(after.plans)).not.toContain(api.b.eventId);
  });

  it('mengingatkan paket booth tetap yang segera habis', async () => {
    const id = await fixedBooth();
    await api.buy('ownerA', id, 'monthly');
    const ids = async () =>
      (await get('staffA', '/v1/summary')).plans.map((p: Json) => p.eventId as string);
    expect(await ids()).not.toContain(id);
    await age(id, 25);
    expect(await ids()).toContain(id);
  });
});

it('tidak ada kesalahan tersembunyi, dan riwayat mencatat perubahan pemilik', async () => {
  expect(api.reported).toEqual([]);
  const logs = await api.db
    .select()
    .from(schema.auditLogs)
    .where(eq(schema.auditLogs.actorType, 'platform_admin'));
  expect(new Set(logs.map((l) => l.action))).toEqual(
    new Set([
      'order.activated',
      'order.rejected',
      'plan.adjusted',
      'organization.suspended',
      'organization.resumed',
    ]),
  );
  expect(logs.every((l) => l.note)).toBe(true);
});
