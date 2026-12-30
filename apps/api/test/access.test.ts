import { randomUUID } from 'node:crypto';
import { generateKeyPair } from 'jose';
import { FREE_PLAN } from '@photobooth/contracts';
import { eq, schema, sql } from '@photobooth/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newEvent, PROJECT, sessionBody, startApi, type Api, type Json } from './client';

let api: Api;
beforeAll(async () => {
  api = await startApi();
}, 60_000);
afterAll(() => api.close());

const code = (r: { json: Json | null }) => r.json?.error?.code as string | undefined;
const pair = (value: string, as: string | null = null) =>
  api.call(as, 'POST', '/v1/booth/pair', { code: value });
const createCode = async (eventId = api.a.eventId, boothName = 'Booth depan') =>
  (await api.call('staffA', 'POST', `/v1/events/${eventId}/pairing-codes`, { boothName })).json
    .code as string;

describe('matriks izin', () => {
  const everyone = ['ownerA', 'adminA', 'staffA', 'newcomer', 'boothA', 'platformAdmin'] as const;
  type Who = (typeof everyone)[number];
  const signedIn: Who[] = ['ownerA', 'adminA', 'staffA', 'newcomer', 'platformAdmin'];
  const team: Who[] = ['ownerA', 'adminA', 'staffA'];
  const managers: Who[] = ['ownerA', 'adminA'];

  /** Ditulis terpisah dari kode: endpoint baru membuat tes gagal sampai izinnya dicatat di sini. */
  const matrix: Record<string, Who[] | 'publik'> = {
    'GET /v1/me': signedIn,
    'POST /v1/organizations': signedIn,
    'PATCH /v1/organization': ['ownerA'],
    'GET /v1/members': managers,
    'PATCH /v1/members/{userId}': ['ownerA'],
    'DELETE /v1/members/{userId}': ['ownerA'],
    'GET /v1/invitations': ['ownerA'],
    'POST /v1/invitations': ['ownerA'],
    'DELETE /v1/invitations/{id}': ['ownerA'],
    'POST /v1/invitations/accept': signedIn,
    'GET /v1/events': team,
    'POST /v1/events': managers,
    'GET /v1/events/{id}': team,
    'PATCH /v1/events/{id}': managers,
    'PUT /v1/events/{id}/templates': managers,
    'POST /v1/events/{id}/publish': managers,
    'POST /v1/events/{id}/duplicate': managers,
    'POST /v1/events/{id}/activation-request': managers,
    'GET /v1/admin/activations': ['platformAdmin'],
    'POST /v1/admin/activations/{eventId}': ['platformAdmin'],
    'GET /v1/layouts': team,
    'GET /v1/templates': team,
    'POST /v1/templates': managers,
    'POST /v1/events/{id}/pairing-codes': team,
    'GET /v1/events/{id}/booths': team,
    'DELETE /v1/booths/{id}': managers,
    'POST /v1/booth/pair': 'publik',
    'GET /v1/booth/config': ['boothA'],
    'POST /v1/booth/heartbeat': ['boothA'],
    'POST /v1/booth/sessions': ['boothA'],
    'POST /v1/booth/sessions/{id}/complete': ['boothA'],
    'POST /v1/booth/sessions/{id}/deletion': ['boothA'],
    'GET /v1/booth/deletions': ['boothA'],
    'POST /v1/frames': managers,
    'POST /v1/frames/{id}/complete': managers,
    'GET /v1/events/{id}/gallery': team,
    'PUT /v1/events/{id}/gallery': managers,
    'GET /v1/e/{slug}': 'publik',
    'GET /v1/events/{id}/sessions': team,
    'DELETE /v1/sessions/{id}': managers,
    'GET /v1/g/{token}': 'publik',
    'POST /v1/g/{token}/deletion': 'publik',
  };

  it('mencakup semua endpoint di kontrak', () => {
    const contract = Object.entries(api.contract.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((m) => `${m.toUpperCase()} ${path}`),
    );
    expect(Object.keys(matrix).sort()).toEqual(contract.sort());
  });

  it.each(Object.entries(matrix))('%s', async (endpoint, allowed) => {
    const [method = '', path = ''] = endpoint.split(' ');
    // ID acak dan isi kosong: yang lolos penjaga berakhir 404 atau 422, tanpa mengubah apa pun.
    const url = path.replace(/\{[^}]+\}/g, () => randomUUID());
    const body = method === 'GET' || method === 'DELETE' ? undefined : {};
    const anonymous = await api.call(null, method, url, body);
    if (allowed === 'publik') {
      expect([401, 403]).not.toContain(anonymous.status);
      return;
    }
    expect(anonymous.status).toBe(401);
    for (const who of everyone) {
      const { status } = await api.call(who, method, url, body);
      expect([who, status === 403]).toEqual([who, !allowed.includes(who)]);
      expect([who, status === 401]).toEqual([who, false]);
    }
  });
});

