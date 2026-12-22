import { createHash, randomUUID } from 'node:crypto';
import { schema } from '@photobooth/db';
import { openTestDatabase, seedTenant, type Tenant } from '@photobooth/db/testing';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { expect } from 'vitest';
import { createApp } from '../src/app';
import type { Identity } from '../src/http/identity';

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

  const operator = (t: Tenant, role: 'owner' | 'admin' | 'staff'): Identity => ({
    type: 'operator',
    userId: t.userId,
    orgId: t.orgId,
    role,
  });
  const identities: Record<string, Identity> = {
    ownerA: operator(a, 'owner'),
    staffA: operator(a, 'staff'),
    ownerB: operator(b, 'owner'),
    boothA: { type: 'booth', boothId: a.boothId, orgId: a.orgId },
    boothB: { type: 'booth', boothId: b.boothId, orgId: b.orgId },
    platformAdmin: { type: 'platform_admin', userId: adminId },
    fakeAdmin: { type: 'platform_admin', userId: a.userId },
  };
  const reported: unknown[] = [];
  const app = createApp({
    db,
    authenticate: (request) =>
      Promise.resolve(identities[request.headers.get('Authorization') ?? ''] ?? null),
    report: (error) => reported.push(error),
  });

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

  async function call(as: string | null, method: string, path: string, body?: unknown) {
    const response = await app.request(path, {
      method,
      headers: {
        ...(as ? { Authorization: as } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const json = (text ? JSON.parse(text) : null) as Json;
    checkContract(method, path.split('?')[0] ?? path, response.status, json);
    return { status: response.status, json, headers: response.headers };
  }

  return { app, db, close, a, b, call, contract, covered, reported };
}
export type Api = Awaited<ReturnType<typeof startApi>>;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

export function sessionBody(t: Tenant, changes: Json = {}): Json {
  return {
    id: randomUUID(),
    eventId: t.eventId,
    templateId: t.templateId,
    templateVersion: 1,
    capturedAt: new Date().toISOString(),
    consent: { version: '2027-01', galleryOptIn: false },
    qrTokenHash: hashToken(randomUUID()),
    files: [
      { id: randomUUID(), kind: 'raw', slotIndex: 0, bytes: 700_000, contentType: 'image/jpeg' },
      { id: randomUUID(), kind: 'strip', bytes: 1_400_000, contentType: 'image/jpeg' },
    ],
    ...changes,
  };
}

export const newEvent = (changes: Json = {}): Json => ({
  name: 'Wisuda',
  startsAt: '2027-02-14T09:00:00+07:00',
  endsAt: '2027-02-14T17:00:00+07:00',
  ...changes,
});
