/**
 * Dihitung dari jam, bukan dari jumlah tick, supaya tidak molor saat laptop sibuk.
 * Mengembalikan fungsi untuk membatalkan.
 */
export function startCountdown(
  seconds: number,
  onTick: (remaining: number) => void,
  onDone: () => void,
): () => void {
  const end = performance.now() + seconds * 1000;
  let shown = seconds;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const step = () => {
    const left = end - performance.now();
    if (left <= 0) {
      onDone();
      return;
    }
    const remaining = Math.ceil(left / 1000);
    if (remaining !== shown) {
      shown = remaining;
      onTick(remaining);
    }
    timer = setTimeout(step, Math.min(50, left));
  };
  onTick(seconds);
  timer = setTimeout(step, 50);
  return () => {
    clearTimeout(timer);
  };
}
