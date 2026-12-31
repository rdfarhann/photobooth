import { describe, expect, it } from 'vitest';
import { strip4 } from '@photobooth/contracts';
import {
  adjustedCrop,
  coverCrop,
  DEFAULT_CROP,
  MAX_ZOOM,
  panCrop,
  slotToPixels,
  zoomCrop,
  type Crop,
} from './geometry';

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

describe('geser dan zoom', () => {
  const slot = { w: 540, h: 369 };
  const photo = { width: 1920, height: 1080 };
  const at = (crop: Crop) => adjustedCrop(photo, slot, crop);

  it('tanpa pengaturan, hasilnya sama dengan potongan bawaan', () => {
    expect(at(DEFAULT_CROP)).toEqual(coverCrop(photo, slot));
  });

  it('menggeser foto ke kanan memperlihatkan sisi kirinya, lalu berhenti di tepi', () => {
    const moved = panCrop(photo, slot, DEFAULT_CROP, 0.05, 0);
    expect(at(moved).x).toBeCloseTo(at(DEFAULT_CROP).x - 0.05 * at(DEFAULT_CROP).w, 5);
    expect(at(panCrop(photo, slot, moved, 5, 0)).x).toBe(0);
  });

  it('zoom menahan bagian tengah, dan kembali ke posisi semula', () => {
    const near = zoomCrop(photo, slot, DEFAULT_CROP, 2);
    const [a, b] = [at(DEFAULT_CROP), at(near)];
    expect(b.w).toBeCloseTo(a.w / 2, 5);
    expect(b.x + b.w / 2).toBeCloseTo(a.x + a.w / 2, 5);
    expect(b.y + b.h / 2).toBeCloseTo(a.y + a.h / 2, 5);
    expect(at(zoomCrop(photo, slot, near, 1)).x).toBeCloseTo(a.x, 5);
  });

  it.each([
    ['1080p', 1920, 1080],
    ['VGA', 640, 480],
    ['potret', 1080, 1920],
  ])('slot tidak pernah kosong, digerakkan sembarang: %s', (_, width, height) => {
    const source = { width, height };
    let crop = DEFAULT_CROP;
    for (let i = 0; i < 500; i++) {
      crop =
        i % 3 === 0
          ? zoomCrop(source, slot, crop, 0.5 + 3 * Math.abs(Math.sin(i * 7.3)))
          : panCrop(source, slot, crop, Math.sin(i * 1.7), Math.cos(i * 2.9));
      const r = adjustedCrop(source, slot, crop);
      expect(crop.zoom).toBeGreaterThanOrEqual(1);
      expect(crop.zoom).toBeLessThanOrEqual(MAX_ZOOM);
      expect(r.w / r.h).toBeCloseTo(slot.w / slot.h, 5);
      expect(Math.min(r.x, r.y)).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(width + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(height + 1e-6);
    }
  });
});
