import { readFile } from 'node:fs/promises';
import { strip4 } from '@photobooth/contracts';
import { eq, schema, type Database, type Role, type Transaction } from '@photobooth/db';
import { sha256 } from './http/crypto';
import type { Authenticate, Identity } from './http/identity';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);
const ADMIN = id(9);
const EVENT = id(20);
const BOOTH = id(30);
const TEMPLATE = id(40);

const membership = (role: Role) => ({ orgId: ORG, orgName: 'sawostudio', role });
const user = (userId: string, email: string, role?: Role): Identity => ({
  type: 'user',
  userId,
  email,
  twoFactor: true,
  twoFactorPending: false,
  memberships: role ? [membership(role)] : [],
  current: role ? membership(role) : null,
});

export const DEV_TOKENS: Record<string, Identity> = {
  'dev-owner': user(id(2), 'owner@sawostudio.test', 'owner'),
  'dev-staff': user(id(3), 'staff@sawostudio.test', 'staff'),
  'dev-booth': { type: 'booth', boothId: BOOTH, orgId: ORG },
  'dev-admin': user(ADMIN, 'admin@sawostudio.test'),
};

/** Token uji didahulukan; token lain diperiksa dengan cara yang sama seperti di produksi. */
export const withDevTokens =
  (authenticate: Authenticate): Authenticate =>
  (request) => {
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
    const known = Object.hasOwn(DEV_TOKENS, token) ? DEV_TOKENS[token] : undefined;
    return known ? Promise.resolve(known) : authenticate(request);
  };

type SaveFile = (key: string, file: { body: Uint8Array; contentType: string }) => Promise<void>;

const SAMPLE_FILES = [
  { kind: 'strip', slotIndex: null, name: 'strip.jpg', contentType: 'image/jpeg' },
  { kind: 'web', slotIndex: null, name: 'web.webp', contentType: 'image/webp' },
  { kind: 'thumb', slotIndex: null, name: 'thumb.webp', contentType: 'image/webp' },
  ...[0, 1, 2, 3].map((slotIndex) => ({
    kind: 'raw' as const,
    slotIndex,
    name: `foto-${slotIndex}.jpg`,
    contentType: 'image/jpeg',
  })),
] as const;

/** Halaman galeri contoh: /g/contoh. Dibuat ulang setiap server menyala, juga setelah dihapus. */
async function addSampleSession(tx: Transaction, save: SaveFile): Promise<void> {
  const s = schema;
  const sessionId = id(50);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 86_400_000);
  await tx.delete(s.deletionRequests).where(eq(s.deletionRequests.sessionId, sessionId));
  await tx.delete(s.photos).where(eq(s.photos.sessionId, sessionId));
  await tx.delete(s.qrAccess).where(eq(s.qrAccess.sessionId, sessionId));
  await tx.delete(s.photoSessions).where(eq(s.photoSessions.id, sessionId));
  await tx.insert(s.photoSessions).values({
    id: sessionId,
    orgId: ORG,
    eventId: EVENT,
    boothId: BOOTH,
    templateId: TEMPLATE,
    templateVersion: 1,
    status: 'ready',
    capturedAt: now,
    expiresAt,
    consentVersion: 'contoh',
    galleryOptIn: true,
  });
  await tx
    .insert(s.qrAccess)
    .values({ orgId: ORG, sessionId, tokenHash: await sha256('contoh'), expiresAt });
  for (const [i, { kind, slotIndex, name, contentType }] of SAMPLE_FILES.entries()) {
    const body = new Uint8Array(await readFile(new URL(`../dev-assets/${name}`, import.meta.url)));
    const storageKey = `contoh/${name}`;
    await save(storageKey, { body, contentType });
    await tx.insert(s.photos).values({
      id: id(60 + i),
      orgId: ORG,
      sessionId,
      kind,
      slotIndex,
      storageKey,
      contentType,
      bytes: body.length,
      uploadedAt: now,
    });
  }
}

/** Aman dijalankan berulang kali. */
export async function seedDevelopment(db: Database, save: SaveFile): Promise<void> {
  const s = schema;
  await db.transaction(async (tx) => {
    const added = await tx
      .insert(s.organizations)
      .values({ id: ORG, name: 'sawostudio', slug: 'sawostudio' })
      .onConflictDoNothing()
      .returning({ id: s.organizations.id });
    if (added.length === 0) return addSampleSession(tx, save);
    await tx.insert(s.orgMembers).values([
      { orgId: ORG, userId: id(2), email: 'owner@sawostudio.test', role: 'owner' },
      { orgId: ORG, userId: id(3), email: 'staff@sawostudio.test', role: 'staff' },
    ]);
    await tx.insert(s.platformAdmins).values({ userId: ADMIN });
    await tx.insert(s.events).values({
      id: EVENT,
      orgId: ORG,
      name: 'Rara & Dimas',
      status: 'live',
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 90 * 86_400_000),
      timezone: 'Asia/Jakarta',
      retentionDays: 30,
      sessionLimit: 'time',
      sessionMinutes: 3,
      maxRetakes: 2,
      shareRawPhotos: true,
      branding: { accent: '#A32234' },
    });
    await tx
      .insert(s.galleries)
      .values({ eventId: EVENT, orgId: ORG, slug: 'contoh', visibility: 'link' });
    await tx.insert(s.booths).values({ id: BOOTH, orgId: ORG, name: 'Booth utama' });
    await tx.insert(s.eventBooths).values({ orgId: ORG, eventId: EVENT, boothId: BOOTH });
    await tx.update(s.booths).set({ currentEventId: EVENT });
    await tx.insert(s.templates).values({
      id: TEMPLATE,
      orgId: ORG,
      layoutId: 'strip-4',
      name: 'Strip sawostudio',
      texts: strip4.texts,
    });
    await tx
      .insert(s.eventTemplates)
      .values({ orgId: ORG, eventId: EVENT, templateId: TEMPLATE, sortOrder: 0 });
    await addSampleSession(tx, save);
  });
}
