import type { Event } from '@photobooth/contracts';
import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { api, eventChanged, queries } from '../lib/api';
import { isActive, phaseOf, planStateLabel, useMe } from '../lib/event';
import { Button, Failure, toast } from '../ui';
import { EventTicket } from '../ui/EventTicket';
import { EventForm } from './event-form';

export function useEvent(): Event {
  const { id } = useParams({ strict: false }) as { id: string };
  return useSuspenseQuery(queries.event(id)).data;
}

const TABS = [
  { to: '/events/$id', label: 'Ringkasan' },
  { to: '/events/$id/templates', label: 'Template' },
  { to: '/events/$id/booths', label: 'Booth' },
  { to: '/events/$id/sessions', label: 'Sesi' },
  { to: '/events/$id/activate', label: 'Paket' },
] as const;

export function EventLayout() {
  const event = useEvent();
  const { canManage } = useMe();
  return (
    <>
      <EventTicket event={event} title={<h1>{event.name}</h1>}>
        {canManage && (
          <Link to="/events/$id/edit" params={{ id: event.id }} className="button quiet">
            Ubah
          </Link>
        )}
      </EventTicket>
      <nav className="tabs" aria-label="Bagian event">
        {TABS.map((tab) => (
          <Link key={tab.to} to={tab.to} params={{ id: event.id }} activeOptions={{ exact: true }}>
            {tab.label}
          </Link>
        ))}
      </nav>
      <Outlet />
    </>
  );
}

function Step({
  done,
  current,
  title,
  children,
}: {
  done: boolean;
  current: boolean;
  title: string;
  children: ReactNode;
}) {
  return (
    <li data-done={done} data-current={current} {...(current ? { 'aria-current': 'step' } : {})}>
      <div>
        <h3>
          {title}
          {done && <span className="hidden"> (selesai)</span>}
        </h3>
        {children}
      </div>
    </li>
  );
}

export function EventOverviewPage() {
  const event = useEvent();
  const { canManage } = useMe();
  const navigate = useNavigate();
  const booths = useQuery(queries.booths(event.id));
  const publish = useMutation({
    mutationFn: () => api<Event>('POST', `/v1/events/${event.id}/publish`),
    onSuccess: (saved) => {
      eventChanged(saved);
      toast('Event terbit. Sekarang hubungkan booth.');
      return navigate({ to: '/events/$id/booths', params: { id: saved.id } });
    },
  });
  const params = { id: event.id };
  const hasTemplate = event.templateIds.length > 0;
  const published = event.status !== 'draft';
  const connected = booths.data?.filter((b) => b.status === 'connected') ?? [];
  const ready = connected.length > 0;
  const over = phaseOf(event).label === 'Selesai';
  const fixed = event.kind === 'booth';
  const active = isActive(event);
  const canPublish = hasTemplate && (!fixed || active);

  return (
    <section className="paper">
      <h2>
        {over ? 'Event sudah selesai' : ready ? 'Booth siap menerima tamu' : 'Persiapan event'}
      </h2>
      <ol className="steps">
        <Step done={hasTemplate} current={!hasTemplate} title="Pilih template">
          <p>
            {hasTemplate
              ? `${event.templateIds.length} template ditawarkan ke tamu.`
              : 'Tentukan susunan foto yang bisa dipilih tamu.'}
          </p>
          {canManage && (
            <Link
              to="/events/$id/templates"
              params={params}
              {...(hasTemplate ? {} : { className: 'button main' })}
            >
              {hasTemplate ? 'Ubah template' : 'Pilih template'}
            </Link>
          )}
        </Step>
        {fixed && (
          <Step done={active} current={hasTemplate && !active} title="Pilih paket">
            <p>
              {event.plan
                ? `${event.plan.name}, ${planStateLabel(event.plan)}.`
                : event.requestedPlan
                  ? `${event.requestedPlan} menunggu pemeriksaan.`
                  : 'Booth tetap memakai paket Bulanan atau Tahunan.'}
            </p>
            <Link
              to="/events/$id/activate"
              params={params}
              {...(active || event.requestedPlan || !hasTemplate
                ? {}
                : { className: 'button main' })}
            >
              {event.plan ? 'Lihat paket' : 'Pilih paket'}
            </Link>
          </Step>
        )}
        <Step done={published} current={canPublish && !published} title="Terbitkan event">
          <p>
            {published
              ? 'Event sudah terbit dan siap dihubungkan dengan booth.'
              : 'Booth hanya bisa dihubungkan ke event yang sudah terbit.'}
          </p>
          <Failure of={[publish]} />
          {!published && canPublish && canManage && (
            <div className="row">
              <Button
                busy={publish.isPending}
                onClick={() => {
                  publish.mutate();
                }}
              >
                Terbitkan event
              </Button>
              {publish.error && event.plan === null && (
                <Link to="/events/$id/activate" params={params} className="button quiet">
                  Lihat paket berbayar
                </Link>
              )}
            </div>
          )}
        </Step>
        <Step done={ready} current={published && !ready && !over} title="Hubungkan booth">
          <p>
            {ready
              ? `Terhubung: ${connected.map((b) => b.name).join(', ')}.`
              : 'Buat kode di sini, lalu ketik di laptop booth.'}
          </p>
          {published && !over && (
            <Link
              to="/events/$id/booths"
              params={params}
              {...(ready ? {} : { className: 'button main' })}
            >
              {ready ? 'Lihat kondisi booth' : 'Hubungkan booth'}
            </Link>
          )}
        </Step>
      </ol>
    </section>
  );
}

export function EditEventPage() {
  const event = useEvent();
  // Kunci memastikan isian dibuat ulang saat berpindah event.
  return <EventForm key={event.id} event={event} />;
}
