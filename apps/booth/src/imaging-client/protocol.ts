import type { Template } from '@photobooth/contracts';
import type { Look } from '@photobooth/imaging';

export interface ComposeRequest {
  id: number;
  template: Template;
  photos: Blob[];
  look: Look;
}

export type ComposeResponse =
  { id: number; ok: true; blob: Blob } | { id: number; ok: false; message: string };
