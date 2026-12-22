import { strip4 } from '@photobooth/contracts';
import { schema, type Database, type Role, type Transaction } from '@photobooth/db';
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

/** Halaman galeri contoh: /g/contoh. */
async function addSampleSession(tx: Transaction): Promise<void> {
  const s = schema;
  const sessionId = id(50);
  const expiresAt = new Date(Date.now() + 30 * 86_400_000);
  const added = await tx
    .insert(s.photoSessions)
    .values({
      id: sessionId,
      orgId: ORG,
      eventId: EVENT,
      boothId: BOOTH,
      templateId: TEMPLATE,
      templateVersion: 1,
      status: 'ready',
      capturedAt: new Date(),
      expiresAt,
      consentVersion: 'contoh',
      galleryOptIn: true,
    })
    .onConflictDoNothing()
    .returning({ id: s.photoSessions.id });
  if (added.length === 0) return;
  await tx.insert(s.qrAccess).values({
    orgId: ORG,
    sessionId,
    tokenHash: await sha256('contoh'),
    expiresAt,
  });
  await tx.insert(s.photos).values(
    [null, 0, 1, 2, 3].map((slotIndex, i) => ({
      id: id(60 + i),
      orgId: ORG,
      sessionId,
      kind: slotIndex === null ? ('strip' as const) : ('raw' as const),
      slotIndex,
      storageKey: `contoh/${i}`,
      bytes: 1,
      contentType: 'image/jpeg',
    })),
  );
}

/** Aman dijalankan berulang kali. */
export async function seedDevelopment(db: Database): Promise<void> {
  const s = schema;
  await db.transaction(async (tx) => {
    const added = await tx
      .insert(s.organizations)
      .values({ id: ORG, name: 'sawostudio', slug: 'sawostudio' })
      .onConflictDoNothing()
      .returning({ id: s.organizations.id });
    if (added.length === 0) return addSampleSession(tx);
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
      maxRetakes: 1,
      shareRawPhotos: true,
      branding: { accent: '#A32234' },
    });
    await tx.insert(s.galleries).values({ eventId: EVENT, orgId: ORG, slug: 'contoh' });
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
    await addSampleSession(tx);
  });
}
