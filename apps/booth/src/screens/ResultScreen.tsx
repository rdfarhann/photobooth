import { useEffect, useState } from 'react';
import { useTexts } from '../lang';
import { RESULT_SECONDS } from '../settings';
import type { Composed } from '../session-machine/session-machine';
import type { SessionRecord } from '../session-store/store';
import { useDelivery, useGuestLink } from '../sync/delivery';
import { printerOn, printStrip } from './print';
import { QrCode } from './QrCode';
import { useObjectUrl } from './use-object-url';

const EXTRA_SECONDS = 30;

interface Props {
  result: Composed;
  canvas: SessionRecord['template']['canvas'];
  session: SessionRecord;
  onDone: () => void;
  /** Kosong bila tamu harus kembali ke layar awal, misalnya di booth berbayar. */
  onAgain: (() => void) | undefined;
}

export function ResultScreen({ result, canvas, session, onDone, onAgain }: Props) {
  const t = useTexts();
  const card = canvas.width / canvas.height > 0.5;
  const url = useObjectUrl(result.blob);
  const link = useGuestLink(session);
  const delivery = useDelivery(session.id);
  // Memakai batas waktu, bukan jumlah tick, supaya tidak molor saat tab melambat.
  const [deadline, setDeadline] = useState(() => performance.now() + RESULT_SECONDS * 1000);
  const [left, setLeft] = useState(RESULT_SECONDS);

  const [canPrint] = useState(printerOn);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const update = () => {
      const ms = deadline - performance.now();
      if (printing) return;
      if (ms <= 0) onDone();
      else setLeft(Math.ceil(ms / 1000));
    };
    const timer = setInterval(update, 250);
    return () => {
      clearInterval(timer);
    };
  }, [deadline, onDone, printing]);

  const print = () => {
    if (!url) return;
    setPrinting(true);
    void printStrip(url, canvas).then(() => {
      setPrinting(false);
      // Jendela cetak menghentikan halaman, jadi waktunya dimulai lagi untuk memindai QR.
      setDeadline(performance.now() + RESULT_SECONDS * 1000);
    });
  };

  return (
    <main className="screen result" data-compose-ms={Math.round(result.ms)}>
      <div className="chute">
        <div className="chute-window">
          {url && (
            <img
              className="strip"
              src={url}
              alt={t.resultAlt}
              style={{ aspectRatio: `${canvas.width} / ${canvas.height}` }}
            />
          )}
        </div>
        <div className="chute-slot" aria-hidden="true" />
      </div>
      <div className="result-side">
        <h1>{t.result(card)}</h1>
        <div className="ticket">
          {link ? (
            <div className="scan">
              <QrCode value={link} label={t.qrLabel} />
              <div>
                <p className="ticket-title">{t.scan}</p>
                <p role="status">{t[delivery]}</p>
              </div>
            </div>
          ) : (
            <>
              <p className="ticket-title">{t.save}</p>
              <p>{t.saveHelp}</p>
              <a
                className="button dark"
                href={url}
                download={`sawostudio-${card ? 'kartu' : 'strip'}.jpg`}
              >
                {t.download(card)}
              </a>
            </>
          )}
        </div>
        <div className="timer">
          <span>{t.backIn(left)}</span>
          <button
            type="button"
            className="button quiet"
            onClick={() => {
              setDeadline((d) => d + EXTRA_SECONDS * 1000);
              setLeft((s) => s + EXTRA_SECONDS);
            }}
          >
            {t.addTime(EXTRA_SECONDS)}
          </button>
        </div>
        <div className="actions" data-print={canPrint && onAgain !== undefined}>
          {canPrint && (
            <button type="button" className="button big" disabled={printing} onClick={print}>
              {printing ? t.printing : t.print}
            </button>
          )}
          <button
            type="button"
            className={canPrint ? 'button soft' : 'button big'}
            onClick={onDone}
          >
            {t.done}
          </button>
          {onAgain && (
            <button type="button" className="button soft" onClick={onAgain}>
              {t.again}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
