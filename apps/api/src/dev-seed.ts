import { strip4 } from '@photobooth/contracts';
import { schema, type Database } from '@photobooth/db';
import type { Authenticate, Identity } from './http/identity';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);
const ADMIN = id(9);
const EVENT = id(20);
const BOOTH = id(30);
const TEMPLATE = id(40);

export const DEV_TOKENS: Record<string, Identity> = {
  'dev-owner': { type: 'operator', userId: id(2), orgId: ORG, role: 'owner' },
  'dev-staff': { type: 'operator', userId: id(3), orgId: ORG, role: 'staff' },
  'dev-booth': { type: 'booth', boothId: BOOTH, orgId: ORG },
  'dev-admin': { type: 'platform_admin', userId: ADMIN },
};

export const devAuthenticate: Authenticate = (request) => {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  return Promise.resolve(Object.hasOwn(DEV_TOKENS, token) ? (DEV_TOKENS[token] ?? null) : null);
};

/** Aman dijalankan berulang kali. */
export async function seedDevelopment(db: Database): Promise<void> {
  const s = schema;
  await db.transaction(async (tx) => {
    const added = await tx
      .insert(s.organizations)
      .values({ id: ORG, name: 'sawostudio', slug: 'sawostudio' })
      .onConflictDoNothing()
      .returning({ id: s.organizations.id });
    if (added.length === 0) return;
    await tx.insert(s.orgMembers).values([
      { orgId: ORG, userId: id(2), role: 'owner' },
      { orgId: ORG, userId: id(3), role: 'staff' },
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
  });
}
