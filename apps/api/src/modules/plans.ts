import { createRoute, z } from '@hono/zod-openapi';
import { createOrderSchema, orderSchema, planSchema, summarySchema } from '@photobooth/contracts';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  schema,
  sql,
  withOrg,
  withoutOrg,
  type Transaction,
} from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import { operators, users } from '../http/access';
import { conflict, notFound } from '../http/errors';
import { body, createRouter, errors, idParam, ok } from '../http/router';
import { audit } from './audit';

const { booths, events, orders, organizations, photos, photoSessions, plans } = schema;
const DAY = 86_400_000;
const ONLINE_MS = 3 * 60_000;
/** Paket yang habis lebih lama dari ini tidak ditampilkan lagi di Ringkasan. */
const REMIND_DAYS = 14;

export const presentPlan = (p: typeof plans.$inferSelect) => ({
  id: p.id,
  name: p.name,
  kind: p.kind,
  price: p.price,
  days: p.days,
  devices: p.devices,
  offered: p.offered,
});

const orderList = (tx: Transaction, where?: ReturnType<typeof eq>) =>
  tx
    .select({ order: orders, eventName: events.name })
    .from(orders)
    .innerJoin(events, eq(events.id, orders.eventId))
    .where(where)
    .orderBy(desc(orders.requestedAt), desc(orders.id))
    .limit(100)
    .then((rows) =>
      rows.map(({ order: o, eventName }) => ({
        id: o.id,
        eventId: o.eventId,
        eventName,
        planName: o.planName,
        price: o.price,
        days: o.days,
        status: o.status,
        requestedAt: o.requestedAt.toISOString(),
        decidedAt: o.decidedAt?.toISOString() ?? null,
        startsAt: o.startsAt?.toISOString() ?? null,
        endsAt: o.endsAt?.toISOString() ?? null,
        note: o.note,
      })),
    );

const tags = ['Paket'];

