import { capturePhoto, CameraError } from '@photobooth/camera';
import { builtinLayouts, defaultTexts, type BoothConfig } from '@photobooth/contracts';
import { slotToPixels } from '@photobooth/imaging';
import { useMachine } from '@xstate/react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { fromPromise } from 'xstate';
import { useBoothLink, useClosed } from '../booth-link/store';
import { CameraProblem } from '../camera-ui/CameraProblem';
import { CameraStage } from '../camera-ui/CameraStage';
import { Guide } from '../camera-ui/Guide';
import { guide, mirror } from '../camera-ui/options';
import type { CameraState } from '../camera-ui/use-camera';
import { lookOf } from '../edit/look';
import { useOverlays } from '../edit/overlays';
import { compose } from '../imaging-client/compose';
import { setLanguage, useTexts } from '../lang';
import {
  progressOf,
  sessionMachine,
  type CaptureInput,
  type Composed,
  type ComposeInput,
} from '../session-machine/session-machine';
import { recount, resumed, safely, settle, store, useStorage } from '../session-store/booth-store';
import { newSession, type BoothTemplate } from '../session-store/store';
import { sendNow } from '../sync/sync';
import { playShutter, playTick, wakeSound } from '../sound';
import { limitOf } from '../session-machine/limit';
import { Clock } from './Clock';
import { EditScreen } from './EditScreen';
import { FrameScreen } from './FrameScreen';
import { InterruptedDialog } from './InterruptedDialog';
import { OpeningScreen } from './OpeningScreen';
import { ResultScreen } from './ResultScreen';
import { ReviewActions } from './ReviewActions';
import { SetupScreen } from './SetupScreen';
import { useObjectUrl } from './use-object-url';

const demoTemplates: BoothTemplate[] = builtinLayouts.map(({ id, ...layout }) => ({
  ...layout,
  id,
  texts: defaultTexts(id),
}));

/** Template yang frame-nya belum terunduh tidak ditawarkan, karena hasilnya akan salah. */
const templatesOf = (
  config: BoothConfig | null,
  overlays: ReadonlyMap<string, unknown>,
): BoothTemplate[] =>
  config?.event
    ? config.templates
        .filter(({ frame }) => !frame || overlays.has(frame.id))
        .map(({ id, version, name, layout, texts, frame }) => ({
          id,
          overlayId: frame?.id,
          version,
          name,
          canvas: layout.canvas,
          slots: layout.slots,
          texts,
        }))
    : demoTemplates;

