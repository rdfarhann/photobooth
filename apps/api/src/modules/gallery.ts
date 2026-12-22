import { createRoute, z } from '@hono/zod-openapi';
import {
  acceptedSchema,
  deletionRequestSchema,
  guestSessionSchema,
  page,
  processingSchema,
  sessionSchema,
} from '@photobooth/contracts';
import {
  resolveQr,
  schema,
  withOrg,
  withoutOrg,
  type Database,
  type Transaction,
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  sql,
} from '@photobooth/db';
import { notFound } from '../http/errors';
import { requireOperator, type Identity } from '../http/identity';
import { decodeCursor, pageQuery, toPage } from '../http/paging';
import { body, createRouter, errors, idParam, ok, operatorAuth } from '../http/router';
import { audit } from './audit';
import { presentEvent } from './events';

const { deletionRequests, events, photos, photoSessions, qrAccess } = schema;

const tokenParam = z.object({ token: z.string().min(1).max(200) });

async function findGuest(db: Database, token: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const found = await withoutOrg(db, (tx) => resolveQr(tx, new Uint8Array(hash)));
  // Pesan yang sama untuk token salah, dicabut, dan kedaluwarsa.
  if (!found) throw notFound('Foto');
  return found;
}

/** Tautan langsung mati; file dan barisnya dibersihkan job penghapusan di fase 6. */
async function requestDeletion(
  tx: Transaction,
  orgId: string,
  sessionId: string,
  actor: Identity | { type: 'guest' },
  reason?: string,
) {
  const [session] = await tx
    .select({ status: photoSessions.status })
    .from(photoSessions)
    .where(eq(photoSessions.id, sessionId))
    .for('update');
  if (!session || session.status === 'deleted') throw notFound('Sesi');
  if (session.status === 'deleting') return;
  await tx.update(photoSessions).set({ status: 'deleting' }).where(eq(photoSessions.id, sessionId));
  await tx.update(qrAccess).set({ revokedAt: new Date() }).where(eq(qrAccess.sessionId, sessionId));
  await tx.insert(deletionRequests).values({
    sessionId,
    orgId,
    requestedBy: actor.type === 'guest' ? 'guest' : 'operator',
    reason: reason ?? null,
  });
  await audit(tx, orgId, actor, 'session.deletion_requested', sessionId);
}

export const galleryRoutes = createRouter()
  .openapi(
    createRoute({
      tags: ['Galeri'],
      security: operatorAuth,
      method: 'get',
      path: '/v1/events/{id}/sessions',
      summary: 'Sesi dalam satu event, terbaru lebih dulu',
      request: { params: idParam, query: pageQuery },
      responses: { 200: ok(page(sessionSchema)), ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const { orgId } = requireOperator(c.var.identity, 'owner', 'admin', 'staff');
      const { id } = c.req.valid('param');
      const { cursor, limit } = c.req.valid('query');
      const after = decodeCursor(cursor);
      const result = await withOrg(c.var.db, orgId, async (tx) => {
        await presentEvent(tx, id);
        const rows = await tx
          .select()
          .from(photoSessions)
          .where(
            and(
              eq(photoSessions.eventId, id),
              inArray(photoSessions.status, ['uploading', 'ready']),
              after
                ? sql`(${photoSessions.capturedAt}, ${photoSessions.id}) < (${after.at.toISOString()}::timestamptz, ${after.id}::uuid)`
                : undefined,
            ),
          )
          .orderBy(desc(photoSessions.capturedAt), desc(photoSessions.id))
          .limit(limit + 1);
        const { items, nextCursor } = toPage(rows, limit, (r) => r.capturedAt);
        const counts = items.length
          ? await tx
              .select({ id: photos.sessionId, total: count() })
              .from(photos)
              .where(
                inArray(
                  photos.sessionId,
                  items.map((s) => s.id),
                ),
              )
              .groupBy(photos.sessionId)
          : [];
        return {
          items: items.map((s) => ({
            id: s.id,
            status: s.status,
            capturedAt: s.capturedAt.toISOString(),
            expiresAt: s.expiresAt.toISOString(),
            galleryOptIn: s.galleryOptIn,
            photoCount: counts.find((x) => x.id === s.id)?.total ?? 0,
          })),
          nextCursor,
        };
      });
      return c.json(result, 200);
    },
  )
  .openapi(
    createRoute({
      tags: ['Galeri'],
      security: operatorAuth,
      method: 'delete',
      path: '/v1/sessions/{id}',
      summary: 'Hapus sesi. Tautan QR langsung mati',
      request: { params: idParam },
      responses: { 202: ok(acceptedSchema, 'Dijadwalkan'), ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const operator = requireOperator(c.var.identity, 'owner', 'admin');
      const { id } = c.req.valid('param');
      await withOrg(c.var.db, operator.orgId, (tx) =>
        requestDeletion(tx, operator.orgId, id, operator),
      );
      return c.json({ status: 'deleting' as const }, 202);
    },
  )
  .openapi(
    createRoute({
      tags: ['Tamu'],
      method: 'get',
      path: '/v1/g/{token}',
      summary: 'Buka foto dari QR',
      request: { params: tokenParam },
      responses: {
        200: ok(guestSessionSchema, 'Foto siap'),
        202: ok(processingSchema, 'Foto masih dikirim booth'),
        ...errors(404, 422),
      },
    }),
    async (c) => {
      const guest = await findGuest(c.var.db, c.req.valid('param').token);
      c.header('Cache-Control', 'private, no-store');
      const found = await withOrg(c.var.db, guest.orgId, async (tx) => {
        const [session] = await tx
          .select({
            status: photoSessions.status,
            capturedAt: photoSessions.capturedAt,
            expiresAt: photoSessions.expiresAt,
            eventName: events.name,
            shareRaw: events.shareRawPhotos,
          })
          .from(photoSessions)
          .innerJoin(events, eq(events.id, photoSessions.eventId))
          .where(eq(photoSessions.id, guest.sessionId));
        if (!session || session.status === 'deleting' || session.status === 'deleted') {
          throw notFound('Foto');
        }
        if (session.status === 'uploading') return null;
        const files = await tx
          .select({ id: photos.id, kind: photos.kind, slotIndex: photos.slotIndex })
          .from(photos)
          .where(eq(photos.sessionId, guest.sessionId))
          .orderBy(asc(photos.kind), asc(photos.slotIndex));
        return {
          status: 'ready' as const,
          eventName: session.eventName,
          capturedAt: session.capturedAt.toISOString(),
          expiresAt: session.expiresAt.toISOString(),
          photos: files.filter((f) => session.shareRaw || f.kind !== 'raw'),
        };
      });
      return found ? c.json(found, 200) : c.json({ status: 'processing' as const }, 202);
    },
  )
  .openapi(
    createRoute({
      tags: ['Tamu'],
      method: 'post',
      path: '/v1/g/{token}/deletion',
      summary: 'Tamu meminta fotonya dihapus',
      request: { params: tokenParam, body: body(deletionRequestSchema) },
      responses: { 202: ok(acceptedSchema, 'Dijadwalkan'), ...errors(400, 404, 422) },
    }),
    async (c) => {
      const guest = await findGuest(c.var.db, c.req.valid('param').token);
      const { reason } = c.req.valid('json');
      await withOrg(c.var.db, guest.orgId, (tx) =>
        requestDeletion(tx, guest.orgId, guest.sessionId, { type: 'guest' }, reason),
      );
      return c.json({ status: 'deleting' as const }, 202);
    },
  );