describe('token login', () => {
  const me = (token: string) => api.call(token, 'GET', '/v1/me');
  const claims = () => ({ sub: api.a.userId, email: 'a@contoh.test' });

  it('yang sah dikenali beserta organisasinya', async () => {
    const r = await me('ownerA');
    expect(r.json).toMatchObject({
      user: { id: api.a.userId, email: 'a@contoh.test', twoFactor: false, platformAdmin: false },
      current: { id: api.a.orgId, role: 'owner' },
    });
    expect((await me('platformAdmin')).json.user).toMatchObject({
      platformAdmin: true,
      twoFactor: true,
    });
  });

  it.each<[string, () => Promise<string>]>([
    ['kedaluwarsa', () => api.signJwt({ ...claims(), exp: Math.floor(Date.now() / 1000) - 60 })],
    [
      'dari proyek Supabase lain',
      () => api.signJwt({ ...claims(), iss: 'https://lain.supabase.co/auth/v1' }),
    ],
    ['untuk audiens lain', () => api.signJwt({ ...claims(), aud: 'anon' })],
    ['ber-role service_role', () => api.signJwt({ ...claims(), role: 'service_role' })],
    ['pengguna anonim', () => api.signJwt({ ...claims(), is_anonymous: true })],
    ['tanpa email', () => api.signJwt({ sub: api.a.userId })],
    [
      'ditandatangani kunci lain',
      async () => api.signJwt(claims(), (await generateKeyPair('ES256')).privateKey),
    ],
    [
      'isinya diubah',
      async () => {
        const [head, , signature] = (await api.signJwt(claims())).split('.');
        const forged = Buffer.from(
          JSON.stringify({
            ...claims(),
            sub: api.b.userId,
            role: 'authenticated',
            aud: 'authenticated',
            iss: `${PROJECT}/auth/v1`,
            exp: 9_999_999_999,
          }),
        ).toString('base64url');
        return `${head ?? ''}.${forged}.${signature ?? ''}`;
      },
    ],
    [
      'tanpa tanda tangan (alg none)',
      () => {
        const part = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
        const payload = {
          ...claims(),
          role: 'authenticated',
          aud: 'authenticated',
          iss: `${PROJECT}/auth/v1`,
          exp: 9_999_999_999,
        };
        return Promise.resolve(`${part({ alg: 'none' })}.${part(payload)}.`);
      },
    ],
    ['ngawur', () => Promise.resolve('bukan-token')],
  ])('ditolak: %s', async (_, token) => {
    expect((await me(await token())).status).toBe(401);
  });

  it('platform admin wajib verifikasi dua langkah', async () => {
    const path = `/v1/admin/activations/${api.a.eventId}`;
    const r = await api.call('adminWithout2fa', 'POST', path, { paymentReference: 'TRF-1' });
    expect([r.status, code(r)]).toEqual([403, 'TWO_FACTOR_REQUIRED']);
  });
});

