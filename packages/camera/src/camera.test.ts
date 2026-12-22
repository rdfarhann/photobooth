import { describe, expect, it, vi } from 'vitest';
import { listCameras, openCamera, toCameraError, videoConstraints } from './index';

const stream = {} as MediaStream;
const failure = (name: string) => Object.assign(new Error(name), { name });
const media = (getUserMedia: unknown, devices: Partial<MediaDeviceInfo>[] = []) =>
  ({ getUserMedia, enumerateDevices: () => Promise.resolve(devices) }) as unknown as MediaDevices;

describe('openCamera', () => {
  it('meminta 1080p tanpa memaksanya', () => {
    expect(videoConstraints().width).toEqual({ ideal: 1920 });
  });

  it('memakai kamera lain bila kamera tersimpan sudah dicabut', async () => {
    const gum = vi
      .fn()
      .mockRejectedValueOnce(failure('OverconstrainedError'))
      .mockResolvedValueOnce(stream);
    await expect(openCamera('lama', media(gum))).resolves.toBe(stream);
    expect(gum).toHaveBeenCalledTimes(2);
    expect(gum.mock.calls[1]?.[0].video.deviceId).toBeUndefined();
  });

  it('tidak mencoba ulang saat izin ditolak', async () => {
    const gum = vi.fn().mockRejectedValue(failure('NotAllowedError'));
    await expect(openCamera('x', media(gum))).rejects.toMatchObject({ code: 'denied' });
    expect(gum).toHaveBeenCalledTimes(1);
  });

  it('tidak berulang tanpa henti bila tidak ada kamera sama sekali', async () => {
    const gum = vi.fn().mockRejectedValue(failure('NotFoundError'));
    await expect(openCamera('x', media(gum))).rejects.toMatchObject({ code: 'not-found' });
    expect(gum).toHaveBeenCalledTimes(2);
  });
});

describe('toCameraError', () => {
  it.each([
    ['NotAllowedError', 'denied'],
    ['NotReadableError', 'in-use'],
    ['Lainnya', 'unknown'],
  ])('%s menjadi %s', (name, code) => {
    expect(toCameraError(failure(name)).code).toBe(code);
  });
});

describe('listCameras', () => {
  it('hanya mengembalikan kamera dan memberi nama cadangan', async () => {
    const devices = [
      { kind: 'audioinput', deviceId: 'm', label: 'Mic' },
      { kind: 'videoinput', deviceId: 'a', label: 'Webcam USB' },
      { kind: 'videoinput', deviceId: 'b', label: '' },
    ] as MediaDeviceInfo[];
    await expect(listCameras(media(vi.fn(), devices))).resolves.toEqual([
      { id: 'a', label: 'Webcam USB' },
      { id: 'b', label: 'Kamera 2' },
    ]);
  });
});
