import { CameraError, toCameraError } from './errors';

export interface CameraDevice {
  id: string;
  label: string;
}

/** `ideal` dipakai agar kamera di bawah 1080p tetap diterima. */
export function videoConstraints(deviceId?: string): MediaTrackConstraints {
  const base = {
    width: { ideal: 1920 },
    height: { ideal: 1080 },
    frameRate: { ideal: 30 },
  };
  return deviceId ? { ...base, deviceId: { exact: deviceId } } : { ...base, facingMode: 'user' };
}

/** Membuka kamera pilihan. Bila kamera itu sudah tidak ada, memakai kamera lain. */
export async function openCamera(
  deviceId?: string,
  media: MediaDevices | undefined = globalThis.navigator.mediaDevices,
): Promise<MediaStream> {
  // Browser menyembunyikan mediaDevices di halaman non-HTTPS.
  if (!media) throw new CameraError('insecure');
  try {
    return await media.getUserMedia({ video: videoConstraints(deviceId), audio: false });
  } catch (error) {
    const known = toCameraError(error);
    if (deviceId && known.code === 'not-found') return openCamera(undefined, media);
    throw known;
  }
}

/** Panggil setelah izin diberikan; sebelum itu nama kamera kosong. */
export async function listCameras(
  media: MediaDevices | undefined = globalThis.navigator.mediaDevices,
): Promise<CameraDevice[]> {
  if (!media) return [];
  const devices = await media.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput' && d.deviceId !== '')
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Kamera ${i + 1}` }));
}

export function stopCamera(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((track) => {
    track.stop();
  });
}

/** Mengambil satu frame pada resolusi kamera sebenarnya. `mirror` membalik kiri dan kanan. */
export async function capturePhoto(video: HTMLVideoElement, mirror = false): Promise<Blob> {
  const { videoWidth: width, videoHeight: height } = video;
  if (video.readyState < 2 || width === 0 || height === 0) throw new CameraError('not-ready');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Kanvas 2D tidak tersedia');
  if (mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Gagal menyimpan foto'));
      },
      'image/jpeg',
      0.95,
    );
  });
}

/** Menghitung frame yang benar-benar tampil, bukan angka yang diklaim kamera. */
export function measureFps(video: HTMLVideoElement, durationMs = 3000): Promise<number> {
  return new Promise((resolve) => {
    let frames = 0;
    let handle = 0;
    const start = performance.now();
    const count = () => {
      frames += 1;
      handle = video.requestVideoFrameCallback(count);
    };
    handle = video.requestVideoFrameCallback(count);
    setTimeout(() => {
      video.cancelVideoFrameCallback(handle);
      resolve(frames / ((performance.now() - start) / 1000));
    }, durationMs);
  });
}
