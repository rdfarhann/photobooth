import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT, decodeJwt } from 'jose';

/**
 * Tiruan Supabase Auth untuk E2E: hanya endpoint yang dipakai dashboard. Tokennya ditandatangani
 * sungguhan, jadi API memeriksanya dengan cara yang sama seperti di produksi. Kode 2FA selalu 123456.
 */
const PORT = 9999;
const ISSUER = `http://localhost:${PORT}/auth/v1`;
interface Factor {
  id: string;
  factor_type: 'totp';
  friendly_name: string;
  status: 'verified' | 'unverified';
  created_at: string;
  updated_at: string;
}
interface Account {
  id: string;
  email: string;
  password: string;
  factors: Factor[];
}
/** Sama dengan pemilik sawostudio di data contoh API lokal. */
const OWNER = { email: 'pemilik@sawostudio.test', id: '00000000-0000-7000-8000-000000000009' };
const accounts = new Map<string, Account>();
const refreshTokens = new Map<string, { id: string; aal: string }>();
const { privateKey, publicKey } = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'e2e', alg: 'ES256', use: 'sig' };

const present = (a: Account) => ({
  id: a.id,
  aud: 'authenticated',
  role: 'authenticated',
  email: a.email,
  factors: a.factors,
  app_metadata: {},
  user_metadata: {},
  created_at: new Date(0).toISOString(),
});

async function session(a: Account, aal = 'aal1') {
  const refresh = randomUUID();
  refreshTokens.set(refresh, { id: a.id, aal });
  const token = await new SignJWT({ email: a.email, role: 'authenticated', aal, amr: [] })
    .setProtectedHeader({ alg: 'ES256', kid: 'e2e' })
    .setSubject(a.id)
    .setIssuer(ISSUER)
    .setAudience('authenticated')
    .setExpirationTime('1h')
    .sign(privateKey);
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: refresh,
    user: present(a),
  };
}

interface Body {
  email?: string;
  password?: string;
  refresh_token?: string;
  code?: string;
  friendly_name?: string;
}
const fail = (status: number, code: string) => ({
  status,
  json: { code, error_code: code, msg: code },
});

async function handle(method: string, url: URL, bearer: string | undefined, body: Body) {
  const path = url.pathname.replace('/auth/v1', '');
  const byEmail = [...accounts.values()].find((a) => a.email === body.email?.toLowerCase());
  const sub = bearer?.includes('.') ? decodeJwt(bearer).sub : undefined;
  const me = accounts.get(sub ?? '');

  if (path === '/.well-known/jwks.json') return { status: 200, json: { keys: [jwk] } };
  if (path === '/signup') {
    if (byEmail) return fail(422, 'user_already_exists');
    const account = {
      id: body.email === OWNER.email ? OWNER.id : randomUUID(),
      email: body.email?.toLowerCase() ?? '',
      password: body.password ?? '',
      factors: [],
    };
    accounts.set(account.id, account);
    // Email yang diawali "konfirmasi" meniru proyek yang mewajibkan konfirmasi.
    const confirm = account.email.startsWith('konfirmasi');
    return { status: 200, json: confirm ? present(account) : await session(account) };
  }
  if (path === '/token' && url.searchParams.get('grant_type') === 'password') {
    if (!byEmail || byEmail.password !== body.password) return fail(400, 'invalid_credentials');
    return { status: 200, json: await session(byEmail) };
  }
  if (path === '/token') {
    const saved = refreshTokens.get(body.refresh_token ?? '');
    const account = accounts.get(saved?.id ?? '');
    return account
      ? { status: 200, json: await session(account, saved?.aal) }
      : fail(400, 'refresh_token_not_found');
  }
  if (path === '/recover') return { status: 200, json: {} };
  if (path === '/logout') return { status: 204, json: null };
  if (!me) return fail(401, 'no_authorization');
  if (path === '/user') {
    if (method === 'PUT' && body.password) me.password = body.password;
    return { status: 200, json: present(me) };
  }
  if (path === '/factors') {
    const now = new Date().toISOString();
    const factor: Factor = {
      id: randomUUID(),
      factor_type: 'totp',
      friendly_name: body.friendly_name ?? '',
      status: 'unverified',
      created_at: now,
      updated_at: now,
    };
    me.factors.push(factor);
    const qr =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M1 1h3v3H1z"/></svg>';
    return {
      status: 200,
      json: {
        ...factor,
        type: 'totp',
        totp: { qr_code: qr, secret: 'RAHASIAUJI', uri: 'otpauth://' },
      },
    };
  }
  const [, factorId, action] = /^\/factors\/([^/]+)(?:\/(\w+))?$/.exec(path) ?? [];
  const factor = me.factors.find((f) => f.id === factorId);
  if (!factor) return fail(404, 'mfa_factor_not_found');
  if (method === 'DELETE') {
    me.factors = me.factors.filter((f) => f !== factor);
    return { status: 200, json: { id: factor.id } };
  }
  if (action === 'challenge') {
    return {
      status: 200,
      json: { id: randomUUID(), type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 },
    };
  }
  if (body.code !== '123456') return fail(422, 'mfa_verification_failed');
  factor.status = 'verified';
  return { status: 200, json: await session(me, 'aal2') };
}

createServer((request, response) => {
  void (async () => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader(
      'Access-Control-Allow-Headers',
      '*, authorization, content-type, apikey, x-client-info, x-supabase-api-version',
    );
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
    if (request.method === 'OPTIONS') return response.end();
    let text = '';
    for await (const chunk of request) text += String(chunk);
    const result = await handle(
      request.method ?? 'GET',
      new URL(request.url ?? '/', ISSUER),
      request.headers.authorization?.replace('Bearer ', ''),
      text ? (JSON.parse(text) as Body) : {},
    );
    response.statusCode = result.status;
    response.setHeader('Content-Type', 'application/json');
    response.end(result.json === null ? undefined : JSON.stringify(result.json));
  })();
}).listen(PORT);
