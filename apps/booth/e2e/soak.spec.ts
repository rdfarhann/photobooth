import { expect, test } from '@playwright/test';
import { finish, linkBooth, stored } from './booth-fixture';

const SESSIONS = Number(process.env.SOAK);

/** Satu malam yang ramai: jam dipercepat, tetapi kamera, komposisi, dan penyimpanan sungguhan. */
test(`${SESSIONS} sesi berturut-turut`, async ({ page, context }) => {
  test.setTimeout(SESSIONS * 20_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    // Server tiruan di tes ini selalu menjawab sibuk.
    if (m.type() === 'error' && !m.text().includes('503')) problems.push(m.text());
  });
  await linkBooth(context);
  await page.clock.install();
  await page.goto('/');
  const cdp = await context.newCDPSession(page);
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return usedSize / 1e6;
  };
  const reach = async (selector: string) => {
    for (let i = 0; i < 400; i++) {
      if (await page.locator(selector).isVisible()) return;
      await page.clock.runFor(300);
    }
    throw new Error(`${selector} tidak muncul`);
  };

  const composeMs: number[] = [];
  let early = 0;
  for (let i = 0; i < SESSIONS; i++) {
    await reach('.opening');
    await expect(page.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
    await page.getByRole('button', { name: 'Mulai foto' }).click();
    await page.getByRole('button', { name: 'Setuju, mulai' }).click();
    await page
      .locator('.framing input')
      .nth(i % 4)
      .check();
    await page.getByRole('button', { name: 'Pakai frame ini' }).click();
    await reach('.room .big');
    await page.getByRole('button', { name: 'Ambil foto' }).click();
    if (i % 3 === 0) {
      await reach('.review');
      await page.getByRole('button', { name: 'Ulang foto' }).click();
    }
    // Sisanya dipakai sendiri setelah hitungannya habis.
    await reach('.edit');
    await page
      .locator('.filters input')
      .nth(i % 6)
      .check();
    await finish(page);
    await reach('.result');
    composeMs.push(Number(await page.locator('.result').getAttribute('data-compose-ms')));
    await page.getByRole('button', { name: 'Selesai' }).click();
    if (i === 9) early = await heap();
    if (i % 10 === 9) console.log(`${i + 1} sesi, heap ${(await heap()).toFixed(1)} MB`);
  }
  const late = await heap();

  const sessions = await stored(page);
  expect(sessions).toHaveLength(SESSIONS);
  for (const s of sessions) {
    expect(s.status).toBe('done');
    expect(Object.keys(s.files).length).toBeGreaterThanOrEqual(5);
    expect(Math.min(...Object.values(s.files))).toBeGreaterThan(1000);
  }
  expect(problems).toEqual([]);
  // Kebocoran foto akan terlihat sebagai puluhan MB, karena satu foto sekitar 1 MB.
  expect(late - early).toBeLessThan(15);
  composeMs.sort((a, b) => a - b);
  console.log(`p95 menyusun strip: ${composeMs[Math.floor(SESSIONS * 0.95)]} ms`);
});
