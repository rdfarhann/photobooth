import { expect, test } from '@playwright/test';
import { expectAccessible } from './helpers';

test('halaman pemasaran bisa dicoba dan menyiapkan pesan pendaftaran', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto('http://localhost:4176');
  await page.getByRole('button', { name: 'Coba boothnya' }).click();
  await expect(page.getByText('Strip contoh selesai.')).toBeAttached({ timeout: 15_000 });
  const before = await page.locator('#strip').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await page.getByLabel('Nama event Anda', { exact: true }).fill('Wisuda 2027');
  await page.getByRole('radio', { name: 'Rol film' }).check();
  const after = await page.locator('#strip').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  expect(after).not.toBe(before);

  await page.getByLabel('Nama atau usaha').fill('Foto Ceria & Co');
  await page.getByLabel('Kota').fill('Bandung');
  const href = await page.getByRole('link', { name: 'Kirim lewat WhatsApp' }).getAttribute('href');
  const url = new URL(href ?? '');
  expect(url.host).toBe('wa.me');
  expect(url.searchParams.get('text')).toContain('Foto Ceria & Co');

  for (const width of [1366, 768, 360]) {
    await page.setViewportSize({ width, height: 768 });
    await expectAccessible(page, `landing ${width}`);
  }
  expect(problems).toEqual([]);
});
