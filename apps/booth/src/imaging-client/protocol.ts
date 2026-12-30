import type { Template } from '@photobooth/contracts';
import type { Look } from '@photobooth/imaging';

export interface ComposeRequest {
  id: number;
  template: Template;
  photos: Blob[];
  look: Look;
}
export interface ShrinkRequest {
  id: number;
  source: Blob;
  maxWidth: number;
}
export type ImagingRequest = ComposeRequest | ShrinkRequest;

export type ComposeResponse =
  { id: number; ok: true; blob: Blob } | { id: number; ok: false; message: string };
