import { readFile } from 'node:fs/promises';
import type { BoothConfig } from '@photobooth/contracts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { begin, finish, keep, linkBooth, linkedConfig, stored, toEdit } from './booth-fixture';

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

test('empat foto menjadi strip siap cetak, searah dengan layar', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('video')).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)');
  await begin(page);
  await expect(page.locator('.countdown')).toHaveText('3');
  await toEdit(page);
  await finish(page);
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
    // Kamera melihat merah di kiri; layar menampilkannya di kanan seperti cermin.
    expect(isBlue(image.colors[i * 2] ?? [])).toBe(true);
    expect(isRed(image.colors[i * 2 + 1] ?? [])).toBe(true);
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
  const reach = async (target: Locator) => {
    // Jam dipercepat, tetapi menyimpan foto tetap butuh waktu sungguhan di antara langkah.
    for (let i = 0; i < 320; i++) {
      if (await target.isVisible()) return;
      await page.clock.runFor(250);
      await page.waitForTimeout(40);
    }
    await expect(target).toBeVisible();
  };
  const toResult = async () => {
    await reach(page.locator('.edit'));
    await finish(page);
    await reach(page.locator('.result'));
  };
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await page.getByRole('button', { name: 'Setuju, mulai' }).click();
  await page.getByRole('button', { name: 'Pakai frame ini' }).click();
  await reach(page.getByRole('button', { name: 'Ambil foto' }));
  await page.getByRole('button', { name: 'Ambil foto' }).click();
  await toResult();

  await page.getByRole('button', { name: 'Foto lagi' }).click();
  await page.getByRole('button', { name: 'Pakai frame ini' }).click();
  await reach(page.getByRole('button', { name: 'Ambil foto' }));
  await page.getByRole('button', { name: 'Ambil foto' }).click();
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
  await begin(page);
  await expect(page.locator('.countdown')).toHaveText('5');
});

test('sesi bisa dibatalkan lalu dimulai lagi', async ({ page }) => {
  await page.goto('/');
  await begin(page);
  await expect(page.getByRole('img', { name: 'Foto 1', exact: true })).toBeVisible({
    timeout: 10_000,
  });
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
  await begin(page);
  await expect(page.getByAltText('Foto 1')).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => {
    const stream = document.querySelector('video')?.srcObject as MediaStream;
    const track = stream.getVideoTracks()[0];
    track?.stop();
    track?.dispatchEvent(new Event('ended'));
  });
  // Foto yang sudah diambil masih bisa dipakai; masalahnya muncul saat memotret lagi.
  await keep(page);
  await expect(page.getByRole('alert')).toContainText('Kamera terlepas');
  await page.getByRole('button', { name: 'Coba lagi' }).click();
  // Foto yang sudah diambil tidak hilang; sesinya diteruskan.
  await page.getByRole('button', { name: 'Lanjutkan' }).click({ timeout: 10_000 });
  await toEdit(page);
});

test('pilihan frame, filter, dan foto ulang masuk ke strip', async ({ page, context }) => {
  await linkBooth(context);
  await page.goto('/');
  await begin(page, undefined, 'Tirai');
  await expect(page.getByRole('button', { name: 'Lanjut foto 2' })).toBeVisible({
    timeout: 10_000,
  });
  await keep(page);
  await expect(page.getByRole('img', { name: 'Hasil foto 2' })).toBeVisible({ timeout: 15_000 });
  const [before] = await stored(page);
  await page.getByRole('button', { name: 'Ulang foto' }).click();
  await expect(page.getByText('Mengulang foto 2')).toBeVisible();
  // Jatah foto 2 habis: hasilnya tetap terlihat, tetapi tidak bisa diulang lagi.
  await expect(page.getByRole('button', { name: 'Lanjut foto 3' })).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole('button', { name: 'Ulang foto' })).toHaveCount(0);
  await keep(page);
  await expect(page.getByText('Foto 3 dari 4')).toBeVisible({ timeout: 15_000 });
  await toEdit(page);
  await expect(page.getByRole('button', { name: 'Ulang foto' })).toHaveCount(0);

  await page.getByRole('radio', { name: 'Hitam putih' }).check();
  await finish(page);
  await expect(page.getByRole('img', { name: 'Kode QR ke foto kalian' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Unduh/ })).toHaveCount(0);
  const jpeg = await page.locator('.strip').evaluate(async (img: HTMLImageElement) => {
    const bytes = new Uint8Array(await (await fetch(img.src)).arrayBuffer());
    return Array.from(bytes);
  });
  const { colors } = await inspect(page, Buffer.from(jpeg), [
    [150, 220],
    [450, 1381],
    [10, 900],
  ]);
  const [left = [], right = [], edge = []] = colors;
  for (const [r = 0, g = 0, b = 0] of [left, right]) {
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(3);
  }
  expect(isRed([(edge[0] ?? 0) + 60, 0, edge[2] ?? 0])).toBe(true);

  const [after] = await stored(page);
  expect(after).toMatchObject({ id: before?.id, status: 'done', frame: 'tirai' });
  // `web` dan `thumb` adalah versi galeri yang dibuat saat mulai mengirim.
  await expect
    .poll(async () => Object.keys((await stored(page))[0]?.files ?? {}).sort())
    .toEqual(['raw-0', 'raw-1', 'raw-2', 'raw-3', 'strip', 'thumb', 'web']);
});