it('akun ber-2FA ditolak selama sesinya baru memakai kata sandi', async () => {
  const user = await api.addUser('dua-langkah@contoh.test', api.a.orgId, 'owner');
  const status = async (token: string) => {
    const r = await api.call(token, 'GET', '/v1/events');
    return [r.status, code(r)];
  };
  // Tiruan tabel Supabase, yang tidak ada di database lokal.
  await api.db.execute(sql`create schema auth`);
  await api.db.execute(sql`create table auth.mfa_factors (user_id uuid, status text)`);
  await api.db.execute(sql`insert into auth.mfa_factors values (${user.userId}, 'unverified')`);
  expect(await status(user.token)).toEqual([200, undefined]);
  await api.db.execute(sql`update auth.mfa_factors set status = 'verified'`);
  expect(await status(user.token)).toEqual([403, 'TWO_FACTOR_PENDING']);
  const verified = await api.signJwt({ sub: user.userId, email: user.email, aal: 'aal2' });
  expect(await status(verified)).toEqual([200, undefined]);
});

describe('organisasi dan anggota', () => {
  it('akun baru membuat organisasi dan menjadi pemilik', async () => {
    const user = await api.addUser('vendor@contoh.test');
    expect(code(await api.call(user.token, 'GET', '/v1/events'))).toBe('ORGANIZATION_REQUIRED');
    const made = await api.call(user.token, 'POST', '/v1/organizations', { name: 'Vendor Baru' });
    expect(made.json).toMatchObject({ name: 'Vendor Baru', role: 'owner' });
    expect((await api.call(user.token, 'POST', '/v1/events', newEvent())).status).toBe(201);
    const templates = (await api.call(user.token, 'GET', '/v1/templates')).json;
    expect(templates.map((t: Json) => t.layout.id)).toEqual([
      'strip-4',
      'strip-3',
      'kartu-4',
      'kartu-1',
    ]);
  });

  it('jumlah organisasi per akun dibatasi, juga saat dikirim bersamaan', async () => {
    const user = await api.addUser('serakah@contoh.test');
    const sent = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        api.call(user.token, 'POST', '/v1/organizations', { name: `Org ${i}` }),
      ),
    );
    expect(sent.map((r) => r.status).sort()).toEqual([201, 201, 201, 409, 409, 409]);
  });

  it('akun di dua organisasi harus memilih, dan tidak bisa memilih milik orang lain', async () => {
    const user = await api.addUser('dua@contoh.test', api.a.orgId, 'staff');
    await api.db
      .insert(schema.orgMembers)
      .values({ orgId: api.b.orgId, userId: user.userId, email: user.email, role: 'owner' });
    const list = (org?: string) =>
      api.call(user.token, 'GET', '/v1/events', undefined, org ? { 'X-Org-Id': org } : {});
    expect(code(await list())).toBe('ORGANIZATION_REQUIRED');
    expect((await list(api.b.orgId)).json.items.map((e: Json) => e.id)).toEqual([api.b.eventId]);
    expect((await list(randomUUID())).status).toBe(403);
    // Peran mengikuti organisasi yang dipilih: owner di B, tetapi hanya staff di A.
    const create = await api.call(user.token, 'POST', '/v1/events', newEvent(), {
      'X-Org-Id': api.a.orgId,
    });
    expect(create.status).toBe(403);
  });

  it('undangan hanya untuk email yang diundang, dan hanya sekali', async () => {
    const invite = { email: 'Kru@Contoh.test', role: 'staff' };
    const made = await api.call('ownerA', 'POST', '/v1/invitations', invite);
    expect(made.status).toBe(201);
    const accept = { token: made.json.token as string };
    const path = '/v1/invitations/accept';

    const stranger = await api.addUser('orang-lain@contoh.test');
    expect(code(await api.call(stranger.token, 'POST', path, accept))).toBe('WRONG_EMAIL');
    const crew = await api.addUser('kru@contoh.test');
    const joined = await api.call(crew.token, 'POST', path, accept);
    expect(joined.json).toMatchObject({ id: api.a.orgId, role: 'staff' });
    expect((await api.call(crew.token, 'POST', path, accept)).status).toBe(404);
    expect((await api.call(crew.token, 'GET', '/v1/events')).status).toBe(200);

    // Dikeluarkan: token yang sama langsung kehilangan akses.
    const removed = await api.call('ownerA', 'DELETE', `/v1/members/${crew.userId}`);
    expect(removed.status).toBe(204);
    expect((await api.call(crew.token, 'GET', '/v1/events')).status).toBe(403);
  });

  it('undangan yang dibatalkan atau lewat waktu tidak berlaku', async () => {
    const crew = await api.addUser('batal@contoh.test');
    const make = async () =>
      (await api.call('ownerA', 'POST', '/v1/invitations', { email: crew.email, role: 'admin' }))
        .json;
    const cancelled = await make();
    const list = async () => (await api.call('ownerA', 'GET', '/v1/invitations')).json;
    expect((await list()).map((i: Json) => i.id)).toContain(cancelled.id);
    expect(JSON.stringify(await list())).not.toContain(cancelled.token);
    await api.call('ownerA', 'DELETE', `/v1/invitations/${cancelled.id}`);
    const late = await make();
    await api.db
      .update(schema.invitations)
      .set({ expiresAt: new Date(0) })
      .where(eq(schema.invitations.id, late.id as string));
    for (const { token } of [cancelled, late]) {
      const r = await api.call(crew.token, 'POST', '/v1/invitations/accept', { token });
      expect(r.status).toBe(404);
    }
  });

  it('organisasi tidak pernah kehilangan pemilik terakhir', async () => {
    const first = await api.addUser('satu@contoh.test');
    const org = await api.call(first.token, 'POST', '/v1/organizations', { name: 'Berdua' });
    const owner = `/v1/members/${first.userId}`;
    const demote = await api.call(first.token, 'PATCH', owner, { role: 'staff' });
    expect(code(demote)).toBe('LAST_OWNER');
    expect(code(await api.call(first.token, 'DELETE', owner))).toBe('LAST_OWNER');

    const orgId = org.json.id as string;
    const second = await api.addUser('kedua@contoh.test', orgId, 'owner');
    // Keduanya mengeluarkan yang lain pada saat bersamaan.
    const results = await Promise.all([
      api.call(first.token, 'DELETE', `/v1/members/${second.userId}`),
      api.call(second.token, 'DELETE', owner),
    ]);
    expect(results.filter((r) => r.status === 204)).toHaveLength(1);
    const owners = await api.db
      .select()
      .from(schema.orgMembers)
      .where(eq(schema.orgMembers.orgId, orgId));
    expect(owners.map((o) => o.role)).toEqual(['owner']);
  });

  it('peran berubah langsung berlaku', async () => {
    const user = await api.addUser('naik@contoh.test', api.a.orgId, 'staff');
    expect((await api.call(user.token, 'POST', '/v1/events', newEvent())).status).toBe(403);
    await api.call('ownerA', 'PATCH', `/v1/members/${user.userId}`, { role: 'admin' });
    expect((await api.call(user.token, 'POST', '/v1/events', newEvent())).status).toBe(201);
    const list = await api.call(user.token, 'GET', '/v1/members');
    expect(list.json).toContainEqual(expect.objectContaining({ email: user.email, role: 'admin' }));
    const renamed = await api.call('ownerA', 'PATCH', '/v1/organization', { name: 'sawostudio' });
    expect(renamed.json.name).toBe('sawostudio');
  });
});

