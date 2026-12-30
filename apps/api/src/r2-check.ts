import { randomUUID } from 'node:crypto';
import { createS3Storage } from './storage/s3';

// Menguji bucket R2 sungguhan dengan file kecil yang langsung dihapus lagi. Kuncinya dibaca dari
// apps/api/.env dan tidak pernah ditampilkan.
function setting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} belum diisi di apps/api/.env`);
  return value;
}

async function check(): Promise<void> {
  const endpoint = setting('R2_ENDPOINT');
  if (!/^https:\/\/[0-9a-f]{32}(\.\w+)?\.r2\.cloudflarestorage\.com\/?$/.test(endpoint)) {
    throw new Error('R2_ENDPOINT harus seperti https://ID-AKUN.r2.cloudflarestorage.com');
  }
  const storage = createS3Storage({
    endpoint,
    bucket: setting('R2_BUCKET'),
    accessKeyId: setting('R2_ACCESS_KEY_ID'),
    secretAccessKey: setting('R2_SECRET_ACCESS_KEY'),
  });
  const key = `org/cek/${randomUUID()}.jpg`;
  const body = 'cek penyimpanan sawostudio';
  const target = await storage.uploadUrl(key, { contentType: 'image/jpeg', bytes: body.length });
  const put = (text: string) =>
    fetch(target.url, { method: 'PUT', headers: target.headers, body: text });
  try {
    const larger = await put(`${body} lebih besar`);
    if (larger.ok) throw new Error('File yang lebih besar dari yang disebutkan ikut diterima');
    console.log('1. File dengan ukuran berbeda ditolak');

    const sent = await put(body);
    if (!sent.ok) {
      const reason = /<Code>(\w+)/.exec(await sent.text())?.[1] ?? '';
      throw new Error(`Kiriman ditolak: status ${sent.status} ${reason}`);
    }
    if ((await storage.inspect(key))?.bytes !== body.length) throw new Error('File tidak terbaca');
    console.log('2. File terkirim dan terbaca lagi');

    const url = await storage.downloadUrl(key, 'cek.jpg');
    const opened = await fetch(url);
    const attached = opened.headers.get('Content-Disposition')?.includes('cek.jpg');
    if (!opened.ok || !attached) throw new Error('Alamat unduh tidak berfungsi');
    const naked = await fetch(url.split('?')[0] ?? '');
    if (naked.ok) throw new Error('Bucket ini terbuka untuk umum. Matikan akses publiknya');
    console.log('3. Alamat unduh berfungsi, dan tanpa tanda tangan ditolak');

    const cors = await fetch(target.url, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    if (!cors.headers.get('Access-Control-Allow-Origin')) {
      throw new Error('Aturan CORS belum dipasang, jadi booth belum bisa mengirim foto');
    }
    console.log('4. Aturan CORS terpasang');
  } finally {
    await storage.remove(key);
  }
  if (await storage.inspect(key)) throw new Error('File tidak terhapus');
  console.log('5. File terhapus\n\nLULUS');
}

check().catch((error: unknown) => {
  console.error(`\nGAGAL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
