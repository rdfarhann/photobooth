import { describe, expect, it } from 'vitest';
import { evaluate, percentile, type Measurements } from './device-report';

const good: Measurements = {
  camera: 'Webcam',
  width: 1920,
  height: 1080,
  fps: 30,
  composeMs: [100, 120],
  worker: true,
};
const passes = (m: Partial<Measurements>) => evaluate({ ...good, ...m }).map((c) => c.pass);

describe('percentile', () => {
  it('memakai nearest-rank', () => {
    const values = Array.from({ length: 20 }, (_, i) => 20 - i);
    expect(percentile(values, 95)).toBe(19);
    expect(percentile(values, 50)).toBe(10);
    expect(percentile([7], 95)).toBe(7);
  });
});

describe('evaluate', () => {
  it('meluluskan perangkat yang memenuhi batas', () => {
    expect(passes({})).toEqual([true, true, true]);
    expect(passes({ width: 1280, height: 720, fps: 24, composeMs: [2000] })).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('menunjukkan bagian yang gagal saja', () => {
    expect(passes({ width: 640, height: 480 })).toEqual([false, true, true]);
    expect(passes({ fps: 15 })).toEqual([true, false, true]);
    expect(passes({ composeMs: [2001] })).toEqual([true, true, false]);
  });

  it('menganggap gagal bila komposisi tidak terukur', () => {
    expect(passes({ composeMs: [] })).toEqual([true, true, false]);
  });
});
