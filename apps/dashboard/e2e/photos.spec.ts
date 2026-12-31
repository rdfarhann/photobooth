import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { BOOTH, createEvent, expectAccessible, signUp } from './helpers';

const shots = process.env.E2E_SCREENSHOTS;

/** Event terbit dengan satu booth yang sudah siap menerima tamu. */
async function openBooth(page: Page, context: BrowserContext, email: string) {
  await signUp(page, email, `Usaha ${email.split('@')[0] ?? ''}`);
  await createEvent(page, 'Pesta Foto');
  await page.getByRole('button', { name: 'Terbitkan event' }).click();
  await page.getByLabel('Nama booth').fill('Booth utama');
  await page.getByRole('button', { name: 'Buat kode' }).click();
  const booth = await context.newPage();
  await booth.setViewportSize({ width: 1366, height: 768 });
  const code = await page.locator('.pairing-code').textContent();
  await booth.goto(`${BOOTH}/#hubungkan=${code?.replace(/\W/g, '') ?? ''}`);
  await booth.getByLabel('PIN baru').fill('2468');
  await booth.getByRole('button', { name: 'Simpan PIN' }).click();
  await booth.getByRole('button', { name: 'Mulai booth' }).click();
  return booth;
}

/** Memakai setiap foto tanpa mengulang. */
async function keepAll(booth: Page) {
  const use = booth.getByRole('button', { name: /^Lanjut (foto|pilih)/ });
  const make = booth.getByRole('button', { name: /^Jadikan/ });
  while (!(await make.isVisible())) {
    await expect(use.or(make)).toBeVisible({ timeout: 40_000 });
    if (await use.isVisible()) await use.click();
  }
}

async function takePhotos(booth: Page, { optIn = false } = {}) {
  await booth.getByRole('button', { name: 'Mulai foto' }).click();
  if (optIn) await booth.getByRole('checkbox').check();
  await booth.getByRole('button', { name: 'Setuju, mulai' }).click();
  await booth.getByRole('button', { name: 'Pakai frame ini' }).click();
  await booth.getByRole('button', { name: 'Ambil foto' }).click();
  await keepAll(booth);
  await booth.getByRole('button', { name: /^Jadikan/ }).click();
}

/** Membaca QR dari tangkapan layar, sama seperti kamera HP. */
async function scan(booth: Page): Promise<string> {
  const code = booth.getByRole('img', { name: 'Kode QR ke foto kalian' });
  await expect(code).toBeVisible();
  const { data, width, height } = PNG.sync.read(await code.screenshot());
  const found = jsQR(new Uint8ClampedArray(data), width, height);
  if (!found) throw new Error('QR tidak terbaca');
  return found.data;
}

const phone = async (page: Page) => {
  const browser = page.context().browser();
  if (!browser) throw new Error('Browser tidak ada');
  return browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
};

