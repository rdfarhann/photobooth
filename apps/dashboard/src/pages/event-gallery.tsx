import type { EventGallery, UpdateGallery } from '@photobooth/contracts';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, queries, queryClient } from '../lib/api';
import { useMe } from '../lib/event';
import { Button, Failure, Field, Notice, toast } from '../ui';
import { useEvent } from './event';

type Visibility = EventGallery['visibility'];
const CHOICES: { value: Visibility; label: string; help: string }[] = [
  { value: 'private', label: 'Tutup', help: 'Hanya tamu dengan QR yang bisa membuka fotonya.' },
  { value: 'link', label: 'Dengan tautan', help: 'Siapa pun yang punya tautannya bisa melihat.' },
  { value: 'passcode', label: 'Dengan kode', help: 'Perlu tautan dan kode yang Anda bagikan.' },
];

export function GallerySettings() {
  const event = useEvent();
  const { canManage } = useMe();
  const query = queries.gallery(event.id);
  const { data: gallery } = useSuspenseQuery(query);
  const [picked, setPicked] = useState<Visibility | null>(null);
  const save = useMutation({
    mutationFn: (input: UpdateGallery) =>
      api<EventGallery>('PUT', `/v1/events/${event.id}/gallery`, input),
    onSuccess: (saved) => {
      queryClient.setQueryData(query.queryKey, saved);
      // Kode baru tampil di halaman dan tidak boleh tertutup pesan ini.
      if (!saved.code) toast('Pengaturan galeri disimpan.');
    },
    onSettled: () => {
      setPicked(null);
    },
  });
  const saved = gallery?.visibility ?? 'private';
  // Pilihan langsung berpindah saat ditekan, dan kembali bila penyimpanannya gagal.
  const visibility = picked ?? saved;
  // Kode hanya dikirim server sekali, jadi diambil dari jawaban terakhir.
  const code = saved === 'passcode' ? save.data?.code : null;

  return (
    <section className="paper stack">
      <h2>Galeri bersama</h2>
      <p>Berisi foto dari tamu yang mengizinkannya di booth. Foto lain tidak pernah tampil.</p>
      <fieldset className="choices" disabled={!canManage}>
        <legend className="hidden">Siapa yang bisa membuka galeri</legend>
        {CHOICES.map(({ value, label, help }) => (
          <label key={value}>
            <input
              type="radio"
              name="visibility"
              checked={visibility === value}
              onChange={() => {
                setPicked(value);
                save.mutate({ visibility: value });
              }}
            />
            <span>
              <strong>{label}</strong> {help}
            </span>
          </label>
        ))}
      </fieldset>
      <Failure of={[save]} />
      {gallery && saved !== 'private' && (
        <div className="row bottom">
          <Field label="Tautan galeri">
            {(p) => <input {...p} readOnly value={gallery.url} />}
          </Field>
          <Button
            look="quiet"
            onClick={() => {
              void navigator.clipboard.writeText(gallery.url).then(() => {
                toast('Tautan disalin.');
              });
            }}
          >
            Salin tautan
          </Button>
        </div>
      )}
      {code && (
        <Notice>
          <p>
            Kode galeri: <strong className="gallery-code">{code}</strong>
          </p>
          <p>Catat sekarang, karena kode ini tidak ditampilkan lagi.</p>
        </Notice>
      )}
      {saved === 'passcode' && !code && canManage && (
        <div>
          <Button
            look="quiet"
            busy={save.isPending}
            onClick={() => {
              save.mutate({ visibility: 'passcode', newCode: true });
            }}
          >
            Buat kode baru
          </Button>
        </div>
      )}
    </section>
  );
}
