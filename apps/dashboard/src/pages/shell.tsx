import { QueryErrorResetBoundary } from '@tanstack/react-query';
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  type LinkProps,
} from '@tanstack/react-router';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { queryClient, switchOrganization } from '../lib/api';
import { signOut, useAuthState } from '../lib/auth';
import { ROLE_LABELS, useMe } from '../lib/event';
import { Button, messageOf, Toast } from '../ui';
import { Icon, type IconName } from '../ui/Icon';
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

interface Item {
  to: LinkProps['to'];
  label: string;
  icon: IconName;
  soon?: boolean;
}
type Section = [title: string, items: Item[]];

const TENANT: Section[] = [
  ['', [{ to: '/', label: 'Ringkasan', icon: 'home' }]],
  ['Booth foto', [{ to: '/events', label: 'Event', icon: 'event' }]],
  [
    'Bisnis',
    [
      { to: '/billing', label: 'Paket & tagihan', icon: 'wallet' },
      { to: '/payments', label: 'Pembayaran QRIS', icon: 'qr', soon: true },
    ],
  ],
  [
    'Akun',
    [
      { to: '/team', label: 'Tim', icon: 'people' },
      { to: '/settings', label: 'Pengaturan', icon: 'settings' },
    ],
  ],
];
const OWNER: Section[] = [
  ['', [{ to: '/admin', label: 'Ringkasan', icon: 'home' }]],
  [
    'Pelanggan',
    [
      { to: '/admin/customers', label: 'Pelanggan', icon: 'people' },
      { to: '/admin/orders', label: 'Pesanan & aktivasi', icon: 'order' },
      { to: '/admin/plans', label: 'Paket & harga', icon: 'tag' },
    ],
  ],
  [
    'Sistem',
    [
      { to: '/admin/payments', label: 'Payment gateway', icon: 'qr', soon: true },
      { to: '/settings', label: 'Pengaturan', icon: 'settings' },
    ],
  ],
];
/** Halaman depan hanya ditandai di alamatnya sendiri, bukan di semua halaman di bawahnya. */
const isHome = (to: Item['to']) => to === '/' || to === '/admin';

function Account() {
  const { user, current, organizations } = useMe();
  const navigate = useNavigate();
  return (
    <div className="account">
      {current && organizations.length > 1 ? (
        <select
          aria-label="Usaha"
          value={current.id}
          onChange={(e) => {
            const { value } = e.target;
            void navigate({ to: '/' }).then(() => {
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
  );
}

function Sidebar({ owner }: { owner: boolean }) {
  const { user, current } = useMe();
  const { pathname } = useLocation();
  // Menu di ponsel tertutup sendiri setelah pindah halaman.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  return (
    <header className="side" data-open={open}>
      <div className="side-top">
        <Link to={owner ? '/admin' : '/'} className="brand">
          sawostudio
        </Link>
        <button
          type="button"
          className="side-toggle"
          aria-expanded={open}
          aria-controls="menu"
          onClick={() => {
            setOpenAt(open ? null : pathname);
          }}
        >
          <Icon name="menu" />
          Menu
        </button>
      </div>
      <div className="side-body" id="menu">
        {user.platformAdmin && current && (
          <Link to={owner ? '/' : '/admin'} className="side-switch">
            {owner ? `Buka ${current.name}` : 'Buka dashboard pemilik'}
          </Link>
        )}
        <nav aria-label="Menu utama">
          {(owner ? OWNER : TENANT).map(([title, items]) => (
            <div key={title}>
              {title && <p aria-hidden="true">{title}</p>}
              <ul {...(title ? { 'aria-label': title } : {})}>
                {items.map((item) => (
                  <li key={item.to}>
                    <Link to={item.to} activeOptions={{ exact: isHome(item.to) }}>
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                      {item.soon && <small>Segera</small>}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <Account />
      </div>
    </header>
  );
}

function ShellContent() {
  const { user, current, organizations } = useMe();
  const { pathname } = useLocation();
  if (!current && organizations.length > 0) return <ChooseOrganization />;
  if (!current && !user.platformAdmin) return <CreateOrganizationPage email={user.email} />;
  // Akun pemilik tanpa usaha sendiri hanya punya dashboard pemilik.
  const owner = user.platformAdmin && (pathname.startsWith('/admin') || !current);
  const allowed = current !== null || pathname.startsWith('/admin') || pathname === '/settings';
  if (!allowed) return <Navigate to="/admin" replace />;
  return (
    <div className="app">
      <a className="skip" href="#isi">
        Langsung ke isi
      </a>
      <Sidebar owner={owner} />
      <main id="isi" className="page" tabIndex={-1}>
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
      <Toast />
    </div>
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
