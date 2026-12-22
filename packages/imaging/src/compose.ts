import type { Template } from '@photobooth/contracts';
import { coverCrop, slotToPixels } from './geometry';
import { setJpegDpi } from './jpeg-dpi';

export type TextVariables = Record<string, string>;
export type PhotoSource = CanvasImageSource & { width: number; height: number };
export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const JPEG_QUALITY = 0.92;

/** Aplikasi memuat font ini lebih dulu. Bila gagal, font sistem dipakai dan strip tetap jadi. */
export const FONT_FAMILY = { display: 'Bowlby One', body: 'Hanken Grotesk Variable' } as const;
const FONT_WEIGHT = { display: 400, body: 600 } as const;

export function fillText(value: string, variables: TextVariables): string {
  return value.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => variables[key] ?? '');
}

/** Menggambar template ke kanvas. Tidak menyentuh DOM, jadi aman dijalankan di worker. */
export function drawTemplate(
  ctx: Context2D,
  template: Template,
  photos: readonly PhotoSource[],
  variables: TextVariables = {},
): void {
  if (photos.length !== template.slots.length) {
    throw new Error(`Butuh ${template.slots.length} foto, diterima ${photos.length}`);
  }
  const { width, height, background } = template.canvas;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  template.slots.forEach((slot, i) => {
    const photo = photos[i];
    if (!photo) return;
    const to = slotToPixels(slot, template.canvas);
    const from = coverCrop(photo, to);
    ctx.drawImage(photo, from.x, from.y, from.w, from.h, to.x, to.y, to.w, to.h);
  });

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const text of template.texts) {
    ctx.fillStyle = text.color;
    ctx.font = `${FONT_WEIGHT[text.font]} ${text.size}px "${FONT_FAMILY[text.font]}", system-ui, sans-serif`;
    ctx.fillText(fillText(text.value, variables), text.x * width, text.y * height, width * 0.9);
  }
}

/** Foto asli menjadi JPEG siap cetak pada DPI template. */
export async function composeToJpeg(
  template: Template,
  photos: readonly Blob[],
  variables: TextVariables = {},
): Promise<Blob> {
  const bitmaps: ImageBitmap[] = [];
  try {
    for (const photo of photos) bitmaps.push(await createImageBitmap(photo));
    const { width, height, dpi } = template.canvas;
    const raw = await render(width, height, (ctx) => {
      drawTemplate(ctx, template, bitmaps, variables);
    });
    const bytes = setJpegDpi(new Uint8Array(await raw.arrayBuffer()), dpi);
    return new Blob([bytes], { type: 'image/jpeg' });
  } finally {
    for (const bitmap of bitmaps) bitmap.close();
  }
}

async function render(width: number, height: number, draw: (ctx: Context2D) => void) {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Kanvas 2D tidak tersedia');
    draw(ctx);
    return canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Kanvas 2D tidak tersedia');
  draw(ctx);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Gagal mengekspor foto'));
      },
      'image/jpeg',
      JPEG_QUALITY,
    );
  });
}
