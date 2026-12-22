export interface Measurements {
  camera: string;
  width: number;
  height: number;
  fps: number;
  composeMs: number[];
  worker: boolean;
}

export interface Check {
  label: string;
  value: string;
  pass: boolean;
  help: string;
}

export const LIMITS = { height: 720, fps: 24, composeMs: 2000 };

/** Persentil dengan metode nearest-rank. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN;
}

export function evaluate(m: Measurements): Check[] {
  const p95 = percentile(m.composeMs, 95);
  return [
    {
      label: 'Resolusi kamera',
      value: `${m.width}×${m.height}`,
      pass: Math.min(m.width, m.height) >= LIMITS.height,
      help: 'Pilih kamera lain. Hasil cetak akan buram di bawah 720p.',
    },
    {
      label: 'Kelancaran gambar',
      value: `${m.fps.toFixed(1)} fps`,
      pass: m.fps >= LIMITS.fps,
      help: 'Tambah cahaya dan pasang webcam langsung ke port USB laptop.',
    },
    {
      label: 'Waktu menyusun strip (p95)',
      value: `${Math.round(p95)} ms`,
      pass: p95 <= LIMITS.composeMs,
      help: 'Tutup aplikasi lain dan pastikan laptop terhubung ke listrik.',
    },
  ];
}
