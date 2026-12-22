import type { Template } from '@photobooth/contracts';
import type { TextVariables } from '@photobooth/imaging';

export interface ComposeRequest {
  id: number;
  template: Template;
  photos: Blob[];
  variables: TextVariables;
}

export type ComposeResponse =
  { id: number; ok: true; blob: Blob } | { id: number; ok: false; message: string };
