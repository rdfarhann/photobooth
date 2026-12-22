import { assign, fromCallback, fromPromise, setup } from 'xstate';
import { startCountdown } from './countdown';

export interface Composed {
  blob: Blob;
  ms: number;
}

interface Context {
  /** Elemen video sumber foto, diberikan saat sesi dimulai. */
  video: HTMLVideoElement | null;
  shots: number;
  countdownSeconds: number;
  remaining: number;
  photos: Blob[];
  result: Composed | null;
  error: unknown;
}

type Event =
  | { type: 'START'; video: HTMLVideoElement | null }
  | { type: 'CANCEL' }
  | { type: 'RESET' }
  | { type: 'TICK'; remaining: number }
  | { type: 'COUNTDOWN_DONE' };

/** Sama dengan durasi animasi tirai di styles.css. */
export const CURTAIN_MS = 1000;

const cleared = { photos: [], result: null, error: null, remaining: 0, video: null };

/**
 * Satu-satunya tempat yang menentukan urutan sesi. `capture` dan `compose` diisi oleh layar,
 * sehingga urutannya bisa diuji tanpa kamera.
 */
export const sessionMachine = setup({
  types: {
    context: {} as Context,
    events: {} as Event,
    input: {} as { shots: number; countdownSeconds: number },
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
    capture: fromPromise<Blob, { video: HTMLVideoElement | null }>(() =>
      Promise.reject(new Error('capture belum dipasang')),
    ),
    compose: fromPromise<Composed, { photos: Blob[] }>(() =>
      Promise.reject(new Error('compose belum dipasang')),
    ),
  },
  guards: {
    needsMore: ({ context }) => context.photos.length < context.shots,
  },
  actions: {
    clear: assign(cleared),
  },
}).createMachine({
  id: 'session',
  context: ({ input }) => ({ ...input, ...cleared }),
  initial: 'idle',
  states: {
    idle: {
      on: {
        START: {
          target: 'opening',
          actions: ['clear', assign({ video: ({ event }) => event.video })],
        },
      },
    },
    opening: {
      // Tirai terbuka dulu, supaya hitungan pertama tidak terpotong.
      after: { [CURTAIN_MS]: 'countdown' },
      on: { CANCEL: { target: 'idle', actions: 'clear' } },
    },
    countdown: {
      invoke: {
        src: 'countdown',
        input: ({ context }) => ({ seconds: context.countdownSeconds }),
      },
      on: {
        TICK: { actions: assign({ remaining: ({ event }) => event.remaining }) },
        COUNTDOWN_DONE: 'capturing',
        CANCEL: { target: 'idle', actions: 'clear' },
      },
    },
    capturing: {
      invoke: {
        src: 'capture',
        input: ({ context }) => ({ video: context.video }),
        onDone: {
          target: 'captured',
          actions: assign({ photos: ({ context, event }) => [...context.photos, event.output] }),
        },
        onError: { target: 'failed', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    captured: {
      // Jeda singkat supaya tamu sempat melihat kilatan dan berganti pose.
      after: { 600: [{ guard: 'needsMore', target: 'countdown' }, { target: 'composing' }] },
      on: { CANCEL: { target: 'idle', actions: 'clear' } },
    },
    composing: {
      invoke: {
        src: 'compose',
        input: ({ context }) => ({ photos: context.photos }),
        onDone: { target: 'result', actions: assign({ result: ({ event }) => event.output }) },
        onError: { target: 'failed', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    result: { on: { RESET: { target: 'idle', actions: 'clear' } } },
    failed: { on: { RESET: { target: 'idle', actions: 'clear' } } },
  },
});
