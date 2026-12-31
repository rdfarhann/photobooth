import { createRoute } from '@hono/zod-openapi';
import {
  acceptedSchema,
  boothConfigSchema,
  boothDeletionsSchema,
  completedSessionSchema,
  completeSessionSchema,
  createdSessionSchema,
  createSessionSchema,
  FREE_PLAN,
  heartbeatSchema,
  OFFLINE_DAYS,
  type CreateSession,
} from '@photobooth/contracts';
import {
  schema,
  withOrg,
  type Transaction,
  and,
  eq,
  count,
  desc,
  inArray,
  isNull,
} from '@photobooth/db';
import { conflict, notFound } from '../http/errors';
import { boothsOnly } from '../http/access';
import { body, createRouter, errors, idParam, ok } from '../http/router';
import { sniffImage } from '../storage/storage';
import { presentEvent } from './events';
import { usableUntil } from './plan-state';
import { requestDeletion } from './gallery';
import { eventTemplateList, withFrameUrls } from './templates';

const {
  booths,
  deletionRequests,
  eventBooths,
  events,
  eventTemplates,
  organizations,
  photos,
  photoSessions,
  qrAccess,
} = schema;

const DAY = 86_400_000;
/** Booth boleh mengirim sesi yang tertahan sampai 7 hari setelah event berakhir. */
const LATE_DAYS = 7;

const fromBase64Url = (value: string) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

/**
 * Jam laptop booth bisa salah. Waktu di luar rentang wajar tidak dipakai menghitung masa simpan,
 * supaya foto tidak langsung terhapus atau tersimpan terlalu lama.
 */
export function expiryOf(capturedAt: Date, retentionDays: number, now: Date): Date {
  const earliest = now.getTime() - LATE_DAYS * DAY;
  const base = Math.min(Math.max(capturedAt.getTime(), earliest), now.getTime());
  return new Date(base + retentionDays * DAY);
}

/** Foto satuan boleh menyusul; tamu sudah bisa membuka galerinya begitu file lain diterima. */
const isReady = (files: { kind: string; uploadedAt: Date | null }[]) =>
  files.every((f) => f.kind === 'raw' || f.uploadedAt !== null);

/** Pengiriman ulang yang isinya sama mengembalikan sesi yang sudah ada. */
async function findRepeat(
  tx: Transaction,
  input: CreateSession,
  boothId: string,
  hash: Uint8Array,
) {
  const [session] = await tx.select().from(photoSessions).where(eq(photoSessions.id, input.id));
  if (!session) return null;
  const tokens = await tx.select().from(qrAccess).where(eq(qrAccess.sessionId, input.id));
  const same =
    session.boothId === boothId &&
    session.eventId === input.eventId &&
    session.templateId === input.templateId &&
    session.capturedAt.getTime() === Date.parse(input.capturedAt) &&
    tokens.some((t) => sameBytes(t.tokenHash, hash));
  if (!same) throw conflict('SESSION_CONFLICT', 'ID sesi sudah dipakai untuk data yang berbeda.');
  return session;
}

const common = { tags: ['Booth'], ...boothsOnly };

