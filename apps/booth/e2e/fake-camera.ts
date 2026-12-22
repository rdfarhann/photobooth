import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = join(tmpdir(), 'photobooth-e2e');
export const FAKE_CAMERA = join(dir, 'camera.y4m');

/** Kamera palsu: kiri merah, kanan biru. Cukup untuk membuktikan hasil tidak tercermin. */
export default function createFakeCamera() {
  const width = 1280;
  const height = 720;
  const plane = (w: number, h: number, left: number, right: number) => {
    const p = Buffer.alloc(w * h, right);
    for (let y = 0; y < h; y++) p.fill(left, y * w, y * w + w / 2);
    return p;
  };
  const frame = Buffer.concat([
    Buffer.from('FRAME\n'),
    plane(width, height, 81, 41),
    plane(width / 2, height / 2, 90, 240),
    plane(width / 2, height / 2, 240, 110),
  ]);
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\n`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(FAKE_CAMERA, Buffer.concat([header, frame, frame, frame]));
}
