import { ApiError, createApi } from '@photobooth/api-client';
import type { SharedGallery as Page } from '@photobooth/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Frame } from './Frame';

let galleryCode = '';
const api = createApi({
  headers: () =>
    Promise.resolve(
      galleryCode ? { 'X-Gallery-Code': galleryCode } : ({} as Record<string, string>),
    ),
});

type Item = Page['items'][number];

export function SharedGallery({ slug }: { slug: string }) {
  const [page, setPage] = useState<Page | null>(null);
  const [problem, setProblem] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Item | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const load = useCallback(
    async (cursor?: string | null) => {
      setBusy(true);
      try {
        const next = await api<Page>(
          'GET',
          `/v1/e/${slug}?limit=30${cursor ? `&cursor=${cursor}` : ''}`,
        );
        setPage((before) =>
          cursor && before ? { ...next, items: [...before.items, ...next.items] } : next,
        );
        setProblem(null);
      } catch (error) {
        setProblem(error instanceof ApiError ? error : new ApiError(0, 'UNKNOWN', String(error)));
      }
      setBusy(false);
    },
    [slug],
  );
  useEffect(() => {
    // Pemuatan pertama; hasilnya datang setelah jaringan menjawab.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  if (!page && problem?.status === 403) {
    return (
      <Frame title="Galeri ini memakai kode">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            galleryCode = String(new FormData(e.currentTarget).get('code'));
            void load();
          }}
        >
          <label htmlFor="code">Kode dari penyelenggara</label>
          <input
            id="code"
            name="code"
            required
            maxLength={12}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
          {problem.code === 'WRONG_CODE' && (
            <p className="bad" role="alert">
              {problem.message}
            </p>
          )}
          <button type="submit" className="button" disabled={busy}>
            Buka galeri
          </button>
        </form>
      </Frame>
    );
  }
  if (!page) {
    if (!problem) {
      return (
        <Frame title="Membuka galeri…">
          <p role="status">Sebentar ya.</p>
        </Frame>
      );
    }
    return problem.status === 404 || problem.status === 422 ? (
      <Frame title="Galeri tidak ditemukan">
        <p>Tautannya mungkin salah ketik, atau penyelenggara sudah menutup galeri ini.</p>
      </Frame>
    ) : (
      <Frame title="Galeri belum bisa dibuka">
        <p role="alert">{problem.message}</p>
        <button type="button" className="button" onClick={() => void load()}>
          Coba lagi
        </button>
      </Frame>
    );
  }
  return (
    <Frame title={page.eventName} wide>
      {page.items.length === 0 ? (
        <p>Belum ada foto. Yang tampil di sini hanya foto yang diizinkan tamunya.</p>
      ) : (
        <ul className="wall">
          {page.items.map((item, i) => (
            <li key={item.id}>
              <button
                type="button"
                aria-label={`Perbesar foto ${i + 1}`}
                onClick={() => {
                  setOpen(item);
                }}
              >
                <img src={item.thumbUrl} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p className="bad" role="alert">
          {problem.message}
        </p>
      )}
      {page.nextCursor && (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void load(page.nextCursor)}
        >
          Tampilkan lainnya
        </button>
      )}
      {open && (
        <dialog
          ref={dialog}
          className="viewer"
          aria-label="Foto"
          onClose={() => {
            setOpen(null);
          }}
        >
          <img src={open.url} alt="Foto tamu" />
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
    </Frame>
  );
}
