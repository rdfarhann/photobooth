import { builtinLayouts, strip4 } from '@photobooth/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActor, fromPromise } from 'xstate';
import { newSession, type BoothTemplate } from '../session-store/store';
import { CHOOSE_MS, REVIEW_MS, type SessionLimit } from './limit';
import {
  CURTAIN_MS,
  EDIT_MS,
  PREPARE_MS,
  sessionMachine,
  SETUP_MS,
  type CaptureInput,
  type Composed,
  type ComposeInput,
} from './session-machine';

const SHOT_MS = 3700;
/** Tanpa pengecekan, jadi urutannya sama dengan foto beruntun. */
const STRAIGHT: SessionLimit = { kind: 'retakes', perPhoto: 0 };

function start(
  overrides: { capture?: () => Promise<Blob>; compose?: () => Promise<Composed> } = {},
  countdownSeconds = 3,
  layout: Omit<BoothTemplate, 'id'> = strip4,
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
    { input: { countdownSeconds } },
  );
  actor.start();
  const session = newSession(null, { ...layout, id: '1' }, false);
  const begin = (limit: SessionLimit = STRAIGHT) => {
    actor.send({ type: 'START' });
    actor.send({ type: 'AGREE', session, video: null, limit });
    actor.send({ type: 'NEXT' });
  };
  /** Sampai hitungan pertama: tirai terbuka, lalu tamu menekan Ambil foto. */
  const shoot = async () => {
    await vi.advanceTimersByTimeAsync(CURTAIN_MS);
    actor.send({ type: 'SHOOT' });
  };
  const state = () => actor.getSnapshot();
  const texts = () => Promise.all(state().context.photos.map((p) => p.text()));
  const toEditing = async () => {
    await shoot();
    await vi.advanceTimersByTimeAsync(4 * SHOT_MS);
  };
  return {
    actor,
    capture,
    compose,
    discard,
    saveLook,
    session,
    begin,
    shoot,
    state,
    texts,
    toEditing,
  };
}

