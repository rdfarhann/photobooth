import { expect, test } from '@playwright/test';
import { BOOTH, createEvent, expectAccessible, login, PASSWORD, signUp } from './helpers';

test('dari daftar akun sampai booth terhubung, lalu dicabut', async ({ page, context }) => {
  await signUp(page, 'vendor@contoh.test', 'Vendor Ceria');
  await createEvent(page, 'Rani & Bagas');
  await page.getByRole('button', { name: 'Terbitkan event' }).click();
  await page.getByLabel('Nama booth').fill('Meja depan');
  await page.getByRole('button', { name: 'Buat kode' }).click();

  // Kode ikut terbawa ke booth, lalu tinggal membuat PIN.
  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Buka dan hubungkan' }).click();
  const booth = await opened;
  await expect(booth.getByText('Terhubung ke Rani & Bagas')).toBeVisible();
  await expectAccessible(booth, 'buat PIN');
  await booth.getByLabel('PIN baru').fill('2468');
  await booth.getByRole('button', { name: 'Simpan PIN' }).click();
  await expect(booth.getByRole('heading', { name: 'Booth siap dipakai' })).toBeVisible();

  await expect(booth.getByRole('heading', { name: 'Rani & Bagas' })).toBeVisible();
  await expect(booth.getByText('Terhubung ke server')).toBeVisible();
  await expect(booth.getByText('0 dari 30 sesi gratis')).toBeVisible();
  await expectAccessible(booth, 'panel booth');
  if (process.env.E2E_SCREENSHOTS) {
    await booth.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/booth-panel.png` });
  }

  await expect(page.getByText('Meja depan sudah terhubung.')).toBeVisible();
  await expect(page.getByText('Online', { exact: true })).toBeVisible();

  // Perubahan di dashboard sampai ke booth; saat internet mati booth tetap tahu eventnya.
  await page.getByRole('link', { name: 'Ubah' }).click();
  await page.getByLabel('Sapaan di layar booth').fill('Halo, tamu Rani!');
  await page.getByRole('button', { name: 'Simpan perubahan' }).click();
  await expect(page.getByRole('heading', { name: 'Booth siap menerima tamu' })).toBeVisible();
  await booth.getByRole('button', { name: 'Perbarui data event' }).click();
  await booth.getByRole('button', { name: 'Mulai booth' }).click();
  await expect(booth.getByRole('heading', { name: 'Halo, tamu Rani!' })).toBeVisible();
  // Panel sudah terkunci lagi, dan hanya PIN yang benar yang membukanya.
  await booth.getByRole('link', { name: 'Operator' }).click();
  await booth.getByLabel('PIN', { exact: true }).fill('1111');
  await booth.getByRole('button', { name: 'Buka panel' }).click();
  await expect(booth.getByRole('alert')).toHaveText('PIN salah.');
  await booth.getByRole('link', { name: 'Kembali' }).click();
  await booth.route('**/v1/**', (route) => route.abort());
  await booth.reload();
  await expect(booth.getByRole('heading', { name: 'Halo, tamu Rani!' })).toBeVisible();
  await expect(booth.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
  await booth.unroute('**/v1/**');

  await page.getByRole('link', { name: 'Booth', exact: true }).click();
  await page.getByRole('button', { name: 'Cabut akses Meja depan' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cabut akses' }).click();
  await expect(page.getByText('Dicabut', { exact: true })).toBeVisible();
  await booth.reload();
  await expect(booth.getByRole('heading', { name: 'Booth istirahat dulu' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(booth.getByRole('button', { name: 'Mulai foto' })).toBeDisabled();
});

test('jatah gratis, aktivasi, dan verifikasi dua langkah', async ({ page }) => {
  await signUp(page, 'kedua@contoh.test', 'Vendor Kedua');
  await createEvent(page, 'Event satu');
  await page.getByRole('button', { name: 'Terbitkan event' }).click();
  await expect(page.getByText('Event terbit.')).toBeVisible();
  await page.getByRole('link', { name: 'Event', exact: true }).click();
  await createEvent(page, 'Event dua');
  await page.getByRole('button', { name: 'Terbitkan event' }).click();
  await expect(page.getByRole('alert')).toContainText('Jatah event gratis');
  await page.getByRole('link', { name: 'Lihat paket berbayar' }).click();
  await page.getByRole('button', { name: 'Ajukan Event Pass 3 hari' }).click();
  await expect(page.getByText('Menunggu aktivasi')).toBeVisible();

  await page.getByRole('link', { name: 'Pengaturan' }).click();
  await page.getByRole('button', { name: 'Pasang verifikasi' }).click();
  await page.getByLabel('Kode 6 angka').fill('000000');
  await page.getByRole('button', { name: 'Aktifkan' }).click();
  await expect(page.getByRole('alert')).toContainText('Kode salah');
  await page.getByLabel('Kode 6 angka').fill('123456');
  await page.getByRole('button', { name: 'Aktifkan' }).click();
  await expect(page.getByText('Verifikasi dua langkah aktif.')).toBeVisible();

  await page.getByRole('button', { name: 'Keluar', exact: true }).click();
  await login(page, 'kedua@contoh.test');
  await expect(page.getByRole('heading', { name: 'Verifikasi dua langkah' })).toBeVisible();
  // Memuat ulang atau membuka alamat lain tidak melewati langkah kedua.
  await page.goto('/events');
  await expect(page.getByLabel('Kode 6 angka')).toBeVisible();
  await page.getByLabel('Kode 6 angka').fill('123456');
  await page.getByRole('button', { name: 'Lanjutkan' }).click();
  await expect(page.getByRole('link', { name: 'Event dua', exact: true })).toBeVisible();
});

test('undangan membawa staf ke tim dengan akses terbatas', async ({ page, browser }) => {
  await signUp(page, 'pemilik@contoh.test', 'Tim Besar');
  await createEvent(page, 'Pesta kantor');
  await page.getByRole('link', { name: 'Tim', exact: true }).click();
  await page.getByLabel('Email').fill('kru@contoh.test');
  await page.getByRole('button', { name: 'Buat undangan' }).click();
  const link = await page.getByLabel('Tautan undangan').inputValue();

  const other = await (await browser.newContext()).newPage();
  await signUp(other, 'kru@contoh.test', 'Usaha Kru');
  await other.goto(link);
  await other.getByRole('button', { name: 'Terima undangan' }).click();
  await other.getByRole('link', { name: 'Pesta kantor' }).click();
  await expect(other.getByRole('button', { name: 'Terbitkan event' })).toHaveCount(0);
  await expect(other.getByRole('link', { name: 'Ubah', exact: true })).toHaveCount(0);

  // Pindah usaha tidak meninggalkan data usaha sebelumnya.
  await other.getByLabel('Usaha').selectOption({ label: 'Usaha Kru' });
  await expect(other.getByRole('heading', { name: 'Belum ada event' })).toBeVisible();
  await expect(other.getByText('Pesta kantor')).toHaveCount(0);
});

test('kode diketik di laptop lain, dan PIN yang lupa bisa diganti', async ({ page, context }) => {
  await signUp(page, 'ketik@contoh.test', 'Usaha Ketik');
  await createEvent(page, 'Reuni');
  await page.getByRole('button', { name: 'Terbitkan event' }).click();
  const newCode = async () => {
    await page.getByRole('button', { name: 'Buat kode' }).click();
    return (await page.locator('.pairing-code').textContent()) ?? '';
  };
  const booth = await context.newPage();
  await booth.goto(BOOTH);
  await booth.getByRole('link', { name: 'Hubungkan booth' }).click();
  await booth.getByLabel('Kode 8 karakter').pressSequentially('ZZZZ2222');
  await expect(booth.getByRole('alert')).toContainText('Kode salah');
  await booth.getByLabel('Kode 8 karakter').pressSequentially((await newCode()).toLowerCase());
  await booth.getByLabel('PIN baru').fill('1111');
  await booth.getByRole('button', { name: 'Simpan PIN' }).click();
  await expect(booth.getByRole('heading', { name: 'Booth siap dipakai' })).toBeVisible();

  await booth.reload();
  await booth.getByRole('link', { name: 'hubungkan ulang' }).click();
  await page.getByRole('button', { name: 'Hubungkan booth lain' }).click();
  await booth.getByLabel('Kode 8 karakter').pressSequentially(await newCode());
  await booth.getByLabel('PIN baru').fill('2222');
  await booth.getByRole('button', { name: 'Simpan PIN' }).click();
  await booth.reload();
  await booth.getByLabel('PIN', { exact: true }).fill('2222');
  await booth.getByRole('button', { name: 'Buka panel' }).click();
  await expect(booth.getByRole('heading', { name: 'Booth siap dipakai' })).toBeVisible();

  // Tamu memulai dengan spasi.
  await booth.getByRole('button', { name: 'Mulai booth' }).click();
  await expect(booth.getByRole('button', { name: 'Mulai foto' })).toBeEnabled();
  await booth.keyboard.press('Space');
  await booth.getByRole('button', { name: 'Setuju, mulai' }).click();
  await expect(booth.getByText('Foto 1 dari 4')).toBeVisible();
});

test('masuk dan membuat event hanya dengan keyboard', async ({ page }) => {
  await signUp(page, 'papan@contoh.test', 'Usaha Papan');
  await page.getByRole('button', { name: 'Keluar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Masuk' })).toBeVisible();
  const { keyboard } = page;
  await page.locator('body').press('Tab');
  await keyboard.type('papan@contoh.test');
  await keyboard.press('Tab');
  await keyboard.type(PASSWORD);
  await keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Belum ada event' })).toBeVisible();

  const reach = async (name: string) => {
    for (let i = 0; i < 40; i++) {
      await keyboard.press('Tab');
      const text = await page.evaluate(() => document.activeElement?.textContent);
      if (text?.trim() === name) {
        await expect(page.locator(':focus')).toHaveCSS('outline-style', 'solid');
        return;
      }
    }
    throw new Error(`${name} tidak terjangkau dengan Tab`);
  };
  await reach('Buat event pertama');
  await keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Buat event' })).toBeVisible();
  await page.getByLabel('Nama event').focus();
  await keyboard.type('Event papan');
  await page.getByLabel('Tanggal').fill('2027-05-01');
  await page.getByLabel('Jam selesai').fill('01:00');
  await expect(page.getByText('Selesai keesokan harinya.')).toBeVisible();
  await reach('Lanjut pilih template');
  await keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Template', exact: true })).toBeVisible();
  // Laptop tes memakai zona New York; jam event tetap WIB.
  await expect(page.getByText('1 Mei 2027, 10.00–2 Mei 2027, 01.00 WIB')).toBeVisible();

  await reach('Buat template');
  await keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('pesan login jelas saat gagal', async ({ page }) => {
  await login(page, 'tidak-ada@contoh.test');
  await expect(page.getByRole('alert')).toHaveText('Email atau kata sandi salah.');
  await page.goto('/signup');
  await page.getByLabel('Email').fill('konfirmasi@contoh.test');
  await page.getByLabel('Kata sandi baru').fill(PASSWORD);
  await page.getByRole('button', { name: 'Buat akun' }).click();
  await expect(page.getByRole('heading', { name: 'Cek email Anda' })).toBeVisible();
});