export const boothRoutes = createRouter()
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/booth/config',
      summary: 'Event dan template untuk disimpan di booth',
      responses: { 200: ok(boothConfigSchema), ...errors(401, 403, 404) },
    }),
    async (c) => {
      const { orgId, boothId } = c.var.booth;
      const config = await withOrg(c.var.db, orgId, async (tx) => {
        const [booth] = await tx.select().from(booths).where(eq(booths.id, boothId));
        if (!booth) throw notFound('Booth');
        const eventId = booth.currentEventId;
        const event = eventId ? await presentEvent(tx, eventId) : null;
        const [used] = eventId
          ? await tx
              .select({ total: count() })
              .from(photoSessions)
              .where(eq(photoSessions.eventId, eventId))
          : [];
        const [org] = await tx
          .select({ suspendedAt: organizations.suspendedAt })
          .from(organizations)
          .where(eq(organizations.id, orgId));
        const free = event?.tier === 'free';
        // Sebelum event mulai, booth boleh dicoba tanpa memakai masa aktifnya.
        const trying = event?.plan?.state === 'scheduled';
        return {
          booth: { id: booth.id, name: booth.name },
          event,
          templates: eventId ? await eventTemplateList(tx, eventId) : [],
          limits: {
            maxSessions: free || trying ? FREE_PLAN.sessionsPerEvent : null,
            sessionsUsed: used?.total ?? 0,
            watermark: free,
            limitedUntil: trying ? (event.plan?.startsAt ?? null) : null,
          },
          access: {
            suspended: Boolean(org?.suspendedAt),
            until: event?.plan?.usableUntil ?? null,
            paidUntil: event?.plan?.endsAt ?? null,
            offlineDays: event?.kind === 'booth' ? OFFLINE_DAYS : null,
            serverTime: new Date().toISOString(),
          },
        };
      });
      const templates = await withFrameUrls(c.var.storage, config.templates);
      return c.json({ ...config, templates, galleryUrl: c.var.galleryUrl }, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/booth/heartbeat',
      summary: 'Laporkan keadaan booth',
      request: { body: body(heartbeatSchema) },
      responses: { 204: { description: 'Diterima' }, ...errors(400, 401, 403, 404, 422) },
    }),
    async (c) => {
      const { orgId, boothId } = c.var.booth;
      const health = c.req.valid('json');
      const updated = await withOrg(c.var.db, orgId, (tx) =>
        tx
          .update(booths)
          .set({ health, lastSeenAt: new Date() })
          .where(eq(booths.id, boothId))
          .returning({ id: booths.id }),
      );
      if (updated.length === 0) throw notFound('Booth');
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/booth/sessions',
      summary: 'Daftarkan sesi foto. Aman diulang dengan isi yang sama',
      request: { body: body(createSessionSchema) },
      responses: {
        201: ok(createdSessionSchema, 'Sesi didaftarkan'),
        200: ok(createdSessionSchema, 'Sesi ini sudah terdaftar sebelumnya'),
        ...errors(400, 401, 403, 404, 409, 422),
      },
    }),
    async (c) => {
      const { orgId, boothId } = c.var.booth;
      const input = c.req.valid('json');
      const hash = fromBase64Url(input.qrTokenHash);
      const now = new Date();

      const result = await withOrg(c.var.db, orgId, async (tx) => {
        const repeat = await findRepeat(tx, input, boothId, hash);
        if (repeat) return { session: repeat, created: false };

        const [event] = await tx
          .select({
            status: events.status,
            endsAt: events.endsAt,
            kind: events.kind,
            paidUntil: events.paidUntil,
            days: events.retentionDays,
            tier: events.tier,
          })
          .from(events)
          .innerJoin(
            eventBooths,
            and(eq(eventBooths.eventId, events.id), eq(eventBooths.boothId, boothId)),
          )
          .where(eq(events.id, input.eventId));
        if (!event) throw notFound('Event');
        const last = Math.max(event.endsAt?.getTime() ?? 0, usableUntil(event)?.getTime() ?? 0);
        const tooLate = now.getTime() > last + LATE_DAYS * DAY;
        if (event.status === 'draft' || event.status === 'archived' || tooLate) {
          throw conflict('EVENT_CLOSED', 'Event ini tidak menerima sesi.');
        }
        const [template] = await tx
          .select({ id: eventTemplates.templateId })
          .from(eventTemplates)
          .where(
            and(
              eq(eventTemplates.eventId, input.eventId),
              eq(eventTemplates.templateId, input.templateId),
            ),
          );
        if (!template) throw notFound('Template');

        const capturedAt = new Date(input.capturedAt);
        const days =
          event.tier === 'free' ? Math.min(event.days, FREE_PLAN.retentionDays) : event.days;
        const expiresAt = expiryOf(capturedAt, days, now);
        // ID bisa saja sudah dipakai organisasi lain; barisnya tidak terlihat, tetapi tetap bentrok.
        const [session] = await tx
          .insert(photoSessions)
          .values({
            id: input.id,
            orgId,
            eventId: input.eventId,
            boothId,
            templateId: input.templateId,
            templateVersion: input.templateVersion,
            consentVersion: input.consent.version,
            galleryOptIn: input.consent.galleryOptIn,
            capturedAt,
            expiresAt,
          })
          .onConflictDoNothing()
          .returning();
        if (!session) {
          // Dua pengiriman bersamaan: yang kalah membaca hasil yang menang.
          const winner = await findRepeat(tx, input, boothId, hash);
          if (winner) return { session: winner, created: false };
          throw conflict('SESSION_CONFLICT', 'ID sesi sudah dipakai untuk data yang berbeda.');
        }
        const folder = `org/${orgId}/event/${input.eventId}/session/${input.id}`;
        const added = await tx
          .insert(photos)
          .values(
            input.files.map((f) => ({
              id: f.id,
              orgId,
              sessionId: input.id,
              kind: f.kind,
              slotIndex: f.kind === 'raw' ? f.slotIndex : null,
              storageKey: `${folder}/${f.id}.${f.contentType === 'image/webp' ? 'webp' : 'jpg'}`,
              contentType: f.contentType,
              bytes: f.bytes,
            })),
          )
          .onConflictDoNothing()
          .returning({ id: photos.id });
        const token = await tx
          .insert(qrAccess)
          .values({ tokenHash: hash, orgId, sessionId: input.id, expiresAt })
          .onConflictDoNothing()
          .returning({ sessionId: qrAccess.sessionId });
        if (added.length !== input.files.length || token.length === 0) {
          throw conflict('SESSION_CONFLICT', 'ID foto atau token sudah dipakai sesi lain.');
        }
        return { session, created: true };
      });

      const { id, status, expiresAt } = result.session;
      const receiving = status === 'uploading' || status === 'ready';
      const waiting = receiving
        ? await withOrg(c.var.db, orgId, (tx) =>
            tx
              .select()
              .from(photos)
              .where(and(eq(photos.sessionId, id), isNull(photos.uploadedAt))),
          )
        : [];
      const uploads = await Promise.all(
        waiting.map(async ({ id: fileId, contentType, bytes, storageKey }) => ({
          id: fileId,
          ...(await c.var.storage.uploadUrl(storageKey, { contentType, bytes })),
        })),
      );
      return c.json(
        { id, status, expiresAt: expiresAt.toISOString(), uploads },
        result.created ? 201 : 200,
      );
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/booth/sessions/{id}/complete',
      summary: 'Periksa file yang sudah dikirim',
      description:
        'Boleh dipanggil berkali-kali. File yang belum ada atau isinya tidak cocok tidak ikut di `received`.',
      request: { params: idParam, body: body(completeSessionSchema) },
      responses: { 200: ok(completedSessionSchema), ...errors(400, 401, 403, 404, 422) },
    }),
    async (c) => {
      const { orgId, boothId } = c.var.booth;
      const { id } = c.req.valid('param');
      const asked = c.req.valid('json').files;
      const own = and(eq(photoSessions.id, id), eq(photoSessions.boothId, boothId));

      const files = await withOrg(c.var.db, orgId, async (tx) => {
        const [session] = await tx.select().from(photoSessions).where(own);
        if (!session) throw notFound('Sesi');
        return tx.select().from(photos).where(eq(photos.sessionId, id));
      });
      const checked = await Promise.all(
        files
          .filter((f) => asked.includes(f.id) && !f.uploadedAt)
          .map(async (f) => {
            const stored = await c.var.storage.inspect(f.storageKey);
            const valid = stored?.bytes === f.bytes && sniffImage(stored.head) === f.contentType;
            return valid ? [f.id] : [];
          }),
      );
      const arrived = checked.flat();

      const result = await withOrg(c.var.db, orgId, async (tx) => {
        // Dikunci supaya permintaan hapus yang datang bersamaan tidak tertimpa menjadi `ready`.
        const [session] = await tx.select().from(photoSessions).where(own).for('update');
        if (!session) throw notFound('Sesi');
        if (session.status !== 'uploading' && session.status !== 'ready') {
          return { status: session.status, received: [] };
        }
        if (arrived.length > 0) {
          await tx
            .update(photos)
            .set({ uploadedAt: new Date() })
            .where(and(eq(photos.sessionId, id), inArray(photos.id, arrived)));
        }
        const now = await tx.select().from(photos).where(eq(photos.sessionId, id));
        const ready = session.status === 'ready' || isReady(now);
        if (ready && session.status === 'uploading') {
          await tx.update(photoSessions).set({ status: 'ready' }).where(own);
        }
        return {
          status: ready ? ('ready' as const) : ('uploading' as const),
          received: now.filter((f) => f.uploadedAt).map((f) => f.id),
        };
      });
      return c.json(result, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'get',
      path: '/v1/booth/deletions',
      summary: 'Sesi booth ini yang sudah dihapus, supaya salinan di laptop ikut dihapus',
      responses: { 200: ok(boothDeletionsSchema), ...errors(401, 403) },
    }),
    async (c) => {
      const { orgId, boothId } = c.var.booth;
      const rows = await withOrg(c.var.db, orgId, (tx) =>
        tx
          .select({ id: photoSessions.id })
          .from(photoSessions)
          .innerJoin(deletionRequests, eq(deletionRequests.sessionId, photoSessions.id))
          .where(eq(photoSessions.boothId, boothId))
          .orderBy(desc(deletionRequests.requestedAt))
          .limit(500),
      );
      return c.json({ sessionIds: rows.map((r) => r.id) }, 200);
    },
  )
  .openapi(
    createRoute({
      ...common,
      method: 'post',
      path: '/v1/booth/sessions/{id}/deletion',
      summary: 'Operator menghapus sesi dari panel booth',
      request: { params: idParam },
      responses: { 202: ok(acceptedSchema, 'Dijadwalkan'), ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const { booth } = c.var;
      const { id } = c.req.valid('param');
      await withOrg(c.var.db, booth.orgId, async (tx) => {
        const [own] = await tx
          .select({ id: photoSessions.id })
          .from(photoSessions)
          .where(and(eq(photoSessions.id, id), eq(photoSessions.boothId, booth.boothId)));
        if (!own) throw notFound('Sesi');
        await requestDeletion(tx, booth.orgId, id, booth);
      });
      return c.json({ status: 'deleting' as const }, 202);
    },
  );
