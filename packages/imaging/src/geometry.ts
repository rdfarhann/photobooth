import type { Slot, Template } from '@photobooth/contracts';

export interface Size {
  width: number;
  height: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Titik fokus vertikal sedikit di atas tengah supaya kepala tidak terpotong. */
export const FOCUS_Y = 0.4;

export function slotToPixels(slot: Slot, canvas: Template['canvas']): Rect {
  const x = Math.round(slot.x * canvas.width);
  const y = Math.round(slot.y * canvas.height);
  return {
    x,
    y,
    w: Math.round((slot.x + slot.w) * canvas.width) - x,
    h: Math.round((slot.y + slot.h) * canvas.height) - y,
  };
}

/** Bagian foto yang dipakai agar slot terisi penuh tanpa mengubah proporsi. */
export function coverCrop(source: Size, target: { w: number; h: number }, focusY = FOCUS_Y): Rect {
  if (source.width <= 0 || source.height <= 0 || target.w <= 0 || target.h <= 0) {
    throw new RangeError('Ukuran foto dan slot harus lebih dari nol');
  }
  const scale = Math.max(target.w / source.width, target.h / source.height);
  const w = Math.min(source.width, target.w / scale);
  const h = Math.min(source.height, target.h / scale);
  return { x: (source.width - w) / 2, y: (source.height - h) * focusY, w, h };
}
