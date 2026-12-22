import { describe, expect, it } from 'vitest';
import { strip4 } from '@photobooth/contracts';
import { coverCrop, slotToPixels } from './geometry';

describe('slotToPixels', () => {
  it('menempatkan slot pertama strip pada piksel yang benar', () => {
    const slot = strip4.slots[0];
    if (!slot) throw new Error('slot hilang');
    expect(slotToPixels(slot, strip4.canvas)).toEqual({ x: 30, y: 36, w: 540, h: 369 });
  });
});

describe('coverCrop', () => {
  const slot = { w: 540, h: 369 };

  it.each([
    ['1080p', 1920, 1080],
    ['720p', 1280, 720],
    ['VGA', 640, 480],
    ['potret', 1080, 1920],
    ['lebih kecil dari slot', 320, 240],
  ])('menjaga proporsi dan tetap di dalam foto: %s', (_, width, height) => {
    const c = coverCrop({ width, height }, slot);
    expect(c.w / c.h).toBeCloseTo(slot.w / slot.h, 5);
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.y).toBeGreaterThanOrEqual(0);
    expect(c.x + c.w).toBeLessThanOrEqual(width + 1e-6);
    expect(c.y + c.h).toBeLessThanOrEqual(height + 1e-6);
    expect(Math.abs(c.w - width) < 1e-6 || Math.abs(c.h - height) < 1e-6).toBe(true);
  });

  it('memotong lebih sedikit di bagian atas daripada bawah', () => {
    const c = coverCrop({ width: 1080, height: 1920 }, slot);
    expect(c.y).toBeLessThan(1920 - (c.y + c.h));
  });

  it('memotong kiri dan kanan sama besar', () => {
    const c = coverCrop({ width: 1920, height: 1080 }, slot);
    expect(c.x).toBeCloseTo(1920 - (c.x + c.w), 5);
  });

  it('menolak kamera yang belum siap', () => {
    expect(() => coverCrop({ width: 0, height: 0 }, slot)).toThrow(RangeError);
  });
});
