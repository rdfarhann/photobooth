import { expect, test, type Page } from '@playwright/test';
import { finish, linkBooth, linkedConfig, NEXT, toEdit } from './booth-fixture';

const SIZES = [
  [1024, 600],
  [1024, 768],
  [1280, 1024],
  [1366, 640],
  [1366, 768],
  [1920, 1080],
  [2560, 1080],
  [3840, 2160],
  [768, 1024],
  [1080, 1920],
] as const;
/** Tinggi minimal tombol sentuh, dalam piksel CSS. */
const TOUCH = 34;

/** Setiap ukuran layar: semua tombol terlihat utuh, tidak bertumpuk, dan ukurannya wajar. */
async function checkSizes(page: Page, name: string) {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    if (process.env.E2E_SCREENSHOTS) {
      await page.screenshot({
        path: `${process.env.E2E_SCREENSHOTS}/ukuran-${name}-${width}x${height}.png`,
      });
    }
    const found = await page.evaluate((touch) => {
      const visible = [...document.querySelectorAll<HTMLElement>('.screen button, .screen .pick')]
        .filter((el) => !el.closest('[inert]'))
        .map((el) => ({ name: el.innerText.trim(), r: el.getBoundingClientRect() }));
      const problems: string[] = [];
      for (const { name, r } of visible) {
        if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) {
          problems.push(`${name} terpotong`);
        }
        if (r.height < touch - 6) problems.push(`${name} terlalu kecil (${r.height}px)`);
      }
      for (const [i, a] of visible.entries()) {
        for (const b of visible.slice(i + 1)) {
          const across = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          const down = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (across > 1 && down > 1) problems.push(`${a.name} menimpa ${b.name}`);
        }
      }
      const main = [...document.querySelectorAll<HTMLElement>('.button.big')];
      for (const el of main) {
        const share = el.getBoundingClientRect().height / innerHeight;
        if (share > 0.13) problems.push(`tombol utama ${Math.round(share * 100)}% tinggi layar`);
      }
      for (const el of document.querySelectorAll('.pick')) {
        const inner = el.querySelector('.preview')?.getBoundingClientRect();
        const outer = el.getBoundingClientRect();
        if (inner && inner.width > outer.width) problems.push('pratinjau melebihi kartunya');
      }
      return problems;
    }, TOUCH);
    expect.soft(found, `${name} ${width}×${height}`).toEqual([]);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
}

for (const [name, layout] of [
  ['strip', 'Strip 4 foto'],
  ['kartu', 'Kartu 1 foto'],
] as const) {
  test(`semua layar tamu rapi di setiap resolusi, ${name}`, async ({ page, context }) => {
    test.setTimeout(150_000);
    await linkBooth(context, linkedConfig({}, { sessionLimit: 'time', sessionMinutes: 10 }));
    await page.clock.install();
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
    if (name === 'strip') {
      await checkSizes(page, 'pembuka');
      await page.getByRole('button', { name: 'Mulai foto' }).click();
      await checkSizes(page, 'susunan');
      await page.getByRole('button', { name: 'Kembali' }).click();
    }
    await page.getByRole('button', { name: 'Mulai foto' }).click();
    await page.getByRole('radio', { name: layout }).check();
    await page.getByRole('button', { name: 'Setuju, mulai' }).click();
    await expect(page.getByRole('heading', { name: 'Pilih frame' })).toBeVisible();
    await checkSizes(page, `frame-${name}`);
    await page.getByRole('button', { name: 'Pakai frame ini' }).click();
    await expect(page.getByRole('button', { name: 'Ambil foto' })).toBeVisible();
    if (name === 'strip') await checkSizes(page, 'siap');
    await page.getByRole('button', { name: 'Ambil foto' }).click();
    for (const [width, height] of [
      [1920, 1080],
      [1080, 1920],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole('button', { name: 'Batal' })).toBeInViewport({ ratio: 1 });
      if (process.env.E2E_SCREENSHOTS) {
        await page.waitForTimeout(700);
        await page.screenshot({
          path: `${process.env.E2E_SCREENSHOTS}/ukuran-bilik-${name}-${width}x${height}.png`,
        });
      }
    }
    await expect(page.getByRole('button', { name: NEXT })).toBeVisible({
      timeout: 15_000,
    });
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    if (name === 'strip') await checkSizes(page, 'cek-foto');
    await page.clock.resume();
    await toEdit(page);
    await checkSizes(page, `edit-${name}`);
    await page.getByRole('button', { name: 'Geser atau zoom foto' }).click();
    await checkSizes(page, `atur-${name}`);
    await page.getByRole('button', { name: 'Simpan posisi' }).click();
    await finish(page);
    await expect(page.getByRole('img', { name: 'Kode QR ke foto kalian' })).toBeVisible();
    await page.waitForTimeout(2600);
    await checkSizes(page, `hasil-${name}`);
  });
}

test('satu susunan foto dan layar operator rapi di setiap resolusi', async ({ page, context }) => {
  test.setTimeout(120_000);
  const config = linkedConfig();
  await linkBooth(context, { ...config, templates: config.templates.slice(0, 1) });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await expect(page.getByRole('heading', { name: 'Susunan foto' })).toBeVisible();
  await checkSizes(page, 'satu-susunan');
  await page.goto('/#panel');
  await page.getByLabel('PIN', { exact: true }).fill('2468');
  await page.getByRole('button', { name: 'Buka panel' }).click();
  for (const hash of ['#panel', '#cek']) {
    await page.goto(`/${hash}`);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(200);
      if (process.env.E2E_SCREENSHOTS) {
        await page.screenshot({
          path: `${process.env.E2E_SCREENSHOTS}/ukuran-${hash.slice(1)}-${width}x${height}.png`,
        });
      }
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect.soft(wide, `${hash} ${width}×${height}`).toBeLessThanOrEqual(0);
    }
  }
});
