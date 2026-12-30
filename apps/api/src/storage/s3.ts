import { AwsClient } from 'aws4fetch';
import {
  DOWNLOAD_SECONDS,
  HEAD_BYTES,
  UPLOAD_SECONDS,
  type Storage,
  type UploadTarget,
} from './storage';

export interface S3Options {
  /** Untuk R2: https://ID-AKUN.r2.cloudflarestorage.com */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Cloudflare R2, atau penyimpanan lain yang memakai API S3. */
export function createS3Storage({ endpoint, bucket, ...keys }: S3Options): Storage {
  const client = new AwsClient({ ...keys, service: 's3', region: 'auto', retries: 2 });
  const addressOf = (key: string) => new URL(`/${bucket}/${key}`, endpoint);

  return {
    async uploadUrl(key, { contentType, bytes }): Promise<UploadTarget> {
      const url = addressOf(key);
      url.searchParams.set('X-Amz-Expires', String(UPLOAD_SECONDS));
      const headers = { 'content-type': contentType };
      const signed = await client.sign(url.href, {
        method: 'PUT',
        // Browser mengisi Content-Length sendiri. Karena ikut ditandatangani, file yang lebih besar
        // ditolak penyimpanan sebelum sempat tersimpan.
        headers: { ...headers, 'content-length': String(bytes) },
        aws: { signQuery: true, allHeaders: true },
      });
      return { url: signed.url, headers };
    },

    async downloadUrl(key, filename) {
      const url = addressOf(key);
      url.searchParams.set('X-Amz-Expires', String(DOWNLOAD_SECONDS));
      if (filename) {
        url.searchParams.set('response-content-disposition', `attachment; filename="${filename}"`);
      }
      return (await client.sign(url.href, { aws: { signQuery: true } })).url;
    },

    async inspect(key) {
      const response = await client.fetch(addressOf(key).href, {
        headers: { Range: `bytes=0-${HEAD_BYTES - 1}` },
      });
      if (response.status === 404) return null;
      if (!response.ok)
        throw new Error(`Penyimpanan menjawab ${response.status} saat memeriksa file`);
      const head = new Uint8Array(await response.arrayBuffer());
      const total = response.headers.get('Content-Range')?.split('/')[1];
      return {
        bytes: Number(total ?? head.length),
        contentType: response.headers.get('Content-Type') ?? '',
        head: head.slice(0, HEAD_BYTES),
      };
    },

    async remove(key) {
      const response = await client.fetch(addressOf(key).href, { method: 'DELETE' });
      if (!response.ok && response.status !== 404) {
        throw new Error(`Penyimpanan menjawab ${response.status} saat menghapus file`);
      }
    },
  };
}
