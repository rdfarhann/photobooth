import { describe, expect, it } from 'vitest';
import { expiryOf } from './booth';

const now = new Date('2027-02-14T12:00:00Z');
const expiry = (captured: string) => expiryOf(new Date(captured), 30, now).toISOString();

describe('expiryOf', () => {
  it('dihitung dari waktu foto diambil', () => {
    expect(expiry('2027-02-12T12:00:00Z')).toBe('2027-03-14T12:00:00.000Z');
  });

  it('jam booth yang terlalu cepat atau tertinggal tidak merusak masa simpan', () => {
    expect(expiry('2031-01-01T00:00:00Z')).toBe('2027-03-16T12:00:00.000Z');
    expect(expiry('1970-01-01T00:00:00Z')).toBe('2027-03-09T12:00:00.000Z');
  });
});
