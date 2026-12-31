import { GRACE_DAYS, type EventPlan } from '@photobooth/contracts';

const DAY = 86_400_000;

export interface Paid {
  kind: 'event' | 'booth';
  paidFrom: Date | null;
  paidUntil: Date | null;
}

/** Sama dengan app.grace() di database. */
export const usableUntil = ({ kind, paidUntil }: Pick<Paid, 'kind' | 'paidUntil'>): Date | null =>
  paidUntil && new Date(paidUntil.getTime() + (kind === 'booth' ? GRACE_DAYS * DAY : 0));

export function planState(event: Paid, now = new Date()): EventPlan['state'] | null {
  const { paidFrom, paidUntil } = event;
  const last = usableUntil(event);
  if (!paidFrom || !paidUntil || !last) return null;
  if (now < paidFrom) return 'scheduled';
  if (now < paidUntil) return 'active';
  return now < last ? 'grace' : 'expired';
}

export const isUsable = (event: Paid, now = new Date()) => {
  const state = planState(event, now);
  return state !== null && state !== 'expired';
};
