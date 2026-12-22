import type { Template } from '@photobooth/contracts';
import { drawTemplate, scaledSize, type Look } from '@photobooth/imaging';
import { useEffect, useRef, useState, type ReactNode } from 'react';

const PREVIEW_WIDTH = 960;

/** Foto dikecilkan sekali, lalu dipakai semua pratinjau. */
export function useBitmaps(photos: readonly Blob[]): ImageBitmap[] {
  const [bitmaps, setBitmaps] = useState<ImageBitmap[]>([]);
  useEffect(() => {
    let active = true;
    let created: ImageBitmap[] = [];
    void Promise.all(
      photos.map((photo) =>
        createImageBitmap(photo, { resizeWidth: PREVIEW_WIDTH, resizeQuality: 'high' }),
      ),
    ).then((all) => {
      created = all;
      if (active) setBitmaps(all);
      else for (const bitmap of all) bitmap.close();
    });
    return () => {
      active = false;
      for (const bitmap of created) bitmap.close();
    };
  }, [photos]);
  return bitmaps;
}

interface Props {
  template: Template;
  bitmaps: readonly ImageBitmap[];
  look: Look;
  /** Kotak tempat pratinjau harus muat, dalam rem. */
  box: { width: number; height: number };
  label?: string;
  children?: ReactNode;
}

/** Digambar oleh kode yang sama dengan strip hasil, hanya lebih kecil. */
export function PreviewCanvas({ template, bitmaps, look, box, label, children }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = template.canvas;
  const cssWidth = Math.min(box.width, (box.height * width) / height);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d', { alpha: false, willReadFrequently: true });
    // Bitmap yang sudah ditutup berukuran nol; pengganti sedang disiapkan.
    const ready = bitmaps.length === template.slots.length && bitmaps.every((b) => b.width > 0);
    if (!canvas || !ctx || !ready) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const scale = Math.min(1, (cssWidth * rem * window.devicePixelRatio) / width);
    const size = scaledSize(template.canvas, scale);
    canvas.width = size.width;
    canvas.height = size.height;
    drawTemplate(ctx, template, bitmaps, look, scale);
  }, [template, bitmaps, look, cssWidth, width]);

  return (
    <div
      className="preview"
      style={{ width: `${cssWidth}rem`, aspectRatio: `${width} / ${height}` }}
    >
      <canvas
        ref={ref}
        {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      />
      {children}
    </div>
  );
}
