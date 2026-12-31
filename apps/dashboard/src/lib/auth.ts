import { createClient, type Session } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = import.meta.env;

/** Null bila kunci Supabase belum diisi di `.env.local`. */
export const supabase = url && key ? createClient(url, key) : null;

export type AuthState = 'loading' | 'signed-out' | 'second-factor' | 'signed-in';

/** Akun uji hanya dikenal server lokal, dan bagian ini tidak ikut di versi produksi. */
export const TEST_ACCOUNTS = import.meta.env.DEV
  ? [
      { token: 'dev-owner', label: 'Penyewa, pemilik usaha' },
      { token: 'dev-staff', label: 'Penyewa, staf' },
      { token: 'dev-admin', label: 'Pemilik sawostudio' },
    ]
  : [];
const TEST_KEY = 'dashboard.akun-uji';
let testToken = import.meta.env.DEV ? sessionStorage.getItem(TEST_KEY) : null;

let state: AuthState = testToken ? 'signed-in' : supabase ? 'loading' : 'signed-out';
const listeners = new Set<() => void>();

function setState(next: AuthState) {
  state = next;
  listeners.forEach((notify) => {
    notify();
  });
}

function levelOf(session: Session): string | undefined {
  const payload = session.access_token.split('.')[1] ?? '';
  const claims = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/'))) as {
    aal?: string;
  };
  return claims.aal;
}

function stateOf(session: Session | null): AuthState {
  if (!session) return 'signed-out';
  const enrolled = session.user.factors?.some((f) => f.status === 'verified');
  return enrolled && levelOf(session) !== 'aal2' ? 'second-factor' : 'signed-in';
}

supabase?.auth.onAuthStateChange((_event, session) => {
  if (!testToken) setState(stateOf(session));
});

export function useAuthState(): AuthState {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => state,
  );
}

/** Server menolak sesi ini sampai kode dua langkah diisi, misalnya karena baru dipasang di perangkat lain. */
export function requireSecondFactor() {
  if (state === 'signed-in') setState('second-factor');
}

export async function accessToken(): Promise<string | null> {
  if (testToken) return testToken;
  const session = await supabase?.auth.getSession();
  return session?.data.session?.access_token ?? null;
}

export function signInForTesting(token: string) {
  sessionStorage.setItem(TEST_KEY, token);
  testToken = token;
  setState('signed-in');
}

export async function signOut() {
  sessionStorage.removeItem(TEST_KEY);
  testToken = null;
  // Hanya perangkat ini; laptop lain di lokasi event tidak ikut keluar.
  await supabase?.auth.signOut({ scope: 'local' });
  setState('signed-out');
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email atau kata sandi salah.',
  email_not_confirmed: 'Email belum dikonfirmasi. Buka tautan yang kami kirim ke email Anda.',
  user_already_exists: 'Email ini sudah terdaftar. Silakan masuk.',
  weak_password: 'Kata sandi terlalu lemah. Pakai minimal 8 karakter yang sulit ditebak.',
  same_password: 'Kata sandi baru harus berbeda dari yang lama.',
  over_email_send_rate_limit: 'Terlalu banyak email dikirim. Coba lagi satu jam lagi.',
  over_request_rate_limit: 'Terlalu banyak percobaan. Tunggu beberapa menit.',
  mfa_verification_failed: 'Kode salah atau sudah lewat waktu. Pakai kode terbaru di aplikasi.',
  mfa_factor_name_conflict: 'Verifikasi dua langkah sudah terpasang. Muat ulang halaman ini.',
};

export function authMessage(error: { code?: string | undefined; message: string }): string {
  return (
    MESSAGES[error.code ?? ''] ?? 'Layanan login tidak menjawab. Periksa internet, lalu ulangi.'
  );
}
