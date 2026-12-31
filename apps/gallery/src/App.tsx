import { ApiError, createApi } from '@photobooth/api-client';
import type { GuestSession } from '@photobooth/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Frame, longDate } from './Frame';
import { SharedGallery } from './SharedGallery';

const api = createApi();
const RETRY_MS = 5_000;
/** Alamat unduh berlaku 10 menit, jadi diperbarui sebelum habis. */
const RENEW_MS = 8 * 60_000;

type State =
  | { status: 'loading' | 'processing' | 'missing' | 'deleted' }
  | { status: 'problem'; message: string }
  | { status: 'ready'; session: GuestSession };

/** Gambar yang sudah tampil memakai alamat lamanya, supaya tidak diunduh dua kali. */
function keepImages(before: State, session: GuestSession): GuestSession {
  if (before.status !== 'ready') return session;
  const shown = new Map(before.session.photos.map((p) => [p.id, p.url]));
  return {
    ...session,
    photos: session.photos.map((p) => ({ ...p, url: shown.get(p.id) ?? p.url })),
  };
}

/** Foto yang masih dikirim booth diperiksa ulang sendiri, jadi tamu tidak perlu memuat ulang. */
function useSession(token: string) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const load = useCallback(async () => {
    try {
      const session = await api<GuestSession | { status: 'processing' }>('GET', `/v1/g/${token}`);
      setState((before) =>
        session.status === 'ready'
          ? { status: 'ready', session: keepImages(before, session) }
          : { status: 'processing' },
      );
    } catch (error) {
      const missing = error instanceof ApiError && [404, 422].includes(error.status);
      setState((before) => {
        if (missing) return { status: 'missing' };
        // Gangguan sesaat tidak menghilangkan foto yang sudah tampil.
        if (before.status === 'ready' || before.status === 'processing') return before;
        return { status: 'problem', message: error instanceof Error ? error.message : '' };
      });
    }
  }, [token]);

  useEffect(() => {
    // Pemuatan pertama; hasilnya datang setelah jaringan menjawab.

    void load();
  }, [load]);

  const waiting =
    state.status === 'processing' || (state.status === 'ready' && state.session.morePending);
  const every = waiting ? RETRY_MS : state.status === 'ready' ? RENEW_MS : null;
  useEffect(() => {
    if (every === null) return;
    let last = Date.now();
    const check = () => {
      if (document.hidden || Date.now() - last < every) return;
      last = Date.now();
      void load();
    };
    const timer = setInterval(check, RETRY_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [every, load]);
  return {
    state,
    load,
    markDeleted: () => {
      setState({ status: 'deleted' });
    },
  };
}

function PhotoPage({ token, session }: { token: string; session: GuestSession }) {
  const strip = session.photos.find((p) => p.kind === 'strip');
  const shown = session.photos.find((p) => p.kind === 'web') ?? strip;
  const raw = session.photos.filter((p) => p.kind === 'raw');
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = window.location.href;
    try {
      if ('share' in navigator) await navigator.share({ title: session.eventName, url });
      else {
        await (navigator as Navigator).clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      // Tamu menutup pilihan berbagi.
    }
  };
  return (
    <Frame title={session.eventName}>
      <p>{longDate(session.capturedAt)}</p>
      {shown && (
        <div className="chute">
          <img src={shown.url} alt="Hasil foto kamu" />
        </div>
      )}
      <div className="actions">
        {strip && (
          <a className="button" href={strip.downloadUrl} download>
            Simpan ke HP
          </a>
        )}
        <button type="button" className="button quiet" onClick={() => void share()}>
          {copied ? 'Tautan disalin' : 'Bagikan tautan'}
        </button>
      </div>
      {(raw.length > 0 || session.morePending) && (
        <section>
          <h2>Foto satuan</h2>
          <ul className="singles">
            {raw.map((photo) => {
              const number = (photo.slotIndex ?? 0) + 1;
              return (
                <li key={photo.id}>
                  <img src={photo.url} alt={`Foto ${number}`} loading="lazy" />
                  <a href={photo.downloadUrl} download>
                    Simpan foto {number}
                  </a>
                </li>
              );
            })}
          </ul>
          {session.morePending && <p role="status">Foto lainnya masih dikirim dari booth.</p>}
        </section>
      )}
      <p>
        Tersimpan sampai {longDate(session.expiresAt)}, lalu dihapus otomatis. Siapa pun yang punya
        tautan ini bisa melihat fotonya, jadi bagikan seperlunya.
      </p>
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
      return <Missing onRetry={() => void load()} />;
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

const Missing = ({ onRetry }: { onRetry?: () => void }) => (
  <Frame title="Foto belum ada di sini">
    <p>
      Kalau kamu baru saja berfoto, booth mungkin masih mengirimnya atau internetnya sedang putus.
      Simpan tautan ini dan buka lagi nanti.
    </p>
    <p>
      Kalau sudah lama, fotonya mungkin sudah dihapus, lewat masa simpan, atau tautannya salah
      ketik.
    </p>
    {onRetry && (
      <button type="button" className="button" onClick={onRetry}>
        Coba lagi
      </button>
    )}
  </Frame>
);

export function App() {
  const { pathname } = window.location;
  const guest = /^\/g\/([\w-]{1,200})(\/privacy)?\/?$/.exec(pathname);
  if (guest?.[1]) return <SessionPages token={guest[1]} privacy={Boolean(guest[2])} />;
  const shared = /^\/e\/([\w-]{1,60})\/?$/.exec(pathname);
  if (shared?.[1]) return <SharedGallery slug={shared[1]} />;
  if (pathname === '/') {
    return (
      <Frame title="Buka lewat kode QR">
        <p>Pindai kode QR di layar booth setelah selesai berfoto untuk melihat fotomu di sini.</p>
      </Frame>
    );
  }
  return <Missing />;
}
