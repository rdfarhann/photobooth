import type { Session } from '@photobooth/contracts';
import { useMutation, useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, queries, queryClient } from '../lib/api';
import { useMe } from '../lib/event';
import { dateTime, longDate } from '../lib/time';
import { Button, Confirm, Empty, toast } from '../ui';
import { useEvent } from './event';
import { GallerySettings } from './event-gallery';

export function EventSessionsPage() {
  const event = useEvent();
  const { canManage } = useMe();
  const query = queries.sessions(event.id);
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage } = useSuspenseInfiniteQuery(query);
  const [deleting, setDeleting] = useState<Session | null>(null);
  const remove = useMutation({
    mutationFn: (session: Session) => api('DELETE', `/v1/sessions/${session.id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: query.queryKey });
      setDeleting(null);
      toast('Sesi dihapus.');
    },
  });
  const sessions = data.pages.flatMap((p) => p.items);

  return (
    <>
      <GallerySettings />
      <section className="paper stack">
        <h2>Sesi foto</h2>
        {sessions.length === 0 ? (
          <Empty title="Belum ada sesi">
            <p>Setiap kali tamu selesai berfoto, sesinya tampil di sini.</p>
          </Empty>
        ) : (
          <div className="table" role="region" aria-label="Daftar sesi" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Waktu</th>
                  <th scope="col">Foto</th>
                  <th scope="col">Status</th>
                  <th scope="col">Galeri bersama</th>
                  <th scope="col">Dihapus otomatis</th>
                  {canManage && (
                    <th scope="col">
                      <span className="hidden">Tindakan</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">{dateTime(s.capturedAt, event.timezone)}</th>
                    <td>
                      {s.stripUrl && s.thumbUrl ? (
                        <a
                          className="thumb"
                          href={s.stripUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Buka strip ${dateTime(s.capturedAt, event.timezone)}`}
                        >
                          <img src={s.thumbUrl} alt="" loading="lazy" />
                        </a>
                      ) : (
                        s.photoCount
                      )}
                    </td>
                    <td>{s.status === 'ready' ? 'Siap' : 'Sedang dikirim'}</td>
                    <td>{s.galleryOptIn ? 'Diizinkan' : 'Tidak'}</td>
                    <td>{longDate(s.expiresAt, event.timezone)}</td>
                    {canManage && (
                      <td>
                        <button
                          type="button"
                          className="link"
                          aria-label={`Hapus sesi ${dateTime(s.capturedAt, event.timezone)}`}
                          onClick={() => {
                            setDeleting(s);
                          }}
                        >
                          Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hasNextPage && (
          <div>
            <Button look="quiet" busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>
              Muat sesi lainnya
            </Button>
          </div>
        )}
        {deleting && (
          <Confirm
            title="Hapus sesi ini?"
            action="Hapus sesi"
            busy={remove.isPending}
            error={remove.error}
            onConfirm={() => {
              remove.mutate(deleting);
            }}
            onClose={() => {
              remove.reset();
              setDeleting(null);
            }}
          >
            Tautan QR tamu langsung mati dan fotonya dihapus. Tindakan ini tidak bisa dibatalkan.
          </Confirm>
        )}
      </section>
    </>
  );
}
