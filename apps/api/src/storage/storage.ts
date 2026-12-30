export interface UploadTarget {
  url: string;
  headers: Record<string, string>;
}
export interface StoredFile {
  bytes: number;
  contentType: string;
  /** Beberapa byte pertama, cukup untuk mengenali jenis filenya. */
  head: Uint8Array;
}

/** Bucket privat. Isinya hanya bisa dibuka lewat alamat bertanda tangan yang segera kedaluwarsa. */
export interface Storage {
  /** Alamat PUT yang hanya menerima file dengan jenis dan ukuran yang sudah disebutkan. */
  uploadUrl(key: string, file: { contentType: string; bytes: number }): Promise<UploadTarget>;
  /** Dengan `filename`, browser mengunduhnya alih-alih menampilkannya. */
  downloadUrl(key: string, filename?: string): Promise<string>;
  /** Null bila filenya belum ada. */
  inspect(key: string): Promise<StoredFile | null>;
  remove(key: string): Promise<void>;
}

export const UPLOAD_SECONDS = 15 * 60;
export const DOWNLOAD_SECONDS = 10 * 60;
export const HEAD_BYTES = 32;

const startsWith = (head: Uint8Array, bytes: number[], at = 0) =>
  bytes.every((byte, i) => head[at + i] === byte);

/** Jenis file menurut isinya, bukan menurut namanya. */
export function sniffImage(head: Uint8Array): string | null {
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // "RIFF" lalu "WEBP".
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)) {
    return 'image/webp';
  }
  return null;
}

/** Ukuran gambar dari blok pertama PNG. */
export function pngSize(head: Uint8Array): { width: number; height: number } | null {
  if (sniffImage(head) !== 'image/png' || head.length < 24) return null;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
