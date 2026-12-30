import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = join(tmpdir(), 'photobooth-e2e');
export const BUSY_CAMERA = join(dir, 'busy.y4m');

/** Kamera palsu berbintik. Fotonya seberat foto webcam, jadi waktu kirimnya bisa dipercaya. */
export default function createBusyCamera() {
  const [width, height] = [1280, 720];
  const frames = Array.from({ length: 6 }, () => {
    const light = randomBytes(width * height).map(
      (noise, i) => 60 + ((i % width) >> 4) + (noise >> 3),
    );
    const color = Buffer.alloc((width * height) / 4);
    return Buffer.concat([
      Buffer.from('FRAME\n'),
      light,
      Buffer.from(color).fill(110),
      Buffer.from(color).fill(150),
    ]);
  });
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\n`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(BUSY_CAMERA, Buffer.concat([header, ...frames]));
}
