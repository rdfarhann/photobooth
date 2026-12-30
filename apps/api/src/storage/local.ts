import { createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Hono } from 'hono';
import { DOWNLOAD_SECONDS, HEAD_BYTES, UPLOAD_SECONDS, type Storage } from './storage';

export const LOCAL_FILES = '/dev-files/';

interface Saved {
  contentType: string;
  body: Uint8Array;
}
interface Files {
  read: (key: string) => Promise<Saved | null>;
  write: (key: string, file: Saved) => Promise<void>;
  remove: (key: string) => Promise<void>;
}

function memoryFiles(): Files {
  const saved = new Map<string, Saved>();
  return {
    read: (key) => Promise.resolve(saved.get(key) ?? null),
    write: (key, file) => Promise.resolve(void saved.set(key, file)),
    remove: (key) => Promise.resolve(void saved.delete(key)),
  };
}

function diskFiles(folder: string): Files {
  const pathOf = (key: string) => join(folder, ...key.split('/'));
  return {
    async read(key) {
      try {
        const [body, contentType] = await Promise.all([
          readFile(pathOf(key)),
          readFile(`${pathOf(key)}.type`, 'utf8'),
        ]);
        return { body: new Uint8Array(body), contentType };
      } catch {
        return null;
      }
    },
    async write(key, { body, contentType }) {
      await mkdir(dirname(pathOf(key)), { recursive: true });
      await writeFile(pathOf(key), body);
      await writeFile(`${pathOf(key)}.type`, contentType);
    },
    async remove(key) {
      await rm(pathOf(key), { force: true });
      await rm(`${pathOf(key)}.type`, { force: true });
    },
  };
}

/**
 * Pengganti R2 untuk laptop dan tes. Aturannya sama: alamat bertanda tangan, berbatas waktu, dan
 * hanya menerima file yang jenis dan ukurannya sudah disebutkan. Tanpa `folder`, file disimpan di memori.
 */
export function createLocalStorage(folder?: string, now = Date.now) {
  const files = folder ? diskFiles(folder) : memoryFiles();
  // Dibuat baru setiap kali server menyala, jadi alamat lama ikut mati.
  const secret = randomBytes(32);
  const sign = (...parts: string[]) =>
    createHmac('sha256', secret).update(parts.join('\n')).digest('base64url');

  const addressOf = (method: string, key: string, seconds: number, extra = '', name = '') => {
    const expires = String(now() + seconds * 1000);
    const query = new URLSearchParams({ expires, ...(name ? { name } : {}) });
    query.set('signature', sign(method, key, expires, extra, name));
    return `${LOCAL_FILES}${key}?${query}`;
  };

  const storage: Storage = {
    uploadUrl: (key, { contentType, bytes }) =>
      Promise.resolve({
        url: addressOf('PUT', key, UPLOAD_SECONDS, `${contentType}\n${bytes}`),
        headers: { 'content-type': contentType },
      }),
    downloadUrl: (key, filename) =>
      Promise.resolve(addressOf('GET', key, DOWNLOAD_SECONDS, '', filename)),
    async inspect(key) {
      const file = await files.read(key);
      return (
        file && {
          bytes: file.body.length,
          contentType: file.contentType,
          head: file.body.slice(0, HEAD_BYTES),
        }
      );
    },
    remove: (key) => files.remove(key),
  };

  const routes = new Hono();
  routes.on(['GET', 'PUT'], `${LOCAL_FILES}*`, async (c) => {
    const { method } = c.req;
    const key = c.req.path.slice(LOCAL_FILES.length);
    const { expires = '', signature = '', name = '' } = c.req.query();
    const contentType = c.req.header('content-type') ?? '';
    const body = new Uint8Array(await c.req.arrayBuffer());
    const extra = method === 'PUT' ? `${contentType}\n${body.length}` : '';
    const valid = signature === sign(method, key, expires, extra, name);
    if (!valid || Number(expires) < now()) return c.text('Alamat tidak berlaku', 403);
    if (method === 'PUT') {
      await files.write(key, { body, contentType });
      return c.body(null, 200);
    }
    const file = await files.read(key);
    if (!file) return c.text('Tidak ada', 404);
    return c.body(file.body as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': file.contentType,
      ...(name ? { 'Content-Disposition': `attachment; filename="${name}"` } : {}),
    });
  });
  return { storage, routes, save: files.write };
}
