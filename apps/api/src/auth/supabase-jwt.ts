import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import { ApiError } from '../http/errors';

export interface Claims {
  userId: string;
  email: string;
  twoFactor: boolean;
}
export type VerifyJwt = (token: string) => Promise<Claims | null>;

const claimsSchema = z.object({
  sub: z.uuid(),
  email: z.email(),
  role: z.literal('authenticated'),
  aal: z.string().optional(),
  is_anonymous: z.literal(false).optional(),
});

/** Kunci publik tidak bisa diambil. Ini gangguan sementara, bukan token yang salah. */
const UNAVAILABLE = new Set(['ERR_JWKS_TIMEOUT', 'ERR_JOSE_GENERIC', 'ERR_JWKS_INVALID']);

/**
 * Memeriksa tanda tangan dengan kunci publik Supabase, tanpa memanggil Supabase di setiap
 * permintaan. Hanya algoritma asimetris: token HS256 ditolak karena kuncinya bersifat rahasia.
 */
export function createSupabaseVerifier(
  projectUrl: string,
  keys: JWTVerifyGetKey = createRemoteJWKSet(new URL('/auth/v1/.well-known/jwks.json', projectUrl)),
): VerifyJwt {
  const issuer = new URL('/auth/v1', projectUrl).href;
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256'],
        requiredClaims: ['exp', 'sub'],
        clockTolerance: 5,
      });
      const claims = claimsSchema.safeParse(payload);
      if (!claims.success) return null;
      const { sub, email, aal } = claims.data;
      return { userId: sub, email: email.toLowerCase(), twoFactor: aal === 'aal2' };
    } catch (error) {
      if (error instanceof errors.JOSEError && !UNAVAILABLE.has(error.code)) return null;
      throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Layanan login sedang terganggu. Coba lagi.');
    }
  };
}