/** Warna di beberapa titik strip yang tampil di layar hasil. */
async function stripColors(page: Page, points: [number, number][]) {
  const bytes = await page
    .locator('.strip')
    .evaluate(async (img: HTMLImageElement) =>
      Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer())),
    );
  return (await inspect(page, Buffer.from(bytes), points)).colors;
}

test('tanpa cermin: layar dan hasil sama-sama searah dengan kamera', async ({ page }) => {
  await page.goto('/#cek');
  await page.getByLabel('Kamera seperti cermin').uncheck();
  await page.getByLabel('Kotak bantu posisi saat memotret').uncheck();
  await expect(page.locator('video')).toHaveCSS('transform', 'none');
  await page.getByRole('link', { name: 'Kembali ke booth' }).click();
  await expect(page.locator('video')).toHaveCSS('transform', 'none');
  await begin(page, 'Kartu 1 foto');
  await expect(page.locator('.countdown')).toBeVisible();
  await expect(page.locator('.guide')).toHaveCount(0);
  await toEdit(page);
  await finish(page);
  const [left = [], right = []] = await stripColors(page, [
    [300, 500],
    [1500, 500],
  ]);
  expect([isRed(left), isBlue(right)]).toEqual([true, true]);
});

test('kotak bantu tampil saat bersiap, dan tidak ikut terfoto', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await page.getByRole('radio', { name: 'Kartu 1 foto' }).check();
  await page.getByRole('button', { name: 'Setuju, mulai' }).click();
  await page.getByRole('button', { name: 'Pakai frame ini' }).click();
  await expect(page.locator('.guide')).toBeVisible();
  const [guide, stage] = await Promise.all(
    ['.guide', '.room .stage'].map((s) => page.locator(s).boundingBox()),
  );
  const middle = (b: typeof guide) => (b?.x ?? 0) + (b?.width ?? 0) / 2;
  expect(Math.abs(middle(guide ?? null) - middle(stage ?? null))).toBeLessThan(1.5);
  await page.getByRole('button', { name: 'Ambil foto' }).click();
  await expect(page.getByAltText('Hasil foto 1')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.guide')).toHaveCount(0);
});

test('tamu menggeser dan memperbesar foto, dan hasilnya ikut berubah', async ({
  page,
  context,
}) => {
  await linkBooth(context);
  await page.goto('/');
  await begin(page, 'Strip 4 foto');
  await toEdit(page);
  const drag = async (dx: number) => {
    const box = await page.locator('.adjust-photo').boundingBox();
    if (!box) throw new Error('Foto tidak tampil');
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * (0.5 + dx), y, { steps: 6 });
    await page.mouse.up();
  };
  await page.getByRole('button', { name: 'Geser atau zoom foto' }).click();
  await expect(page.getByRole('heading', { name: 'Atur foto 1' })).toBeVisible();
  await page.getByRole('slider', { name: 'Zoom' }).fill('2');
  // Foto 1 digeser ke kanan sampai sisi kirinya, yang biru, memenuhi slot.
  await drag(0.45);
  await drag(0.45);
  // Foto 2 digeser ke arah sebaliknya, foto 3 diubah lalu dikembalikan.
  await page.getByRole('button', { name: 'Atur foto 2' }).click();
  await page.getByRole('slider', { name: 'Zoom' }).fill('2');
  await drag(-0.45);
  await drag(-0.45);
  await page.getByRole('button', { name: 'Atur foto 3' }).click();
  await page.getByRole('slider', { name: 'Zoom' }).fill('2');
  await drag(0.45);
  await page.getByRole('button', { name: 'Posisi awal' }).click();
  await page.getByRole('button', { name: 'Simpan posisi' }).click();
  await finish(page);
  const colors = await stripColors(
    page,
    [220, 607, 994, 1381].flatMap((y): [number, number][] => [
      [60, y],
      [540, y],
    ]),
  );
  expect(colors.map((c) => (isBlue(c) ? 'biru' : isRed(c) ? 'merah' : '?'))).toEqual([
    ...['biru', 'biru'],
    ...['merah', 'merah'],
    ...['biru', 'merah'],
    ...['biru', 'merah'],
  ]);
});

