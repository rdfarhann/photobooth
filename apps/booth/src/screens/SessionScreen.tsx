import { capturePhoto, CameraError } from '@photobooth/camera';
import { strip4 } from '@photobooth/contracts';
import { slotToPixels } from '@photobooth/imaging';
import { useMachine } from '@xstate/react';
import { useCallback, useRef } from 'react';
import { fromPromise } from 'xstate';
import { currentEvent } from '../booth-link/store';
import { CameraProblem } from '../camera-ui/CameraProblem';
import { CameraStage } from '../camera-ui/CameraStage';
import type { CameraState } from '../camera-ui/use-camera';
import { compose } from '../imaging-client/compose';
import { sessionMachine, type Composed } from '../session-machine/session-machine';
import { BRAND } from '../settings';
import { OpeningScreen } from './OpeningScreen';
import { ResultScreen } from './ResultScreen';
import { useObjectUrl } from './use-object-url';

const template = strip4;
const firstSlot = template.slots[0];
const slotSize = firstSlot && slotToPixels(firstSlot, template.canvas);

/** Dibaca saat strip disusun, jadi perubahan nama event langsung terpakai. */
const eventText = () => {
  const event = currentEvent();
  return {
    'event.name': event?.name ?? BRAND,
    'event.date': new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'long',
      ...(event ? { timeZone: event.timezone } : {}),
    }).format(event ? new Date(event.startsAt) : new Date()),
  };
};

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

function Lamp({
  photo,
  index,
  active,
}: {
  photo: Blob | undefined;
  index: number;
  active: boolean;
}) {
  const url = useObjectUrl(photo);
  return (
    <li className="lamp" data-active={active}>
      {url ? <img src={url} alt={`Foto ${index + 1}`} /> : index + 1}
    </li>
  );
}

interface Props {
  camera: CameraState;
  countdownSeconds: number;
}

export function SessionScreen({ camera, countdownSeconds }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, send] = useMachine(boothMachine, {
    input: { shots: template.slots.length, countdownSeconds },
  });
  const { photos, result, remaining, shots } = state.context;
  const idle = state.matches('idle');
  const done = state.matches('result');
  const busy = !idle && !done && !state.matches('failed');

  const reset = useCallback(() => {
    send({ type: 'RESET' });
  }, [send]);
  const start = () => {
    send({ type: 'START', video: videoRef.current });
  };
  // Kamera bermasalah di tengah sesi: buang sesi itu supaya tamu bisa langsung mulai lagi.
  const recover = () => {
    send({ type: 'CANCEL' });
    reset();
    camera.retry();
  };

  const half = Math.ceil(shots / 2);
  const lamps = (from: number, to: number) => (
    <ol className="lamps" start={from + 1}>
      {Array.from({ length: to - from }, (_, i) => from + i).map((i) => (
        <Lamp key={i} index={i} photo={photos[i]} active={busy && i === photos.length} />
      ))}
    </ol>
  );

  return (
    <>
      {/* Bilik selalu terpasang di belakang layar lain, jadi kamera sudah siap saat tirai dibuka. */}
      <div className="screen room" inert={idle || done}>
        <p className="lens">
          Lihat ke lensa <span aria-hidden="true" />
        </p>
        <div className="room-row">
          {lamps(0, half)}
          <CameraStage
            stream={camera.stream}
            videoRef={videoRef}
            {...(slotSize ? { slotRatio: slotSize.w / slotSize.h } : {})}
          >
            {busy && camera.error && <CameraProblem error={camera.error} onRetry={recover} />}
            {!camera.error && state.matches('countdown') && remaining > 0 && (
              <div className="countdown" key={remaining} aria-live="assertive">
                {remaining}
              </div>
            )}
            {state.matches('captured') && <div className="flash" key={photos.length} />}
            {state.matches('composing') && <div className="stage-message">Menyusun strip…</div>}
            {state.matches('failed') && (
              <div className="stage-message" role="alert">
                {camera.error ? (
                  <CameraProblem error={camera.error} onRetry={recover} />
                ) : (
                  <>
                    <h2>Sesi terhenti</h2>
                    <p>Foto terakhir gagal diproses. Pastikan gambar kamera muncul, lalu ulangi.</p>
                    <button type="button" className="button" onClick={reset}>
                      Ulangi
                    </button>
                  </>
                )}
              </div>
            )}
          </CameraStage>
          {lamps(half, shots)}
        </div>
        <div className="room-foot">
          <span>
            {photos.length < shots ? `Foto ${photos.length + 1} dari ${shots}` : 'Selesai'}
          </span>
          <button
            type="button"
            className="button quiet"
            onClick={() => {
              send({ type: 'CANCEL' });
            }}
          >
            Batal
          </button>
        </div>
      </div>

      {state.matches('opening') && (
        <div className="reveal" aria-hidden="true">
          <div />
          <div />
        </div>
      )}
      {idle && <OpeningScreen camera={camera} onStart={start} />}
      {done && result && (
        <ResultScreen
          result={result}
          onDone={reset}
          onAgain={() => {
            reset();
            start();
          }}
        />
      )}
    </>
  );
}
