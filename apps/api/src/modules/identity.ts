import { createRoute, z } from '@hono/zod-openapi';
import {
  acceptInvitationSchema,
  builtinLayouts,
  defaultTexts,
  changeRoleSchema,
  createdInvitationSchema,
  createInvitationSchema,
  createOrganizationSchema,
  invitationSchema,
  memberSchema,
  meSchema,
  organizationSchema,
} from '@photobooth/contracts';
import {
  acceptInvitation,
  and,
  asc,
  eq,
  gt,
  isNull,
  isPlatformAdmin,
  membershipsOf,
  schema,
  sql,
  withOrg,
  withoutOrg,
  type Membership,
  type Transaction,
} from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import { operators, users } from '../http/access';
import { randomToken, sha256 } from '../http/crypto';
import { ApiError, conflict, notFound } from '../http/errors';
import { body, createRouter, errors, idParam, ok } from '../http/router';
import { audit } from './audit';

const { invitations, orgMembers, organizations, templates } = schema;

/** Mencegah satu akun membuat banyak organisasi untuk mengulang jatah gratis. */
const MAX_OWNED = 3;
const INVITATION_DAYS = 7;

const presentOrganization = (m: Membership) => ({ id: m.orgId, name: m.orgName, role: m.role });

const presentInvitation = (i: typeof invitations.$inferSelect) => ({
  id: i.id,
  email: i.email,
  role: i.role,
  expiresAt: i.expiresAt.toISOString(),
});

/** Mengunci semua pemilik, supaya dua pemilik tidak bisa saling mencabut pada saat bersamaan. */
async function lockOwners(tx: Transaction): Promise<string[]> {
  const owners = await tx
    .select({ userId: orgMembers.userId })
    .from(orgMembers)
    .where(eq(orgMembers.role, 'owner'))
    .orderBy(asc(orgMembers.userId))
    .for('update');
  return owners.map((o) => o.userId);
}

function assertOwnerRemains(owners: string[], leaving: string) {
  if (owners.length === 1 && owners[0] === leaving) {
    throw conflict('LAST_OWNER', 'Organisasi harus punya minimal satu pemilik.');
  }
}

const userParam = z.object({ userId: z.uuid() });
const tags = ['Akun'];

