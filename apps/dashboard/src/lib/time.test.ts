import { describe, expect, it } from 'vitest';
import { fromLocalInput, schedule, toLocalInput } from './time';

describe('waktu event', () => {
  it.each([
    ['2027-02-14T09:00', 'Asia/Jakarta', '2027-02-14T02:00:00.000Z'],
    ['2027-02-14T00:30', 'Asia/Jayapura', '2027-02-13T15:30:00.000Z'],
    // Sehari setelah jam musim panas dimulai, dan tepat sebelum pergantiannya.
    ['2027-03-28T12:00', 'Europe/Berlin', '2027-03-28T10:00:00.000Z'],
    ['2027-03-28T01:30', 'Europe/Berlin', '2027-03-28T00:30:00.000Z'],
  ])('%s di %s', (local, zone, utc) => {
    expect(fromLocalInput(local, zone)).toBe(utc);
    expect(toLocalInput(utc, zone)).toBe(local);
  });

  it('menampilkan jadwal di zona event', () => {
    const event = {
      startsAt: '2027-02-14T02:00:00Z',
      endsAt: '2027-02-14T10:00:00Z',
      timezone: 'Asia/Jakarta',
    };
    expect(schedule(event)).toBe('14 Februari 2027, 09.00–17.00 WIB');
    expect(schedule({ ...event, endsAt: '2027-02-14T18:00:00Z' })).toBe(
      '14 Februari 2027, 09.00–15 Februari 2027, 01.00 WIB',
    );
  });
});
