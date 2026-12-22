import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const BOOTH = 'http://localhost:4173';
export const GALLERY = 'http://localhost:4175';
export const PASSWORD = 'sandi-uji-123';

/** Aturan WCAG 2.2 AA, termasuk kontras, plus isi yang tidak boleh melebar keluar layar. */
export async function expectAccessible(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const found = violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(found, where).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${where} melebar keluar layar`).toBeLessThanOrEqual(0);
}

export async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Kata sandi').fill(PASSWORD);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
}

/** Akun baru dengan usaha sendiri. */
export async function signUp(page: Page, email: string, organization: string) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Kata sandi baru').fill(PASSWORD);
  await page.getByRole('button', { name: 'Buat akun' }).click();
  await page.getByLabel('Nama usaha').fill(organization);
  await page.getByRole('button', { name: 'Buat usaha' }).click();
  await expect(page.getByRole('heading', { name: 'Belum ada event' })).toBeVisible();
}

/** Event hari ini. Isian lain memakai nilai bawaan. */
export async function createEvent(page: Page, name: string) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
  await page.getByRole('link', { name: /^Buat event/ }).click();
  await page.getByLabel('Nama event').fill(name);
  await page.getByLabel('Tanggal').fill(today);
  await page.getByLabel('Jam mulai').fill('00:00');
  await page.getByLabel('Jam selesai').fill('23:59');
  await page.getByRole('button', { name: 'Lanjut pilih template' }).click();
  await page.getByRole('button', { name: 'Simpan pilihan' }).click();
}
