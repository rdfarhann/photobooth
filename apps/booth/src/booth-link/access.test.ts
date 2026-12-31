import { describe, expect, it } from 'vitest';
import { boothTime, closedReason } from './access';

const DAY = 86_400_000;
const at = (day: number) => Date.UTC(2027, 0, day);
const iso = (day: number) => new Date(at(day)).toISOString();

describe('closedReason', () => {
  const config = {
    limits: { maxSessions: null, sessionsUsed: 0, watermark: false, limitedUntil: null },
    access: {
      suspended: false,
      until: iso(13),
      paidUntil: iso(10),
      offlineDays: 7,
      serverTime: iso(1),
    },
  };
  const reason = (day: number, lastContact = day) =>
    closedReason(config, 0, at(day), at(lastContact));

  it('masih buka selama tenggang, lalu tutup', () => {
    expect([reason(9), reason(12), reason(13)]).toEqual([null, null, 'expired']);
  });

  it('booth tetap harus terhubung minimal sekali dalam 7 hari', () => {
    expect([reason(7, 1), reason(8, 1)]).toEqual([null, 'offline']);
    const event = { ...config, access: { ...config.access, offlineDays: null } };
    expect(closedReason(event, 0, at(12), at(1))).toBeNull();
  });

  it('dihentikan sementara mengalahkan alasan lain', () => {
    const access = { ...config.access, suspended: true };
    expect(closedReason({ ...config, access }, 0, at(20), at(1))).toBe('suspended');
  });

  it('batas sesi percobaan dilepas saat event mulai', () => {
    const limits = { ...config.limits, maxSessions: 30, limitedUntil: iso(5) };
    const full = (day: number) => closedReason({ ...config, limits }, 30, at(day), at(day));
    expect([full(4), full(5)]).toEqual(['full', null]);
    const demo = { ...limits, limitedUntil: null };
    expect(closedReason({ ...config, limits: demo }, 30, at(4), at(4))).toBe('full');
  });
});

describe('boothTime', () => {
  const clock = { server: at(10), local: at(3), seen: at(10) };

  it('mengikuti jam server walau jam laptopnya salah', () => {
    expect(boothTime(clock, at(4), 0)).toBe(at(11));
  });

  it('jam laptop yang diundurkan tidak memundurkan waktu booth', () => {
    const later = { ...clock, seen: at(15) };
    expect(boothTime(later, at(1), 0)).toBe(at(15));
    expect(boothTime(later, at(1), DAY / 2)).toBe(at(15) + DAY / 2);
  });
});
