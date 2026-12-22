/** Matriks warna 3×4 per baris: tiga pengali RGB dan satu geseran (0–255). */
type Matrix = readonly number[];

const identity: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const [LR, LG, LB] = [0.2126, 0.7152, 0.0722];

const contrast = (c: number): Matrix => {
  const o = 127.5 * (1 - c);
  return [c, 0, 0, o, 0, c, 0, o, 0, 0, c, o];
};
const brightness = (b: number): Matrix => [b, 0, 0, 0, 0, b, 0, 0, 0, 0, b, 0];
const saturate = (s: number): Matrix => {
  const [r, g, b] = [LR * (1 - s), LG * (1 - s), LB * (1 - s)];
  return [r + s, g, b, 0, r, g + s, b, 0, r, g, b + s, 0];
};
const sepia = (a: number): Matrix => {
  const full = [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0];
  return full.map((v, i) => v * a + (identity[i] ?? 0) * (1 - a));
};

/** Menggabungkan langkah berurutan menjadi satu matriks, jadi setiap piksel dihitung sekali. */
function chain(...steps: Matrix[]): Matrix {
  return steps.reduce((first, next) =>
    Array.from({ length: 12 }, (_, i) => {
      const row = Math.floor(i / 4) * 4;
      const col = i % 4;
      const sum = [0, 1, 2].reduce(
        (total, k) => total + (next[row + k] ?? 0) * (first[k * 4 + col] ?? 0),
        0,
      );
      return col === 3 ? sum + (next[row + 3] ?? 0) : sum;
    }),
  );
}

export const FILTER_IDS = ['warna', 'hitam-putih', 'sepia', 'kontras', 'hangat', 'pudar'] as const;
export type FilterId = (typeof FILTER_IDS)[number];

const MATRICES: Record<FilterId, Matrix> = {
  warna: identity,
  'hitam-putih': chain(saturate(0), contrast(1.18), brightness(1.08)),
  sepia: chain(sepia(0.85), contrast(1.05), saturate(0.9)),
  kontras: chain(saturate(0), contrast(1.8), brightness(1.2)),
  hangat: chain(saturate(1.12), [1.07, 0, 0, 6, 0, 1.01, 0, 2, 0, 0, 0.86, 0]),
  pudar: chain(saturate(0.7), contrast(0.82), [1, 0, 0, 20, 0, 1, 0, 16, 0, 0, 1, 18]),
};

/** Mengubah piksel di tempat. Dipakai pratinjau dan ekspor, jadi warnanya sama. */
export function applyFilter(pixels: Uint8ClampedArray, id: FilterId): void {
  if (id === 'warna') return;
  const m = MATRICES[id] as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] as number;
    const g = pixels[i + 1] as number;
    const b = pixels[i + 2] as number;
    pixels[i] = m[0] * r + m[1] * g + m[2] * b + m[3];
    pixels[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
    pixels[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
  }
}
