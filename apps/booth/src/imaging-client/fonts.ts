import { FONT_FAMILY } from '@photobooth/imaging';
import displayUrl from '@fontsource/bowlby-one/files/bowlby-one-latin-400-normal.woff2?url';
import bodyUrl from '@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2?url';

/** Worker tidak ikut memakai font halaman, jadi font strip dimuat sendiri. */
export async function loadFonts(target: FontFaceSet): Promise<void> {
  const faces = [
    new FontFace(FONT_FAMILY.display, `url(${displayUrl})`),
    new FontFace(FONT_FAMILY.body, `url(${bodyUrl})`, { weight: '100 900' }),
  ];
  // Font yang gagal dimuat tidak boleh menggagalkan foto tamu.
  const loaded = await Promise.allSettled(faces.map((face) => face.load()));
  for (const result of loaded) if (result.status === 'fulfilled') target.add(result.value);
}
