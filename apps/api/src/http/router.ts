import { OpenAPIHono, z } from '@hono/zod-openapi';
import { errorSchema } from '@photobooth/contracts';
import type { Database } from '@photobooth/db';
import { ApiError } from './errors';
import type { Booth, Identity, Operator, User } from './identity';
import type { Storage } from '../storage/storage';
import type { RateLimit } from './rate-limit';

export interface AppEnv {
  Variables: {
    db: Database;
    identity: Identity | null;
    requestId: string;
    pairingLimit: RateLimit;
    /** Batas tebakan tautan dan kode galeri yang salah. */
    guessLimit: RateLimit;
    storage: Storage;
    /** Awal alamat galeri tamu, tanpa garis miring di akhir. */
    galleryUrl: string;
    // Diisi penjaga di access.ts.
    user: User;
    operator: Operator;
    booth: Booth;
  };
}

export const createRouter = () =>
  new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (result.success) return;
      throw new ApiError(
        422,
        'VALIDATION_FAILED',
        'Data yang dikirim belum benar.',
        result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      );
    },
  });

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

export const ok = <T extends z.ZodType>(schema: T, description = 'Berhasil') =>
  json(schema, description);
export const body = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: { 'application/json': { schema } },
});

const descriptions = {
  400: 'JSON tidak bisa dibaca',
  401: 'Belum masuk',
  403: 'Tidak punya izin',
  404: 'Tidak ditemukan, atau milik organisasi lain',
  409: 'Bertabrakan dengan keadaan sekarang',
  422: 'Data tidak valid',
  429: 'Terlalu banyak percobaan',
} as const;

type ErrorStatus = keyof typeof descriptions;

export const errors = <S extends ErrorStatus>(...statuses: S[]) =>
  Object.fromEntries(statuses.map((s) => [s, json(errorSchema, descriptions[s])])) as Record<
    S,
    ReturnType<typeof json<typeof errorSchema>>
  >;

export const idParam = z.object({ id: z.uuid() });
