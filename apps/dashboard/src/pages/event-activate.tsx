import { FREE_PLAN, type Event } from '@photobooth/contracts';
import { useMutation } from '@tanstack/react-query';
import { api, eventChanged } from '../lib/api';
import { useMe } from '../lib/event';
import { Button, Failure, Notice } from '../ui';
import { useEvent } from './event';

export function EventActivatePage() {
  const event = useEvent();
  const { canManage, user } = useMe();
  const request = useMutation({
    mutationFn: () => api<Event>('POST', `/v1/events/${event.id}/activation-request`),
    onSuccess: eventChanged,
  });
  if (event.tier === 'paid') {
    return (
      <section className="paper stack">
        <h2>Event berbayar aktif</h2>
        <p>
          Sesi tidak dibatasi, strip tanpa watermark, dan foto disimpan {event.retentionDays} hari.
          Booth yang sudah terhubung ikut berubah tanpa dihubungkan ulang.
        </p>
      </section>
    );
  }
  return (
    <section className="paper stack">
      <h2>Paket event</h2>
      <div className="table" role="region" aria-label="Perbandingan paket" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <td />
              <th scope="col">Gratis</th>
              <th scope="col">Berbayar</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Jumlah event</th>
              <td>{FREE_PLAN.eventsPerMonth} per bulan</td>
              <td>Tidak dibatasi</td>
            </tr>
            <tr>
              <th scope="row">Sesi per event</th>
              <td>{FREE_PLAN.sessionsPerEvent}</td>
              <td>Tidak dibatasi</td>
            </tr>
            <tr>
              <th scope="row">Foto disimpan</th>
              <td>{FREE_PLAN.retentionDays} hari</td>
              <td>Sampai 90 hari</td>
            </tr>
            <tr>
              <th scope="row">Watermark di strip</th>
              <td>Ada</td>
              <td>Tidak ada</td>
            </tr>
          </tbody>
        </table>
      </div>
      {event.activationRequested ? (
        <Notice tone="good">
          Permintaan sudah kami terima. Harga dan petunjuk pembayaran dikirim ke email pengaju, dan
          event aktif setelah pembayarannya kami periksa.
        </Notice>
      ) : canManage ? (
        <>
          <p>
            Mengajukan belum berarti membeli. Harga dan petunjuk pembayaran kami kirim ke{' '}
            <strong>{user.email}</strong>, dan event diaktifkan setelah pembayaran diterima.
          </p>
          <Failure of={[request]} />
          <div>
            <Button
              busy={request.isPending}
              onClick={() => {
                request.mutate();
              }}
            >
              Ajukan aktivasi
            </Button>
          </div>
        </>
      ) : (
        <Notice>Hanya pemilik dan admin yang bisa mengajukan aktivasi.</Notice>
      )}
    </section>
  );
}
