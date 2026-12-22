import { capturePhoto, CameraError } from '@photobooth/camera';
import { strip4 } from '@photobooth/contracts';
import { slotToPixels } from '@photobooth/imaging';
import { useMachine } from '@xstate/react';
import { useRef } from 'react';
import { fromPromise } from 'xstate';
import { CameraProblem } from '../camera-ui/CameraProblem';
import { CameraStage } from '../camera-ui/CameraStage';
import type { CameraState } from '../camera-ui/use-camera';
import { compose } from '../imaging-client/compose';
import { sessionMachine, type Composed } from '../session-machine/session-machine';
import { useObjectUrl } from './use-object-url';

const template = strip4;
const firstSlot = template.slots[0];
const slotSize = firstSlot && slotToPixels(firstSlot, template.canvas);

const eventText = () => ({
  'event.name': 'Photobooth',
  'event.date': new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(new Date()),
});

const boothMachine = sessionMachine.provide({
  actors: {
    capture: fromPromise<Blob, { video: HTMLVideoElement | null }>(({ input }) =>
      input.video ? capturePhoto(input.video) : Promise.reject(new CameraError('not-ready')),
    ),
    compose: fromPromise<Composed, { photos: Blob[] }>(({ input }) =>
      compose(template, input.photos, eventText()),
    ),
  },
});

function Thumbnail({ photo, index, active }: { photo?: Blob; index: number; active: boolean }) {
  const url = useObjectUrl(photo);
  return (
    <li className="shot" data-active={active}>
      {url ? <img src={url} alt={`Foto ${index + 1}`} /> : <span>{index + 1}</span>}
    </li>
  );
}

export function SessionScreen({ camera }: { camera: CameraState }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, send] = useMachine(boothMachine, {
    input: { shots: template.slots.length, countdownSeconds: 3 },
  });
  const { photos, result, remaining, shots, countdownSeconds } = state.context;
  const resultUrl = useObjectUrl(result?.blob);
  const running = !state.matches('idle') && !state.matches('result') && !state.matches('failed');

  // Kamera bermasalah di tengah sesi: buang sesi itu supaya tamu bisa langsung mulai lagi.
  const recover = () => {
    send({ type: 'CANCEL' });
    send({ type: 'RESET' });
    camera.retry();
  };

  if (state.matches('result')) {
    return (
      <main className="result">
        {resultUrl && <img className="strip" src={resultUrl} alt="Strip berisi empat foto" />}
        <div className="result-side">
          <h1>Strip sudah jadi</h1>
          <p className="muted">
            Tersusun dalam{' '}
            <strong data-testid="compose-ms">{Math.round(result?.ms ?? 0)} ms</strong>. Ukuran{' '}
            {template.canvas.width}×{template.canvas.height} piksel, siap cetak 2×6 inci.
          </p>
          <div className="actions">
            <a className="button" href={resultUrl} download="photobooth-strip.jpg">
              Unduh strip
            </a>
            <button
              type="button"
              className="button quiet"
              onClick={() => {
                send({ type: 'RESET' });
              }}
            >
              Foto lagi
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="session">
      <CameraStage
        stream={camera.stream}
        videoRef={videoRef}
        {...(slotSize ? { slot: slotSize } : {})}
      >
        {camera.error && <CameraProblem error={camera.error} onRetry={recover} />}
        {!camera.error && state.matches('countdown') && remaining > 0 && (
          <div className="countdown" key={remaining} aria-live="assertive">
            {remaining}
          </div>
        )}
        {state.matches('captured') && <div className="flash" key={photos.length} />}
        {state.matches('composing') && <div className="stage-message">Menyusun strip…</div>}
        {state.matches('failed') && !camera.error && (
          <div className="stage-message" role="alert">
            <h2>Sesi terhenti</h2>
            <p>Foto terakhir gagal diproses. Pastikan gambar kamera muncul, lalu ulangi.</p>
            <button
              type="button"
              className="button"
              onClick={() => {
                send({ type: 'RESET' });
              }}
            >
              Ulangi
            </button>
          </div>
        )}
      </CameraStage>

      <aside className="session-side">
        <ol className="shots" aria-label="Foto dalam sesi">
          {Array.from({ length: shots }, (_, i) => {
            const photo = photos[i];
            return (
              <Thumbnail
                key={i}
                index={i}
                active={running && i === photos.length}
                {...(photo ? { photo } : {})}
              />
            );
          })}
        </ol>
        {running ? (
          <button
            type="button"
            className="button quiet"
            onClick={() => {
              send({ type: 'CANCEL' });
            }}
          >
            Batal
          </button>
        ) : (
          <>
            <fieldset className="choices">
              <legend>Hitung mundur</legend>
              {[3, 5, 10].map((seconds) => (
                <label key={seconds}>
                  <input
                    type="radio"
                    name="countdown"
                    checked={countdownSeconds === seconds}
                    onChange={() => {
                      send({ type: 'SET_COUNTDOWN', seconds });
                    }}
                  />
                  <span>{seconds} dtk</span>
                </label>
              ))}
            </fieldset>
            <button
              type="button"
              className="button big"
              disabled={!camera.stream || !state.matches('idle')}
              onClick={() => {
                send({ type: 'START', video: videoRef.current });
              }}
            >
              Mulai foto
            </button>
          </>
        )}
      </aside>
    </main>
  );
}
