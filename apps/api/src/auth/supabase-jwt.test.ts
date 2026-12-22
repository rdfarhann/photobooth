import { errors } from 'jose';
import { describe, expect, it } from 'vitest';
import { createSupabaseVerifier } from './supabase-jwt';

const part = (v: object) => btoa(JSON.stringify(v)).replaceAll('=', '');
const token = `${part({ alg: 'ES256', kid: 'x' })}.${part({ sub: 'x' })}.AAAA`;
const verify = (error: Error) =>
  createSupabaseVerifier('https://x.supabase.co', () => Promise.reject(error))(token);

describe('kunci publik tidak bisa diambil', () => {
  it.each([
    ['jaringan putus', new TypeError('fetch failed')],
    ['terlalu lama', new errors.JWKSTimeout()],
  ])('%s dianggap gangguan, bukan token salah', async (_, error) => {
    await expect(verify(error)).rejects.toMatchObject({ status: 503, code: 'AUTH_UNAVAILABLE' });
  });

  it('kunci yang tidak dikenal dianggap token salah', async () => {
    await expect(verify(new errors.JWKSNoMatchingKey())).resolves.toBeNull();
  });
});
