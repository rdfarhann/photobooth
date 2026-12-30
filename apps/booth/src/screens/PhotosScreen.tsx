import { useCallback, useEffect, useRef, useState } from 'react';
import { recount, store, useStorage } from '../session-store/booth-store';
import type { SessionRecord } from '../session-store/store';
import { useBoothLink } from '../booth-link/store';
import { sendNow } from '../sync/sync';
import { useGuestLink } from '../sync/delivery';
import { QrCode } from './QrCode';
import { useObjectUrl } from './use-object-url';

const PAGE = 24;
const time = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

/** Mencetak satu gambar pada ukuran aslinya, tanpa bagian halaman yang lain. */
function print(url: string, canvas: SessionRecord['template']['canvas']) {
  const inches = (pixels: number) => `${pixels / canvas.dpi}in`;
  const frame = document.createElement('iframe');
  frame.style.display = 'none';
  frame.srcdoc = `<style>@page{size:${inches(canvas.width)} ${inches(canvas.height)};margin:0}
    body{margin:0}img{display:block;width:100vw}</style><img src="${url}">`;
  frame.onload = () => {
    const page = frame.contentWindow;
    page?.addEventListener('afterprint', () => {
      frame.remove();
    });
    page?.print();
  };
  document.body.append(frame);
}

function status(s: SessionRecord): string {
  if (s.sync === 'refused') return 'Ditolak server';
  if (s.sync === 'sent') return 'Terkirim';
  return s.ready ? 'QR siap, foto satuan dikirim' : 'Menunggu dikirim';
}

function PhotoCard({ session, onRemoved }: { session: SessionRecord; onRemoved: () => void }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [confirming, setConfirming] = useState(false);
  const link = useGuestLink(session);
  const dialog = useRef<HTMLDialogElement>(null);
  const url = useObjectUrl(blob);
  useEffect(() => {
    void store.strip(session.id).then(setBlob);
  }, [session.id]);
  const label = time(session.capturedAt);
  return (
    <li className="photo-card">
      <div>{url && <img src={url} alt={`Strip ${label}`} loading="lazy" />}</div>
      <strong>{label}</strong>
      <span className={session.sync === 'refused' ? 'bad' : undefined}>{status(session)}</span>
      {confirming ? (
        <>
          <p>Hapus foto ini selamanya? QR milik tamu ikut mati.</p>
          <button
            type="button"
            className="button small"
            onClick={() => void store.remove(session.id, true).then(onRemoved)}
          >
            Ya, hapus
          </button>
          <button
            type="button"
            className="button quiet small"
            onClick={() => {
              setConfirming(false);
            }}
          >
            Batal
          </button>
        </>
      ) : (
        <>
          <a
            className="button small"
            href={url}
            download={`sawostudio-${session.capturedAt.slice(0, 19).replace(/[T:]/g, '-')}.jpg`}
          >
            Unduh
          </a>
          {link && (
            <button
              type="button"
              className="button quiet small"
              onClick={() => {
                dialog.current?.showModal();
              }}
            >
              Tampilkan QR
            </button>
          )}
          <button
            type="button"
            className="button quiet small"
            onClick={() => {
              if (url) print(url, session.template.canvas);
            }}
          >
            Cetak
          </button>
          <button
            type="button"
            className="button quiet small"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Hapus
          </button>
        </>
      )}
      {link && (
        <dialog ref={dialog} aria-label={`QR foto ${label}`} className="qr-dialog">
          <QrCode value={link} label={`Kode QR foto ${label}`} />
          <button
            type="button"
            className="button"
            onClick={() => {
              dialog.current?.close();
            }}
          >
            Tutup
          </button>
        </dialog>
      )}
    </li>
  );
}

export function PhotosScreen() {
  const { config } = useBoothLink();
  const [limit, setLimit] = useState(PAGE);
  const [found, setFound] = useState<{ total: number; items: SessionRecord[] } | null>(null);
  const load = useCallback(() => store.done(limit).then(setFound), [limit]);
  const { revision } = useStorage();
  useEffect(() => {
    void load();
  }, [load, revision]);
  return (
    <main className="check photos">
      <header className="check-head">
        <h1>Foto tersimpan</h1>
        <a className="button quiet" href="#panel">
          Kembali ke panel
        </a>
      </header>
      {found?.total === 0 && (
        <p>Belum ada foto. Setiap strip yang selesai tersimpan di laptop ini dan tampil di sini.</p>
      )}
      <ul>
        {found?.items.map((session) => (
          <PhotoCard
            key={session.id}
            session={session}
            onRemoved={() => {
              void recount(config);
              sendNow();
            }}
          />
        ))}
      </ul>
      {found && found.total > found.items.length && (
        <button
          type="button"
          className="button quiet"
          onClick={() => {
            setLimit(limit + PAGE);
          }}
        >
          Tampilkan lainnya ({found.total - found.items.length})
        </button>
      )}
    </main>
  );
}
