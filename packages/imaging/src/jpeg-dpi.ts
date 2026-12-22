/**
 * Canvas tidak menuliskan DPI yang benar. Tanpa ini, printer bisa memilih ukuran cetak sendiri.
 * Mengubah kepadatan di header JFIF, atau menambah header bila belum ada.
 */
export function setJpegDpi(jpeg: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Bukan file JPEG');
  if (!Number.isInteger(dpi) || dpi < 1 || dpi > 0xffff) throw new RangeError('DPI tidak valid');
  const hi = dpi >> 8;
  const lo = dpi & 0xff;

  if (hasJfif(jpeg)) {
    const out = new Uint8Array(jpeg);
    out.set([1, hi, lo, hi, lo], 13);
    return out;
  }
  const app0 = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, hi, lo, hi, lo, 0, 0];
  const out = new Uint8Array(jpeg.length + app0.length);
  out.set([0xff, 0xd8]);
  out.set(app0, 2);
  out.set(jpeg.subarray(2), 2 + app0.length);
  return out;
}

function hasJfif(b: Uint8Array): boolean {
  return b[2] === 0xff && b[3] === 0xe0 && String.fromCharCode(...b.subarray(6, 10)) === 'JFIF';
}