test('foto sampai di HP tamu dalam 15 detik pada 5 Mbps, lalu bisa dihapus', async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  const booth = await openBooth(page, context, 'cepat@contoh.test');
  const network = await context.newCDPSession(booth);
  const speed = 5_000_000 / 8;
  await network.send('Network.enable');
  await network.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 60,
    downloadThroughput: speed,
    uploadThroughput: speed,
  });
  await takePhotos(booth);
  const start = Date.now();
  const link = await scan(booth);
  const guestContext = await phone(page);
  const guest = await guestContext.newPage();
  await expect(async () => {
    await guest.goto(link);
    await expect(guest.getByAltText('Hasil foto kamu')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect
    .poll(() =>
      guest
        .getByAltText('Hasil foto kamu')
        .evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]),
    )
    .toEqual([600, 1800]);
  const seconds = (Date.now() - start) / 1000;
  console.log(`Foto tampil di HP setelah ${seconds.toFixed(1)} detik`);
  expect(seconds).toBeLessThan(15);
  await expect(booth.getByText('Foto sudah siap dibuka di HP.')).toBeVisible();
  if (shots) await booth.screenshot({ path: `${shots}/hasil-qr.png` });

  // Foto satuan menyusul tanpa memuat ulang halaman.
  await expect(guest.getByRole('link', { name: 'Simpan foto 4' })).toBeVisible({ timeout: 60_000 });
  await expect(guest.getByText('Foto lainnya masih dikirim dari booth.')).toHaveCount(0);
  await expectAccessible(guest, 'galeri tamu');
  if (shots) await guest.screenshot({ path: `${shots}/galeri-tamu.png`, fullPage: true });
  const download = guest.waitForEvent('download');
  await guest.getByRole('link', { name: 'Simpan ke HP' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('sawostudio-strip.jpg');
  const jpeg = await readFile(await file.path());
  expect([...jpeg.subarray(0, 2), jpeg.readUInt16BE(14)]).toEqual([0xff, 0xd8, 300]);

  // Operator melihatnya di dashboard.
  await page.getByRole('link', { name: 'Sesi', exact: true }).click();
  await expect(page.getByRole('link', { name: /^Buka strip/ }).locator('img')).toBeVisible();
  await expectAccessible(page, 'daftar sesi');
  if (shots) await page.screenshot({ path: `${shots}/sesi.png`, fullPage: true });

  // Dihapus tamu: tautan mati, file hilang, dan salinan di laptop booth ikut terhapus.
  const image = await guest.getByAltText('Hasil foto kamu').getAttribute('src');
  const address = new URL(image ?? '', link).href;
  expect((await guest.request.get(address)).status()).toBe(200);
  await guest.getByRole('link', { name: 'Privasi dan hapus foto' }).click();
  await guest.getByRole('button', { name: 'Hapus foto saya' }).click();
  await guest.getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(guest.getByRole('heading', { name: 'Foto dihapus' })).toBeVisible();
  await expect
    .poll(async () => (await guest.request.get(address)).status(), { timeout: 75_000 })
    .toBe(404);
  await booth.evaluate(() => window.dispatchEvent(new Event('online')));
  await booth.goto(`${BOOTH}/#foto`);
  await booth.getByLabel('PIN', { exact: true }).fill('2468');
  await booth.getByRole('button', { name: 'Buka panel' }).click();
  await expect(booth.getByText('Belum ada foto.')).toBeVisible({ timeout: 15_000 });
  await guestContext.close();
});

test('internet putus saat sesi selesai: QR tetap ada dan fotonya menyusul', async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  const booth = await openBooth(page, context, 'putus@contoh.test');
  await expect(booth.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
  const block = /\/(v1|dev-files)\//;
  await booth.route(block, (route) => route.abort());
  await takePhotos(booth);
  const link = await scan(booth);
  await expect(booth.getByText('Internet booth sedang putus.')).toBeVisible();
  if (shots) await booth.screenshot({ path: `${shots}/hasil-offline.png` });

  const guestContext = await phone(page);
  const guest = await guestContext.newPage();
  await guest.goto(link);
  await expect(guest.getByRole('heading', { name: 'Foto belum ada di sini' })).toBeVisible();
  // Booth ditutup dan dibuka lagi sebelum internet kembali.
  await booth.reload();
  await expect(booth.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
  await booth.unroute(block);
  await booth.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(async () => {
    const again = guest.getByRole('button', { name: 'Coba lagi' });
    if (await again.isVisible()) await again.click();
    await expect(guest.getByAltText('Hasil foto kamu')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await guestContext.close();
});

test('galeri bersama hanya menampilkan foto yang diizinkan, dan bisa dikunci', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const booth = await openBooth(page, context, 'bersama@contoh.test');
  for (const optIn of [true, false]) {
    await takePhotos(booth, { optIn });
    await expect(booth.getByText('Foto sudah siap dibuka di HP.')).toBeVisible({ timeout: 20_000 });
    await booth.getByRole('button', { name: 'Selesai' }).click();
  }
  await page.getByRole('link', { name: 'Sesi', exact: true }).click();
  await page.getByRole('radio', { name: /Dengan kode/ }).check();
  const code = (await page.locator('.gallery-code').textContent()) ?? '';
  const link = await page.getByLabel('Tautan galeri').inputValue();
  await expectAccessible(page, 'pengaturan galeri');
  if (shots) await page.screenshot({ path: `${shots}/galeri-atur.png`, fullPage: true });

  const guestContext = await phone(page);
  const guest = await guestContext.newPage();
  await guest.goto(link);
  await guest.getByLabel('Kode dari penyelenggara').fill('salah');
  await guest.getByRole('button', { name: 'Buka galeri' }).click();
  await expect(guest.getByRole('alert')).toContainText('Kodenya salah');
  await expectAccessible(guest, 'kode galeri');
  await guest.getByLabel('Kode dari penyelenggara').fill(code);
  await guest.getByRole('button', { name: 'Buka galeri' }).click();
  await expect(guest.getByRole('button', { name: /^Perbesar foto/ })).toHaveCount(1);
  await expectAccessible(guest, 'galeri bersama');
  await guest.getByRole('button', { name: 'Perbesar foto 1' }).click();
  await expect(guest.getByAltText('Foto tamu')).toBeVisible();
  await expectAccessible(guest, 'foto diperbesar');
  if (shots) await guest.screenshot({ path: `${shots}/galeri-bersama.png` });

  await page.getByRole('radio', { name: /Tutup/ }).check();
  await expect(page.getByText('Pengaturan galeri disimpan.')).toBeVisible();
  await guest.goto(link);
  await expect(guest.getByRole('heading', { name: 'Galeri tidak ditemukan' })).toBeVisible();
  await guestContext.close();
});

/** Bingkai biru setebal 24 piksel dengan bagian dalam transparan atau tertutup. */
function framePng(width: number, height: number, solid = false): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = x < 24 || y < 24 || x >= width - 24 || y >= height - 24;
      png.data.set(edge || solid ? [20, 60, 220, 255] : [0, 0, 0, 0], (y * width + x) * 4);
    }
  }
  return PNG.sync.write(png);
}

test('frame sendiri diperiksa, dipakai di booth, dan tersedia tanpa internet', async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  const booth = await openBooth(page, context, 'frame@contoh.test');
  await page.getByRole('link', { name: 'Template', exact: true }).click();
  await page.getByRole('button', { name: 'Buat template' }).click();
  const choose = (name: string, buffer: Buffer) =>
    page
      .getByLabel('Frame sendiri (opsional)')
      .setInputFiles({ name, mimeType: 'image/png', buffer });
  await choose('kecil.png', framePng(300, 900));
  await expect(page.getByRole('alert')).toContainText('butuh 600 × 1800');
  await choose('tertutup.png', framePng(600, 1800, true));
  await expect(page.getByRole('alert')).toContainText('Tempat foto 1 tertutup');
  await choose('biru.png', framePng(600, 1800));
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByLabel('Nama template').fill('Bingkai biru');
  await expectAccessible(page, 'buat template dengan frame');
  if (shots) await page.screenshot({ path: `${shots}/frame.png` });
  await page.getByRole('dialog').getByRole('button', { name: 'Buat template' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Simpan pilihan' }).click();

  await booth.goto(`${BOOTH}/#panel`);
  await booth.getByLabel('PIN', { exact: true }).fill('2468');
  await booth.getByRole('button', { name: 'Buka panel' }).click();
  await booth.getByRole('button', { name: 'Perbarui data event' }).click();
  await expect(booth.getByText('Semua terkirim')).toBeVisible();
  await expect(booth.getByText('frame belum terunduh')).toHaveCount(0);
  await booth.route(/\/(v1|dev-files)\//, (route) => route.abort());
  await booth.goto(BOOTH);
  await booth.reload();
  await booth.getByRole('button', { name: 'Mulai foto' }).click();
  await booth.getByRole('radio', { name: 'Bingkai biru' }).check();
  await booth.getByRole('button', { name: 'Setuju, mulai' }).click();
  await booth.getByRole('button', { name: 'Ambil foto' }).click();
  await keepAll(booth);
  // Frame sendiri menggantikan pilihan frame bawaan.
  await expect(booth.getByRole('heading', { name: 'Pilih warna film' })).toBeVisible({
    timeout: 40_000,
  });
  await expect(booth.getByRole('radio', { name: 'Tirai' })).toHaveCount(0);
  await booth.getByRole('button', { name: /^Jadikan/ }).click();
  const color = await booth.locator('.strip').evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const context = new OffscreenCanvas(600, 1800).getContext('2d');
    context?.drawImage(img, 0, 0);
    return [...(context?.getImageData(10, 900, 1, 1).data ?? [])];
  });
  expect(color[2]).toBeGreaterThan(180);
  expect(color[0]).toBeLessThan(70);
});

test('batas sesi yang diubah di dashboard langsung dipakai booth', async ({ page, context }) => {
  const booth = await openBooth(page, context, 'batas@contoh.test');
  await booth.getByRole('button', { name: 'Mulai foto' }).click();
  await expect(booth.getByText('Waktu kalian 3 menit')).toBeVisible();
  await booth.getByRole('button', { name: 'Kembali' }).click();

  await page.getByRole('link', { name: /Ubah/ }).first().click();
  await page.getByLabel('Waktu per sesi (menit)').fill('5');
  await expectAccessible(page, 'form event');
  if (shots) await page.screenshot({ path: `${shots}/form-event.png`, fullPage: true });
  await page.getByRole('radio', { name: /Dibatasi jumlah ulang/ }).check();
  await page.getByLabel('Boleh mengulang per foto (kali)').fill('0');
  await page.getByRole('button', { name: 'Simpan perubahan' }).click();
  await expect(page.getByText('Perubahan disimpan.')).toBeVisible();

  await booth.goto(`${BOOTH}/#panel`);
  await booth.getByLabel('PIN', { exact: true }).fill('2468');
  await booth.getByRole('button', { name: 'Buka panel' }).click();
  await booth.getByRole('button', { name: 'Perbarui data event' }).click();
  await booth.getByRole('button', { name: 'Mulai booth' }).click();
  await booth.getByRole('button', { name: 'Mulai foto' }).click();
  await expect(booth.getByText(/^Waktu kalian/)).toHaveCount(0);
  await booth.getByRole('button', { name: 'Setuju, mulai' }).click();
  await booth.getByRole('button', { name: 'Pakai frame ini' }).click();
  await booth.getByRole('button', { name: 'Ambil foto' }).click();
  // Nol kali mengulang: foto beruntun tanpa layar cek.
  await expect(booth.getByText('Foto 2 dari 4')).toBeVisible({ timeout: 10_000 });
  await expect(booth.getByRole('button', { name: /^Lanjut (foto|pilih)/ })).toHaveCount(0);
});
