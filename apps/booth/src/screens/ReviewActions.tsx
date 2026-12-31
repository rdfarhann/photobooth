import { useEffect, useState } from 'react';
import { useTexts } from '../lang';
import { retakeWindow, reviewMs, type Progress } from '../session-machine/limit';
import { useSecondsLeft } from './Clock';

const WARN_SECONDS = 10;

const RetakeIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M16.5 10a6.5 6.5 0 1 1-2-4.7M16.8 1.8v4h-4" />
  </svg>
);

interface Props {
  progress: Progress;
  /** Misalnya “Lanjut foto 2”. */
  next: string;
  onKeep: () => void;
  onRetake: () => void;
}

/** Remote presentasi ikut berfungsi: maju memakai fotonya, mundur mengulang. */
export function ReviewActions({ progress, next, onKeep, onRetake }: Props) {
  const t = useTexts();
  // Tombol ulang hilang begitu waktunya tidak cukup lagi; setelah `end` fotonya dipakai sendiri.
  const [{ end, retakeEnd }] = useState(() => {
    const now = performance.now();
    return { end: now + reviewMs(progress, now), retakeEnd: now + retakeWindow(progress, now) };
  });
  const left = useSecondsLeft(end);
  const canRetake = useSecondsLeft(retakeEnd) > 0;
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === 'PageDown') onKeep();
      if (e.key === 'PageUp') onRetake();
    };
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('keydown', press);
    };
  }, [onKeep, onRetake]);
  return (
    <div className="review-actions">
      {canRetake && (
        <button type="button" className="button quiet" onClick={onRetake}>
          <RetakeIcon />
          {t.retake}
        </button>
      )}
      <button type="button" className="button big" onClick={onKeep} autoFocus>
        {next}
        {left <= WARN_SECONDS && (
          <span className="seconds" aria-hidden="true">
            {left}
          </span>
        )}
      </button>
    </div>
  );
}