it('admin platform melihat pengajuan semua organisasi sampai diaktifkan', async () => {
  const { id } = (await api.call('ownerA', 'POST', '/v1/events', newEvent({ name: 'Ajukan' })))
    .json;
  await api.call('ownerA', 'POST', `/v1/events/${id}/activation-request`);
  const path = '/v1/admin/activations';
  const waiting = async () =>
    (await api.call('platformAdmin', 'GET', path)).json.find((p: Json) => p.eventId === id);
  expect(await waiting()).toMatchObject({ eventName: 'Ajukan', requestedBy: 'a@contoh.test' });
  expect((await api.call('fakeAdmin', 'GET', path)).status).toBe(403);
  await api.call('platformAdmin', 'POST', `${path}/${id}`, { paymentReference: 'TRF-9' });
  expect(await waiting()).toBeUndefined();
});

describe('pairing booth', () => {
  it('kode ditukar dengan token yang langsung bisa dipakai', async () => {
    const value = await createCode();
    expect(value).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    const paired = await pair(value.toLowerCase().replace('-', ' '));
    expect(paired.status).toBe(201);
    const config = await api.call(paired.json.token as string, 'GET', '/v1/booth/config');
    expect(config.json).toMatchObject({
      booth: { id: paired.json.boothId, name: 'Booth depan' },
      event: { id: api.a.eventId },
    });
  });

  it('kode hanya berlaku sekali, juga saat dipakai bersamaan', async () => {
    const value = await createCode();
    const results = await Promise.all(Array.from({ length: 5 }, () => pair(value)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 404, 404, 404, 404]);
  });

  it('kode yang lewat 10 menit atau salah ditolak dengan pesan yang sama', async () => {
    const value = await createCode();
    await api.db.update(schema.pairingCodes).set({ expiresAt: new Date(0) });
    const late = await pair(value);
    const wrong = await pair('ZZZZ-ZZZZ');
    expect([late.status, wrong.status]).toEqual([404, 404]);
    expect([code(late), code(wrong)]).toEqual(['INVALID_CODE', 'INVALID_CODE']);
  });

  it('tebakan dibatasi', async () => {
    api.allowPairing(false);
    const r = await pair('ZZZZ-ZZZZ');
    api.allowPairing(true);
    expect([r.status, r.headers.get('Retry-After')]).toEqual([429, '60']);
  });

  it('token yang dicabut atau kedaluwarsa langsung ditolak', async () => {
    const revoked = (await pair(await createCode())).json;
    const config = (token: string) => api.call(token, 'GET', '/v1/booth/config');
    expect((await config(revoked.token)).status).toBe(200);
    expect((await api.call('adminA', 'DELETE', `/v1/booths/${revoked.boothId}`)).status).toBe(204);
    expect((await config(revoked.token)).status).toBe(401);
    expect((await api.call('adminA', 'DELETE', `/v1/booths/${revoked.boothId}`)).status).toBe(404);

    const expired = (await pair(await createCode())).json;
    await api.db
      .update(schema.booths)
      .set({ deviceTokenExpiresAt: new Date(0) })
      .where(eq(schema.booths.id, expired.boothId as string));
    expect((await config(expired.token)).status).toBe(401);
  });

  it('booth yang pindah event tetap dikenal dan bisa mengirim sesi lama', async () => {
    const first = (await pair(await createCode())).json;
    const event = (await api.call('ownerA', 'POST', '/v1/events', newEvent())).json;
    const path = `/v1/events/${event.id}`;
    await api.call('ownerA', 'PUT', `${path}/templates`, { templateIds: [api.a.templateId] });
    await api.call('platformAdmin', 'POST', `/v1/admin/activations/${event.id}`, {
      paymentReference: 'TRF-2',
    });
    await api.call('ownerA', 'POST', `${path}/publish`);
    const second = (await pair(await createCode(event.id, 'Booth taman'), first.token)).json;
    expect(second.boothId).toBe(first.boothId);
    expect((await api.call('ownerA', 'GET', path)).json.status).toBe('live');

    expect((await api.call(first.token, 'GET', '/v1/booth/config')).status).toBe(401);
    const old = await api.call(second.token, 'POST', '/v1/booth/sessions', sessionBody(api.a));
    expect(old.status).toBe(201);
    const status = async (id: string) =>
      (await api.call('staffA', 'GET', `/v1/events/${id}/booths`)).json.find(
        (b: Json) => b.id === first.boothId,
      ).status;
    expect([await status(api.a.eventId), await status(event.id)]).toEqual(['moved', 'connected']);
  });

  it('token booth organisasi lain tidak membawa booth itu pindah organisasi', async () => {
    const paired = await pair(await createCode(), 'boothB');
    expect(paired.status).toBe(201);
    expect(paired.json.boothId).not.toBe(api.b.boothId);
    expect((await api.call('boothB', 'GET', '/v1/booth/config')).status).toBe(200);
  });

  it('event harus sudah terbit', async () => {
    const { id } = (await api.call('ownerA', 'POST', '/v1/events', newEvent())).json;
    const path = `/v1/events/${id}/pairing-codes`;
    expect(code(await api.call('ownerA', 'POST', path, { boothName: 'x' }))).toBe('EVENT_NOT_OPEN');
  });
});

