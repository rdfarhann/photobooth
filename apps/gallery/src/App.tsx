import { ApiError, createApi } from '@photobooth/api-client';
import type { GuestSession } from '@photobooth/contracts';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

const api = createApi();
const RETRY_MS = 5_000;

type State =
  | { status: 'loading' | 'processing' | 'missing' | 'deleted' }
  | { status: 'problem'; message: string }
  | { status: 'ready'; session: GuestSession };

/** Foto yang masih dikirim booth diperiksa ulang sendiri, jadi tamu tidak perlu memuat ulang. */
function useSession(token: string) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const load = useCallback(async () => {
    try {
      const session = await api<GuestSession | { status: 'processing' }>('GET', `/v1/g/${token}`);
      setState(
        session.status === 'ready' ? { status: 'ready', session } : { status: 'processing' },
      );
    } catch (error) {
      const missing = error instanceof ApiError && [404, 422].includes(error.status);
      setState(
        missing
          ? { status: 'missing' }
          : { status: 'problem', message: error instanceof Error ? error.message : '' },
      );
    }
  }, [token]);

  useEffect(() => {
    // Pemuatan pertama; hasilnya datang setelah jaringan menjawab.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  useEffect(() => {
    if (state.status !== 'processing') return;
    const timer = setInterval(() => void load(), RETRY_MS);
    return () => {
      clearInterval(timer);
    };
  }, [state.status, load]);
  return {
    state,
    load,
    markDeleted: () => {
      setState({ status: 'deleted' });
    },
  };
}

const longDate = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date(iso));

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <header className="sign">sawostudio</header>
      <main>
        <h1>{title}</h1>
        {children}
      </main>
    </>
  );
}

function PhotoPage({ token, session }: { token: string; session: GuestSession }) {
  const raw = session.photos.filter((p) => p.kind === 'raw').length;
  return (
    <Frame title={session.eventName}>
      <p>{longDate(session.capturedAt)}</p>
      <div className="chute">
        {/* Gambar contoh. Diganti alamat foto sungguhan saat penyimpanan dipasang di Phase 6. */}
        <img src="/contoh-strip.svg" alt="Strip foto" width="600" height="1800" />
      </div>
      <p>
        {raw > 0 ? `Berisi strip dan ${raw} foto satuan. ` : ''}Tersimpan sampai{' '}
        {longDate(session.expiresAt)}, lalu dihapus otomatis.
      </p>
      <p>Siapa pun yang punya tautan ini bisa melihat fotonya, jadi bagikan seperlunya.</p>
      <a href={`/g/${token}/privacy`}>Privasi dan hapus foto</a>
    </Frame>
  );
}

function PrivacyPage({
  token,
  session,
  onDeleted,
}: {
  token: string;
  session: GuestSession;
  onDeleted: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const remove = async () => {
    setBusy(true);
    setProblem('');
    try {
      await api('POST', `/v1/g/${token}/deletion`, {});
      onDeleted();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Foto gagal dihapus. Coba lagi.');
      setBusy(false);
    }
  };
  return (
    <Frame title="Privasi foto kamu">
      <dl>
        <dt>Siapa yang bisa melihat</dt>
        <dd>Orang yang punya tautan atau kode QR kamu, dan penyelenggara event.</dd>
        <dt>Berapa lama disimpan</dt>
        <dd>Sampai {longDate(session.expiresAt)}, lalu dihapus otomatis.</dd>
        <dt>Kalau dihapus sekarang</dt>
        <dd>Tautannya langsung mati. Foto yang sudah diunduh orang lain tidak ikut terhapus.</dd>
      </dl>
      <button
        type="button"
        className="button"
        onClick={() => {
          dialog.current?.showModal();
        }}
      >
        Hapus foto saya
      </button>
      <a href={`/g/${token}`}>Kembali ke foto</a>
      <dialog ref={dialog} aria-labelledby="hapus">
        <h2 id="hapus">Hapus semua foto dari sesi ini?</h2>
        <p>Teman yang berfoto bersama kamu juga tidak bisa membukanya lagi.</p>
        {problem && (
          <p className="bad" role="alert">
            {problem}
          </p>
        )}
        <button type="button" className="button" disabled={busy} onClick={() => void remove()}>
          Ya, hapus
        </button>
        <button
          type="button"
          className="button quiet"
          onClick={() => {
            dialog.current?.close();
          }}
        >
          Batal
        </button>
      </dialog>
    </Frame>
  );
}

function SessionPages({ token, privacy }: { token: string; privacy: boolean }) {
  const { state, load, markDeleted } = useSession(token);
  switch (state.status) {
    case 'loading':
      return (
        <Frame title="Membuka foto…">
          <p role="status">Sebentar ya.</p>
        </Frame>
      );
    case 'processing':
      return (
        <Frame title="Foto sedang dikirim">
          <p role="status">
            Booth masih mengirim foto kamu. Halaman ini terbuka sendiri begitu fotonya sampai.
          </p>
        </Frame>
      );
    case 'missing':
      return <Missing />;
    case 'deleted':
      return (
        <Frame title="Foto dihapus">
          <p role="status">Tautan ini sudah tidak bisa dibuka siapa pun.</p>
        </Frame>
      );
    case 'problem':
      return (
        <Frame title="Foto belum bisa dibuka">
          <p role="alert">{state.message}</p>
          <button type="button" className="button" onClick={() => void load()}>
            Coba lagi
          </button>
        </Frame>
      );
    case 'ready':
      return privacy ? (
        <PrivacyPage token={token} session={state.session} onDeleted={markDeleted} />
      ) : (
        <PhotoPage token={token} session={state.session} />
      );
  }
}

const Missing = () => (
  <Frame title="Foto tidak ditemukan">
    <p>
      Tautannya mungkin salah ketik, sudah lewat masa simpan, atau fotonya sudah dihapus. Coba
      pindai ulang kode QR dari booth.
    </p>
  </Frame>
);

export function App() {
  const match = /^\/g\/([\w-]{1,200})(\/privacy)?\/?$/.exec(window.location.pathname);
  if (!match?.[1]) return <Missing />;
  return <SessionPages token={match[1]} privacy={Boolean(match[2])} />;
}
