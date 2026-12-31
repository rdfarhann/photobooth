import type { Slot } from '@photobooth/contracts';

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

export function slotToPixels(slot: Slot, canvas: Size): Rect {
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

/** Pilihan tamu untuk satu foto. `x` dan `y`: 0 menempel di kiri/atas, 1 di kanan/bawah. */
export interface Crop {
  zoom: number;
  x: number;
  y: number;
}
export const DEFAULT_CROP: Crop = { zoom: 1, x: 0.5, y: FOCUS_Y };
/** Lebih dari ini, foto dari webcam 720p terlihat pecah saat dicetak. */
export const MAX_ZOOM = 2.5;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
type Target = Pick<Rect, 'w' | 'h'>;

/** Seperti `coverCrop`, tetapi mengikuti geseran dan zoom. Slot selalu tetap terisi penuh. */
export function adjustedCrop(source: Size, target: Target, crop: Crop = DEFAULT_CROP): Rect {
  const cover = coverCrop(source, target);
  const zoom = clamp(crop.zoom, 1, MAX_ZOOM);
  const w = cover.w / zoom;
  const h = cover.h / zoom;
  return {
    x: (source.width - w) * clamp(crop.x, 0, 1),
    y: (source.height - h) * clamp(crop.y, 0, 1),
    w,
    h,
  };
}

/** Posisi baru bila pusat potongan pindah. Arah yang tidak punya ruang tidak berubah. */
function placed(source: Size, rect: Rect, zoom: number, crop: Crop): Crop {
  const share = (start: number, room: number, old: number) =>
    room < 1e-6 ? old : clamp(start / room, 0, 1);
  return {
    zoom,
    x: share(rect.x, source.width - rect.w, crop.x),
    y: share(rect.y, source.height - rect.h, crop.y),
  };
}

/** Menggeser foto. `dx` dan `dy` adalah bagian dari lebar dan tinggi slot; positif ke kanan/bawah. */
export function panCrop(source: Size, target: Target, crop: Crop, dx: number, dy: number): Crop {
  const from = adjustedCrop(source, target, crop);
  const moved = { ...from, x: from.x - dx * from.w, y: from.y - dy * from.h };
  return placed(source, moved, crop.zoom, crop);
}

/** Memperbesar atau memperkecil dengan bagian tengah tetap di tempatnya. */
export function zoomCrop(source: Size, target: Target, crop: Crop, zoom: number): Crop {
  const next = clamp(zoom, 1, MAX_ZOOM);
  const from = adjustedCrop(source, target, crop);
  const to = adjustedCrop(source, target, { ...crop, zoom: next });
  const x = from.x + (from.w - to.w) / 2;
  const y = from.y + (from.h - to.h) / 2;
  return placed(source, { ...to, x, y }, next, crop);
}
