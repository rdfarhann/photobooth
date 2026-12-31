import { describe, expect, it } from 'vitest';
import { fromLocalInput, schedule, toLocalInput, until } from './time';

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

  it('booth tetap tidak punya waktu selesai', () => {
    const booth = { startsAt: '2027-02-14T02:00:00Z', endsAt: null, timezone: 'Asia/Jakarta' };
    expect(schedule(booth)).toBe('Booth tetap, sejak 14 Februari 2027');
  });

  it('sisa hari dibulatkan ke atas', () => {
    const now = Date.parse('2027-02-14T00:00:00Z');
    expect(until('2027-02-17T00:00:00Z', now)).toBe('3 hari lagi');
    expect(until('2027-02-15T12:00:00Z', now)).toBe('2 hari lagi');
    expect(until('2027-02-14T05:00:00Z', now)).toBe('kurang dari sehari lagi');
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
