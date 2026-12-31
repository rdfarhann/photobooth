import type { Event } from '@photobooth/contracts';
import type { ReactNode } from 'react';
import { phaseOf, tierLabel } from '../lib/event';
import { dayOf, monthOf, schedule } from '../lib/time';

/** Event tampil sebagai tiket: sobekan tanggal di kiri, isi di kanan. */
export function EventTicket({
  event,
  title,
  children,
}: {
  event: Event;
  title: ReactNode;
  children?: ReactNode;
}) {
  const phase = phaseOf(event);
  return (
    <article className="event-ticket">
      <div className="stub" aria-hidden="true">
        {event.kind === 'booth' ? (
          <span className="stub-word">Booth tetap</span>
        ) : (
          <>
            <strong>{dayOf(event.startsAt, event.timezone)}</strong>
            <span>{monthOf(event.startsAt, event.timezone)}</span>
          </>
        )}
      </div>
      <div className="event-ticket-body">
        <div>
          {title}
          <p>{schedule(event)}</p>
          <p className="marks">
            <span className={`mark ${phase.tone}`}>{phase.label}</span>
            <span className="mark plain">{tierLabel(event)}</span>
          </p>
        </div>
        {children && <div className="row">{children}</div>}
      </div>
    </article>
  );
}
