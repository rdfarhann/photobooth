import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Kesalahan yang boleh dilihat klien. Selain ini, klien hanya menerima INTERNAL. */
export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const notFound = (what: string) =>
  new ApiError(404, 'NOT_FOUND', `${what} tidak ditemukan.`);
export const conflict = (code: string, message: string) => new ApiError(409, code, message);
export const forbidden = () => new ApiError(403, 'FORBIDDEN', 'Akun ini tidak punya izin.');
export const unauthorized = () => new ApiError(401, 'UNAUTHORIZED', 'Perlu masuk dulu.');
