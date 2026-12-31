import type { Template } from '@photobooth/contracts';
import { applyFilter, type FilterId } from './filters';
import { FRAME_INK, paintFrame, type FrameId } from './frames';
import { adjustedCrop, slotToPixels, type Crop, type Rect } from './geometry';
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

export interface Look {
  variables?: TextVariables;
  frame?: FrameId;
  filter?: FilterId;
  /** Geseran dan zoom per foto. Yang kosong dipotong di tengah. */
  crops?: readonly (Crop | undefined)[] | undefined;
  /** Frame PNG milik penyelenggara, digambar di atas foto. */
  overlay?: PhotoSource | undefined;
  /** Tanda di foto terakhir untuk event gratis. */
  watermark?: string | undefined;
}

/** Ukuran hasil gambar pada skala tertentu. Skala 1 adalah ukuran cetak. */
export const scaledSize = (canvas: Template['canvas'], scale: number) => ({
  width: Math.round(canvas.width * scale),
  height: Math.round(canvas.height * scale),
});

/**
 * Menggambar template ke kanvas seukuran `scaledSize`. Pratinjau memakai fungsi yang sama dengan
 * skala lebih kecil. Tidak menyentuh DOM, jadi aman dijalankan di worker.
 */
export function drawTemplate(
  ctx: Context2D,
  template: Template,
  photos: readonly PhotoSource[],
  { variables = {}, frame = 'polos', filter = 'warna', crops, overlay, watermark }: Look = {},
  scale = 1,
): void {
  if (photos.length !== template.slots.length) {
    throw new Error(`Butuh ${template.slots.length} foto, diterima ${photos.length}`);
  }
  const { background, dpi } = template.canvas;
  const size = scaledSize(template.canvas, scale);
  const { width, height } = size;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  paintFrame(ctx, frame, width, height, (dpi / 150) * scale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  template.slots.forEach((slot, i) => {
    const photo = photos[i];
    if (!photo) return;
    const to = slotToPixels(slot, size);
    const from = adjustedCrop(photo, to, crops?.[i]);
    ctx.drawImage(photo, from.x, from.y, from.w, from.h, to.x, to.y, to.w, to.h);
    if (filter !== 'warna') {
      const pixels = ctx.getImageData(to.x, to.y, to.w, to.h);
      applyFilter(pixels.data, filter);
      ctx.putImageData(pixels, to.x, to.y);
    }
  });

  if (overlay) ctx.drawImage(overlay, 0, 0, width, height);

  const last = template.slots.at(-1);
  if (watermark && last) {
    const slot = slotToPixels(last, size);
    // Paling besar 0,19 inci, supaya tidak mendominasi kartu dengan satu foto besar.
    const height = Math.min(Math.min(slot.w, slot.h) * 0.11, dpi * 0.19 * scale);
    drawWatermark(ctx, watermark, slot, height);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const text of template.texts) {
    ctx.fillStyle = FRAME_INK[frame] ?? text.color;
    ctx.font = `${FONT_WEIGHT[text.font]} ${text.size * scale}px "${FONT_FAMILY[text.font]}", system-ui, sans-serif`;
    ctx.fillText(fillText(text.value, variables), text.x * width, text.y * height, width * 0.9);
  }
}

function drawWatermark(ctx: Context2D, value: string, slot: Rect, size: number): void {
  ctx.font = `400 ${size}px "${FONT_FAMILY.display}", system-ui, sans-serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const x = slot.x + slot.w - size * 0.5;
  const y = slot.y + slot.h - size * 0.55;
  ctx.fillStyle = 'rgb(0 0 0 / 0.45)';
  ctx.fillText(value, x + size * 0.06, y + size * 0.06);
  ctx.fillStyle = 'rgb(255 255 255 / 0.9)';
  ctx.fillText(value, x, y);
}

/** Foto asli menjadi JPEG siap cetak pada DPI template. */
export async function composeToJpeg(
  template: Template,
  photos: readonly Blob[],
  look: Look = {},
): Promise<Blob> {
  const bitmaps: ImageBitmap[] = [];
  try {
    for (const photo of photos) bitmaps.push(await createImageBitmap(photo));
    const { width, height, dpi } = template.canvas;
    const raw = await render(width, height, (ctx) => {
      drawTemplate(ctx, template, bitmaps, look);
    });
    const bytes = setJpegDpi(new Uint8Array(await raw.arrayBuffer()), dpi);
    return new Blob([bytes], { type: 'image/jpeg' });
  } finally {
    for (const bitmap of bitmaps) bitmap.close();
  }
}

/** Versi kecil untuk galeri. Gambar yang sudah lebih kecil tidak diperbesar. */
export async function resizeToWebp(source: Blob, maxWidth: number): Promise<Blob> {
  const image = await createImageBitmap(source);
  try {
    const width = Math.min(maxWidth, image.width);
    const height = Math.round((image.height * width) / image.width);
    return await render(
      width,
      height,
      (ctx) => {
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, width, height);
      },
      { type: 'image/webp', quality: 0.85 },
    );
  } finally {
    image.close();
  }
}

const PRINT = { type: 'image/jpeg', quality: JPEG_QUALITY };

async function render(
  width: number,
  height: number,
  draw: (ctx: Context2D) => void,
  { type, quality } = PRINT,
) {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!ctx) throw new Error('Kanvas 2D tidak tersedia');
    draw(ctx);
    return canvas.convertToBlob({ type, quality });
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error('Kanvas 2D tidak tersedia');
  draw(ctx);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Gagal mengekspor foto'));
      },
      type,
      quality,
    );
  });
}
