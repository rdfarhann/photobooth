import type { FilterId, FrameId } from '@photobooth/imaging';
import { assign, fromCallback, fromPromise, setup } from 'xstate';
import type { SessionRecord } from '../session-store/store';
import { startCountdown } from './countdown';

export interface Composed {
  blob: Blob;
  ms: number;
}
export interface CaptureInput {
  video: HTMLVideoElement | null;
  session: SessionRecord;
  index: number;
}
export interface ComposeInput {
  session: SessionRecord;
  photos: Blob[];
}

interface Context {
  /** Elemen video sumber foto, diberikan saat sesi dimulai. */
  video: HTMLVideoElement | null;
  session: SessionRecord | null;
  countdownSeconds: number;
  remaining: number;
  photos: Blob[];
  /** Foto yang sedang diulang, atau null saat mengambil foto baru. */
  retakeIndex: number | null;
  retakesLeft: number;
  result: Composed | null;
  error: unknown;
}

type Event =
  | { type: 'START' }
  | { type: 'AGREE'; session: SessionRecord; video: HTMLVideoElement | null; retakes: number }
  | {
      type: 'RESUME';
      session: SessionRecord;
      photos: Blob[];
      video: HTMLVideoElement | null;
      retakes: number;
    }
  | { type: 'LOOK'; frame?: FrameId; filter?: FilterId }
  | { type: 'RETAKE'; index: number }
  | { type: 'FINISH' }
  | { type: 'CAMERA_LOST' }
  | { type: 'RETRY' }
  | { type: 'CANCEL' }
  | { type: 'RESET' }
  | { type: 'TICK'; remaining: number }
  | { type: 'COUNTDOWN_DONE' };

/** Sama dengan durasi animasi tirai di styles.css. */
export const CURTAIN_MS = 1000;
/** Tamu yang pergi di tengah jalan tidak menahan antrean. */
export const SETUP_MS = 60_000;
export const EDIT_MS = 120_000;

const cleared = {
  session: null,
  photos: [],
  retakeIndex: null,
  retakesLeft: 0,
  result: null,
  error: null,
  remaining: 0,
  video: null,
};

/**
 * Satu-satunya tempat yang menentukan urutan sesi. `capture` dan `compose` diisi oleh layar,
 * sehingga urutannya bisa diuji tanpa kamera. Keduanya baru selesai setelah hasilnya tersimpan.
 */
