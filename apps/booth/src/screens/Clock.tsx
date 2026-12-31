import { useEffect, useState } from 'react';
import { useTexts } from '../lang';

const URGENT_SECONDS = 30;

/** Detik yang tersisa sampai `end`, dibulatkan ke atas. */
export function useSecondsLeft(end: number): number {
  const read = () => Math.max(0, Math.ceil((end - performance.now()) / 1000));
  const [left, setLeft] = useState(read);
  useEffect(() => {
    const update = () => {
      setLeft(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    };
    update();
    const timer = setInterval(update, 250);
    return () => {
      clearInterval(timer);
    };
  }, [end]);
  return left;
}

/** Sisa waktu sesi yang dibatasi penyelenggara. */
export function Clock({ deadline }: { deadline: number }) {
  const t = useTexts();
  const left = useSecondsLeft(deadline);
  return (
    <span className="clock" role="timer" data-urgent={left <= URGENT_SECONDS}>
      {t.timeLeft}{' '}
      <strong>
        {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
      </strong>
    </span>
  );
}
