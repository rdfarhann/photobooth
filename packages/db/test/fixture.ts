import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { schema, type Database } from '../src/index';
import { migratePostgresUrl, openLocal } from '../src/node';
import { openPostgres, type Connection } from '../src/postgres';

export const sha256 = (text: string) => new Uint8Array(createHash('sha256').update(text).digest());

/**
 * PGlite secara bawaan. Bila TEST_DATABASE_URL diisi, setiap file tes memakai database baru di
 * Postgres sungguhan lewat driver yang sama dengan produksi.
 */
export async function openTestDatabase(): Promise<Connection> {
  const admin = process.env.TEST_DATABASE_URL;
  if (!admin) return openLocal();

  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const root = openPostgres(admin);
  await root.db.execute(sql.raw(`create database ${name}`));
  const url = new URL(admin);
  url.pathname = `/${name}`;
  await migratePostgresUrl(url.href);
  const connection = openPostgres(url.href);
  return {
    db: connection.db,
    close: async () => {
      await connection.close();
      await root.db.execute(sql.raw(`drop database ${name}`));
      await root.close();
    },
  };
}

export interface Tenant {
  orgId: string;
  userId: string;
  eventId: string;
  boothId: string;
  templateId: string;
  sessionId: string;
  qrToken: string;
}

/** Satu organisasi dengan satu baris di setiap tabel tenant. */
export async function seedTenant(db: Database, label: string): Promise<Tenant> {
  const t: Tenant = {
    orgId: randomUUID(),
    userId: randomUUID(),
    eventId: randomUUID(),
    boothId: randomUUID(),
    templateId: randomUUID(),
    sessionId: randomUUID(),
    qrToken: randomUUID(),
  };
  const { orgId, eventId, boothId, templateId, sessionId } = t;
  const frameId = randomUUID();
  const now = Date.now();
  const day = 86_400_000;

  await db
    .insert(schema.organizations)
    .values({ id: orgId, name: label, slug: `${label}-${orgId}` });
  await db
    .insert(schema.orgMembers)
    .values({ orgId, userId: t.userId, email: `${label}@contoh.test`, role: 'owner' });
  await db.insert(schema.invitations).values({
    id: randomUUID(),
    orgId,
    email: `undangan-${label}@contoh.test`,
    role: 'staff',
    tokenHash: sha256(randomUUID()),
    invitedBy: t.userId,
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  await db.insert(schema.events).values({
    id: eventId,
    orgId,
    name: `Event ${label}`,
    status: 'live',
    startsAt: new Date(now - day),
    endsAt: new Date(now + day),
    timezone: 'Asia/Jakarta',
    retentionDays: 30,
    maxRetakes: 1,
    shareRawPhotos: true,
    branding: {},
    // Tes menghubungkan banyak booth ke satu event.
    maxDevices: 50,
  });
  await db.insert(schema.galleries).values({ eventId, orgId, slug: `galeri-${eventId}` });
  await db.insert(schema.orders).values({
    id: randomUUID(),
    eventId,
    orgId,
    planId: 'event-3',
    planName: 'Event Pass 3 hari',
    price: 79_000,
    days: 3,
    devices: 1,
    requestedBy: t.userId,
  });
  await db.insert(schema.booths).values({ id: boothId, orgId, name: `Booth ${label}` });
  await db.insert(schema.eventBooths).values({ orgId, eventId, boothId });
  await db
    .update(schema.booths)
    .set({ currentEventId: eventId })
    .where(sql`id = ${boothId}`);
  await db.insert(schema.pairingCodes).values({
    id: randomUUID(),
    orgId,
    eventId,
    boothName: 'Booth baru',
    codeHash: sha256(randomUUID()),
    expiresAt: new Date(now + day),
  });
  await db.insert(schema.frames).values({
    id: frameId,
    orgId,
    name: 'Frame',
    storageKey: `frame/${frameId}`,
    width: 600,
    height: 1800,
  });
  await db
    .insert(schema.templates)
    .values({ id: templateId, orgId, frameId, layoutId: 'strip-4', name: 'Template', texts: [] });
  await db.insert(schema.eventTemplates).values({ orgId, eventId, templateId, sortOrder: 0 });
  await db.insert(schema.photoSessions).values({
    id: sessionId,
    orgId,
    eventId,
    boothId,
    templateId,
    templateVersion: 1,
    consentVersion: '1',
    galleryOptIn: false,
    capturedAt: new Date(now),
    expiresAt: new Date(now + 30 * day),
  });
  await db.insert(schema.photos).values({
    id: randomUUID(),
    orgId,
    sessionId,
    kind: 'strip',
    storageKey: `photo/${sessionId}`,
    contentType: 'image/jpeg',
    bytes: 1000,
  });
  await db.insert(schema.qrAccess).values({
    tokenHash: sha256(t.qrToken),
    orgId,
    sessionId,
    expiresAt: new Date(now + 30 * day),
  });
  await db.insert(schema.deletionRequests).values({ sessionId, orgId, requestedBy: 'guest' });
  await db
    .insert(schema.auditLogs)
    .values({ id: randomUUID(), orgId, actorType: 'operator', action: 'seed' });
  return t;
}
