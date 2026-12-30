import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createLocalStorage } from '../src/storage/local';
import { createS3Storage } from '../src/storage/s3';
import { pngSize, sniffImage, type Storage } from '../src/storage/storage';

const JPEG = 'image/jpeg';

interface Setup {
  storage: Storage;
  send: (url: string, init?: RequestInit) => Promise<Response>;
}
const local = (): Setup => {
  const { storage, routes } = createLocalStorage();
  return { storage, send: async (url, init) => routes.request(url, init) };
};
const setups: [string, () => Setup][] = [['lokal', local]];
// Server S3 sungguhan, dijalankan bila alamatnya diisi.
if (process.env.TEST_S3_ENDPOINT) {
  const endpoint = process.env.TEST_S3_ENDPOINT;
  setups.push([
    'S3',
    () => ({
      storage: createS3Storage({
        endpoint,
        bucket: 'uji',
        accessKeyId: 'kunci-uji',
        secretAccessKey: 'rahasia-uji',
      }),
      send: fetch,
    }),
  ]);
}

describe.each(setups)('penyimpanan %s', (_, setup) => {
  const { storage, send } = setup();
  const newKey = () => `org/uji/${randomUUID()}.jpg`;
  const put = async (key: string, body: string, bytes = body.length) => {
    const target = await storage.uploadUrl(key, { contentType: JPEG, bytes });
    return send(target.url, { method: 'PUT', headers: target.headers, body });
  };

  it('mengirim, memeriksa, membuka, lalu menghapus', async () => {
    const key = newKey();
    expect(await storage.inspect(key)).toBeNull();
    expect((await put(key, 'isi foto yang lebih panjang dari 32 byte')).ok).toBe(true);
    const found = await storage.inspect(key);
    expect(found).toMatchObject({ bytes: 40, contentType: JPEG });
    expect(new TextDecoder().decode(found?.head)).toBe('isi foto yang lebih panjang dari');

    const url = await storage.downloadUrl(key);
    expect(await (await send(url)).text()).toContain('isi foto');
    const download = await send(await storage.downloadUrl(key, 'strip.jpg'));
    expect(download.headers.get('Content-Disposition')).toBe('attachment; filename="strip.jpg"');

    await storage.remove(key);
    await storage.remove(key);
    expect(await storage.inspect(key)).toBeNull();
    expect((await send(url)).status).toBe(404);
  });

  it('menolak ukuran yang berbeda dari yang disebutkan', async () => {
    const key = newKey();
    expect((await put(key, 'lebih besar', 5)).ok).toBe(false);
    expect(await storage.inspect(key)).toBeNull();
  });

  it('menolak alamat yang diubah atau dipakai untuk hal lain', async () => {
    const key = newKey();
    await put(key, 'rahasia');
    const read = await storage.downloadUrl(key);
    const other = newKey();
    await put(other, 'milik orang lain');
    expect((await send(read.replace(key, other))).status).toBe(403);
    expect((await send(read.split('?')[0] ?? '')).status).toBe(403);
    expect((await send(read, { method: 'PUT', body: 'ganti' })).status).toBe(403);
    const target = await storage.uploadUrl(key, { contentType: JPEG, bytes: 1 });
    const html = { ...target.headers, 'content-type': 'text/html' };
    expect((await send(target.url, { method: 'PUT', headers: html, body: 'x' })).status).toBe(403);
  });
});

it('alamat lokal kedaluwarsa', async () => {
  let time = 1_000_000;
  const { storage, routes } = createLocalStorage(undefined, () => time);
  const target = await storage.uploadUrl('a.jpg', { contentType: JPEG, bytes: 1 });
  time += 15 * 60_000 + 1;
  const late = await routes.request(target.url, {
    method: 'PUT',
    headers: target.headers,
    body: 'x',
  });
  expect(late.status).toBe(403);
});

it('jenis file dikenali dari isinya', () => {
  const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
  expect(sniffImage(bytes('\xff\xd8\xff\xe0'))).toBe(JPEG);
  expect(sniffImage(bytes('RIFF\0\0\0\0WEBP'))).toBe('image/webp');
  expect(sniffImage(bytes('RIFF\0\0\0\0WAVE'))).toBeNull();
  expect(sniffImage(bytes('<html>'))).toBeNull();
  const png = bytes('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x02\x58\0\0\x07\x08');
  expect(pngSize(png)).toEqual({ width: 600, height: 1800 });
  expect(pngSize(png.slice(0, 20))).toBeNull();
});
