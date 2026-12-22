import type { Context2D } from './compose';

export const FRAME_IDS = ['polos', 'tirai', 'enamel', 'film'] as const;
export type FrameId = (typeof FRAME_IDS)[number];

/** Warna tulisan yang terbaca di atas setiap frame. `polos` memakai warna dari template. */
export const FRAME_INK: Record<FrameId, string | null> = {
  polos: null,
  tirai: '#FFF3D0',
  enamel: '#17352F',
  film: '#FFF3D0',
};

/**
 * Digambar di belakang foto. `unit` adalah 1/150 inci, jadi ukuran coraknya sama di strip dan kartu.
 */
export function paintFrame(
  ctx: Context2D,
  id: FrameId,
  width: number,
  height: number,
  unit: number,
): void {
  switch (id) {
    case 'polos':
      return;
    case 'tirai': {
      const pleat = 34 * unit;
      for (let x = 0; x < width; x += pleat) {
        const gradient = ctx.createLinearGradient(x, 0, x + pleat, 0);
        gradient.addColorStop(0, '#5E0F1B');
        gradient.addColorStop(5 / 34, '#5E0F1B');
        gradient.addColorStop(14 / 34, '#8E1B2A');
        gradient.addColorStop(20 / 34, '#A32234');
        gradient.addColorStop(28 / 34, '#7C1625');
        gradient.addColorStop(1, '#5E0F1B');
        ctx.fillStyle = gradient;
        // Dilebihkan sedikit supaya tidak ada garis tipis di antara lipatan.
        ctx.fillRect(x, 0, pleat + 1, height);
      }
      return;
    }
    case 'enamel': {
      ctx.fillStyle = '#A9CDBD';
      ctx.fillRect(0, 0, width, height);
      const cell = 7.5 * unit;
      for (let row = 0; row * cell < height; row++) {
        for (const [col, x] of [0, cell, width - 2 * cell, width - cell].entries()) {
          ctx.fillStyle = (row + col) % 2 === 0 ? '#17352F' : '#FCFAF4';
          ctx.fillRect(x, row * cell, cell, cell);
        }
      }
      return;
    }
    case 'film': {
      ctx.fillStyle = '#1B1A17';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#FFF3D0';
      for (let y = 9 * unit; y < height; y += 28 * unit) {
        ctx.fillRect(4 * unit, y, 7 * unit, 10 * unit);
        ctx.fillRect(width - 11 * unit, y, 7 * unit, 10 * unit);
      }
    }
  }
}
