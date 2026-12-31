import { expect, test, type Page } from '@playwright/test';
import { BOOTH, createEvent, expectAccessible, GALLERY, signUp } from './helpers';

const SIZES = [
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'ponsel', width: 360, height: 740 },
];
const shots = process.env.E2E_SCREENSHOTS;

/** Setiap halaman dibuka di ukuran target, lalu diperiksa axe. */
async function visit(page: Page, url: string, ready: string, name: string, sizes = SIZES) {
  await page.goto(url);
  for (const size of sizes) {
    await page.setViewportSize(size);
    await expect(page.getByRole('heading', { name: ready }).first()).toBeVisible();
    await expectAccessible(page, `${name}, ${size.name}`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-${size.name}.png` });
  }
}

test('halaman dashboard', async ({ page }) => {
  await visit(page, '/login', 'Masuk', 'login');
  await visit(page, '/signup', 'Buat akun', 'signup');
  await visit(page, '/reset', 'Lupa kata sandi', 'reset');
  await page.setViewportSize({ width: 1366, height: 768 });
  await signUp(page, 'halaman@contoh.test', 'Usaha Halaman');
  await visit(page, '/', 'Belum ada event', 'ringkasan-kosong');
  await visit(page, '/events', 'Belum ada event', 'event-kosong');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/events');
  await createEvent(page, 'Ulang tahun Perusahaan Nusantara Sejahtera ke-25');
  await page.getByRole('button', { name: 'Terbitkan event' }).click();
  await expect(page).toHaveURL(/booths$/);
  const event = page.url().replace(/\/booths$/, '');
  await visit(page, '/events', 'Event', 'event-daftar');
  await visit(page, '/events/new', 'Buat event', 'event-baru');
  await page.goto('/events/new');
  await page.getByText('Pengaturan lain').click();
  await expectAccessible(page, 'pengaturan lain');
  if (shots) await page.screenshot({ path: `${shots}/event-lain.png`, fullPage: true });
  await visit(page, event, 'Persiapan event', 'event-ringkasan');
  await visit(page, `${event}/edit`, 'Ulang tahun', 'event-ubah');
  await visit(page, `${event}/templates`, 'Template', 'event-template');
  await visit(page, `${event}/booths`, 'Belum ada booth', 'event-booth');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByLabel('Nama booth').fill('Meja');
  await page.getByRole('button', { name: 'Buat kode' }).click();
  await expect(page.locator('.pairing-code')).toBeVisible();
  await expectAccessible(page, 'kode booth');
  if (shots) await page.screenshot({ path: `${shots}/kode-booth.png`, fullPage: true });
  await visit(page, `${event}/sessions`, 'Belum ada sesi', 'event-sesi');
  await visit(page, `${event}/activate`, 'Paket event', 'event-aktivasi');
  await visit(page, '/', 'Ringkasan', 'ringkasan');
  await visit(page, '/billing', 'Daftar harga', 'tagihan');
  await visit(page, '/payments', 'Pembayaran QRIS', 'qris');
  await visit(page, '/team', 'Anggota tim', 'tim');
  await visit(page, '/settings', 'Pengaturan', 'pengaturan');
  await visit(page, '/admin', 'Ringkasan', 'admin-ditolak');
  await expect(page.getByRole('alert')).toHaveText('Halaman ini khusus pemilik sawostudio.');
  await page.getByRole('button', { name: 'Menu' }).click();
  await expectAccessible(page, 'menu ponsel');
  if (shots) await page.screenshot({ path: `${shots}/menu-ponsel.png` });
  await page.getByRole('link', { name: 'Event', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Tim', exact: true })).toBeHidden();
  await visit(page, '/reset/baru', 'Buat kata sandi baru', 'sandi-baru');
  await visit(page, '/undangan#x', 'Undangan tim', 'undangan');
  await visit(page, '/tidak-ada', 'Halaman tidak ditemukan', 'tidak-ada');
});

test('layar booth', async ({ page }) => {
  const sizes = [
    { name: 'laptop', width: 1366, height: 768 },
    { name: 'full-hd', width: 1920, height: 1080 },
  ];
  await visit(page, BOOTH, 'Siap bergaya?', 'booth-pembuka', sizes);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  await page.getByRole('radio', { name: 'Kartu 1 foto' }).check();
  await expectAccessible(page, 'susunan dan persetujuan');
  await page.getByRole('button', { name: 'Setuju, mulai' }).click();
  await expect(page.getByRole('heading', { name: 'Pilih frame' })).toBeVisible();
  await expectAccessible(page, 'pilih frame');
  await page.getByRole('button', { name: 'Pakai frame ini' }).click();
  await expect(page.getByRole('button', { name: 'Ambil foto' })).toBeVisible();
  await expectAccessible(page, 'siap memotret');
  await page.getByRole('button', { name: 'Ambil foto' }).click();
  const use = page.getByRole('button', { name: 'Lanjut pilih warna' });
  await expect(use).toBeVisible({ timeout: 20_000 });
  await expectAccessible(page, 'cek foto');
  if (await use.isVisible()) await use.click();
  await expect(page.getByRole('heading', { name: 'Pilih warna film' })).toBeVisible();
  await expectAccessible(page, 'pilih warna');
  await page.getByRole('button', { name: 'Geser atau zoom foto' }).click();
  await expectAccessible(page, 'geser foto');
  await page.getByRole('button', { name: 'Simpan posisi' }).click();
  await page.getByRole('button', { name: 'Jadikan kartu' }).click();
  await expect(page.getByRole('heading', { name: 'Ini kartu kalian!' })).toBeVisible();
  await expectAccessible(page, 'hasil');
  await visit(page, `${BOOTH}/#hubungkan`, 'Hubungkan booth', 'booth-hubungkan', sizes);
  await visit(page, `${BOOTH}/#cek`, 'Cek perangkat', 'booth-cek', sizes);
});

test('galeri tamu', async ({ page }) => {
  await visit(page, `${GALLERY}/g/contoh`, 'Rara & Dimas', 'galeri-foto');
  await visit(page, `${GALLERY}/g/contoh/privacy`, 'Privasi foto kamu', 'galeri-privasi');
  await visit(page, `${GALLERY}/g/token-tebakan`, 'Foto belum ada di sini', 'galeri-tidak-ada');

  await page.goto(`${GALLERY}/g/contoh/privacy`);
  await page.getByRole('button', { name: 'Hapus foto saya' }).click();
  await expectAccessible(page, 'dialog hapus');
  await page.getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(page.getByRole('heading', { name: 'Foto dihapus' })).toBeVisible();
  await page.goto(`${GALLERY}/g/contoh`);
  await expect(page.getByRole('heading', { name: 'Foto belum ada di sini' })).toBeVisible();
});
