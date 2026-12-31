import { describe, expect, it } from 'vitest';
import { planState } from './plan-state';

const at = (value: string) => new Date(`${value}T00:00:00Z`);
const state = (kind: 'event' | 'booth', now: string) =>
  planState({ kind, paidFrom: at('2027-01-10'), paidUntil: at('2027-01-13') }, at(now));

describe('planState', () => {
  it.each([
    ['event', '2027-01-09', 'scheduled'],
    ['event', '2027-01-10', 'active'],
    ['event', '2027-01-13', 'expired'],
    ['booth', '2027-01-12', 'active'],
    ['booth', '2027-01-13', 'grace'],
    ['booth', '2027-01-15', 'grace'],
    ['booth', '2027-01-16', 'expired'],
  ] as const)('%s pada %s: %s', (kind, now, expected) => {
    expect(state(kind, now)).toBe(expected);
  });

  it('tanpa paket', () => {
    expect(planState({ kind: 'event', paidFrom: null, paidUntil: null })).toBeNull();
  });
});
