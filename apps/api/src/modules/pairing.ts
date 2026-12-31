import { createRoute, z } from '@hono/zod-openapi';
import {
  boothSchema,
  createPairingCodeSchema,
  pairBoothSchema,
  pairedBoothSchema,
  PAIRING_ALPHABET,
  pairingCodeSchema,
} from '@photobooth/contracts';
import { and, asc, eq, isNull, pairBooth, schema, withOrg, withoutOrg } from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import { BOOTH_TOKEN_PREFIX } from '../auth/authenticator';
import { operators } from '../http/access';
import { randomCode, randomToken, sha256 } from '../http/crypto';
import { ApiError, conflict, notFound } from '../http/errors';
import { limitPairing } from '../http/rate-limit';
import { body, createRouter, errors, idParam, ok } from '../http/router';
import { audit } from './audit';
import { presentEvent } from './events';

const { booths, eventBooths, pairingCodes, organizations } = schema;

const CODE_MINUTES = 10;
const TOKEN_DAYS = 90;

const tags = ['Booth'];

export const pairingRoutes = createRouter()
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin', 'staff'),
      method: 'post',
      path: '/v1/events/{id}/pairing-codes',
      summary: 'Buat kode sekali pakai untuk menghubungkan booth',
      request: { params: idParam, body: body(createPairingCodeSchema) },
      responses: {
        201: ok(pairingCodeSchema, 'Berlaku 10 menit'),
        ...errors(400, 401, 403, 404, 409, 422),
      },
    }),
    async (c) => {
      const { operator } = c.var;
      const { id: eventId } = c.req.valid('param');
      const { boothName } = c.req.valid('json');
      const code = randomCode(PAIRING_ALPHABET, 8);
      const codeHash = await sha256(code);
      const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
      await withOrg(c.var.db, operator.orgId, async (tx) => {
        const event = await presentEvent(tx, eventId);
        const open = event.status === 'published' || event.status === 'live';
        if (!open || (event.endsAt !== null && Date.parse(event.endsAt) <= Date.now())) {
          throw conflict('EVENT_NOT_OPEN', 'Terbitkan event dulu, dan pastikan belum berakhir.');
        }
        if (event.plan?.state === 'expired') {
          throw conflict('PLAN_EXPIRED', 'Masa aktif paketnya sudah habis. Perpanjang dulu.');
        }
        const [org] = await tx
          .select({ suspendedAt: organizations.suspendedAt })
          .from(organizations)
          .where(eq(organizations.id, operator.orgId));
        if (org?.suspendedAt) {
          throw conflict(
            'ORGANIZATION_SUSPENDED',
            'Usaha ini dihentikan sementara oleh sawostudio.',
          );
        }
        const id = uuidv7();
        await tx
          .insert(pairingCodes)
          .values({ id, orgId: operator.orgId, eventId, boothName, codeHash, expiresAt });
        await audit(tx, operator.orgId, operator, 'booth.code_created', eventId);
      });
      return c.json(
        { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: expiresAt.toISOString() },
        201,
      );
    },
  )
  .openapi(
    createRoute({
      tags,
      middleware: limitPairing,
      method: 'post',
      path: '/v1/booth/pair',
      summary: 'Tukar kode dengan token perangkat',
      description:
        'Booth yang sudah punya token menyertakannya di header Authorization, supaya tetap dikenal sebagai booth yang sama.',
      request: { body: body(pairBoothSchema) },
      responses: { 201: ok(pairedBoothSchema, 'Terhubung'), ...errors(400, 404, 409, 422, 429) },
    }),
    async (c) => {
      const { identity } = c.var;
      const codeHash = await sha256(c.req.valid('json').code);
      const token = randomToken(BOOTH_TOKEN_PREFIX);
      const tokenHash = await sha256(token);
      const tokenExpiresAt = new Date(Date.now() + TOKEN_DAYS * 86_400_000);
      const paired = await withoutOrg(c.var.db, (tx) =>
        pairBooth(tx, {
          codeHash,
          tokenHash,
          tokenExpiresAt,
          newBoothId: uuidv7(),
          currentBoothId: identity?.type === 'booth' ? identity.boothId : null,
          auditId: uuidv7(),
        }),
      );
      if (!paired) {
        throw new ApiError(404, 'INVALID_CODE', 'Kode salah atau sudah tidak berlaku.');
      }
      if (!paired.boothId) {
        throw conflict(
          'DEVICE_LIMIT',
          'Jumlah laptop untuk paket ini sudah penuh. Cabut booth lama di dashboard, lalu ketik kode ini lagi.',
        );
      }
      return c.json(
        { boothId: paired.boothId, token, tokenExpiresAt: tokenExpiresAt.toISOString() },
        201,
      );
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin', 'staff'),
      method: 'get',
      path: '/v1/events/{id}/booths',
      summary: 'Booth yang pernah terhubung dengan event',
      request: { params: idParam },
      responses: { 200: ok(z.array(boothSchema)), ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const rows = await withOrg(c.var.db, c.var.operator.orgId, async (tx) => {
        await presentEvent(tx, id);
        return tx
          .select({ booth: booths })
          .from(eventBooths)
          .innerJoin(booths, eq(booths.id, eventBooths.boothId))
          .where(eq(eventBooths.eventId, id))
          .orderBy(asc(booths.createdAt), asc(booths.id));
      });
      return c.json(
        rows.map(({ booth: b }) => ({
          id: b.id,
          name: b.name,
          status: b.revokedAt
            ? ('revoked' as const)
            : b.currentEventId === id
              ? ('connected' as const)
              : ('moved' as const),
          lastSeenAt: b.lastSeenAt?.toISOString() ?? null,
          health: b.health,
        })),
        200,
      );
    },
  )
  .openapi(
    createRoute({
      tags,
      ...operators('owner', 'admin'),
      method: 'delete',
      path: '/v1/booths/{id}',
      summary: 'Cabut akses booth. Tokennya langsung ditolak',
      request: { params: idParam },
      responses: { 204: { description: 'Dicabut' }, ...errors(401, 403, 404, 422) },
    }),
    async (c) => {
      const { operator } = c.var;
      const { id } = c.req.valid('param');
      await withOrg(c.var.db, operator.orgId, async (tx) => {
        const revoked = await tx
          .update(booths)
          .set({ revokedAt: new Date() })
          .where(and(eq(booths.id, id), isNull(booths.revokedAt)))
          .returning({ id: booths.id });
        if (revoked.length === 0) throw notFound('Booth');
        await audit(tx, operator.orgId, operator, 'booth.revoked', id);
      });
      return c.body(null, 204);
    },
  );