export const identityRoutes = createRouter()
  .openapi(
    createRoute({
      tags,
      ...users,
      method: 'get',
      path: '/v1/me',
      summary: 'Akun yang sedang masuk dan organisasinya',
      responses: { 200: ok(meSchema), ...errors(401, 403) },
    }),
    async (c) => {
      const { userId, email, twoFactor, memberships, current } = c.var.user;
      const platformAdmin = await withoutOrg(c.var.db, (tx) => isPlatformAdmin(tx, userId));
      return c.json(
        {
          user: { id: userId, email, twoFactor, platformAdmin },
          current: current && presentOrganization(current),
          organizations: memberships.map(presentOrganization),
        },
        200,
      );
    },
  )
  .openapi(
    createRoute({
      tags,
      ...users,
      method: 'post',
      path: '/v1/organizations',
      summary: 'Buat organisasi. Pembuatnya menjadi pemilik',
      request: { body: body(createOrganizationSchema) },
      responses: {
        201: ok(organizationSchema, 'Organisasi dibuat'),
        ...errors(400, 401, 403, 409, 422),
      },
    }),
    async (c) => {
      const { userId, email } = c.var.user;
      const { name } = c.req.valid('json');
      const orgId = uuidv7();
      await withOrg(c.var.db, orgId, async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
        const owned = (await membershipsOf(tx, userId)).filter((m) => m.role === 'owner');
        if (owned.length >= MAX_OWNED) {
          throw conflict('TOO_MANY_ORGANIZATIONS', `Maksimal ${MAX_OWNED} organisasi per akun.`);
        }
        await tx.insert(organizations).values({ id: orgId, name, slug: orgId });
        await tx.insert(orgMembers).values({ orgId, userId, email, role: 'owner' });
        // Template siap pakai, supaya event pertama bisa langsung diterbitkan.
        await tx.insert(templates).values(
          builtinLayouts.map((layout) => ({
            id: uuidv7(),
            orgId,
            layoutId: layout.id,
            name: layout.name,
            texts: defaultTexts(layout.id),
          })),
        );
        await audit(
          tx,
          orgId,
          { type: 'operator', userId, orgId, role: 'owner' },
          'organization.created',
          orgId,
        );
      });
      return c.json({ id: orgId, name, role: 'owner' as const }, 201);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner'),
      method: 'patch',
      path: '/v1/organization',
      summary: 'Ubah nama organisasi',
      request: { body: body(createOrganizationSchema) },
      responses: { 200: ok(organizationSchema), ...errors(400, 401, 403, 422) },
    }),
    async (c) => {
      const { orgId, role } = c.var.operator;
      const { name } = c.req.valid('json');
      await withOrg(c.var.db, orgId, (tx) =>
        tx.update(organizations).set({ name }).where(eq(organizations.id, orgId)),
      );
      return c.json({ id: orgId, name, role }, 200);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin'),
      method: 'get',
      path: '/v1/members',
      summary: 'Anggota organisasi',
      responses: { 200: ok(z.array(memberSchema)), ...errors(401, 403) },
    }),
    async (c) => {
      const rows = await withOrg(c.var.db, c.var.operator.orgId, (tx) =>
        tx.select().from(orgMembers).orderBy(asc(orgMembers.createdAt), asc(orgMembers.userId)),
      );
      return c.json(
        rows.map((m) => ({
          userId: m.userId,
          email: m.email,
          role: m.role,
          joinedAt: m.createdAt.toISOString(),
        })),
        200,
      );
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner'),
      method: 'patch',
      path: '/v1/members/{userId}',
      summary: 'Ubah peran anggota',
      request: { params: userParam, body: body(changeRoleSchema) },
      responses: { 204: { description: 'Diubah' }, ...errors(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { operator } = c.var;
      const { userId } = c.req.valid('param');
      const { role } = c.req.valid('json');
      await withOrg(c.var.db, operator.orgId, async (tx) => {
        const owners = await lockOwners(tx);
        if (role !== 'owner') assertOwnerRemains(owners, userId);
        const changed = await tx
          .update(orgMembers)
          .set({ role })
          .where(eq(orgMembers.userId, userId))
          .returning({ userId: orgMembers.userId });
        if (changed.length === 0) throw notFound('Anggota');
        await audit(tx, operator.orgId, operator, `member.role_${role}`, userId);
      });
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner'),
      method: 'delete',
      path: '/v1/members/{userId}',
      summary: 'Keluarkan anggota. Aksesnya langsung hilang',
      request: { params: userParam },
      responses: { 204: { description: 'Dikeluarkan' }, ...errors(401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { operator } = c.var;
      const { userId } = c.req.valid('param');
      await withOrg(c.var.db, operator.orgId, async (tx) => {
        assertOwnerRemains(await lockOwners(tx), userId);
        const removed = await tx
          .delete(orgMembers)
          .where(eq(orgMembers.userId, userId))
          .returning({ userId: orgMembers.userId });
        if (removed.length === 0) throw notFound('Anggota');
        await audit(tx, operator.orgId, operator, 'member.removed', userId);
      });
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner'),
      method: 'get',
      path: '/v1/invitations',
      summary: 'Undangan yang masih berlaku',
      responses: { 200: ok(z.array(invitationSchema)), ...errors(401, 403) },
    }),
    async (c) => {
      const rows = await withOrg(c.var.db, c.var.operator.orgId, (tx) =>
        tx
          .select()
          .from(invitations)
          .where(and(isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())))
          .orderBy(asc(invitations.createdAt), asc(invitations.id)),
      );
      return c.json(rows.map(presentInvitation), 200);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner'),
      method: 'post',
      path: '/v1/invitations',
      summary: 'Undang anggota. Token hanya ditampilkan sekali',
      request: { body: body(createInvitationSchema) },
      responses: {
        201: ok(createdInvitationSchema, 'Undangan dibuat'),
        ...errors(400, 401, 403, 422),
      },
    }),
    async (c) => {
      const { operator } = c.var;
      const { email, role } = c.req.valid('json');
      const token = randomToken();
      const tokenHash = await sha256(token);
      const invitation = await withOrg(c.var.db, operator.orgId, async (tx) => {
        const [row] = await tx
          .insert(invitations)
          .values({
            id: uuidv7(),
            orgId: operator.orgId,
            email: email.toLowerCase(),
            role,
            tokenHash,
            invitedBy: operator.userId,
            expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
          })
          .returning();
        if (!row) throw new Error('Undangan tidak tersimpan');
        await audit(tx, operator.orgId, operator, 'member.invited', row.id);
        return row;
      });
      return c.json({ ...presentInvitation(invitation), token }, 201);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner'),
      method: 'delete',
      path: '/v1/invitations/{id}',
      summary: 'Batalkan undangan',
      request: { params: idParam },
      responses: { 204: { description: 'Dibatalkan' }, ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const removed = await withOrg(c.var.db, c.var.operator.orgId, (tx) =>
        tx
          .delete(invitations)
          .where(and(eq(invitations.id, id), isNull(invitations.acceptedAt)))
          .returning({ id: invitations.id }),
      );
      if (removed.length === 0) throw notFound('Undangan');
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...users,
      method: 'post',
      path: '/v1/invitations/accept',
      summary: 'Terima undangan dengan akun beremail sama',
      request: { body: body(acceptInvitationSchema) },
      responses: { 200: ok(organizationSchema), ...errors(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const { userId, email } = c.var.user;
      const tokenHash = await sha256(c.req.valid('json').token);
      const organization = await withoutOrg(c.var.db, async (tx) => {
        const accepted = await acceptInvitation(tx, {
          tokenHash,
          userId,
          email,
          auditId: uuidv7(),
        });
        if (accepted.result === 'not_found') throw notFound('Undangan');
        if (accepted.result === 'wrong_email') {
          throw new ApiError(403, 'WRONG_EMAIL', 'Undangan ini untuk alamat email lain.');
        }
        if (accepted.result === 'already_member') {
          throw conflict('ALREADY_MEMBER', 'Akun ini sudah menjadi anggota.');
        }
        return (await membershipsOf(tx, userId)).find((m) => m.orgId === accepted.orgId);
      });
      if (!organization) throw notFound('Organisasi');
      return c.json(presentOrganization(organization), 200);
    },
  );
