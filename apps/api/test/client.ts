import { createHash, randomUUID } from 'node:crypto';
import { eq, schema } from '@photobooth/db';
import { openTestDatabase, seedTenant, type Tenant } from '@photobooth/db/testing';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { generateKeyPair, SignJWT } from 'jose';
import { expect } from 'vitest';
import { createApp } from '../src/app';
import { createAuthenticator } from '../src/auth/authenticator';
import { createLocalStorage } from '../src/storage/local';
import { createSupabaseVerifier } from '../src/auth/supabase-jwt';

export const PROJECT = 'https://proyek-uji.supabase.co';

export type Json = Record<string, unknown> & { [key: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Operation {
  responses: Record<string, { content?: Record<string, { schema: object }> }>;
}
interface Contract {
  paths: Record<string, Record<string, Operation>>;
  components: object;
}

/** Aplikasi lengkap dengan dua organisasi. Setiap respons dicocokkan dengan kontrak OpenAPI. */
export async function startApi() {
  const { db, close } = await openTestDatabase();
  const a = await seedTenant(db, 'a');
  const b = await seedTenant(db, 'b');
  const adminId = randomUUID();
  await db.insert(schema.platformAdmins).values({ userId: adminId });

  // Token ditandatangani dan diperiksa sungguhan; hanya kunci publiknya yang tidak lewat internet.
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const signJwt = (claims: Json, key = privateKey) =>
    new SignJWT({ role: 'authenticated', aal: 'aal1', ...claims })
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer((claims.iss as string | undefined) ?? `${PROJECT}/auth/v1`)
      .setAudience((claims.aud as string | undefined) ?? 'authenticated')
      .setExpirationTime((claims.exp as number | undefined) ?? '1h')
      .sign(key);

  /** Menambah akun; bila diberi organisasi, langsung menjadi anggota dengan peran itu. */
  async function addUser(
    email: string,
    orgId?: string,
    role: 'owner' | 'admin' | 'staff' = 'staff',
  ) {
    const userId = randomUUID();
    if (orgId) await db.insert(schema.orgMembers).values({ orgId, userId, email, role });
    return { userId, email, token: await signJwt({ sub: userId, email }) };
  }
  async function boothToken(t: Tenant) {
    const token = `booth_${randomUUID()}`;
    await db
      .update(schema.booths)
      .set({
        deviceTokenHash: new Uint8Array(createHash('sha256').update(token).digest()),
        deviceTokenExpiresAt: new Date(Date.now() + 86_400_000),
      })
      .where(eq(schema.booths.id, t.boothId));
    return token;
  }

  const tokens: Record<string, string> = {
    ownerA: await signJwt({ sub: a.userId, email: 'a@contoh.test' }),
    adminA: (await addUser('admin-a@contoh.test', a.orgId, 'admin')).token,
    staffA: (await addUser('staff-a@contoh.test', a.orgId, 'staff')).token,
    ownerB: await signJwt({ sub: b.userId, email: 'b@contoh.test' }),
    newcomer: (await addUser('baru@contoh.test')).token,
    boothA: await boothToken(a),
    boothB: await boothToken(b),
    platformAdmin: await signJwt({ sub: adminId, email: 'admin@contoh.test', aal: 'aal2' }),
    adminWithout2fa: await signJwt({ sub: adminId, email: 'admin@contoh.test' }),
    fakeAdmin: await signJwt({ sub: a.userId, email: 'a@contoh.test', aal: 'aal2' }),
  };
  const reported: unknown[] = [];
  let pairingAllowed = true;
  let guessAllowed = true;
  const files = createLocalStorage();
  const app = createApp({
    db,
    authenticate: createAuthenticator(
      db,
      createSupabaseVerifier(PROJECT, () => Promise.resolve(publicKey)),
    ),
    pairingLimit: () => Promise.resolve(pairingAllowed),
    guessLimit: () => Promise.resolve(guessAllowed),
    storage: files.storage,
    galleryUrl: 'https://foto.contoh.test',
    report: (error) => reported.push(error),
  });
  app.route('/', files.routes);

  const contract = (await (await app.request('/openapi.json')).json()) as Contract;
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  const covered = new Set<string>();

  function checkContract(method: string, path: string, status: number, body: unknown) {
    const template = Object.keys(contract.paths).find((p) =>
      new RegExp(`^${p.replace(/\{[^}]+\}/g, '[^/]+')}$`).test(path),
    );
    const operation = template && contract.paths[template]?.[method.toLowerCase()];
    if (!operation) return;
    covered.add(`${method} ${template}`);
    const response = operation.responses[String(status)];
    if (!response) throw new Error(`${method} ${template}: status ${status} tidak ada di kontrak`);
    const responseSchema = response.content?.['application/json']?.schema;
    if (!responseSchema) {
      expect(body).toBeNull();
      return;
    }
    const validate = ajv.compile({ ...responseSchema, components: contract.components });
    if (!validate(body)) {
      throw new Error(`${method} ${template} ${status}: ${ajv.errorsText(validate.errors)}`);
    }
  }

  /** `as` adalah nama dari daftar di atas, atau token apa pun. */
  async function call(
    as: string | null,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const response = await app.request(path, {
      method,
      headers: {
        ...(as ? { Authorization: `Bearer ${tokens[as] ?? as}` } : {}),
        ...headers,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const json = (text ? JSON.parse(text) : null) as Json;
    checkContract(method, path.split('?')[0] ?? path, response.status, json);
    return { status: response.status, json, headers: response.headers };
  }

  /** Penyewa mengajukan paket, lalu pemilik sawostudio mengaktifkannya. */
  async function buy(as: string, eventId: string, planId = 'event-7') {
    const order = await call(as, 'POST', `/v1/events/${eventId}/orders`, { planId });
    expect(order.status).toBe(201);
    const path = `/v1/admin/orders/${order.json.id as string}/activation`;
    const paid = await call('platformAdmin', 'POST', path, { paymentReference: 'TRF-1' });
    expect(paid.status).toBe(204);
    return order.json.id as string;
  }

  return {
    app,
    buy,
    db,
    close,
    a,
    b,
    call,
    contract,
    covered,
    reported,
    tokens,
    signJwt,
    addUser,
    storage: files.storage,
    allowGuess: (allowed: boolean) => {
      guessAllowed = allowed;
    },
    allowPairing: (allowed: boolean) => {
      pairingAllowed = allowed;
    },
  };
}
export type Api = Awaited<ReturnType<typeof startApi>>;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

/** File seberat foto sungguhan yang isinya benar-benar dikenali sebagai JPEG atau WebP. */
export function fileOf(kind: string, slotIndex?: number, size = 1_500_000) {
  const webp = kind === 'web' || kind === 'thumb';
  const start = webp ? 'RIFF\0\0\0\0WEBP' : '\xff\xd8\xff\xe0';
  const bytes = Buffer.concat([
    Buffer.from(start, 'latin1'),
    Buffer.from(randomUUID()),
    Buffer.alloc(size),
  ]);
  return {
    bytes,
    entry: {
      id: randomUUID(),
      kind,
      ...(slotIndex === undefined ? {} : { slotIndex }),
      bytes: bytes.length,
      contentType: webp ? 'image/webp' : 'image/jpeg',
    },
  };
}

export function sessionBody(t: Tenant, changes: Json = {}): Json {
  return {
    id: randomUUID(),
    eventId: t.eventId,
    templateId: t.templateId,
    templateVersion: 1,
    capturedAt: new Date().toISOString(),
    consent: { version: '2027-01', galleryOptIn: false },
    qrTokenHash: hashToken(randomUUID()),
    files: [fileOf('raw', 0).entry, fileOf('strip').entry],
    ...changes,
  };
}

export const newEvent = (changes: Json = {}): Json => ({
  name: 'Wisuda',
  startsAt: '2027-02-14T09:00:00+07:00',
  endsAt: '2027-02-14T17:00:00+07:00',
  ...changes,
});
