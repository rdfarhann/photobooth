import { composeToJpeg } from '@photobooth/imaging';
import { loadFonts } from './fonts';
import type { ComposeRequest, ComposeResponse } from './protocol';

const fontsReady = loadFonts((self as unknown as { fonts: FontFaceSet }).fonts);

self.onmessage = async ({ data }: MessageEvent<ComposeRequest>) => {
  let response: ComposeResponse;
  try {
    await fontsReady;
    const blob = await composeToJpeg(data.template, data.photos, data.variables);
    response = { id: data.id, ok: true, blob };
  } catch (error) {
    response = { id: data.id, ok: false, message: String(error) };
  }
  self.postMessage(response);
};
