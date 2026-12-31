import { expect, test, type Page } from '@playwright/test';
import { BOOTH, createEvent, expectAccessible, PASSWORD, signUp } from './helpers';

const shots = process.env.E2E_SCREENSHOTS;
const shot = async (page: Page, name: string) => {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectAccessible(page, name);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};

test('penyewa mengajukan booth tetap, pemilik mengaktifkan, memperpanjang, dan menghentikannya', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  await signUp(page, 'photobox@contoh.test', 'Pojok Foto');

  // Penyewa: booth tetap tidak bisa terbit sebelum paketnya aktif.
  await page.getByRole('link', { name: 'Buat event pertama' }).click();
  await page.getByRole('radio', { name: /Booth tetap/ }).check();
  await expect(page.getByLabel('Tanggal')).toHaveCount(0);
  await page.getByLabel('Nama booth tetap').fill('Photobox Mal Kota');
  await shot(page, 'booth-tetap-baru');
  await page.getByRole('button', { name: 'Lanjut pilih template' }).click();
  await page.getByRole('button', { name: 'Simpan pilihan' }).click();
  await expect(page.getByRole('button', { name: 'Terbitkan event' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Pilih paket' }).click();
  await expect(page.getByRole('button', { name: /^Ajukan Event Pass/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ajukan Photobox Bulanan' }).click();
  await expect(page.getByText('sudah diajukan dan menunggu pemeriksaan')).toBeVisible();
  await shot(page, 'paket-diajukan');

  // Pemilik sawostudio: wajib dua langkah, tidak punya usaha, langsung ke dashboard pemilik.
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const owner = await context.newPage();
  await owner.goto('/signup');
  await owner.getByLabel('Email').fill('pemilik@sawostudio.test');
  await owner.getByLabel('Kata sandi baru').fill(PASSWORD);
  await owner.getByRole('button', { name: 'Buat akun' }).click();
  await expect(owner.getByText('Pasang verifikasi dua langkah')).toBeVisible();
  await owner.getByRole('navigation').getByRole('link', { name: 'Pengaturan' }).click();
  await owner.getByRole('button', { name: 'Pasang verifikasi' }).click();
  await owner.getByLabel('Kode 6 angka').fill('123456');
  await owner.getByRole('button', { name: 'Aktifkan' }).click();
  await expect(owner.getByText('Verifikasi dua langkah aktif.')).toBeVisible();

  await owner.getByRole('link', { name: 'Ringkasan' }).click();
  await expect(owner.getByText('Photobox Bulanan untuk Photobox Mal Kota')).toBeVisible();
  await owner.getByRole('link', { name: 'Pesanan & aktivasi' }).click();
  await shot(owner, 'pemilik-pesanan');
  await owner.getByRole('button', { name: 'Aktifkan Photobox Mal Kota' }).click();
  await owner.getByLabel('Bukti pembayaran').fill('BCA 31/12 a.n. Pojok');
  await expectAccessible(owner, 'dialog aktivasi');
  await owner.getByRole('button', { name: 'Aktifkan paket' }).click();
  await expect(owner.getByText('sudah aktif.')).toBeVisible();
  await expect(owner.getByRole('cell', { name: 'BCA 31/12 a.n. Pojok' })).toBeVisible();

  // Penyewa menerbitkan dan menghubungkan booth.
  await page.goto('/events');
  await page.getByRole('link', { name: 'Photobox Mal Kota', exact: true }).click();
  await page.getByRole('button', { name: 'Terbitkan event' }).click();
  await page.getByRole('button', { name: 'Buat kode' }).click();
  const code = (await page.locator('.pairing-code').textContent())?.replace(/\W/g, '') ?? '';
  const booth = await page.context().newPage();
  await booth.goto(`${BOOTH}/#hubungkan=${code}`);
  await booth.getByLabel('PIN baru').fill('2468');
  await booth.getByRole('button', { name: 'Simpan PIN' }).click();
  await expect(booth.getByText(/^Sampai /)).toBeVisible();
  await expect(booth.getByText('Tidak dibatasi')).toBeVisible();
  await expect(page.getByText('Paket ini untuk 1 laptop')).toHaveCount(0);

  // Pemilik memberi bonus hari, lalu menghentikan sementara.
  await owner.getByRole('link', { name: 'Ringkasan' }).click();
  await shot(owner, 'pemilik-ringkasan');
  await owner.getByRole('link', { name: 'Pelanggan', exact: true }).first().click();
  await owner.getByLabel('Cari pelanggan').fill('photobox@');
  await expect(owner.getByRole('row')).toHaveCount(2);
  await shot(owner, 'pemilik-pelanggan');
  await owner.getByRole('link', { name: 'Pojok Foto' }).click();
  await owner.getByRole('button', { name: 'Atur masa aktif Photobox Mal Kota' }).click();
  const until = owner.getByLabel('Aktif sampai');
  const before = await until.inputValue();
  await owner.getByRole('button', { name: '+7 hari' }).click();
  const days = Date.parse(await until.inputValue()) - Date.parse(before);
  expect(days).toBe(7 * 86_400_000);
  await owner.getByLabel('Alasan').fill('Bonus pelanggan pertama');
  await expectAccessible(owner, 'dialog masa aktif');
  if (shots) await owner.screenshot({ path: `${shots}/pemilik-atur.png` });
  await owner.getByRole('button', { name: 'Simpan masa aktif' }).click();
  await expect(owner.getByText('Bonus pelanggan pertama')).toBeVisible();
  await owner.getByRole('button', { name: 'Hentikan sementara' }).click();
  await owner.getByLabel('Alasan').fill('Tagihan belum dibayar');
  await owner.getByRole('dialog').getByRole('button', { name: 'Hentikan sementara' }).click();
  await expect(owner.getByText('Dihentikan sementara: Tagihan belum dibayar')).toBeVisible();
  await shot(owner, 'pemilik-rincian');

  await booth.getByRole('button', { name: 'Perbarui data event' }).click();
  await expect(booth.getByText('Dihentikan sementara')).toBeVisible();
  await expect(booth.getByRole('button', { name: 'Mulai booth' })).toBeDisabled();
  await page.goto('/');
  await expect(page.getByText('dihentikan sementara oleh sawostudio')).toBeVisible();
  await shot(page, 'penyewa-dihentikan');

  await owner.getByRole('button', { name: 'Lanjutkan kembali' }).click();
  await owner.getByLabel('Alasan').fill('Sudah lunas');
  await owner.getByRole('dialog').getByRole('button', { name: 'Lanjutkan' }).click();
  await expect(owner.getByText('Dihentikan sementara: ')).toHaveCount(0);
  await booth.getByRole('button', { name: 'Perbarui data event' }).click();
  await expect(booth.getByRole('button', { name: 'Mulai booth' })).toBeEnabled();

  // Harga berubah untuk penyewa tanpa mengubah kode.
  await owner.getByRole('link', { name: 'Paket & harga' }).click();
  await shot(owner, 'pemilik-paket');
  const yearly = owner.getByRole('form', { name: 'Photobox Tahunan' });
  await yearly.getByLabel('Harga (Rp)').fill('1890000');
  await yearly.getByRole('button', { name: 'Simpan Photobox Tahunan' }).click();
  await expect(owner.getByText('Photobox Tahunan disimpan.')).toBeVisible();
  await page.getByRole('link', { name: 'Paket & tagihan' }).click();
  await expect(page.getByText('Rp 1.890.000')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Photobox Bulanan' })).toBeVisible();
  await shot(page, 'penyewa-tagihan');
  await owner.goto('/admin/payments');
  await expect(owner.getByText('Segera hadir')).toBeVisible();
  // Alamat penyewa membawa pemilik kembali ke dashboardnya sendiri.
  await owner.goto('/events');
  await expect(owner).toHaveURL(/\/admin$/);
});

test('jadwal event berbayar terkunci setelah masa aktifnya berjalan', async ({ page, browser }) => {
  await signUp(page, 'jadwal@contoh.test', 'Usaha Jadwal');
  await createEvent(page, 'Pesta Malam');
  await page.getByRole('link', { name: 'Paket', exact: true }).click();
  await page.getByRole('button', { name: 'Ajukan Event Pass 3 hari' }).click();
  await expect(page.getByText('sudah diajukan dan menunggu')).toBeVisible();

  const owner = await (await browser.newContext()).newPage();
  await owner.goto('/login');
  await owner.getByLabel('Email').fill('pemilik@sawostudio.test');
  await owner.getByLabel('Kata sandi').fill(PASSWORD);
  await owner.getByRole('button', { name: 'Masuk', exact: true }).click();
  await owner.getByLabel('Kode 6 angka').fill('123456');
  await owner.getByRole('button', { name: 'Lanjutkan' }).click();
  await owner.getByRole('link', { name: 'Pesanan & aktivasi' }).click();
  await owner.getByRole('button', { name: 'Aktifkan Pesta Malam' }).click();
  await owner.getByLabel('Bukti pembayaran').fill('TRF 88');
  await owner.getByRole('button', { name: 'Aktifkan paket' }).click();
  await expect(owner.getByText('sudah aktif.')).toBeVisible();

  await page.reload();
  await page.getByRole('link', { name: 'Ubah' }).click();
  await expect(page.getByLabel('Tanggal')).toBeDisabled();
  await expect(page.getByText('waktu mulai tidak bisa diubah')).toBeVisible();
  // Perubahan lain tetap bisa disimpan.
  await page.getByLabel('Nama event').fill('Pesta Pagi');
  await page.getByRole('button', { name: 'Simpan perubahan' }).click();
  await expect(page.getByRole('heading', { name: 'Pesta Pagi' })).toBeVisible();
});