describe('paket gratis', () => {
  const publish = async (owner: string, templateId: string, changes: Json) => {
    const { id } = (await api.call(owner, 'POST', '/v1/events', newEvent(changes))).json;
    await api.call(owner, 'PUT', `/v1/events/${id}/templates`, { templateIds: [templateId] });
    return { id, result: await api.call(owner, 'POST', `/v1/events/${id}/publish`) };
  };
  const june = { startsAt: '2027-06-05T09:00:00+07:00', endsAt: '2027-06-05T17:00:00+07:00' };

  it('satu event gratis per bulan; event berbayar tidak dibatasi', async () => {
    const { templateId } = api.a;
    expect((await publish('ownerA', templateId, june)).result.status).toBe(200);
    const second = await publish('ownerA', templateId, june);
    expect(code(second.result)).toBe('FREE_QUOTA_USED');

    await api.call('platformAdmin', 'POST', `/v1/admin/activations/${second.id}`, {
      paymentReference: 'TRF-3',
    });
    const paid = await api.call('ownerA', 'POST', `/v1/events/${second.id}/publish`);
    expect(paid.status).toBe(200);

    // Bulan dihitung di zona waktu event: 30 Juni 18.00 UTC sudah 1 Juli di Jakarta.
    const july = { startsAt: '2027-06-30T18:00:00Z', endsAt: '2027-06-30T20:00:00Z' };
    const next = await publish('ownerA', templateId, july);
    expect(next.result.status).toBe(200);
    // Event yang sudah terbit tidak bisa dipindah ke bulan yang jatahnya habis.
    const moved = await api.call('ownerA', 'PATCH', `/v1/events/${next.id}`, june);
    expect(code(moved)).toBe('FREE_QUOTA_USED');
    const renamed = await api.call('ownerA', 'PATCH', `/v1/events/${next.id}`, { name: 'Juli' });
    expect(renamed.status).toBe(200);
  });

  it('menerbitkan bersamaan tidak melewati jatah', async () => {
    const august = { startsAt: '2027-08-05T02:00:00Z', endsAt: '2027-08-05T04:00:00Z' };
    const results = await Promise.all(
      Array.from({ length: 4 }, () => publish('ownerA', api.a.templateId, august)),
    );
    expect(results.map((r) => r.result.status).sort()).toEqual([200, 409, 409, 409]);
  });

  it('booth diberi tahu batasnya, dan foto disimpan 7 hari sampai event diaktifkan', async () => {
    const limits = async () => (await api.call('boothB', 'GET', '/v1/booth/config')).json.limits;
    expect(await limits()).toEqual({
      maxSessions: FREE_PLAN.sessionsPerEvent,
      sessionsUsed: 1,
      watermark: true,
    });
    const body = sessionBody(api.b);
    const sent = await api.call('boothB', 'POST', '/v1/booth/sessions', body);
    const days = (iso: string) => Math.round((Date.parse(iso) - Date.now()) / 86_400_000);
    expect(days(sent.json.expiresAt)).toBe(7);

    await api.call('platformAdmin', 'POST', `/v1/admin/activations/${api.b.eventId}`, {
      paymentReference: 'TRF-4',
    });
    expect(await limits()).toEqual({ maxSessions: null, sessionsUsed: 2, watermark: false });
    const again = await api.call('boothB', 'POST', '/v1/booth/sessions', body);
    expect(days(again.json.expiresAt)).toBe(30);
    const [qr] = await api.db
      .select({ expiresAt: schema.qrAccess.expiresAt })
      .from(schema.qrAccess)
      .where(eq(schema.qrAccess.sessionId, body.id as string));
    expect(qr?.expiresAt.toISOString()).toBe(again.json.expiresAt);
  });

  it('sesi yang melewati batas tetap diterima, karena fotonya sudah diambil', async () => {
    const { a } = api;
    const token = (await pair(await createCode())).json.token as string;
    for (let i = 0; i < FREE_PLAN.sessionsPerEvent + 1; i++) {
      const r = await api.call(token, 'POST', '/v1/booth/sessions', sessionBody(a));
      expect(r.status).toBe(201);
    }
  });
});

it('tidak ada kesalahan tersembunyi', () => {
  expect(api.reported).toEqual([]);
});
