import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActor, fromPromise } from 'xstate';
import { CURTAIN_MS, sessionMachine, type Composed } from './session-machine';

function start(capture = vi.fn(() => Promise.resolve(new Blob(['foto'])))) {
  const compose = vi.fn(({ input }: { input: { photos: Blob[] } }) =>
    Promise.resolve({ blob: new Blob(input.photos), ms: 1 }),
  );
  const actor = createActor(
    sessionMachine.provide({
      actors: {
        capture: fromPromise<Blob, { video: HTMLVideoElement | null }>(capture),
        compose: fromPromise<Composed, { photos: Blob[] }>(compose),
      },
    }),
    { input: { shots: 4, countdownSeconds: 3 } },
  );
  actor.start();
  return { actor, capture, compose };
}

describe('sessionMachine', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('mengambil empat foto lalu menyusunnya satu kali', async () => {
    const { actor, capture, compose } = start();
    actor.send({ type: 'START', video: null });
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 4 * 3700);
    expect(actor.getSnapshot().value).toBe('result');
    expect(capture).toHaveBeenCalledTimes(4);
    expect(compose).toHaveBeenCalledTimes(1);
    expect(actor.getSnapshot().context.photos).toHaveLength(4);
  });

  it('menghitung 3, 2, 1 dan memotret dalam batas 100 ms', async () => {
    const { actor, capture } = start();
    const seen = new Set<number>();
    actor.subscribe((s) => s.matches('countdown') && seen.add(s.context.remaining));
    actor.send({ type: 'START', video: null });
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 2950);
    expect(capture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(capture).toHaveBeenCalledTimes(1);
    expect([...seen].filter(Boolean)).toEqual([3, 2, 1]);
  });

  it('mengabaikan tombol Mulai yang ditekan berkali-kali', async () => {
    const { actor, capture } = start();
    actor.send({ type: 'START', video: null });
    actor.send({ type: 'START', video: null });
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 1000);
    actor.send({ type: 'START', video: null });
    await vi.advanceTimersByTimeAsync(2100);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it('batal menghentikan countdown dan membuang foto', async () => {
    const { actor, capture } = start();
    actor.send({ type: 'START', video: null });
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 4000);
    actor.send({ type: 'CANCEL' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(actor.getSnapshot().value).toBe('idle');
    expect(actor.getSnapshot().context.photos).toEqual([]);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it('kamera gagal masuk ke status failed dan bisa dimulai lagi', async () => {
    const { actor } = start(vi.fn(() => Promise.reject(new Error('lepas'))));
    actor.send({ type: 'START', video: null });
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 3200);
    expect(actor.getSnapshot().value).toBe('failed');
    actor.send({ type: 'RESET' });
    expect(actor.getSnapshot().value).toBe('idle');
  });
});
