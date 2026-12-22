import { describe, expect, it, vi } from 'vitest';
import { strip4 } from '@photobooth/contracts';
import { drawTemplate, fillText, type Context2D, type PhotoSource } from './compose';
import { setJpegDpi } from './jpeg-dpi';

const photo = { width: 1920, height: 1080 } as PhotoSource;
const fakeContext = () => ({ fillRect: vi.fn(), drawImage: vi.fn(), fillText: vi.fn() });

describe('drawTemplate', () => {
  it('menggambar setiap foto ke slotnya sendiri, sesuai urutan', () => {
    const ctx = fakeContext();
    const photos = [1, 2, 3, 4].map((id) => ({ ...photo, id }) as unknown as PhotoSource);
    drawTemplate(ctx as unknown as Context2D, strip4, photos, {
      variables: { 'event.name': 'Wisuda' },
    });

    expect(ctx.drawImage.mock.calls.map((c) => c[0])).toEqual(photos);
    expect(ctx.drawImage.mock.calls.map((c) => c[6])).toEqual([36, 423, 810, 1197]);
    expect(ctx.fillText.mock.calls[0]?.[0]).toBe('Wisuda');
  });

  it('menolak jumlah foto yang tidak sesuai', () => {
    const draw = () => {
      drawTemplate(fakeContext() as unknown as Context2D, strip4, [photo]);
    };
    expect(draw).toThrow('Butuh 4 foto, diterima 1');
  });
});

describe('fillText', () => {
  it('mengisi variabel dan mengosongkan yang tidak dikenal', () => {
    expect(fillText('{{event.name}} / {{ tidak.ada }}', { 'event.name': 'Ulang Tahun' })).toBe(
      'Ulang Tahun / ',
    );
  });
});

describe('setJpegDpi', () => {
  const jfif = [
    0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
  ];
  const density = (b: Uint8Array) => ({
    unit: b[13],
    x: ((b[14] ?? 0) << 8) | (b[15] ?? 0),
    y: ((b[16] ?? 0) << 8) | (b[17] ?? 0),
  });

  it('mengubah header JFIF tanpa mengubah sisa file atau masukan', () => {
    const input = new Uint8Array([...jfif, 0xff, 0xd9]);
    const out = setJpegDpi(input, 300);
    expect(density(out)).toEqual({ unit: 1, x: 300, y: 300 });
    expect(out).toHaveLength(input.length);
    expect([...out.slice(18)]).toEqual([...input.slice(18)]);
    expect(input[13]).toBe(0);
  });

  it('menambah header bila belum ada', () => {
    const out = setJpegDpi(new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 7, 7]), 300);
    expect(density(out)).toEqual({ unit: 1, x: 300, y: 300 });
    expect([...out.slice(20)]).toEqual([0xff, 0xdb, 7, 7]);
  });

  it('menolak file selain JPEG', () => {
    expect(() => setJpegDpi(new Uint8Array([0x89, 0x50]), 300)).toThrow('Bukan file JPEG');
  });
});
