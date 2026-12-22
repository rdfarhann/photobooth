import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { authMessage, signInForTesting, signOut, supabase, TEST_ACCOUNTS } from '../lib/auth';
import { Button, Failure, Field, Notice } from '../ui';

export function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth">
      <header className="brand">sawostudio</header>
      <main className="paper auth-card">
        <h1>{title}</h1>
        {children}
      </main>
    </div>
  );
}

const client = () => {
  if (!supabase) throw new Error('Login belum disiapkan. Isi berkas .env.local dulu.');
  return supabase;
};
const check = ({ error }: { error: { code?: string | undefined; message: string } | null }) => {
  if (error) throw new Error(authMessage(error));
};

function Email({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Field label="Email">
      {(p) => (
        <input
          {...p}
          type="email"
          autoComplete="email"
          required
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
      )}
    </Field>
  );
}

function Password({
  value,
  onChange,
  isNew = false,
}: {
  value: string;
  onChange: (value: string) => void;
  isNew?: boolean;
}) {
  return (
    <Field
      label={isNew ? 'Kata sandi baru' : 'Kata sandi'}
      {...(isNew ? { hint: 'Minimal 8 karakter.' } : {})}
    >
      {(p) => (
        <input
          {...p}
          type="password"
          autoComplete={isNew ? 'new-password' : 'current-password'}
          required
          {...(isNew ? { minLength: 8 } : {})}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
      )}
    </Field>
  );
}

function TestAccounts() {
  if (TEST_ACCOUNTS.length === 0) return null;
  return (
    <section className="test-accounts" aria-label="Akun uji">
      <p>Akun uji, hanya ada di laptop ini:</p>
      <div className="row">
        {TEST_ACCOUNTS.map((a) => (
          <Button
            key={a.token}
            look="quiet"
            onClick={() => {
              signInForTesting(a.token);
            }}
          >
            {a.label}
          </Button>
        ))}
      </div>
    </section>
  );
}

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const login = useMutation({
    mutationFn: async () => {
      check(await client().auth.signInWithPassword({ email, password }));
    },
  });
  const google = useMutation({
    mutationFn: async () => {
      check(
        await client().auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: window.location.origin },
        }),
      );
    },
  });
  return (
    <AuthFrame title="Masuk">
      {!supabase && (
        <Notice>Login Supabase belum disiapkan. Isi publishable key di berkas .env.local.</Notice>
      )}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate();
        }}
      >
        <Email value={email} onChange={setEmail} />
        <Password value={password} onChange={setPassword} />
        <Failure of={[login, google]} />
        <Button type="submit" busy={login.isPending} disabled={!supabase || login.isPending}>
          Masuk
        </Button>
        {import.meta.env.VITE_GOOGLE_LOGIN === 'true' && (
          <Button
            look="quiet"
            busy={google.isPending}
            onClick={() => {
              google.mutate();
            }}
          >
            Masuk dengan Google
          </Button>
        )}
      </form>
      <p className="row between">
        <Link to="/signup">Buat akun baru</Link>
        <Link to="/reset">Lupa kata sandi</Link>
      </p>
      <TestAccounts />
    </AuthFrame>
  );
}

export function SignupPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signup = useMutation({
    mutationFn: async () => {
      const result = await client().auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin },
      });
      check(result);
    },
  });
  if (signup.isSuccess) {
    return (
      <AuthFrame title="Cek email Anda">
        <p>
          Kami mengirim tautan konfirmasi ke <strong>{email}</strong>. Buka tautan itu untuk
          mengaktifkan akun. Kalau belum terlihat, periksa folder spam.
        </p>
        <p>
          <Link to="/login">Kembali ke halaman masuk</Link>
        </p>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Buat akun">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          signup.mutate();
        }}
      >
        <Email value={email} onChange={setEmail} />
        <Password value={password} onChange={setPassword} isNew />
        <Failure of={[signup]} />
        <Button type="submit" busy={signup.isPending}>
          Buat akun
        </Button>
      </form>
      <p>
        Sudah punya akun? <Link to="/login">Masuk</Link>
      </p>
    </AuthFrame>
  );
}

export function ResetPage() {
  const [email, setEmail] = useState('');
  const reset = useMutation({
    mutationFn: async () => {
      const redirectTo = `${window.location.origin}/reset/baru`;
      check(await client().auth.resetPasswordForEmail(email, { redirectTo }));
    },
  });
  return (
    <AuthFrame title="Lupa kata sandi">
      {reset.isSuccess ? (
        <Notice tone="good">
          Kalau {email} terdaftar, tautan untuk membuat kata sandi baru sudah dikirim ke sana.
        </Notice>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            reset.mutate();
          }}
        >
          <Email value={email} onChange={setEmail} />
          <Failure of={[reset]} />
          <Button type="submit" busy={reset.isPending}>
            Kirim tautan
          </Button>
        </form>
      )}
      <p>
        <Link to="/login">Kembali ke halaman masuk</Link>
      </p>
    </AuthFrame>
  );
}

/** Dibuka dari tautan email, yang sudah membuat pengguna masuk. */
export function NewPasswordPage() {
  const [password, setPassword] = useState('');
  const navigate = useNavigate();
  const save = useMutation({
    mutationFn: async () => {
      check(await client().auth.updateUser({ password }));
    },
    onSuccess: () => navigate({ to: '/events' }),
  });
  return (
    <AuthFrame title="Buat kata sandi baru">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Password value={password} onChange={setPassword} isNew />
        <Failure of={[save]} />
        <Button type="submit" busy={save.isPending}>
          Simpan kata sandi
        </Button>
      </form>
    </AuthFrame>
  );
}

export function CodeField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label="Kode 6 angka" hint="Dari aplikasi autentikator di ponsel Anda.">
      {(p) => (
        <input
          {...p}
          className="code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={value}
          onChange={(e) => {
            onChange(e.target.value.replace(/\D/g, ''));
          }}
        />
      )}
    </Field>
  );
}

export function SecondFactorPage() {
  const [code, setCode] = useState('');
  const verify = useMutation({
    mutationFn: async () => {
      const { data, error } = await client().auth.mfa.listFactors();
      check({ error });
      const factorId = data?.totp[0]?.id;
      if (!factorId) throw new Error('Verifikasi dua langkah tidak ditemukan. Keluar, lalu masuk.');
      check(await client().auth.mfa.challengeAndVerify({ factorId, code }));
    },
    onError: () => {
      setCode('');
    },
  });
  return (
    <AuthFrame title="Verifikasi dua langkah">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          verify.mutate();
        }}
      >
        <CodeField value={code} onChange={setCode} />
        <Failure of={[verify]} />
        <Button type="submit" busy={verify.isPending}>
          Lanjutkan
        </Button>
      </form>
      <p>
        <button type="button" className="link" onClick={() => void signOut()}>
          Masuk dengan akun lain
        </button>
      </p>
    </AuthFrame>
  );
}
