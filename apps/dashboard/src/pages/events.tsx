import type { Event } from '@photobooth/contracts';
import { useMutation, useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, eventChanged, queries } from '../lib/api';
import { nextStep, phaseOf, useMe } from '../lib/event';
import { fromLocalInput, toLocalInput } from '../lib/time';
import { Button, Dialog, Empty, Failure, Field, toast } from '../ui';
import { EventTicket } from '../ui/EventTicket';

function DuplicateDialog({ event, onClose }: { event: Event; onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState(event.name);
  const [date, setDate] = useState('');
  const copy = useMutation({
    mutationFn: () => {
      // Jam mulai dan lamanya tetap sama, hanya tanggalnya yang berubah.
      const time = toLocalInput(event.startsAt, event.timezone).slice(11);
      const startsAt = fromLocalInput(`${date}T${time}`, event.timezone);
      const length = Date.parse(event.endsAt) - Date.parse(event.startsAt);
      const endsAt = new Date(Date.parse(startsAt) + length).toISOString();
      return api<Event>('POST', `/v1/events/${event.id}/duplicate`, { name, startsAt, endsAt });
    },
    onSuccess: (created) => {
      eventChanged(created);
      toast('Event diduplikasi. Periksa lagi, lalu terbitkan.');
      return navigate({ to: '/events/$id', params: { id: created.id } });
    },
  });
  return (
    <Dialog title="Duplikasi event" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          copy.mutate();
        }}
      >
        <p>Pengaturan dan template ikut disalin. Jam mulai dan selesainya sama.</p>
        <Field label="Nama event baru">
          {(p) => (
            <input
              {...p}
              required
              maxLength={120}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          )}
        </Field>
        <Field label="Tanggal">
          {(p) => (
            <input
              {...p}
              type="date"
              required
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
              }}
            />
          )}
        </Field>
        <Failure of={[copy]} />
        <div className="row end">
          <Button look="quiet" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" busy={copy.isPending}>
            Duplikasi
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function EventRow({ event, onCopy }: { event: Event; onCopy: (() => void) | undefined }) {
  const next = nextStep(event);
  return (
    <EventTicket
      event={event}
      title={
        <h3>
          <Link to="/events/$id" params={{ id: event.id }}>
            {event.name}
          </Link>
        </h3>
      }
    >
      {onCopy && (
        <button
          type="button"
          className="link"
          aria-label={`Duplikasi ${event.name}`}
          onClick={onCopy}
        >
          Duplikasi
        </button>
      )}
      {(onCopy ?? event.status !== 'draft') && (
        <Link
          to={next.to}
          params={{ id: event.id }}
          className="button dark"
          aria-label={`${next.label}, ${event.name}`}
        >
          {next.label}
        </Link>
      )}
    </EventTicket>
  );
}

export function EventsPage() {
  const { canManage, current } = useMe();
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage } = useSuspenseInfiniteQuery(
    queries.events,
  );
  const [search, setSearch] = useState('');
  const [copying, setCopying] = useState<Event | null>(null);
  const events = data.pages.flatMap((p) => p.items);
  const shown = events.filter((e) => e.name.toLowerCase().includes(search.trim().toLowerCase()));

  const isPast = (e: Event) => phaseOf(e).label === 'Selesai' || e.status === 'archived';
  // Yang paling dekat waktunya di atas, karena itu yang sedang disiapkan operator.
  const groups = (
    [
      ['Berjalan dan akan datang', shown.filter((e) => !isPast(e)).reverse()],
      ['Sudah selesai', shown.filter(isPast)],
    ] satisfies [string, Event[]][]
  ).filter(([, items]) => items.length > 0);

  if (!current) {
    return <Empty title="Akun ini khusus untuk aktivasi">Buka menu Aktivasi di atas.</Empty>;
  }
  return (
    <>
      <div className="page-head">
        <h1>Event</h1>
        {canManage && events.length > 0 && (
          <Link to="/events/new" className="button main">
            Buat event
          </Link>
        )}
      </div>
      {events.length > 3 && (
        <input
          type="search"
          className="search"
          aria-label="Cari event"
          placeholder="Cari nama event"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
      )}
      {events.length === 0 ? (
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
        groups.map(([title, items]) => (
          <section key={title} className="stack" aria-label={title}>
            <h2 className={groups.length > 1 ? '' : 'hidden'}>{title}</h2>
            <ul className="stack">
              {items.map((event) => (
                <li key={event.id}>
                  <EventRow
                    event={event}
                    onCopy={
                      canManage
                        ? () => {
                            setCopying(event);
                          }
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {events.length > 0 && shown.length === 0 && <p>Tidak ada event bernama “{search}”.</p>}
      {hasNextPage && (
        <Button look="quiet" busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          Muat event lainnya
        </Button>
      )}
      {copying && (
        <DuplicateDialog
          event={copying}
          onClose={() => {
            setCopying(null);
          }}
        />
      )}
    </>
  );
}
