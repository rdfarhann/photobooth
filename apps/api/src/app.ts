import type { Database } from '@photobooth/db';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { ApiError } from './http/errors';
import type { Authenticate } from './http/identity';
import type { Storage } from './storage/storage';
import type { RateLimit } from './http/rate-limit';
import { createRouter } from './http/router';
import { boothRoutes } from './modules/booth';
import { eventRoutes } from './modules/events';
import { adminRoutes } from './modules/admin';
import { galleryRoutes } from './modules/gallery';
import { identityRoutes } from './modules/identity';
import { pairingRoutes } from './modules/pairing';
import { planRoutes } from './modules/plans';
import { frameRoutes } from './modules/files';
import { sharedGalleryRoutes } from './modules/shared-gallery';
import { templateRoutes } from './modules/templates';

export interface Dependencies {
  db: Database;
  authenticate: Authenticate;
  pairingLimit: RateLimit;
  guessLimit: RateLimit;
  storage: Storage;
  galleryUrl: string;
  /** Menerima kesalahan tak terduga. Jangan mencatat token atau isi permintaan. */
  report?: (error: unknown, requestId: string) => void;
}

const MAX_BODY = 64 * 1024;

export function createApp({
  db,
  authenticate,
  pairingLimit,
  guessLimit,
  storage,
  galleryUrl,
  report = defaultReport,
}: Dependencies) {
  const app = createRouter();

  app.use(secureHeaders());
  app.use(async (c, next) => {
    const requestId = `req_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
    c.set('requestId', requestId);
    c.header('X-Request-Id', requestId);
    c.set('db', db);
    c.set('pairingLimit', pairingLimit);
    c.set('guessLimit', guessLimit);
    c.set('storage', storage);
    c.set('galleryUrl', galleryUrl);
    await next();
  });
  // File foto tidak lewat sini, jadi batasnya hanya untuk data API.
  app.use(
    '/v1/*',
    bodyLimit({
      maxSize: MAX_BODY,
      onError: () => {
        throw new ApiError(413, 'BODY_TOO_LARGE', 'Data yang dikirim terlalu besar.');
      },
    }),
  );
  app.use('/v1/*', async (c, next) => {
    c.set('identity', await authenticate(c.req.raw));
    await next();
  });

  app.get('/health', (c) => c.json({ status: 'ok' }));
  app.route('/', identityRoutes);
  app.route('/', eventRoutes);
  app.route('/', planRoutes);
  app.route('/', adminRoutes);
  app.route('/', pairingRoutes);
  app.route('/', templateRoutes);
  app.route('/', frameRoutes);
  app.route('/', sharedGalleryRoutes);
  app.route('/', boothRoutes);
  app.route('/', galleryRoutes);

  app.openAPIRegistry.registerComponent('securitySchemes', 'operator', {
    type: 'http',
    scheme: 'bearer',
    description:
      'Access token Supabase. Tambahkan header X-Org-Id bila punya lebih dari satu organisasi',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'booth', {
    type: 'http',
    scheme: 'bearer',
    description: 'Token perangkat dari pairing',
  });
  app.doc31('/openapi.json', {
    openapi: '3.1.0',
    info: { title: 'sawostudio API', version: '0.3.0' },
  });

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: 'Alamat tidak ditemukan.',
          requestId: c.get('requestId'),
        },
      },
      404,
    ),
  );
  app.onError((error, c) => {
    const requestId = c.get('requestId');
    const known = toApiError(error);
    if (!known) report(error, requestId);
    const { status, code, message, details } =
      known ?? new ApiError(500, 'INTERNAL', 'Terjadi gangguan di server.');
    return c.json(
      { error: { code, message, requestId, ...(details === undefined ? {} : { details }) } },
      status,
    );
  });
  return app;
}

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  // Hono melempar ini saat JSON rusak.
  if (error instanceof HTTPException && error.status === 400) {
    return new ApiError(400, 'INVALID_JSON', 'JSON tidak bisa dibaca.');
  }
  return null;
}

function defaultReport(error: unknown, requestId: string) {
  // Pesan Drizzle memuat nilai parameter, jadi hanya penyebab aslinya yang dicatat.
  const cause = (error as { cause?: unknown }).cause ?? error;
  console.error(requestId, cause instanceof Error ? `${cause.name}: ${cause.message}` : 'unknown');
}
