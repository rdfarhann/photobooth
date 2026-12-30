import { composeToJpeg, resizeToWebp } from '@photobooth/imaging';
import { loadFonts } from './fonts';
import type { ImagingRequest, ComposeResponse } from './protocol';

const fontsReady = loadFonts((self as unknown as { fonts: FontFaceSet }).fonts);

self.onmessage = async ({ data }: MessageEvent<ImagingRequest>) => {
  let response: ComposeResponse;
  try {
    if ('source' in data) {
      response = { id: data.id, ok: true, blob: await resizeToWebp(data.source, data.maxWidth) };
    } else {
      await fontsReady;
      const blob = await composeToJpeg(data.template, data.photos, data.look);
      response = { id: data.id, ok: true, blob };
    }
  } catch (error) {
    response = { id: data.id, ok: false, message: String(error) };
  }
  self.postMessage(response);
};
