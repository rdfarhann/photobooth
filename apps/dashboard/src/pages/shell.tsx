import { QueryErrorResetBoundary } from '@tanstack/react-query';
import { Link, Outlet, useNavigate } from '@tanstack/react-router';
import { Suspense, useEffect, type ReactNode } from 'react';
import { queryClient, switchOrganization } from '../lib/api';
import { signOut, useAuthState } from '../lib/auth';
import { ROLE_LABELS, useMe } from '../lib/event';
import { Button, messageOf, Toast } from '../ui';
import { AuthFrame, LoginPage, SecondFactorPage } from './auth';
import { CreateOrganizationPage } from './organization';

export const Loading = () => (
  <p className="loading" role="status">
    Memuat…
  </p>
);

/** Layar masuk tampil di alamat yang sama, jadi tautan undangan tidak hilang. */
export function RequireSession({ children }: { children: ReactNode }) {
  const state = useAuthState();
  useEffect(() => {
    if (state === 'signed-out') queryClient.clear();
  }, [state]);
  if (state === 'loading') return <Loading />;
  if (state === 'signed-out') return <LoginPage />;
  if (state === 'second-factor') return <SecondFactorPage />;
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

function ChooseOrganization() {
  const { organizations } = useMe();
  return (
    <AuthFrame title="Pilih usaha">
      <ul className="stack">
        {organizations.map((o) => (
          <li key={o.id}>
            <Button
              look="quiet"
              className="wide"
              onClick={() => {
                switchOrganization(o.id);
              }}
            >
              {o.name}, {ROLE_LABELS[o.role].toLowerCase()}
            </Button>
          </li>
        ))}
      </ul>
    </AuthFrame>
  );
}

function Header() {
  const { user, current, organizations } = useMe();
  const navigate = useNavigate();
  return (
    <header className="sign">
      <Link to="/events" className="brand">
        sawostudio
      </Link>
      <nav aria-label="Menu utama">
        {current && <Link to="/events">Event</Link>}
        <Link to="/settings">Pengaturan</Link>
        {user.platformAdmin && <Link to="/admin/activations">Aktivasi</Link>}
      </nav>
      <div className="account">
        {current && organizations.length > 1 ? (
          <select
            aria-label="Usaha"
            value={current.id}
            onChange={(e) => {
              const { value } = e.target;
              void navigate({ to: '/events' }).then(() => {
                switchOrganization(value);
              });
            }}
          >
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="account-name">{current?.name ?? user.email}</span>
        )}
        <button type="button" className="link" onClick={() => void signOut()}>
          Keluar
        </button>
      </div>
    </header>
  );
}

function ShellContent() {
  const { user, current, organizations } = useMe();
  if (!current && organizations.length > 0) return <ChooseOrganization />;
  if (!current && !user.platformAdmin) return <CreateOrganizationPage email={user.email} />;
  return (
    <>
      <a className="skip" href="#isi">
        Langsung ke isi
      </a>
      <Header />
      <main id="isi" className="page" tabIndex={-1}>
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
      <Toast />
    </>
  );
}

export function Shell() {
  return (
    <RequireSession>
      <ShellContent />
    </RequireSession>
  );
}

export function PageProblem({ error, reset }: { error: unknown; reset: () => void }) {
  return (
    <QueryErrorResetBoundary>
      {(query) => (
        <div className="empty" role="alert">
          <h1>Halaman ini gagal dimuat</h1>
          <p>{messageOf(error)}</p>
          <Button
            onClick={() => {
              query.reset();
              reset();
            }}
          >
            Coba lagi
          </Button>
        </div>
      )}
    </QueryErrorResetBoundary>
  );
}