describe('sessionMachine', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('memotret hanya setelah tamu setuju, lalu menunggu di layar edit', async () => {
    const t = start();
    t.actor.send({ type: 'START' });
    await vi.advanceTimersByTimeAsync(SETUP_MS - 1);
    expect([t.state().value, t.capture.mock.calls.length]).toEqual(['setup', 0]);
    t.actor.send({ type: 'AGREE', session: t.session, video: null, limit: STRAIGHT });
    expect(t.state().value).toBe('framing');
    t.actor.send({ type: 'LOOK', frame: 'tirai' });
    t.actor.send({ type: 'NEXT' });
    // Tidak ada foto sebelum tombolnya ditekan.
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + 60_000);
    expect([t.state().value, t.capture.mock.calls.length]).toEqual(['ready', 0]);
    await t.toEditing();
    expect(t.state().value).toBe('editing');
    expect(await t.texts()).toEqual(['1', '2', '3', '4']);
    expect(t.state().context.session?.frame).toBe('tirai');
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
    await t.shoot();
    await vi.advanceTimersByTimeAsync(2950);
    expect(t.capture).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(t.capture).toHaveBeenCalledTimes(1);
    expect([...seen].filter(Boolean)).toEqual([3, 2, 1]);
  });

  it('mengabaikan tombol yang ditekan berkali-kali', async () => {
    const t = start();
    t.begin();
    t.begin();
    await t.shoot();
    await vi.advanceTimersByTimeAsync(1000);
    t.begin();
    await vi.advanceTimersByTimeAsync(2100);
    expect(t.capture).toHaveBeenCalledTimes(1);
  });

  it('setiap foto dicek dulu, dan mengulang hanya mengganti foto itu', async () => {
    const t = start();
    t.begin({ kind: 'retakes', perPhoto: 1 });
    await t.shoot();
    await vi.advanceTimersByTimeAsync(SHOT_MS);
    expect(t.state().value).toBe('reviewing');
    t.actor.send({ type: 'KEEP' });
    await vi.advanceTimersByTimeAsync(SHOT_MS);
    expect(t.state().value).toBe('reviewing');
    t.actor.send({ type: 'RETAKE' });
    await vi.advanceTimersByTimeAsync(SHOT_MS);
    // Jatah foto ini habis, tetapi hasilnya tetap bisa dilihat dulu.
    expect(t.state().value).toBe('reviewing');
    expect(await t.texts()).toEqual(['1', '3']);
    t.actor.send({ type: 'RETAKE' });
    expect(t.state().value).toBe('reviewing');
    t.actor.send({ type: 'KEEP' });
    await vi.advanceTimersByTimeAsync(SHOT_MS);
    expect(t.state().value).toBe('reviewing');
    expect(await t.texts()).toEqual(['1', '3', '4']);
    // Haknya kembali untuk foto berikutnya.
    t.actor.send({ type: 'RETAKE' });
    expect(t.state().value).toBe('countdown');
  });

  it('tamu yang diam: fotonya dipakai dan sesinya selesai sendiri', async () => {
    const t = start();
    t.begin({ kind: 'free' });
    await t.shoot();
    await vi.advanceTimersByTimeAsync(4 * (SHOT_MS + REVIEW_MS) - 1000);
    expect(t.state().value).toBe('reviewing');
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.state().value).toBe('editing');
    expect(await t.texts()).toEqual(['1', '2', '3', '4']);
    await vi.advanceTimersByTimeAsync(EDIT_MS);
    expect(t.state().value).toBe('result');
  });

  it('membatalkan pengulangan tidak menghapus foto dan tidak memakai jatah', async () => {
    const t = start();
    t.begin({ kind: 'retakes', perPhoto: 1 });
    await t.shoot();
    await vi.advanceTimersByTimeAsync(SHOT_MS);
    t.actor.send({ type: 'RETAKE' });
    await vi.advanceTimersByTimeAsync(1000);
    t.actor.send({ type: 'CANCEL' });
    expect(t.state().value).toBe('reviewing');
    expect(t.state().context.retaken).toBe(0);
    expect(await t.texts()).toEqual(['1']);
    expect(t.discard).not.toHaveBeenCalled();
    t.actor.send({ type: 'KEEP' });
    await vi.advanceTimersByTimeAsync(SHOT_MS);
    expect(await t.texts()).toEqual(['1', '2']);
  });

  describe('dibatasi waktu', () => {
    const cases = [1, 2, 3, 10].flatMap((minutes) =>
      [3, 5, 10].flatMap((countdown) =>
        builtinLayouts.map(
          (layout) =>
            [
              minutes,
              countdown,
              layout.name,
              { ...layout, texts: [] as BoothTemplate['texts'] },
            ] as const,
        ),
      ),
    );
    it.each(cases)(
      '%i menit, hitung mundur %i detik, %s: selesai tepat waktu walau terus mengulang',
      async (minutes, countdown, _name, layout) => {
        const t = start({}, countdown, layout);
        t.actor.subscribe((s) => {
          if (s.matches('reviewing')) setTimeout(() => t.actor.send({ type: 'RETAKE' }), 700);
        });
        const retakes = Array.from({ length: layout.slots.length }, () => 0);
        t.actor.subscribe((s) => {
          const { retaken, photos } = s.context;
          const i = photos.length - 1;
          retakes[i] = Math.max(retakes[i] ?? 0, retaken);
        });
        const from = performance.now();
        t.begin({ kind: 'time', seconds: minutes * 60 });
        await t.shoot();
        const shots = layout.slots.length;
        // Semua foto harus sempat diambil, jadi batas yang mustahil diperpanjang.
        const limit = Math.max(minutes * 60, shots * (countdown + 3.5) + 30);
        let editMs = 0;
        while (!t.state().matches('result')) {
          if (t.state().matches('editing')) editMs += 100;
          await vi.advanceTimersByTimeAsync(100);
          expect(performance.now() - from).toBeLessThan(11 * 60_000);
        }
        const seconds = (performance.now() - from) / 1000;
        expect(t.state().context.photos).toHaveLength(shots);
        expect(seconds).toBeLessThanOrEqual(limit + 0.2);
        // Setiap foto punya hak mengulang, juga yang terakhir.
        if (minutes >= 3) expect(Math.min(...retakes)).toBeGreaterThanOrEqual(1);
        // Selalu ada waktu untuk memilih warna, dan waktunya tidak terbuang di awal.
        expect(editMs).toBeGreaterThanOrEqual(CHOOSE_MS);
        expect(seconds).toBeGreaterThan(minutes * 60 - 1);
      },
    );

    it('tamu yang terlalu lama memilih frame tetap mendapat strip lengkap', async () => {
      const t = start();
      t.actor.send({ type: 'START' });
      const limit: SessionLimit = { kind: 'time', seconds: 60 };
      t.actor.send({ type: 'AGREE', session: t.session, video: null, limit });
      await vi.advanceTimersByTimeAsync(60_500);
      expect(t.state().value).toBe('result');
      expect(t.state().context.photos).toHaveLength(4);
    });

    it('memilih warna tidak menambah waktu', async () => {
      const t = start();
      t.begin({ kind: 'time', seconds: 60 });
      await t.shoot();
      while (!t.state().matches('editing')) {
        t.actor.send({ type: 'KEEP' });
        await vi.advanceTimersByTimeAsync(100);
      }
      while (!t.state().matches('result')) {
        t.actor.send({ type: 'LOOK', filter: 'sepia' });
        await vi.advanceTimersByTimeAsync(500);
        expect(performance.now()).toBeLessThan((t.state().context.deadline ?? 0) + 600);
      }
      expect(t.state().context.photos).toHaveLength(4);
    });

    it('waktunya berhenti selama kamera bermasalah', async () => {
      let calls = 0;
      const t = start({
        capture: () =>
          ++calls === 2 ? Promise.reject(new Error('lepas')) : Promise.resolve(new Blob(['x'])),
      });
      t.begin({ kind: 'time', seconds: 120 });
      const deadline = t.state().context.deadline ?? 0;
      await t.shoot();
      await vi.advanceTimersByTimeAsync(SHOT_MS);
      t.actor.send({ type: 'KEEP' });
      await vi.advanceTimersByTimeAsync(SHOT_MS);
      expect(t.state().value).toBe('failed');
      const before = performance.now();
      await vi.advanceTimersByTimeAsync(300_000);
      t.actor.send({ type: 'RETRY' });
      expect(t.state().context.deadline).toBeCloseTo(deadline + performance.now() - before, -4);
      expect(t.state().value).toBe('countdown');
    });

    it('strip yang gagal dibuat setelah waktu habis masih bisa dicoba lagi', async () => {
      const t = start({ compose: () => Promise.reject(new Error('memori')) });
      t.begin({ kind: 'time', seconds: 60 });
      await vi.advanceTimersByTimeAsync(80_000);
      expect(t.compose.mock.calls.length).toBeLessThan(3);
      expect(t.state().value).toBe('editing');
      t.actor.send({ type: 'FINISH' });
      expect(t.state().value).toBe('composing');
    });
  });

  it('layar yang ditinggal sebelum foto pertama kembali ke awal', async () => {
    const t = start();
    t.begin({ kind: 'free' });
    await vi.advanceTimersByTimeAsync(CURTAIN_MS + PREPARE_MS);
    expect([t.state().value, t.capture.mock.calls.length]).toEqual(['idle', 0]);
  });

  it('frame milik penyelenggara melewati layar pilih frame', () => {
    const t = start();
    t.actor.send({ type: 'START' });
    const session = { ...t.session, overlayId: 'x' };
    t.actor.send({ type: 'AGREE', session, video: null, limit: STRAIGHT });
    expect(t.state().value).toBe('opening');
  });

  it('batal sebelum layar edit menghentikan countdown dan membuang foto', async () => {
    const t = start();
    t.begin();
    await t.shoot();
    await vi.advanceTimersByTimeAsync(4000);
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
    await t.shoot();
    await vi.advanceTimersByTimeAsync(3 * SHOT_MS);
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
    t.actor.send({ type: 'RESUME', session: t.session, photos, video: null, limit: STRAIGHT });
    expect(t.state().value).toBe(expected);
    expect(t.state().context.photos).toHaveLength(count);
  });
});
