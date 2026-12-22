import { useEffect, useState } from 'react';
import { RESULT_SECONDS } from '../settings';
import type { Composed } from '../session-machine/session-machine';
import { useObjectUrl } from './use-object-url';

const EXTRA_SECONDS = 30;

interface Props {
  result: Composed;
  onDone: () => void;
  onAgain: () => void;
}

export function ResultScreen({ result, onDone, onAgain }: Props) {
  const url = useObjectUrl(result.blob);
  // Memakai batas waktu, bukan jumlah tick, supaya tidak molor saat tab melambat.
  const [deadline, setDeadline] = useState(() => performance.now() + RESULT_SECONDS * 1000);
  const [left, setLeft] = useState(RESULT_SECONDS);

  useEffect(() => {
    const update = () => {
      const ms = deadline - performance.now();
      if (ms <= 0) onDone();
      else setLeft(Math.ceil(ms / 1000));
    };
    const timer = setInterval(update, 250);
    return () => {
      clearInterval(timer);
    };
  }, [deadline, onDone]);

  return (
    <main className="screen result" data-compose-ms={Math.round(result.ms)}>
      <div className="chute">
        <div className="chute-window">
          {url && <img className="strip" src={url} alt="Strip berisi empat foto" />}
        </div>
        <div className="chute-slot" aria-hidden="true" />
      </div>
      <div className="result-side">
        <h1>Ini strip kalian!</h1>
        <div className="ticket">
          <p className="ticket-title">Simpan sebelum pergi</p>
          <p>
            Strip ini siap cetak ukuran 2×6 inci. Setelah layar kembali ke awal, fotonya dihapus.
          </p>
          <a className="button dark" href={url} download="sawostudio-strip.jpg">
            Unduh strip
          </a>
        </div>
        <div className="timer">
          <span>Kembali ke awal dalam {left} detik</span>
          <button
            type="button"
            className="button quiet"
            onClick={() => {
              setDeadline((d) => d + EXTRA_SECONDS * 1000);
              setLeft((s) => s + EXTRA_SECONDS);
            }}
          >
            Tambah {EXTRA_SECONDS} detik
          </button>
        </div>
        <div className="actions">
          <button type="button" className="button big" onClick={onDone}>
            Selesai
          </button>
          <button type="button" className="button soft" onClick={onAgain}>
            Foto lagi
          </button>
        </div>
      </div>
    </main>
  );
}
