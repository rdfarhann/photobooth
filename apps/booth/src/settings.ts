export const BRAND = 'sawostudio';

/** Layar hasil kembali ke pembuka setelah waktu ini, supaya foto tidak dilihat tamu berikutnya. */
export const RESULT_SECONDS = 45;

export const COUNTDOWNS = [3, 5, 10] as const;
const KEY = 'booth.countdown';

export function loadCountdown(): number {
  try {
    const saved = Number(localStorage.getItem(KEY));
    return COUNTDOWNS.find((s) => s === saved) ?? COUNTDOWNS[0];
  } catch {
    return COUNTDOWNS[0];
  }
}

export function saveCountdown(seconds: number): void {
  try {
    localStorage.setItem(KEY, String(seconds));
  } catch {
    // Tetap berlaku sampai halaman ditutup.
  }
}