for (const [layout, width, height, shots] of [
  ['Strip 3 foto', 600, 1800, 3],
  ['Kartu 4 foto', 1200, 1800, 4],
  ['Kartu 1 foto', 1800, 1200, 1],
] as const) {
  test(`susunan ${layout}`, async ({ page }) => {
    await page.goto('/');
    await begin(page, layout);
    await expect(page.getByText(`Foto 1 dari ${shots}`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Batal' })).toBeInViewport({ ratio: 1 });
    if (process.env.E2E_SCREENSHOTS) {
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/bilik-${shots}-${width}.png` });
    }
    await toEdit(page);
    await finish(page);
    await expect(page.locator('.strip')).toBeVisible();
    const size = await page.locator('.strip').evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    });
    expect(size).toEqual([width, height]);
  });
}

test('sesi berbatas waktu: bebas mengulang, lalu strip jadi tepat waktu', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await linkBooth(context, linkedConfig({}, { sessionLimit: 'time', sessionMinutes: 1 }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await expect(page.getByText('Waktu kalian 1 menit')).toBeVisible();
  const from = Date.now();
  await page.getByRole('button', { name: 'Setuju, mulai' }).click();
  await expect(page.getByRole('timer')).toContainText('0:5');
  await page.getByRole('button', { name: 'Pakai frame ini' }).click();
  await page.getByRole('button', { name: 'Ambil foto' }).click();
  let retaken = 0;
  const again = page.getByRole('button', { name: 'Ulang foto' });
  const result = page.locator('.result');
  while (!(await result.isVisible())) {
    if (await again.isVisible()) {
      await again.click({ timeout: 500 }).then(
        () => (retaken += 1),
        () => undefined,
      );
    }
    await page.waitForTimeout(100);
  }
  const seconds = (Date.now() - from) / 1000;
  console.log(`${retaken} kali mengulang, strip jadi setelah ${seconds.toFixed(1)} detik`);
  expect(retaken).toBeGreaterThanOrEqual(1);
  expect(seconds).toBeLessThan(63);
  expect(Object.keys((await stored(page))[0]?.files ?? {})).toEqual(
    expect.arrayContaining(['raw-0', 'raw-1', 'raw-2', 'raw-3', 'strip']),
  );
});

test('remote presentasi memakai dan mengulang foto', async ({ page }) => {
  await page.goto('/');
  await begin(page);
  const first = page.getByRole('img', { name: 'Hasil foto 1' });
  await expect(first).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('PageUp');
  await expect(page.getByText('Mengulang foto 1')).toBeVisible();
  await expect(first).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('PageDown');
  await expect(page.getByText('Foto 2 dari 4')).toBeVisible();
});

test('tamu mencetak dari layar hasil, dan tombolnya bisa disembunyikan', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => {
      const top = window.top as unknown as { prints?: string[] };
      (top.prints ??= []).push(document.documentElement.innerHTML);
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  await page.goto('/');
  await begin(page, 'Kartu 1 foto');
  await toEdit(page);
  await finish(page);
  await page.getByRole('button', { name: 'Cetak' }).click();
  await expect(page.getByRole('button', { name: 'Cetak' })).toBeEnabled();
  const prints = await page.evaluate(() => (window as unknown as { prints: string[] }).prints);
  expect(prints).toHaveLength(1);
  // Ukuran kertas mengikuti hasilnya: 1800 × 1200 piksel pada 300 DPI.
  expect(prints[0]).toContain('size:6in 4in');
  await page.getByRole('button', { name: 'Selesai' }).click();

  await page.goto('/#cek');
  await page.getByLabel('Tamu bisa mencetak sendiri').uncheck();
  await page.goto('/#');
  await begin(page, 'Kartu 1 foto');
  await toEdit(page);
  await finish(page);
  await expect(page.getByRole('button', { name: 'Selesai' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cetak' })).toHaveCount(0);
});

test('event gratis: ada watermark, dan jatah sesi dihitung di laptop', async ({
  page,
  context,
}) => {
  await linkBooth(context, linkedConfig({ maxSessions: 1, watermark: true }));
  await page.goto('/');
  await begin(page, 'Kartu 1 foto');
  await toEdit(page);
  await finish(page);
  await page.getByRole('button', { name: 'Selesai' }).click();
  await expect(page.getByRole('heading', { name: 'Booth istirahat dulu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Booth istirahat dulu' })).toBeVisible();
});

test('booth berhenti sendiri saat masa aktifnya habis, juga tanpa internet', async ({
  page,
  context,
}) => {
  const HOUR = 3_600_000;
  const until = new Date(Date.now() + 2 * HOUR).toISOString();
  const access = { until, paidUntil: until, offlineDays: 7 };
  await linkBooth(context, linkedConfig({}, { kind: 'booth', photoAgain: false }, access));
  await context.route('**/v1/**', (route) => route.abort());
  await page.clock.install();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
  await page.clock.fastForward(3 * HOUR);
  await expect(page.getByText('Masa aktif booth ini sudah habis')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeDisabled();
  await page.clock.runFor(61_000);

  // Mengundurkan jam laptop tidak membukanya lagi.
  const later = await context.newPage();
  await later.clock.install({ time: Date.now() - 48 * HOUR });
  await later.goto('/');
  await expect(later.getByText('Masa aktif booth ini sudah habis')).toBeVisible();
  await later.goto('/#panel');
  await later.getByLabel('PIN').fill('2468');
  await later.getByRole('button', { name: 'Buka panel' }).click();
  await expect(later.getByText('Sudah habis')).toBeVisible();
  await expect(later.getByRole('button', { name: 'Mulai booth' })).toBeDisabled();
});

test('booth tetap yang lama tidak terhubung meminta internet, lalu terbuka lagi', async ({
  page,
  context,
}) => {
  await linkBooth(context, linkedConfig({}, { kind: 'booth' }, { offlineDays: 7 }));
  await context.route('**/v1/booth/config', (route) => route.abort());
  await page.clock.install({ time: Date.now() + 8 * 86_400_000 });
  await page.goto('/');
  await expect(page.getByText('perlu tersambung ke internet dulu')).toBeVisible();
  const serverTime = new Date(Date.now() + 8 * 86_400_000).toISOString();
  const fresh = linkedConfig({}, { kind: 'booth' }, { offlineDays: 7, serverTime });
  await context.route('**/v1/booth/config', (route) => route.fulfill({ json: fresh }));
  await page.clock.runFor(62_000);
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
});

test('tombol Foto lagi bisa dimatikan penyelenggara', async ({ page, context }) => {
  await linkBooth(context, linkedConfig({}, { photoAgain: false }));
  await page.goto('/');
  await begin(page, 'Kartu 1 foto');
  await toEdit(page);
  await finish(page);
  await expect(page.getByRole('button', { name: 'Selesai' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Foto lagi' })).toHaveCount(0);
});

test('booth yang dihubungkan versi 0.6 tetap terhubung setelah diperbarui', async ({
  page,
  context,
}) => {
  const old = JSON.stringify(linkedConfig(), (key, value: unknown) =>
    [
      ...['galleryUrl', 'frame', 'sessionLimit', 'sessionMinutes'],
      ...['access', 'limitedUntil', 'kind', 'plan', 'requestedPlan', 'photoAgain'],
    ].includes(key)
      ? undefined
      : key === 'retentionDays'
        ? 90
        : value,
  );
  await linkBooth(context, JSON.parse(old) as BoothConfig);
  // Server belum terjangkau, jadi data lamanya harus cukup.
  await context.route('**/v1/booth/config', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText('Rani & Bagas').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
});

test('operator membuka, mengunduh, dan menghapus foto tersimpan', async ({ page, context }) => {
  await linkBooth(context);
  await page.goto('/');
  await begin(page, 'Kartu 1 foto');
  await toEdit(page);
  await finish(page);
  await page.getByRole('button', { name: 'Selesai' }).click();
  await page.goto('/#foto');
  await page.getByLabel('PIN').fill('2468');
  await page.getByRole('button', { name: 'Buka panel' }).click();
  await expect(page.locator('.photo-card img')).toBeVisible();
  if (process.env.E2E_SCREENSHOTS) {
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/foto-tersimpan.png` });
  }
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Unduh' }).click();
  expect((await download).suggestedFilename()).toMatch(/^sawostudio-[\d-]+\.jpg$/);
  await page.getByRole('button', { name: 'Hapus' }).click();
  await page.getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(page.getByText('Belum ada foto.')).toBeVisible();
  expect((await stored(page))[0]).toMatchObject({ status: 'deleted', files: {} });
});

test('tamu bisa memakai Bahasa Inggris, dan tamu berikutnya kembali ke Indonesia', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'English' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('radio', { name: 'Kartu 1 foto' }).check();
  await page.getByRole('button', { name: 'Agree and start' }).click();
  await page.getByRole('button', { name: 'Use this frame' }).click();
  await page.getByRole('button', { name: 'Take photo' }).click();
  await page.getByRole('button', { name: 'Next: film look' }).click({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Make my card' }).click({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Siap bergaya?' })).toBeVisible();
});
