import { z } from '@hono/zod-openapi';
import { ApiError } from './errors';

export const pageQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});

const cursorSchema = z.tuple([z.iso.datetime(), z.uuid()]);

/** Posisi terakhir yang sudah dilihat: waktu, lalu ID untuk waktu yang sama. */
export function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const [at, id] = cursorSchema.parse(JSON.parse(atob(cursor)));
    return { at: new Date(at), id };
  } catch {
    throw new ApiError(422, 'INVALID_CURSOR', 'Penanda halaman tidak dikenal.');
  }
}

/** Query mengambil satu baris lebih banyak untuk mengetahui apakah masih ada halaman lagi. */
export function toPage<T extends { id: string }>(rows: T[], limit: number, at: (row: T) => Date) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor =
    rows.length > limit && last ? btoa(JSON.stringify([at(last).toISOString(), last.id])) : null;
  return { items, nextCursor };
}
