import { ApiError } from '@photobooth/api-client';
import type { Frame, Layout, Upload } from '@photobooth/contracts';
import { api } from './api';

export const FRAME_MAX_BYTES = 8_000_000;

/** Memeriksa frame di browser, supaya kesalahannya ketahuan sebelum event. Null berarti layak. */
export async function frameProblem(file: File, layout: Layout): Promise<string | null> {
  const { width, height } = layout.canvas;
  if (file.type !== 'image/png') return 'Pilih file PNG.';
  if (file.size > FRAME_MAX_BYTES) return 'Ukuran file paling besar 8 MB.';
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return 'File ini tidak bisa dibaca sebagai gambar.';
  try {
    if (image.width !== width || image.height !== height) {
      return `Gambar ini ${image.width} × ${image.height} piksel. ${layout.name} butuh ${width} × ${height}.`;
    }
    const context = new OffscreenCanvas(width, height).getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0);
    const covered = layout.slots.findIndex(({ x, y, w, h }) => {
      const at = [Math.round((x + w / 2) * width), Math.round((y + h / 2) * height)] as const;
      return (context.getImageData(...at, 1, 1).data[3] ?? 0) > 200;
    });
    return covered >= 0
      ? `Tempat foto ${covered + 1} tertutup. Buat bagian tengahnya transparan.`
      : null;
  } finally {
    image.close();
  }
}

export async function uploadFrame(file: File, name: string, layoutId: string): Promise<string> {
  const { id, url, headers } = await api<Upload>('POST', '/v1/frames', {
    name,
    layoutId,
    bytes: file.size,
  });
  const sent = await fetch(url, { method: 'PUT', headers, body: file }).catch(() => null);
  if (!sent?.ok) throw new ApiError(0, 'UPLOAD_FAILED', 'Frame gagal dikirim. Coba lagi.');
  await api<Frame>('POST', `/v1/frames/${id}/complete`);
  return id;
}