export const planRoutes = createRouter()
  .openapi(
    createRoute({
      tags,
      ...users,
      method: 'get',
      path: '/v1/plans',
      summary: 'Semua paket dan harganya',
      responses: { 200: ok(z.array(planSchema)), ...errors(401, 403) },
    }),
    async (c) => {
      const found = await withoutOrg(c.var.db, (tx) =>
        tx.select().from(plans).orderBy(asc(plans.sortOrder)),
      );
      return c.json(found.map(presentPlan), 200);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin'),
      method: 'get',
      path: '/v1/orders',
      summary: 'Riwayat pengajuan paket, terbaru lebih dulu',
      responses: { 200: ok(z.array(orderSchema)), ...errors(401, 403) },
    }),
    async (c) => c.json(await withOrg(c.var.db, c.var.operator.orgId, (tx) => orderList(tx)), 200),
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin'),
      method: 'post',
      path: '/v1/events/{id}/orders',
      summary: 'Ajukan paket baru atau perpanjangan',
      description: 'Pengajuan yang belum diperiksa diganti, jadi aman diulang.',
      request: { params: idParam, body: body(createOrderSchema) },
      responses: {
        201: ok(orderSchema, 'Menunggu diperiksa'),
        ...errors(400, 401, 403, 404, 409, 422),
      },
    }),
    async (c) => {
      const { operator } = c.var;
      const { orgId } = operator;
      const eventId = c.req.valid('param').id;
      const { planId } = c.req.valid('json');
      const order = await withOrg(c.var.db, orgId, async (tx) => {
        const [event] = await tx.select().from(events).where(eq(events.id, eventId)).for('update');
        if (!event) throw notFound('Event');
        if (event.status === 'archived') {
          throw conflict('EVENT_ARCHIVED', 'Event sudah diarsipkan dan tidak bisa diubah.');
        }
        const [plan] = await tx.select().from(plans).where(eq(plans.id, planId));
        if (!plan?.offered) throw notFound('Paket');
        if (plan.kind !== event.kind) {
          throw conflict(
            'WRONG_PLAN',
            event.kind === 'booth'
              ? 'Booth tetap memakai paket Bulanan atau Tahunan.'
              : 'Event memakai paket Event Pass.',
          );
        }
        if (event.endsAt) {
          if (event.endsAt.getTime() <= Date.now()) {
            throw conflict('EVENT_ENDED', 'Event ini sudah selesai.');
          }
          // Perpanjangan menyambung paket lama, jadi yang dihitung hanya sisa eventnya.
          const from = event.paidUntil ?? event.startsAt;
          if (event.endsAt.getTime() - from.getTime() > plan.days * DAY) {
            throw conflict(
              'PLAN_TOO_SHORT',
              `Event ini lebih lama dari ${plan.days} hari. Pilih paket yang lebih panjang.`,
            );
          }
        }
        const copy = {
          planId,
          planName: plan.name,
          price: plan.price,
          days: plan.days,
          devices: plan.devices,
          requestedBy: operator.userId,
          requestedAt: new Date(),
        };
        const [saved] = await tx
          .insert(orders)
          .values({ id: uuidv7(), orgId, eventId, ...copy })
          .onConflictDoUpdate({
            target: orders.eventId,
            targetWhere: sql`status = 'requested'`,
            set: copy,
          })
          .returning({ id: orders.id });
        if (!saved) throw notFound('Pengajuan');
        await audit(tx, orgId, operator, 'order.requested', eventId, plan.name);
        const [presented] = await orderList(tx, eq(orders.id, saved.id));
        if (!presented) throw notFound('Pengajuan');
        return presented;
      });
      return c.json(order, 201);
    },
  )
  .openapi(
    createRoute({
      tags: ['Ringkasan'],
      ...operators('owner', 'admin', 'staff'),
      method: 'get',
      path: '/v1/summary',
      summary: 'Angka untuk halaman depan dashboard',
      responses: { 200: ok(summarySchema), ...errors(401, 403) },
    }),
    async (c) => {
      const { orgId } = c.var.operator;
      const result = await withOrg(c.var.db, orgId, async (tx) => {
        const now = Date.now();
        const [org] = await tx
          .select({ at: organizations.suspendedAt, reason: organizations.suspendedReason })
          .from(organizations)
          .where(eq(organizations.id, orgId));

        const day = sql<string>`to_char(${photoSessions.capturedAt} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`;
        const byDay = await tx
          .select({ day, total: sql<number>`count(*)::int` })
          .from(photoSessions)
          .where(sql`${photoSessions.capturedAt} > now() - interval '8 days'`)
          .groupBy(sql`1`);
        const totals = new Map(byDay.map((d) => [d.day, d.total]));
        // Asia/Jakarta selalu UTC+7.
        const sessionsByDay = Array.from({ length: 7 }, (_, i) => {
          const key = new Date(now + 7 * 3_600_000 - (6 - i) * DAY).toISOString().slice(0, 10);
          return { day: key, total: totals.get(key) ?? 0 };
        });

        const [files] = await tx
          .select({
            total: sql<number>`count(*)::int`,
            sent: sql<number>`count(${photos.uploadedAt})::int`,
          })
          .from(photos)
          .innerJoin(photoSessions, eq(photoSessions.id, photos.sessionId))
          .where(
            and(
              inArray(photoSessions.status, ['uploading', 'ready']),
              sql`${photoSessions.capturedAt} > now() - interval '30 days'`,
            ),
          );

        const machines = await tx
          .select({ seen: booths.lastSeenAt })
          .from(booths)
          .where(and(isNull(booths.revokedAt), sql`${booths.currentEventId} is not null`));

        const running = await tx
          .select({
            id: events.id,
            name: events.name,
            kind: events.kind,
            startsAt: events.startsAt,
            timezone: events.timezone,
            sessions: sql<number>`(select count(*)::int from app.photo_sessions s where s.event_id = ${events.id})`,
          })
          .from(events)
          .where(
            and(
              inArray(events.status, ['draft', 'published', 'live']),
              sql`(${events.endsAt} is null or ${events.endsAt} > now())`,
            ),
          )
          .orderBy(asc(events.startsAt), asc(events.id))
          .limit(6);

        const expiring = await tx
          .select({
            eventId: events.id,
            eventName: events.name,
            planName: plans.name,
            endsAt: events.paidUntil,
          })
          .from(events)
          .innerJoin(plans, eq(plans.id, events.planId))
          .where(
            and(
              eq(events.kind, 'booth'),
              sql`${events.paidUntil} between now() - make_interval(days => ${REMIND_DAYS}::int) and now() + interval '7 days'`,
            ),
          )
          .orderBy(asc(events.paidUntil))
          .limit(6);

        return {
          suspended: org?.at ? (org.reason ?? 'Hubungi sawostudio.') : null,
          sessionsToday: sessionsByDay.at(-1)?.total ?? 0,
          sessionsByDay,
          photosTotal: files?.total ?? 0,
          photosSent: files?.sent ?? 0,
          boothsOnline: machines.filter((b) => b.seen && now - b.seen.getTime() < ONLINE_MS).length,
          boothsTotal: machines.length,
          events: running.map((e) => ({ ...e, startsAt: e.startsAt.toISOString() })),
          plans: expiring.flatMap((e) =>
            e.endsAt ? [{ ...e, endsAt: e.endsAt.toISOString() }] : [],
          ),
        };
      });
      return c.json(result, 200);
    },
  );
