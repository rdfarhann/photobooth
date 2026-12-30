import { createRoute, z } from '@hono/zod-openapi';
import {
  eventGallerySchema,
  PAIRING_ALPHABET,
  sharedGallerySchema,
  updateGallerySchema,
} from '@photobooth/contracts';
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  resolveGallery,
  schema,
  sql,
  withOrg,
  withoutOrg,
} from '@photobooth/db';
import { operators } from '../http/access';
import { randomCode, sha256 } from '../http/crypto';
import { ApiError, notFound } from '../http/errors';
import { decodeCursor, pageQuery, toPage } from '../http/paging';
import { countWrongGuess } from '../http/rate-limit';
import { body, createRouter, errors, idParam, ok } from '../http/router';
import { audit } from './audit';
import { presentEvent } from './events';

const { galleries, photos, photoSessions } = schema;

/**
 * Kode dibuat server, 40 bit acak, jadi hash biasa cukup: menebaknya tidak masuk akal, dan kodenya
 * tidak pernah sama dengan kata sandi orang.
 */
const hashCode = async (slug: string, code: string) => {
  const bytes = await sha256(`${slug}:${code.toUpperCase().replace(/[\s-]/g, '')}`);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

const tags = ['Galeri'];
const path = '/v1/events/{id}/gallery';

export const sharedGalleryRoutes = createRouter()
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin', 'staff'),
      method: 'get',
      path,
      summary: 'Pengaturan galeri bersama',
      request: { params: idParam },
      responses: {
        200: ok(z.union([eventGallerySchema, z.null()]), 'Null bila belum pernah dibuka'),
        ...errors(401, 403, 404, 422),
      },
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const [gallery] = await withOrg(c.var.db, c.var.operator.orgId, async (tx) => {
        await presentEvent(tx, id);
        return tx.select().from(galleries).where(eq(galleries.eventId, id));
      });
      if (!gallery) return c.json(null, 200);
      const url = `${c.var.galleryUrl}/e/${gallery.slug}`;
      return c.json({ visibility: gallery.visibility, url, code: null }, 200);
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin'),
      method: 'put',
      path,
      summary: 'Buka, kunci dengan kode, atau tutup galeri bersama',
      request: { params: idParam, body: body(updateGallerySchema) },
      responses: { 200: ok(eventGallerySchema), ...errors(400, 401, 403, 404, 422) },
    }),
    async (c) => {
      const { operator } = c.var;
      const { id } = c.req.valid('param');
      const { visibility, newCode } = c.req.valid('json');
      const result = await withOrg(c.var.db, operator.orgId, async (tx) => {
        await presentEvent(tx, id);
        await tx
          .insert(galleries)
          .values({
            eventId: id,
            orgId: operator.orgId,
            slug: randomCode(PAIRING_ALPHABET, 12).toLowerCase(),
          })
          .onConflictDoNothing();
        const [gallery] = await tx
          .select()
          .from(galleries)
          .where(eq(galleries.eventId, id))
          .for('update');
        if (!gallery) throw notFound('Galeri');
        const needsCode = visibility === 'passcode' && (newCode || !gallery.passcodeHash);
        const code = needsCode ? randomCode(PAIRING_ALPHABET, 8) : null;
        const passcodeHash = code ? await hashCode(gallery.slug, code) : gallery.passcodeHash;
        await tx
          .update(galleries)
          .set({ visibility, passcodeHash })
          .where(eq(galleries.eventId, id));
        await audit(tx, operator.orgId, operator, `gallery.${visibility}`, id);
        return { slug: gallery.slug, code };
      });
      const { slug, code } = result;
      return c.json(
        {
          visibility,
          url: `${c.var.galleryUrl}/e/${slug}`,
          code: code && `${code.slice(0, 4)}-${code.slice(4)}`,
        },
        200,
      );
    },
  )
  .openapi(
    createRoute({
      tags: ['Tamu'],
      method: 'get',
      path: '/v1/e/{slug}',
      summary: 'Galeri bersama satu event',
      description: 'Hanya berisi sesi yang tamunya mengizinkan. Kode dikirim di X-Gallery-Code.',
      request: { params: z.object({ slug: z.string().min(1).max(60) }), query: pageQuery },
      responses: { 200: ok(sharedGallerySchema), ...errors(403, 404, 422, 429) },
    }),
    async (c) => {
      const { slug } = c.req.valid('param');
      const { cursor, limit } = c.req.valid('query');
      const after = decodeCursor(cursor);
      c.header('Cache-Control', 'private, no-store');
      const gallery = await withoutOrg(c.var.db, (tx) => resolveGallery(tx, slug));
      if (!gallery) {
        await countWrongGuess(c);
        throw notFound('Galeri');
      }
      if (gallery.passcodeHash) {
        const code = c.req.header('X-Gallery-Code');
        if (!code) throw new ApiError(403, 'CODE_REQUIRED', 'Galeri ini memakai kode.');
        if ((await hashCode(slug, code)) !== gallery.passcodeHash) {
          await countWrongGuess(c);
          throw new ApiError(403, 'WRONG_CODE', 'Kodenya salah. Tanyakan ke penyelenggara.');
        }
      }

      const { orgId, eventId } = gallery;
      const found = await withOrg(c.var.db, orgId, async (tx) => {
        const event = await presentEvent(tx, eventId);
        const rows = await tx
          .select()
          .from(photoSessions)
          .where(
            and(
              eq(photoSessions.eventId, eventId),
              eq(photoSessions.status, 'ready'),
              eq(photoSessions.galleryOptIn, true),
              gt(photoSessions.expiresAt, new Date()),
              after
                ? sql`(${photoSessions.capturedAt}, ${photoSessions.id}) < (${after.at.toISOString()}::timestamptz, ${after.id}::uuid)`
                : undefined,
            ),
          )
          .orderBy(desc(photoSessions.capturedAt), desc(photoSessions.id))
          .limit(limit + 1);
        const { items, nextCursor } = toPage(rows, limit, (r) => r.capturedAt);
        const files = items.length
          ? await tx
              .select()
              .from(photos)
              .where(
                and(
                  inArray(
                    photos.sessionId,
                    items.map((s) => s.id),
                  ),
                  inArray(photos.kind, ['thumb', 'web']),
                ),
              )
          : [];
        return { eventName: event.name, items, nextCursor, files };
      });
      const items = await Promise.all(
        found.items.map(async ({ id }) => {
          const urlOf = async (kind: string) => {
            const file = found.files.find((f) => f.sessionId === id && f.kind === kind);
            return file ? await c.var.storage.downloadUrl(file.storageKey) : null;
          };
          const [thumbUrl, url] = await Promise.all([urlOf('thumb'), urlOf('web')]);
          return thumbUrl && url ? [{ id, thumbUrl, url }] : [];
        }),
      );
      const { eventName, nextCursor } = found;
      return c.json({ eventName, items: items.flat(), nextCursor }, 200);
    },
  );
