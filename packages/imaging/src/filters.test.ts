import { describe, expect, it } from 'vitest';
import { applyFilter, FILTER_IDS, type FilterId } from './filters';

const run = (id: FilterId, ...rgb: [number, number, number]) => {
  const pixels = new Uint8ClampedArray([...rgb, 255]);
  applyFilter(pixels, id);
  return [...pixels];
};

describe('applyFilter', () => {
  it('warna tidak mengubah foto', () => {
    expect(run('warna', 12, 130, 250)).toEqual([12, 130, 250, 255]);
  });

  it.each(['hitam-putih', 'kontras'] as const)('%s menghasilkan abu-abu murni', (id) => {
    const [r, g, b] = run(id, 200, 90, 40);
    expect([g, b]).toEqual([r, r]);
  });

  // Nilai acuan. Perubahan di sini berarti warna strip tamu ikut berubah.
  it.each<[FilterId, number[]]>([
    ['hitam-putih', [167, 167, 167, 255]],
    ['sepia', [205, 180, 143, 255]],
    ['kontras', [203, 203, 203, 255]],
    ['hangat', [214, 145, 92, 255]],
    ['pudar', [189, 158, 142, 255]],
  ])('%s tetap sama untuk warna kulit', (id, expected) => {
    expect(run(id, 190, 143, 112)).toEqual(expected);
  });

  it('kontras membuat gelap makin gelap dan terang makin terang', () => {
    expect(run('kontras', 60, 60, 60)[0]).toBeLessThan(30);
    expect(run('kontras', 200, 200, 200)[0]).toBe(255);
  });

  it('transparansi tidak tersentuh', () => {
    for (const id of FILTER_IDS) {
      const pixels = new Uint8ClampedArray([1, 2, 3, 77]);
      applyFilter(pixels, id);
      expect(pixels[3]).toBe(77);
    }
  });
});
