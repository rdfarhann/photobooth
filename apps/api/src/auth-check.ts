import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { z } from 'zod';
import { createSupabaseVerifier } from './auth/supabase-jwt';
import { SUPABASE_URL } from './supabase-project';

// Menguji login Supabase sungguhan terhadap API lokal. Kata sandi hanya dikirim ke Supabase.
const API = process.env.API_URL ?? 'http://localhost:8787';

let hidden = false;
const output = new Writable({
  write(chunk: Buffer, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const terminal = createInterface({ input: process.stdin, output, terminal: true });

async function ask(question: string, secret = false) {
  const typing = terminal.question(question);
  hidden = secret;
  const answer = await typing;
  hidden = false;
  if (secret) process.stdout.write('\n');
  return answer.trim();
}

class CheckFailed extends Error {}

async function check() {
  console.log(`Proyek: ${SUPABASE_URL}\n`);

  const keys = await fetch(new URL('/auth/v1/.well-known/jwks.json', SUPABASE_URL));
  const jwks = z.object({ keys: z.array(z.unknown()) }).safeParse(await keys.json());
  if (!jwks.success || jwks.data.keys.length === 0) {
    throw new CheckFailed(
      'Proyek ini masih memakai kunci lama. Buka Project Settings > JWT Keys, lalu pindah ke signing key ES256.',
    );
  }
  console.log('1. Kunci publik Supabase ditemukan');

  const apiKey = await ask('   Publishable key (sb_publishable_...): ');
  if (!apiKey.startsWith('sb_publishable_')) {
    throw new CheckFailed('Kunci harus diawali sb_publishable_. Jangan pakai secret key.');
  }
  const email = await ask('   Email: ');
  const password = await ask('   Kata sandi (tidak ditampilkan): ', true);

  const login = await fetch(new URL('/auth/v1/token?grant_type=password', SUPABASE_URL), {
    method: 'POST',
    headers: { apikey: apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const session = z
    .object({ access_token: z.string().optional(), msg: z.string().optional() })
    .parse(await login.json());
  if (!session.access_token) {
    throw new CheckFailed(`Supabase menolak login: ${session.msg ?? `status ${login.status}`}`);
  }
  console.log('2. Login Supabase berhasil');

  const claims = await createSupabaseVerifier(SUPABASE_URL)(session.access_token);
  if (!claims) throw new CheckFailed('Token tidak lolos pemeriksaan. Cek SUPABASE_URL.');
  console.log('3. Tanda tangan token sah');

  const me = await fetch(`${API}/v1/me`, {
    headers: { Authorization: `Bearer ${session.access_token}` },
  }).catch(() => {
    throw new CheckFailed('API lokal belum berjalan. Buka CMD lain, lalu jalankan pnpm dev:api.');
  });
  if (!me.ok) throw new CheckFailed(`API menjawab status ${me.status}`);
  const { user } = z.object({ user: z.object({ id: z.string() }) }).parse(await me.json());
  console.log('4. API lokal mengenali akun ini');
  console.log(`\nLULUS. ID akun: ${user.id}`);
}

try {
  await check();
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(
    `\nGAGAL. ${error instanceof CheckFailed ? reason : `Koneksi bermasalah: ${reason}`}`,
  );
  process.exitCode = 1;
} finally {
  terminal.close();
}
