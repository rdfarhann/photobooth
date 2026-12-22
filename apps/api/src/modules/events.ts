import { createRoute, z } from '@hono/zod-openapi';
import {
  activateEventSchema,
  activationSchema,
  createEventSchema,
  duplicateEventSchema,
  eventSchema,
  page,
  setEventTemplatesSchema,
  updateEventSchema,
} from '@photobooth/contracts';
import {
  activateEvent,
  schema,
  withOrg,
  withoutOrg,
  type Transaction,
  and,
  asc,
  desc,
  eq,
  inArray,
  sql,
} from '@photobooth/db';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { ApiError, conflict, forbidden, notFound } from '../http/errors';
import { requireOperator, requirePlatformAdmin } from '../http/identity';
import { decodeCursor, pageQuery, toPage } from '../http/paging';
import { body, createRouter, errors, idParam, ok, operatorAuth } from '../http/router';
import { audit } from './audit';

const { events, eventTemplates, activations, galleries, templates } = schema;
type EventRow = typeof events.$inferSelect;

async function present(tx: Transaction, rows: EventRow[]) {
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];
  const links = await tx
    .select()
    .from(eventTemplates)
    .where(inArray(eventTemplates.eventId, ids))
    .orderBy(asc(eventTemplates.sortOrder));
  const requests = await tx
    .select({ eventId: activations.eventId })
    .from(activations)
    .where(inArray(activations.eventId, ids));
  const requested = new Set(requests.map((r) => r.eventId));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    timezone: r.timezone,
    retentionDays: r.retentionDays,
    maxRetakes: r.maxRetakes,
    shareRawPhotos: r.shareRawPhotos,
    branding: r.branding,
    status: r.status,
    tier: r.tier,
    activationRequested: requested.has(r.id),
    templateIds: links.filter((l) => l.eventId === r.id).map((l) => l.templateId),
  }));
}

/** Mengunci baris, supaya dua perubahan bersamaan tidak saling menimpa. */
async function lockEvent(tx: Transaction, id: string): Promise<EventRow> {
  const [event] = await tx.select().from(events).where(eq(events.id, id)).for('update');
  if (!event) throw notFound('Event');
  return event;
}

export async function presentEvent(tx: Transaction, id: string) {
  const [event] = await present(tx, await tx.select().from(events).where(eq(events.id, id)));
  if (!event) throw notFound('Event');
  return event;
}

async function insertEvent(tx: Transaction, row: typeof events.$inferInsert) {
  await tx.insert(events).values(row);
  // Slug acak: galeri bersama tidak boleh bisa ditebak dari nama event.
  await tx
    .insert(galleries)
    .values({ eventId: row.id, orgId: row.orgId, slug: uuidv4().replaceAll('-', '') });
}

function assertEditable(event: EventRow) {
  if (event.status === 'archived') {
    throw conflict('EVENT_ARCHIVED', 'Event sudah diarsipkan dan tidak bisa diubah.');
  }
}

const one = { 200: ok(eventSchema), ...errors(401, 403, 404, 409, 422) };
const common = { tags: ['Event'], security: operatorAuth };

