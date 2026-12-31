import type { Summary } from '@photobooth/contracts';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { queries } from '../lib/api';
import { useMe } from '../lib/event';
import { longDate, until, weekday } from '../lib/time';
import { Empty, Notice } from '../ui';
import { Bars, Figure, Figures } from '../ui/Figures';

function Reminders({ summary }: { summary: Summary }) {
  return summary.plans.map((p) => {
    const over = Date.parse(p.endsAt) <= Date.now();
    return (
      <Notice key={p.eventId} tone={over ? 'bad' : 'info'}>
        <p>
          <strong>{p.eventName}</strong>:{' '}
          {over
            ? `${p.planName} habis pada ${longDate(p.endsAt)}. Perpanjang supaya booth tetap menerima tamu.`
            : `${p.planName} habis ${until(p.endsAt)}, ${longDate(p.endsAt)}.`}{' '}
          <Link to="/events/$id/activate" params={{ id: p.eventId }}>
            Perpanjang
          </Link>
        </p>
      </Notice>
    );
  });
}

export function HomePage() {
  const { current, canManage } = useMe();
  const { data } = useSuspenseQuery(queries.summary);
  const sent =
    data.photosTotal === 0 ? '—' : `${Math.floor((data.photosSent / data.photosTotal) * 100)}%`;
  const used = data.sessionsByDay.some((d) => d.total > 0);
  return (
    <>
      <div className="page-head">
        <h1>Ringkasan</h1>
        {canManage && data.events.length > 0 && (
          <Link to="/events/new" className="button main">
            Buat event
          </Link>
        )}
      </div>
      {data.suspended !== null && (
        <Notice tone="bad">
          <p>
            <strong>{current?.name} dihentikan sementara oleh sawostudio.</strong> Alasan:{' '}
            {data.suspended}. Booth tidak menerima tamu baru, tetapi foto yang sudah ada tetap bisa
            dibuka.
          </p>
        </Notice>
      )}
      <Reminders summary={data} />
      <Figures>
        <Figure label="Sesi hari ini" value={String(data.sessionsToday)} />
        <Figure
          label="Foto terkirim"
          value={sent}
          note={
            data.photosTotal > data.photosSent
              ? `${data.photosTotal - data.photosSent} masih menunggu`
              : '30 hari terakhir'
          }
        />
        <Figure
          label="Booth online"
          value={`${data.boothsOnline} / ${data.boothsTotal}`}
          note={data.boothsTotal === 0 ? 'Belum ada yang terhubung' : undefined}
        />
      </Figures>
      {data.events.length === 0 && !used ? (
        <Empty title="Belum ada event">
          <p>
            {canManage
              ? 'Isi nama dan tanggalnya, pilih template, lalu hubungkan booth.'
              : 'Event akan tampil di sini setelah dibuat oleh pemilik atau admin.'}
          </p>
          {canManage && (
            <Link to="/events/new" className="button main">
              Buat event pertama
            </Link>
          )}
        </Empty>
      ) : (
        <div className="halves">
          <section className="paper stack">
            <h2>Berjalan dan akan datang</h2>
            {data.events.length === 0 ? (
              <p>Tidak ada event yang sedang disiapkan.</p>
            ) : (
              <ul className="lines">
                {data.events.map((e) => (
                  <li key={e.id}>
                    <span>
                      <Link to="/events/$id" params={{ id: e.id }}>
                        {e.name}
                      </Link>
                      <small>
                        {e.kind === 'booth' ? 'Booth tetap' : longDate(e.startsAt, e.timezone)}
                      </small>
                    </span>
                    <span>{e.sessions} sesi</span>
                  </li>
                ))}
              </ul>
            )}
            <p>
              <Link to="/events">Semua event</Link>
            </p>
          </section>
          <Bars
            title="Sesi 7 hari terakhir"
            items={data.sessionsByDay.map((d) => ({ label: weekday(d.day), value: d.total }))}
          />
        </div>
      )}
    </>
  );
}
