import type { FilterId, FrameId } from '@photobooth/imaging';
import { assign, fromCallback, fromPromise, setup } from 'xstate';
import type { SessionRecord } from '../session-store/store';
import { startCountdown } from './countdown';
import {
  deadlineOf,
  retakeWindow,
  reviewMs,
  reviews,
  shareOf,
  startWindow,
  type Progress,
  type SessionLimit,
} from './limit';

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
  /** Berapa kali foto yang sedang dicek sudah diulang. */
  retaken: number;
  limit: SessionLimit;
  /** Batas waktu sesi menurut performance.now(), atau null bila tidak dibatasi waktu. */
  deadline: number | null;
  shareMs: number;
  /** Saat kamera bermasalah, waktunya berhenti dulu. */
  pausedAt: number;
  result: Composed | null;
  error: unknown;
}

type Event =
  | { type: 'START' }
  | {
      type: 'AGREE';
      session: SessionRecord;
      video: HTMLVideoElement | null;
      limit: SessionLimit;
    }
  | {
      type: 'RESUME';
      session: SessionRecord;
      photos: Blob[];
      video: HTMLVideoElement | null;
      limit: SessionLimit;
    }
  /** Dari layar frame ke bilik. */
  | { type: 'NEXT' }
  | { type: 'BACK' }
  /** Tamu menekan Ambil foto. */
  | { type: 'SHOOT' }
  | { type: 'KEEP' }
  | { type: 'LOOK'; frame?: FrameId; filter?: FilterId; crops?: SessionRecord['crops'] }
  | { type: 'RETAKE' }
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
export const PREPARE_MS = 90_000;
export const EDIT_MS = 120_000;

const cleared = {
  session: null,
  photos: [],
  retakeIndex: null,
  retaken: 0,
  limit: { kind: 'free' } as SessionLimit,
  deadline: null,
  shareMs: Infinity,
  pausedAt: 0,
  result: null,
  error: null,
  remaining: 0,
  video: null,
};

/** Setelah strip gagal dibuat, tamu selalu punya waktu untuk mencoba lagi. */
const RECOVER_MS = 30_000;

export const progressOf = (c: Context): Progress => ({
  limit: c.limit,
  deadline: c.deadline,
  countdownSeconds: c.countdownSeconds,
  shotsLeft: (c.session?.template.slots.length ?? 0) - c.photos.length,
  retaken: c.retaken,
  shareMs: c.shareMs,
});
/** Kapan layar edit selesai sendiri bila tidak disentuh lagi. */
export const editEnd = (deadline: number | null, now: number) =>
  Math.min(now + EDIT_MS, deadline ?? Infinity);

