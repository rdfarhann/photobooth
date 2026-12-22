import { describe, expect, it } from 'vitest';
import { strip4, templateSchema } from './index';

describe('templateSchema', () => {
  it('menerima strip bawaan berukuran 2×6 inci', () => {
    expect(strip4.canvas.width / strip4.canvas.dpi).toBe(2);
    expect(strip4.canvas.height / strip4.canvas.dpi).toBe(6);
    expect(strip4.slots).toHaveLength(4);
  });

  it('menolak slot yang keluar dari kanvas', () => {
    const bad = { ...strip4, slots: [{ x: 0.5, y: 0, w: 0.6, h: 0.2 }] };
    expect(templateSchema.safeParse(bad).success).toBe(false);
  });

  it('menolak template tanpa slot', () => {
    expect(templateSchema.safeParse({ ...strip4, slots: [] }).success).toBe(false);
  });

  it('slot bawaan tidak saling menimpa', () => {
    strip4.slots.slice(1).forEach((slot, i) => {
      const previous = strip4.slots[i];
      if (!previous) throw new Error('slot hilang');
      expect(slot.y).toBeGreaterThan(previous.y + previous.h);
    });
  });
});