const boothMachine = sessionMachine.provide({
  actors: {
    capture: fromPromise<Blob, CaptureInput>(async ({ input: { video, session, index } }) => {
      if (!video) throw new CameraError('not-ready');
      const photo = await capturePhoto(video, mirror.on());
      if (session.eventId) await safely(() => store.savePhoto(session, index, photo));
      return photo;
    }),
    compose: fromPromise<Composed, ComposeInput>(async ({ input: { session, photos } }) => {
      const result = await compose(session.template, photos, lookOf(session));
      if (session.eventId) {
        await safely(() => store.complete(session, result.blob));
        sendNow();
      }
      return result;
    }),
  },
  actions: {
    discard: ({ context: { session } }) => {
      if (session?.eventId) void safely(() => store.discard(session.id));
    },
    saveLook: ({ context: { session } }) => {
      if (session?.eventId) void safely(() => store.saveLook(session.id, session));
    },
    tick: playTick,
    shutter: playShutter,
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
  const t = useTexts();
  const url = useObjectUrl(photo);
  return (
    <li className="lamp" data-active={active}>
      {url ? <img src={url} alt={t.photo(index + 1)} /> : index + 1}
    </li>
  );
}

interface Props {
  camera: CameraState;
  countdownSeconds: number;
}

export function SessionScreen({ camera, countdownSeconds }: Props) {
  const t = useTexts();
  const videoRef = useRef<HTMLVideoElement>(null);
  const { config } = useBoothLink();
  const { interrupted, localSessions } = useStorage();
  const closed = useClosed(localSessions);
  const overlays = useOverlays();
  const templates = useMemo(() => templatesOf(config, overlays), [config, overlays]);
  const limit = limitOf(config?.event);
  const [state, send] = useMachine(boothMachine, { input: { countdownSeconds } });
  const { photos, result, remaining, session, retakeIndex, deadline, error } = state.context;
  const idle = state.matches('idle');
  const inRoom = [
    'opening',
    'ready',
    'countdown',
    'capturing',
    'captured',
    'reviewing',
    'failed',
  ].some((s) => state.matches(s as 'opening'));

  useEffect(() => {
    if (idle) void recount(config);
  }, [idle, config]);
  // Diperiksa lagi setiap hitungan mulai, karena kamera bisa terlepas saat tamu mengecek foto.
  const counting = state.matches('countdown');
  useEffect(() => {
    if (camera.error) send({ type: 'CAMERA_LOST' });
  }, [camera.error, counting, send]);

  const reset = useCallback(() => {
    send({ type: 'RESET' });
    setLanguage('id');
  }, [send]);
  const agree = (template: BoothTemplate, galleryOptIn: boolean) => {
    const next = newSession(config, template, galleryOptIn);
    send({ type: 'AGREE', session: next, video: videoRef.current, limit });
  };
  const resume = async () => {
    if (!interrupted) return;
    const saved = await store.photos(interrupted);
    resumed();
    const video = videoRef.current;
    send({ type: 'RESUME', session: interrupted, photos: saved, video, limit });
  };

  const shots = session?.template.slots.length ?? 4;
  const reviewing = state.matches('reviewing');
  const ready = state.matches('ready');
  const current = reviewing
    ? photos.length - 1
    : (retakeIndex ?? Math.min(photos.length, shots - 1));
  const reviewUrl = useObjectUrl(reviewing ? photos[current] : undefined);
  const keep = useCallback(() => {
    send({ type: 'KEEP' });
  }, [send]);
  const retake = useCallback(() => {
    send({ type: 'RETAKE' });
  }, [send]);
  useEffect(() => {
    if (!ready) return;
    // Tombol maju di remote presentasi.
    const press = (e: KeyboardEvent) => {
      if (e.key === 'PageDown' && !e.repeat) send({ type: 'SHOOT' });
    };
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('keydown', press);
    };
  }, [ready, send]);
  const slot = session?.template.slots[current];
  const slotSize = slot && slotToPixels(slot, session.template.canvas);
  const half = Math.ceil(shots / 2);
  const lamps = (from: number, to: number) => (
    <ol className="lamps" start={from + 1}>
      {Array.from({ length: to - from }, (_, i) => from + i).map((i) => (
        <Lamp key={i} index={i} photo={photos[i]} active={inRoom && i === current} />
      ))}
    </ol>
  );

  return (
    <>
      {/* Bilik selalu terpasang di belakang layar lain, jadi kamera sudah siap saat tirai dibuka. */}
      <div className="screen room" role={inRoom ? 'main' : undefined} inert={!inRoom}>
        <p className="lens">
          {reviewing ? (
            t.check
          ) : ready ? (
            t.getReady
          ) : (
            <>
              {t.lens} <span aria-hidden="true" />
            </>
          )}
        </p>
        {inRoom && deadline !== null && !state.matches('failed') && <Clock deadline={deadline} />}
        <div className="room-row">
          {lamps(0, half)}
          <CameraStage
            stream={camera.stream}
            videoRef={videoRef}
            mirror={mirror.on()}
            {...(slotSize ? { slotRatio: slotSize.w / slotSize.h } : {})}
          >
            {(ready || counting) && guide.on() && <Guide />}
            {state.matches('countdown') && remaining > 0 && (
              <div className="countdown" key={remaining} aria-live="assertive">
                {remaining}
              </div>
            )}
            {reviewUrl && <img className="review" src={reviewUrl} alt={t.reviewAlt(current + 1)} />}
            {state.matches('captured') && <div className="flash" key={photos.length} />}
            {state.matches('failed') &&
              (camera.error ? (
                <CameraProblem error={camera.error} onRetry={camera.retry} />
              ) : (
                <div className="stage-message" role="alert">
                  <h2>{t.stopped}</h2>
                  <p>{t.stoppedHelp}</p>
                  <button
                    type="button"
                    className="button"
                    disabled={!camera.stream}
                    onClick={() => {
                      send({ type: 'RETRY' });
                    }}
                  >
                    {t.resume}
                  </button>
                </div>
              ))}
          </CameraStage>
          {lamps(half, shots)}
        </div>
        <div className="room-foot">
          <span>
            {retakeIndex !== null && !reviewing
              ? t.retaking(retakeIndex + 1)
              : t.photoOf(current + 1, shots)}
          </span>
          {reviewing ? (
            <ReviewActions
              progress={progressOf(state.context)}
              next={photos.length < shots ? t.nextPhoto(photos.length + 1) : t.nextFilter}
              onKeep={keep}
              onRetake={retake}
            />
          ) : (
            <div className="review-actions">
              <button
                type="button"
                className="button quiet"
                onClick={() => {
                  send({ type: 'CANCEL' });
                }}
              >
                {t.cancel}
              </button>
              {ready && (
                <button
                  type="button"
                  className="button big"
                  autoFocus
                  onClick={() => {
                    send({ type: 'SHOOT' });
                  }}
                >
                  {t.shoot}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {state.matches('opening') && (
        <div className="reveal" aria-hidden="true">
          <div />
          <div />
        </div>
      )}
      {idle && (
        <OpeningScreen
          camera={camera}
          hasTemplates={templates.length > 0}
          onStart={() => {
            wakeSound();
            send({ type: 'START' });
          }}
        />
      )}
      {idle && interrupted && (
        <InterruptedDialog
          onResume={() => {
            wakeSound();
            void resume();
          }}
          onDecline={() => void settle(interrupted).then(() => recount(config))}
        />
      )}
      {state.matches('setup') && (
        <SetupScreen
          templates={templates}
          onAgree={agree}
          onBack={() => {
            send({ type: 'CANCEL' });
          }}
        />
      )}
      {state.matches('framing') && session && (
        <FrameScreen
          session={session}
          deadline={deadline}
          onChoose={(frame) => {
            send({ type: 'LOOK', frame });
          }}
          onNext={() => {
            send({ type: 'NEXT' });
          }}
          onBack={() => {
            send({ type: 'BACK' });
          }}
        />
      )}
      {(state.matches('editing') || state.matches('composing')) && session && (
        <>
          <EditScreen
            session={session}
            photos={photos}
            deadline={deadline}
            failed={error !== null}
            onFilter={(filter) => {
              send({ type: 'LOOK', filter });
            }}
            onCrops={(crops) => {
              send({ type: 'LOOK', crops });
            }}
            onFinish={() => {
              send({ type: 'FINISH' });
            }}
          />
          {state.matches('composing') && (
            <div className="screen wait" role="status">
              {t.composing}
            </div>
          )}
        </>
      )}
      {state.matches('result') && result && session && (
        <ResultScreen
          result={result}
          canvas={session.template.canvas}
          session={session}
          onDone={reset}
          onAgain={
            closed || config?.event?.photoAgain === false
              ? undefined
              : () => {
                  wakeSound();
                  agree(session.template, session.consent.galleryOptIn);
                }
          }
        />
      )}
    </>
  );
}
