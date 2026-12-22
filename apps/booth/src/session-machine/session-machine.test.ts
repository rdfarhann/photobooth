import { strip4 } from '@photobooth/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActor, fromPromise } from 'xstate';
import { newSession } from '../session-store/store';
import {
  CURTAIN_MS,
  EDIT_MS,
  sessionMachine,
  SETUP_MS,
  type CaptureInput,
  type Composed,
  type ComposeInput,
} from './session-machine';

const SHOT_MS = 3700;

function start(
  overrides: { capture?: () => Promise<Blob>; compose?: () => Promise<Composed> } = {},
) {
  let taken = 0;
  const capture = vi.fn(overrides.capture ?? (() => Promise.resolve(new Blob([String(++taken)]))));
  const compose = vi.fn(
    overrides.compose ?? (() => Promise.resolve({ blob: new Blob(['strip']), ms: 1 })),
  );
  const discard = vi.fn();
  const saveLook = vi.fn();
  const actor = createActor(
    sessionMachine.provide({
      actors: {
        capture: fromPromise<Blob, CaptureInput>(capture),
        compose: fromPromise<Composed, ComposeInput>(compose),
      },
      actions: { discard, saveLook },
    }),
    { input: { countdownSeconds: 3 } },
  );
  actor.start();
  const session = newSession(null, { ...strip4, id: '1' }, false);
  const begin = (retakes = 1) => {
    actor.send({ type: 'START' });
    actor.send({ type: 'AGREE', session, video: null, retakes });
  };
  const state = () => actor.getSnapshot();
  const texts = () => Promise.all(state().context.photos.map((p) => p.text()));
  const toEditing = () => vi.advanceTimersByTimeAsync(CURTAIN_MS + 4 * SHOT_MS);
  return { actor, capture, compose, discard, saveLook, session, begin, state, texts, toEditing };
}

describe('sessionMachine', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('memotret hanya setelah tamu setuju, lalu menunggu di layar edit', async () => {
    const t = start();
    t.actor.send({ type: 'START' });
    await vi.advanceTimersByTimeAsync(SETUP_MS - 1);
    expect([t.state().value, t.capture.mock.calls.length]).toEqual(['setup', 0]);
    t.actor.send({ type: 'AGREE', session: t.session, video: null, retakes: 1 });
    await t.toEditing();
    expect(t.state().value).toBe('editing');
    expect(await t.texts()).toEqual(['1', '2', '3', '4']);
    expect(t.compose).not.toHaveBeenCalled();
    t.actor.send({ type: 'FINISH' });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.state().value).toBe('result');
  });

  it('menghitung 3, 2, 1 dan memotret dalam batas 100 ms', async () => {
    const t = start();
    const seen = new Set<number>();
    t.actor.subscribe((s) => s.matches('countdown') && seen.add(s.context.remaining));
    t.begin();
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 2950);
    expect(t.capture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(t.capture).toHaveBeenCalledTimes(1);
    expect([...seen].filter(Boolean)).toEqual([3, 2, 1]);
  });

  it('mengabaikan tombol yang ditekan berkali-kali', async () => {
    const t = start();
    t.begin();
    t.begin();
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 1000);
    t.begin();
    await vi.advanceTimersByTimeAsync(2100);
    expect(t.capture).toHaveBeenCalledTimes(1);
  });

  it('mengulang hanya mengganti foto yang dipilih, sampai jatahnya habis', async () => {
    const t = start();
    t.begin(1);
    await t.toEditing();
    t.actor.send({ type: 'RETAKE', index: 1 });
    await vi.advanceTimersByTimeAsync(SHOT_MS);
    expect(t.state().value).toBe('editing');
    expect(await t.texts()).toEqual(['1', '5', '3', '4']);
    t.actor.send({ type: 'RETAKE', index: 2 });
    expect(t.state().value).toBe('editing');
  });

  it('membatalkan pengulangan tidak menghapus foto dan tidak memakai jatah', async () => {
    const t = start();
    t.begin(1);
    await t.toEditing();
    t.actor.send({ type: 'RETAKE', index: 0 });
    await vi.advanceTimersByTimeAsync(1000);
    t.actor.send({ type: 'CANCEL' });
    expect(t.state().value).toBe('editing');
    expect(t.state().context).toMatchObject({ retakesLeft: 1, retakeIndex: null });
    expect(await t.texts()).toEqual(['1', '2', '3', '4']);
    expect(t.discard).not.toHaveBeenCalled();
  });

  it('batal sebelum layar edit menghentikan countdown dan membuang foto', async () => {
    const t = start();
    t.begin();
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 4000);
    t.actor.send({ type: 'CANCEL' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.state().value).toBe('idle');
    expect(t.state().context.photos).toEqual([]);
    expect(t.capture).toHaveBeenCalledTimes(1);
    expect(t.discard).toHaveBeenCalledTimes(1);
  });

  it('pilihan frame dan filter disimpan dan memulai ulang batas waktu', async () => {
    const t = start();
    t.begin();
    await t.toEditing();
    await vi.advanceTimersByTimeAsync(EDIT_MS - 2000);
    t.actor.send({ type: 'LOOK', frame: 'film' });
    t.actor.send({ type: 'LOOK', filter: 'sepia' });
    expect(t.state().context.session).toMatchObject({ frame: 'film', filter: 'sepia' });
    expect(t.saveLook).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(EDIT_MS - 1000);
    expect(t.state().value).toBe('editing');
    // Tamu pergi: stripnya tetap dibuat.
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.state().value).toBe('result');
  });

  it('kamera yang gagal bisa dilanjutkan tanpa kehilangan foto sebelumnya', async () => {
    let calls = 0;
    const t = start({
      capture: () => {
        calls += 1;
        return calls === 3 ? Promise.reject(new Error('lepas')) : Promise.resolve(new Blob(['x']));
      },
    });
    t.begin();
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 3 * SHOT_MS);
    expect(t.state().value).toBe('failed');
    expect(t.state().context.photos).toHaveLength(2);
    t.actor.send({ type: 'RETRY' });
    await vi.advanceTimersByTimeAsync(2 * SHOT_MS);
    expect(t.state().value).toBe('editing');
    expect(t.state().context.photos).toHaveLength(4);
  });

  it('strip yang gagal dibuat mengembalikan tamu ke layar edit dengan foto utuh', async () => {
    let fail = true;
    const t = start({
      compose: () =>
        fail ? Promise.reject(new Error('memori')) : Promise.resolve({ blob: new Blob(), ms: 1 }),
    });
    t.begin();
    await t.toEditing();
    t.actor.send({ type: 'FINISH' });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.state().value).toBe('editing');
    expect(t.state().context.error).toBeInstanceOf(Error);
    fail = false;
    t.actor.send({ type: 'FINISH' });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.state().value).toBe('result');
  });

  it.each([
    [2, 'opening'],
    [4, 'editing'],
  ])('sesi terputus dengan %i foto dilanjutkan di %s', (count, expected) => {
    const t = start();
    const photos = Array.from({ length: count }, () => new Blob(['x']));
    t.actor.send({ type: 'RESUME', session: t.session, photos, video: null, retakes: 1 });
    expect(t.state().value).toBe(expected);
    expect(t.state().context.photos).toHaveLength(count);
  });
});
