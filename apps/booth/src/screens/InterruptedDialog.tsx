import { useEffect, useRef } from 'react';
import { useTexts } from '../lang';

const WAIT_MS = 60_000;

/** Fotonya sengaja tidak ditampilkan: orang di depan booth belum tentu tamu yang sama. */
export function InterruptedDialog({
  onResume,
  onDecline,
}: {
  onResume: () => void;
  onDecline: () => void;
}) {
  const t = useTexts();
  const ref = useRef<HTMLDialogElement>(null);
  const decline = useRef(onDecline);
  useEffect(() => {
    decline.current = onDecline;
  }, [onDecline]);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    const timer = setTimeout(() => {
      decline.current();
    }, WAIT_MS);
    return () => {
      clearTimeout(timer);
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="terputus"
      onCancel={(e) => {
        e.preventDefault();
      }}
    >
      <h2 id="terputus">{t.interrupted}</h2>
      <p>{t.interruptedHelp}</p>
      <div className="operator-actions">
        <button type="button" className="button" onClick={onResume}>
          {t.resume}
        </button>
        <button type="button" className="button quiet" onClick={onDecline}>
          {t.interruptedNo}
        </button>
      </div>
    </dialog>
  );
}
