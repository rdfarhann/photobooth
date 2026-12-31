import { strip4, type Template } from '@photobooth/contracts';
import { slotToPixels } from '@photobooth/imaging';
import { useEffect, useState } from 'react';

/** Foto contoh untuk pratinjau susunan dan frame, dipotong dari gambar di layar pembuka. */
export function useSamplePhotos(): ImageBitmap[] {
  const [photos, setPhotos] = useState<ImageBitmap[]>([]);
  useEffect(() => {
    let active = true;
    let created: ImageBitmap[] = [];
    const image = new Image(strip4.canvas.width, strip4.canvas.height);
    image.src = '/contoh-strip.svg';
    void image
      .decode()
      .then(() =>
        Promise.all(
          strip4.slots.map((slot) => {
            const { x, y, w, h } = slotToPixels(slot, strip4.canvas);
            return createImageBitmap(image, x, y, w, h);
          }),
        ),
      )
      .then((all) => {
        created = all;
        if (active) setPhotos(all);
      })
      // Tanpa contoh, kartunya tetap bisa dipilih dari namanya.
      .catch(() => undefined);
    return () => {
      active = false;
      for (const photo of created) photo.close();
    };
  }, []);
  return photos;
}

/** Satu foto contoh untuk setiap tempat foto. Kosong selama contohnya belum siap. */
export const samplesFor = ({ slots }: Template, samples: readonly ImageBitmap[]) =>
  samples.length > 0
    ? slots.map((_, i) => samples[i % samples.length]).filter((b) => b !== undefined)
    : [];
