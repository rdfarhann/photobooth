import { composeToJpeg } from '@photobooth/imaging';
import type { ComposeRequest, ComposeResponse } from './protocol';

self.onmessage = async ({ data }: MessageEvent<ComposeRequest>) => {
  let response: ComposeResponse;
  try {
    const blob = await composeToJpeg(data.template, data.photos, data.variables);
    response = { id: data.id, ok: true, blob };
  } catch (error) {
    response = { id: data.id, ok: false, message: String(error) };
  }
  self.postMessage(response);
};
