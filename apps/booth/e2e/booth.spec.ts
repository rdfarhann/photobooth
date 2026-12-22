import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/** Membaca JPEG dan mengambil warna pada beberapa titik. */
const inspect = (page: Page, jpeg: Buffer, points: [number, number][]) =>
  page.evaluate(
    async ([base64, at]) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Kanvas tidak tersedia');
      ctx.drawImage(bitmap, 0, 0);
      return {
        width: bitmap.width,
        height: bitmap.height,
        colors: at.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]),
      };
    },
    [jpeg.toString('base64'), points] as const,
  );

const isRed = ([r = 0, , b = 0]: number[]) => r > 150 && b < 100;
const isBlue = ([r = 0, , b = 0]: number[]) => b > 150 && r < 100;

test('empat foto menjadi strip siap cetak yang tidak tercermin', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('video')).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)');
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await expect(page.locator('.countdown')).toHaveText('3');
  await expect(page.getByRole('heading', { name: 'Ini strip kalian!' })).toBeVisible({
    timeout: 30_000,
  });

  expect(Number(await page.locator('.result').getAttribute('data-compose-ms'))).toBeLessThanOrEqual(
    2000,
  );

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Unduh strip' }).click();
  const jpeg = await readFile(await (await download).path());

  // Kepadatan JFIF: satuan inci, 300×300 DPI.
  expect(jpeg[13]).toBe(1);
  expect(jpeg.readUInt16BE(14)).toBe(300);
  expect(jpeg.readUInt16BE(16)).toBe(300);

  const slotCenters = [220, 607, 994, 1381];
  const image = await inspect(
    page,
    jpeg,
    slotCenters.flatMap((y): [number, number][] => [
      [120, y],
      [480, y],
    ]),
  );
  expect([image.width, image.height]).toEqual([600, 1800]);
  slotCenters.forEach((_, i) => {
    expect(isRed(image.colors[i * 2] ?? [])).toBe(true);
    expect(isBlue(image.colors[i * 2 + 1] ?? [])).toBe(true);
  });
});

test('tombol Mulai terlihat tanpa menggulir di laptop 1366×768', async ({ page }) => {
  // Tinggi area halaman setelah dikurangi tab dan taskbar.
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeInViewport({ ratio: 1 });
});

test('foto lagi langsung memulai sesi baru, dan layar hasil kembali sendiri', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await expect(page.getByText('sawostudio')).toBeVisible();
  const toResult = async () => {
    // Jam dipercepat, tetapi menyimpan foto tetap butuh waktu sungguhan di antara langkah.
    for (let i = 0; i < 120; i++) {
      if (await page.locator('.result').isVisible()) return;
      await page.clock.runFor(250);
      await page.waitForTimeout(40);
    }
    await expect(page.locator('.result')).toBeVisible();
  };
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await toResult();

  await page.getByRole('button', { name: 'Foto lagi' }).click();
  await expect(page.getByText('Foto 1 dari 4')).toBeVisible();
  await toResult();

  await page.getByRole('button', { name: 'Tambah 30 detik' }).click();
  await page.clock.runFor(60_000);
  await expect(page.getByRole('heading', { name: 'Ini strip kalian!' })).toBeVisible();
  await page.clock.runFor(16_000);
  await expect(page.getByRole('heading', { name: 'Siap bergaya?' })).toBeVisible();
});

test('hitung mundur pilihan operator dipakai di sesi berikutnya', async ({ page }) => {
  await page.goto('/#cek');
  await page.getByLabel('5 dtk').check();
  await page.getByRole('link', { name: 'Kembali ke booth' }).click();
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await expect(page.locator('.countdown')).toHaveText('5');
});

test('sesi bisa dibatalkan lalu dimulai lagi', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await expect(page.getByAltText('Foto 1')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Batal' }).click();
  await expect(page.getByAltText('Foto 1')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
});

test('cek perangkat mengukur kamera dan menyimpan laporan', async ({ page }) => {
  await page.goto('/#cek');
  await page.getByRole('button', { name: 'Periksa perangkat' }).click();
  await expect(page.getByText('1280×720')).toBeVisible({ timeout: 40_000 });

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Simpan laporan' }).click();
  const report = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(report).toMatchObject({ version: 1, width: 1280, height: 720, worker: true });
  expect(report.composeMs).toHaveLength(20);
  expect(report.composeP95).toBeLessThanOrEqual(2000);
});

test('izin ditolak menampilkan cara memperbaikinya, lalu bisa dicoba lagi', async ({ page }) => {
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    let denied = true;
    Object.assign(window, { allowCamera: () => (denied = false) });
    navigator.mediaDevices.getUserMedia = (c) =>
      denied ? Promise.reject(new DOMException('', 'NotAllowedError')) : real(c);
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Chrome belum boleh memakai kamera');
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeDisabled();

  await page.evaluate(() => (window as unknown as { allowCamera: () => void }).allowCamera());
  await page.getByRole('button', { name: 'Coba lagi' }).click();
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
});

test('webcam tercabut di tengah sesi tidak membuat layar menggantung', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await expect(page.getByAltText('Foto 1')).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => {
    const stream = document.querySelector('video')?.srcObject as MediaStream;
    const track = stream.getVideoTracks()[0];
    track?.stop();
    track?.dispatchEvent(new Event('ended'));
  });
  await expect(page.getByRole('alert')).toContainText('Kamera terlepas');
  await page.getByRole('button', { name: 'Coba lagi' }).click();
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled({ timeout: 10_000 });
});