export const eventRoutes = createRouter()
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/events',
      summary: 'Daftar event, terbaru lebih dulu',
      request: { query: pageQuery },
      responses: { 200: ok(page(eventSchema)), ...errors(401, 403, 422) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin', 'staff');
      const { cursor, limit } = c.req.valid('query');
      const after = decodeCursor(cursor);
      const result = await withOrg(c.var.db, orgId, async (tx) => {
        const rows = await tx
          .select()
          .from(events)
          .where(
            and(
              eq(events.orgId, orgId),
              after
                ? sql`(${events.startsAt}, ${events.id}) < (${after.at.toISOString()}::timestamptz, ${after.id}::uuid)`
                : undefined,
            ),
          )
          .orderBy(desc(events.startsAt), desc(events.id))
          .limit(limit + 1);
        const { items, nextCursor } = toPage(rows, limit, (r) => r.startsAt);
        return { items: await present(tx, items), nextCursor };
      });
      return c.json(result, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/events',
      summary: 'Buat event',
      request: { body: body(createEventSchema) },
      responses: { 201: ok(eventSchema, 'Event dibuat'), ...errors(400, 401, 403, 422) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin');
      const input = c.req.valid('json');
      const id = uuidv7();
      const event = await withOrg(c.var.db, orgId, async (tx) => {
        await insertEvent(tx, {
          ...input,
          branding: input.branding as EventRow['branding'],
          id,
          orgId,
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
        });
        return presentEvent(tx, id);
      });
      return c.json(event, 201);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/events/{id}',
      summary: 'Detail event',
      request: { params: idParam },
      responses: { 200: ok(eventSchema), ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin', 'staff');
      const { id } = c.req.valid('param');
      return c.json(await withOrg(c.var.db, orgId, (tx) => presentEvent(tx, id)), 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'patch',
      path: '/v1/events/{id}',
      summary: 'Ubah event',
      request: { params: idParam, body: body(updateEventSchema) },
      responses: { ...one, ...errors(400) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin');
      const { id } = c.req.valid('param');
      const { startsAt, endsAt, branding, ...rest } = c.req.valid('json');
      const event = await withOrg(c.var.db, orgId, async (tx) => {
        const current = await lockEvent(tx, id);
        assertEditable(current);
        const next = {
          startsAt: startsAt ? new Date(startsAt) : current.startsAt,
          endsAt: endsAt ? new Date(endsAt) : current.endsAt,
        };
        if (next.endsAt <= next.startsAt) {
          throw new ApiError(422, 'VALIDATION_FAILED', 'Waktu selesai harus setelah mulai.');
        }
        const changes = Object.fromEntries(
          Object.entries({ ...rest, ...next, branding }).filter(([, v]) => v !== undefined),
        );
        await tx.update(events).set(changes).where(eq(events.id, id));
        return presentEvent(tx, id);
      });
      return c.json(event, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'put',
      path: '/v1/events/{id}/templates',
      summary: 'Tentukan template yang ditawarkan ke tamu, sesuai urutan',
      request: { params: idParam, body: body(setEventTemplatesSchema) },
      responses: { ...one, ...errors(400) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin');
      const { id } = c.req.valid('param');
      const { templateIds } = c.req.valid('json');
      const event = await withOrg(c.var.db, orgId, async (tx) => {
        assertEditable(await lockEvent(tx, id));
        const found = await tx
          .select({ id: templates.id })
          .from(templates)
          .where(inArray(templates.id, templateIds));
        if (found.length !== templateIds.length) throw notFound('Template');
        await tx.delete(eventTemplates).where(eq(eventTemplates.eventId, id));
        await tx.insert(eventTemplates).values(
          templateIds.map((templateId, sortOrder) => ({
            orgId,
            eventId: id,
            templateId,
            sortOrder,
          })),
        );
        return presentEvent(tx, id);
      });
      return c.json(event, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/events/{id}/publish',
      summary: 'Siapkan event untuk dihubungkan dengan booth',
      request: { params: idParam },
      responses: one,
    }),
    async (c) => {
      const operator = requireOperator(c.var.identity, 'owner', 'admin');
      const { id } = c.req.valid('param');
      const event = await withOrg(c.var.db, operator.orgId, async (tx) => {
        const current = await lockEvent(tx, id);
        if (current.status !== 'draft') {
          throw conflict('EVENT_NOT_DRAFT', 'Hanya event berstatus draft yang bisa diterbitkan.');
        }
        const [link] = await tx
          .select({ id: eventTemplates.templateId })
          .from(eventTemplates)
          .where(eq(eventTemplates.eventId, id))
          .limit(1);
        if (!link) throw conflict('EVENT_WITHOUT_TEMPLATE', 'Pilih minimal satu template dulu.');
        await tx.update(events).set({ status: 'published' }).where(eq(events.id, id));
        await audit(tx, operator.orgId, operator, 'event.published', id);
        return presentEvent(tx, id);
      });
      return c.json(event, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/events/{id}/duplicate',
      summary: 'Salin pengaturan dan template ke event baru',
      request: { params: idParam, body: body(duplicateEventSchema) },
      responses: { 201: ok(eventSchema, 'Event dibuat'), ...errors(400, 401, 403, 404, 422) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin');
      const source = c.req.valid('param').id;
      const { startsAt, endsAt, name } = c.req.valid('json');
      const id = uuidv7();
      const event = await withOrg(c.var.db, orgId, async (tx) => {
        const original = await lockEvent(tx, source);
        await insertEvent(tx, {
          ...original,
          id,
          createdAt: new Date(),
          name: name ?? original.name,
          // Pembayaran dan status tidak ikut tersalin.
          status: 'draft',
          tier: 'free',
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
        });
        const links = await tx
          .select()
          .from(eventTemplates)
          .where(eq(eventTemplates.eventId, source));
        if (links.length > 0) {
          await tx.insert(eventTemplates).values(links.map((l) => ({ ...l, eventId: id })));
        }
        return presentEvent(tx, id);
      });
      return c.json(event, 201);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/events/{id}/activation-request',
      summary: 'Ajukan event berbayar. Aman diulang',
      request: { params: idParam },
      responses: one,
    }),
    async (c) => {
      const operator = requireOperator(c.var.identity, 'owner', 'admin');
      const { orgId } = operator;
      const { id } = c.req.valid('param');
      const event = await withOrg(c.var.db, orgId, async (tx) => {
        const current = await lockEvent(tx, id);
        assertEditable(current);
        if (current.tier === 'paid') throw conflict('EVENT_ALREADY_PAID', 'Event sudah aktif.');
        const added = await tx
          .insert(activations)
          .values({ eventId: id, orgId, requestedBy: operator.userId })
          .onConflictDoNothing()
          .returning({ id: activations.eventId });
        if (added.length > 0) await audit(tx, orgId, operator, 'event.activation_requested', id);
        return presentEvent(tx, id);
      });
      return c.json(event, 200);
    },
  )
  .openapi(
    createRoute({
      tags: ['Admin'],
      security: operatorAuth,
      method: 'post',
      path: '/v1/admin/activations/{eventId}',
      summary: 'Aktifkan event berbayar setelah pembayaran dicek',
      request: { params: z.object({ eventId: z.uuid() }), body: body(activateEventSchema) },
      responses: { 200: ok(activationSchema), ...errors(400, 401, 403, 404, 409, 422) },
    }),
    async (c) => {
      const admin = requirePlatformAdmin(c.var.identity);
      const { eventId } = c.req.valid('param');
      const { paymentReference } = c.req.valid('json');
      const result = await withoutOrg(c.var.db, (tx) =>
        activateEvent(tx, {
          eventId,
          adminId: admin.userId,
          reference: paymentReference,
          auditId: uuidv7(),
        }),
      );
      if (result === 'forbidden') throw forbidden();
      if (result === 'not_found') throw notFound('Event');
      if (result === 'already_active') throw conflict('EVENT_ALREADY_PAID', 'Event sudah aktif.');
      return c.json({ eventId, tier: 'paid' as const, paymentReference }, 200);
    },
  );
