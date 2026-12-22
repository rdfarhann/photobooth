import type { Look } from '@photobooth/imaging';
import { currentEvent } from '../booth-link/store';
import type { SessionRecord } from '../session-store/store';
import { BRAND } from '../settings';

/** Dibaca saat strip digambar, jadi perubahan nama event langsung terpakai. */
export function eventVariables(): Record<string, string> {
  const event = currentEvent();
  return {
    'event.name': event?.name ?? BRAND,
    'event.date': new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'long',
      ...(event ? { timeZone: event.timezone } : {}),
    }).format(event ? new Date(event.startsAt) : new Date()),
  };
}

export const lookOf = (s: Pick<SessionRecord, 'frame' | 'filter' | 'watermark'>): Look => ({
  variables: eventVariables(),
  frame: s.frame,
  filter: s.filter,
  watermark: s.watermark ? BRAND : undefined,
});