export const sessionMachine = setup({
  types: {
    context: {} as Context,
    events: {} as Event,
    input: {} as { countdownSeconds: number },
  },
  actors: {
    countdown: fromCallback<Event, { seconds: number }>(({ input, sendBack }) =>
      startCountdown(
        input.seconds,
        (remaining) => {
          sendBack({ type: 'TICK', remaining });
        },
        () => {
          sendBack({ type: 'COUNTDOWN_DONE' });
        },
      ),
    ),
    capture: fromPromise<Blob, CaptureInput>(() =>
      Promise.reject(new Error('capture belum dipasang')),
    ),
    compose: fromPromise<Composed, ComposeInput>(() =>
      Promise.reject(new Error('compose belum dipasang')),
    ),
  },
  guards: {
    needsMore: ({ context }) =>
      context.photos.length < (context.session?.template.slots.length ?? 0),
    retaking: ({ context }) => context.retakeIndex !== null,
    canRetake: ({ context, event }) =>
      event.type === 'RETAKE' && context.retakesLeft > 0 && event.index < context.photos.length,
  },
  actions: {
    clear: assign(cleared),
    stopRetake: assign({ retakeIndex: null }),
    keepError: assign({ error: (_, error: unknown) => error }),
    /** Diisi layar: membuang foto sesi yang dibatalkan. */
    discard: () => undefined,
    /** Diisi layar: menyimpan pilihan frame dan filter. */
    saveLook: () => undefined,
    tick: () => undefined,
    shutter: () => undefined,
  },
}).createMachine({
  id: 'session',
  context: ({ input }) => ({ ...input, ...cleared }),
  initial: 'idle',
  states: {
    idle: {
      on: {
        START: { target: 'setup', actions: 'clear' },
        RESUME: {
          target: 'resuming',
          actions: [
            'clear',
            assign(({ event }) => ({
              session: event.session,
              photos: event.photos,
              video: event.video,
              retakesLeft: event.retakes,
            })),
          ],
        },
      },
    },
    resuming: {
      always: [{ guard: 'needsMore', target: 'opening' }, { target: 'editing' }],
    },
    /** Pilih susunan foto dan baca persetujuan. */
    setup: {
      after: { [SETUP_MS]: 'idle' },
      on: {
        AGREE: {
          target: 'opening',
          actions: assign(({ event }) => ({
            session: event.session,
            video: event.video,
            retakesLeft: event.retakes,
          })),
        },
        CANCEL: 'idle',
      },
    },
    opening: {
      // Tirai terbuka dulu, supaya hitungan pertama tidak terpotong.
      after: { [CURTAIN_MS]: 'countdown' },
      on: {
        CANCEL: { target: 'idle', actions: ['discard', 'clear'] },
        CAMERA_LOST: 'failed',
      },
    },
    countdown: {
      invoke: {
        src: 'countdown',
        input: ({ context }) => ({ seconds: context.countdownSeconds }),
      },
      on: {
        TICK: { actions: [assign({ remaining: ({ event }) => event.remaining }), 'tick'] },
        COUNTDOWN_DONE: 'capturing',
        CAMERA_LOST: 'failed',
        CANCEL: [
          { guard: 'retaking', target: 'editing', actions: 'stopRetake' },
          { target: 'idle', actions: ['discard', 'clear'] },
        ],
      },
    },
    capturing: {
      entry: 'shutter',
      invoke: {
        src: 'capture',
        input: ({ context }) => {
          if (!context.session) throw new Error('Sesi belum dimulai');
          return {
            video: context.video,
            session: context.session,
            index: context.retakeIndex ?? context.photos.length,
          };
        },
        onDone: {
          target: 'captured',
          actions: assign(({ context, event }) => {
            const { retakeIndex, photos, retakesLeft } = context;
            return retakeIndex === null
              ? { photos: [...photos, event.output] }
              : { photos: photos.with(retakeIndex, event.output), retakesLeft: retakesLeft - 1 };
          }),
        },
        onError: {
          target: 'failed',
          actions: {
            type: 'keepError',
            params: ({ event }: { event: { error: unknown } }) => event.error,
          },
        },
      },
    },
    captured: {
      // Jeda singkat supaya tamu sempat melihat kilatan dan berganti pose.
      after: { 600: [{ guard: 'needsMore', target: 'countdown' }, { target: 'editing' }] },
      on: {
        CANCEL: [
          { guard: 'retaking', target: 'editing' },
          { target: 'idle', actions: ['discard', 'clear'] },
        ],
      },
    },
    editing: {
      entry: 'stopRetake',
      after: { [EDIT_MS]: 'composing' },
      on: {
        LOOK: {
          // Masuk ulang supaya batas waktunya mulai dari awal lagi.
          target: 'editing',
          reenter: true,
          actions: [
            assign({
              session: ({ context, event }) =>
                context.session && {
                  ...context.session,
                  frame: event.frame ?? context.session.frame,
                  filter: event.filter ?? context.session.filter,
                },
            }),
            'saveLook',
          ],
        },
        RETAKE: {
          guard: 'canRetake',
          target: 'countdown',
          actions: assign({ retakeIndex: ({ event }) => event.index, error: null }),
        },
        FINISH: { target: 'composing', actions: assign({ error: null }) },
        CANCEL: { target: 'idle', actions: ['discard', 'clear'] },
      },
    },
    composing: {
      invoke: {
        src: 'compose',
        input: ({ context }) => {
          if (!context.session) throw new Error('Sesi belum dimulai');
          return { session: context.session, photos: context.photos };
        },
        onDone: { target: 'result', actions: assign({ result: ({ event }) => event.output }) },
        // Fotonya masih ada, jadi tamu kembali ke layar edit, bukan mengulang dari awal.
        onError: {
          target: 'editing',
          actions: {
            type: 'keepError',
            params: ({ event }: { event: { error: unknown } }) => event.error,
          },
        },
      },
    },
    result: {
      on: {
        RESET: { target: 'idle', actions: 'clear' },
        AGREE: {
          target: 'opening',
          actions: [
            'clear',
            assign(({ event }) => ({
              session: event.session,
              video: event.video,
              retakesLeft: event.retakes,
            })),
          ],
        },
      },
    },
    failed: {
      on: {
        RETRY: { target: 'countdown', actions: assign({ error: null }) },
        CANCEL: [
          { guard: 'retaking', target: 'editing', actions: 'stopRetake' },
          { target: 'idle', actions: ['discard', 'clear'] },
        ],
      },
    },
  },
});