const begin = (
  { session, video, limit }: Pick<Context, 'session' | 'video' | 'limit'>,
  countdownSeconds: number,
) => ({
  session,
  video,
  limit,
  deadline: deadlineOf(
    limit,
    session?.template.slots.length ?? 0,
    countdownSeconds,
    performance.now(),
  ),
});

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
    reviews: ({ context }) => reviews(progressOf(context)),
    ownFrame: ({ event }) => event.type === 'AGREE' && event.session.overlayId !== undefined,
    /** Tidak ada yang menyentuh layar, padahal waktunya masih banyak. */
    abandoned: ({ context }) =>
      context.photos.length === 0 && startWindow(progressOf(context), performance.now()) > 500,
    canRetake: ({ context }) => retakeWindow(progressOf(context), performance.now()) > 0,
  },
  actions: {
    clear: assign(cleared),
    begin: assign(({ context, event }) =>
      event.type === 'AGREE' || event.type === 'RESUME'
        ? begin(event, context.countdownSeconds)
        : {},
    ),
    look: assign(({ context: { session }, event }) =>
      session && event.type === 'LOOK'
        ? {
            session: {
              ...session,
              frame: event.frame ?? session.frame,
              filter: event.filter ?? session.filter,
              crops: event.crops ?? session.crops,
            },
          }
        : {},
    ),
    share: assign({
      shareMs: ({ context }) => shareOf(progressOf(context), performance.now()),
    }),
    nextPhoto: assign({ retakeIndex: null, retaken: 0 }),
    keepError: assign({ error: (_, error: unknown) => error }),
    /** Diisi layar: membuang foto sesi yang dibatalkan. */
    discard: () => undefined,
    /** Diisi layar: menyimpan pilihan frame dan filter. */
    saveLook: () => undefined,
    tick: () => undefined,
    shutter: () => undefined,
  },
  delays: {
    prepare: ({ context }) =>
      Math.max(0, Math.min(PREPARE_MS, startWindow(progressOf(context), performance.now()))),
    review: ({ context }) => reviewMs(progressOf(context), performance.now()),
    edit: ({ context }) => {
      const now = performance.now();
      return Math.max(0, editEnd(context.deadline, now) - now);
    },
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
          actions: ['clear', 'begin', assign({ photos: ({ event }) => event.photos })],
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
        AGREE: [
          { guard: 'ownFrame', target: 'opening', actions: 'begin' },
          { target: 'framing', actions: 'begin' },
        ],
        CANCEL: 'idle',
      },
    },
    /** Frame dipilih sebelum memotret. Dilewati bila penyelenggara memakai frame sendiri. */
    framing: {
      after: {
        prepare: [{ guard: 'abandoned', target: 'idle', actions: 'clear' }, { target: 'opening' }],
      },
      on: {
        LOOK: { target: 'framing', reenter: true, actions: 'look' },
        NEXT: 'opening',
        BACK: { target: 'setup', actions: 'clear' },
      },
    },
    opening: {
      after: { [CURTAIN_MS]: 'ready' },
      on: {
        CANCEL: { target: 'idle', actions: ['discard', 'clear'] },
        CAMERA_LOST: 'failed',
      },
    },
    /** Tamu bersiap dulu, lalu menekan Ambil foto sendiri. */
    ready: {
      after: {
        prepare: [
          { guard: 'abandoned', target: 'idle', actions: ['discard', 'clear'] },
          { target: 'countdown' },
        ],
      },
      exit: 'share',
      on: {
        SHOOT: 'countdown',
        CAMERA_LOST: 'failed',
        CANCEL: { target: 'idle', actions: ['discard', 'clear'] },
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
          { guard: 'retaking', target: 'reviewing' },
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
            const { retakeIndex, photos, retaken } = context;
            return retakeIndex === null
              ? { photos: [...photos, event.output] }
              : { photos: photos.with(retakeIndex, event.output), retaken: retaken + 1 };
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
      after: { 600: [{ guard: 'reviews', target: 'reviewing' }, { target: 'advancing' }] },
      on: {
        CANCEL: [
          { guard: 'retaking', target: 'reviewing' },
          { target: 'idle', actions: ['discard', 'clear'] },
        ],
      },
    },
    /** Tamu melihat fotonya, lalu memakainya atau mengulang. */
    reviewing: {
      after: { review: 'advancing' },
      on: {
        KEEP: 'advancing',
        RETAKE: {
          guard: 'canRetake',
          target: 'countdown',
          actions: assign({ retakeIndex: ({ context }) => context.photos.length - 1, error: null }),
        },
      },
    },
    advancing: {
      entry: 'nextPhoto',
      always: [{ guard: 'needsMore', target: 'countdown' }, { target: 'editing' }],
    },
    editing: {
      after: { edit: 'composing' },
      on: {
        LOOK: {
          // Masuk ulang supaya batas waktunya mulai dari awal lagi.
          target: 'editing',
          reenter: true,
          actions: ['look', 'saveLook'],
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
          actions: [
            {
              type: 'keepError',
              params: ({ event }: { event: { error: unknown } }) => event.error,
            },
            assign({
              deadline: ({ context }) =>
                context.deadline && Math.max(context.deadline, performance.now() + RECOVER_MS),
            }),
          ],
        },
      },
    },
    result: {
      on: {
        RESET: { target: 'idle', actions: 'clear' },
        AGREE: [
          { guard: 'ownFrame', target: 'opening', actions: ['clear', 'begin'] },
          { target: 'framing', actions: ['clear', 'begin'] },
        ],
      },
    },
    failed: {
      entry: assign({ pausedAt: () => performance.now() }),
      exit: assign({
        deadline: ({ context }) =>
          context.deadline && context.deadline + performance.now() - context.pausedAt,
      }),
      on: {
        RETRY: { target: 'countdown', actions: assign({ error: null }) },
        CANCEL: [
          { guard: 'retaking', target: 'reviewing' },
          { target: 'idle', actions: ['discard', 'clear'] },
        ],
      },
    },
  },
});
