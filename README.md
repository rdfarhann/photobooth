# sawostudio photobooth

Photobooth berbasis browser yang ditujukan untuk event. Repo ini sudah menyelesaikan kode **Phase 5**: booth lengkap dengan mode offline, dashboard operator, galeri tamu, dan API. Foto masih tersimpan di laptop booth; pengiriman ke server dan QR dibuat di Phase 6.

## Menjalankan di Windows

Semua perintah di bawah ditulis untuk Command Prompt (CMD).

Butuh [Node.js 22](https://nodejs.org) (minimal 22.12), Git, dan Chrome.

```bat
npm install -g pnpm@10.28.0
pnpm install
pnpm dev
```

Satu perintah itu menjalankan semuanya. Biarkan jendelanya terbuka, dan tekan Ctrl+C untuk berhenti.

| Alamat                               | Isi                                |
| ------------------------------------ | ---------------------------------- |
| <http://localhost:5174>              | Dashboard operator                 |
| <http://localhost:5173>              | Booth, izinkan kamera saat diminta |
| <http://localhost:5175/g/contoh>     | Galeri tamu dengan sesi contoh     |
| <http://localhost:8787/openapi.json> | Daftar endpoint API, untuk Postman |

Alamat selain `localhost` harus memakai HTTPS, karena Chrome memblokir kamera di halaman HTTP biasa.

Halaman masuk dashboard menampilkan tombol **Pemilik**, **Staf**, dan **Admin platform**. Ketiganya akun uji yang hanya ada di laptop. Data tersimpan di `apps/api/.data`; hapus folder itu untuk memulai dari kosong.

### Halaman pemasaran

`pnpm dev` juga membuka landing page di <http://localhost:5176>. Isinya ada di `apps/landing/index.html`. **Sebelum dipasang ke internet, isi nomor WhatsApp di `apps/landing/src/contact.ts`.** Perbarui juga bagian "Yang sudah bisa, dan yang belum" setiap kali ada fitur baru.

### Menghubungkan booth

1. Di dashboard, buka event yang sudah terbit, pilih **Booth**, lalu klik **Buat kode**.
2. Klik **Buka dan hubungkan** bila booth ada di laptop yang sama. Di laptop lain, buka alamat booth dan ketik kodenya.
3. Buat PIN 4 sampai 6 angka, lalu klik **Mulai booth**.

Untuk membuka pengaturan booth lagi, klik **Operator** di layar booth dan masukkan PIN. Bila lupa, buat kode baru lalu hubungkan ulang.

### Mencoba tanpa internet

Mode offline hanya aktif di versi hasil build, bukan di `pnpm dev`:

```bat
pnpm preview:booth
```

Buka <http://localhost:4173>, tunggu beberapa detik, lalu matikan servernya dengan Ctrl+C. Muat ulang halamannya: booth tetap terbuka dan bisa dipakai memotret.

Foto booth yang terhubung tersimpan di Chrome laptop itu. Jangan menghapus data situs atau memakai jendela Incognito saat event.

### Memakai login Supabase di dashboard

```bat
copy apps\dashboard\.env.example apps\dashboard\.env.local
notepad apps\dashboard\.env.local
```

Isi `VITE_SUPABASE_PUBLISHABLE_KEY` dengan publishable key, simpan, lalu jalankan ulang `pnpm dev`. Jangan pernah mengisi secret key: semua nilai di berkas itu ikut terkirim ke browser.

Di Supabase, buka **Authentication > URL Configuration** dan tambahkan `http://localhost:5174/**` ke **Redirect URLs**, supaya tautan konfirmasi dan reset kata sandi kembali ke dashboard.

## API

Server lokal menerima token uji `dev-owner`, `dev-staff`, `dev-booth`, dan `dev-admin`:

```bat
curl -H "Authorization: Bearer dev-owner" http://localhost:8787/v1/me
```

Token uji hanya dikenal server lokal. Server lokal juga menerima login Supabase sungguhan, yang diperiksa sama seperti di produksi.

## Login

Operator masuk lewat Supabase Auth. API memeriksa tanda tangan token dengan kunci publik proyek, lalu mencari peran operator di database. Alamat proyek ada di `apps/api/wrangler.jsonc` dan `apps/api/src/supabase-project.ts`; keduanya bukan rahasia.

Pengaturan Supabase yang dibutuhkan:

1. **Authentication > Sign In / Providers > Email**: **Confirm email** harus aktif, karena undangan anggota dicocokkan dengan alamat email.
2. **Project Settings > JWT Keys**: kunci yang aktif harus ES256 atau RS256, bukan legacy secret.

Untuk menguji login, buat akun di **Authentication > Users > Add user**, jalankan `pnpm dev`, lalu di CMD lain:

```bat
pnpm auth:cek
```

| Peran | Bisa                                                                  |
| ----- | --------------------------------------------------------------------- |
| owner | Semua, termasuk anggota dan undangan                                  |
| admin | Mengelola event, template, dan booth; menghapus sesi; melihat anggota |
| staff | Melihat event, template, sesi, dan booth; membuat kode penghubung     |

Akun yang memasang verifikasi dua langkah tidak bisa memakai API hanya dengan kata sandi. Bila ponselnya hilang, hapus faktornya di **Authentication > Users** Supabase.

Izin lengkap per endpoint tercatat sebagai tes di `apps/api/test/access.test.ts`.

Admin platform, yaitu akun yang mengaktifkan event berbayar, didaftarkan lewat SQL Editor Supabase. ID akun ditampilkan oleh `pnpm auth:cek`. Akun ini juga wajib memasang verifikasi dua langkah di halaman Pengaturan dashboard.

```sql
insert into app.platform_admins (user_id) values ('ID-AKUN');
```

## Memasang skema ke Supabase

1. Di Supabase, buat proyek baru di region Singapore.
2. Klik **Connect**, pilih tab **Direct**, lalu pilih **Session pooler**. Salin alamatnya, isi kata sandinya, dan tambahkan `?sslmode=require` di ujungnya.
3. Jalankan perintah ini. Jangan simpan alamatnya di repo atau mengirimkannya lewat chat.

```bat
set /p DATABASE_URL="Tempel alamat database: "
pnpm db:migrate
set DATABASE_URL=
```

Jalankan lagi setiap kali ada versi baru. Migrasi yang sudah terpasang dilewati.

## Memeriksa webcam

1. Klik **Cek perangkat** di kanan atas, pilih webcam, lalu klik **Periksa perangkat**.
2. Simpan laporan JSON-nya. Laporan berisi nama kamera, versi Chrome, dan hasil ukur, tanpa foto.
3. Klik **Kembali ke booth**, ambil satu strip, lalu periksa hasil unduhannya: wajah tajam, tulisan tidak terbalik, dan kepala tidak terpotong.

| Yang diukur          | Batas lolos        |
| -------------------- | ------------------ |
| Resolusi             | minimal 720p       |
| Kelancaran           | minimal 24 fps     |
| Waktu menyusun strip | p95 maksimal 2 dtk |

## Perintah

| Perintah             | Fungsi                                           |
| -------------------- | ------------------------------------------------ |
| `pnpm dev`           | Semua aplikasi dan API di laptop                 |
| `pnpm dev:api`       | Hanya API                                        |
| `pnpm preview:booth` | Booth versi build, untuk mencoba mode offline    |
| `pnpm auth:cek`      | Menguji login Supabase terhadap API lokal        |
| `pnpm db:migrate`    | Memasang skema ke `DATABASE_URL`                 |
| `pnpm test`          | Unit test                                        |
| `pnpm test:e2e`      | Uji alur dengan kamera palsu, butuh `pnpm build` |
| `pnpm check`         | Semua pemeriksaan, sama dengan CI                |
| `pnpm format`        | Merapikan kode                                   |

Sebelum E2E pertama, pasang Chromium untuk tes:

```bat
pnpm --filter @photobooth/booth exec playwright install chromium
```

## Struktur

| Folder                | Isi                                                         |
| --------------------- | ----------------------------------------------------------- |
| `apps/booth`          | Aplikasi booth: layar, state machine sesi, worker komposisi |
| `apps/dashboard`      | Dashboard operator dan halaman aktivasi admin               |
| `apps/landing`        | Halaman pemasaran untuk calon vendor                        |
| `apps/gallery`        | Halaman foto untuk tamu                                     |
| `packages/ui`         | Warna dan huruf sawostudio untuk semua aplikasi             |
| `packages/api-client` | Pemanggil API untuk semua aplikasi                          |
| `packages/camera`     | Akses webcam, pilihan perangkat, capture. Tanpa React       |
| `packages/imaging`    | Crop, komposisi, ekspor 300 DPI. Tanpa React                |
| `packages/contracts`  | Skema template dan template bawaan                          |
| `packages/db`         | Skema, migrasi, RLS, dan akses database                     |
| `apps/api`            | API untuk dashboard, booth, dan galeri                      |
| `docs/adr`            | Catatan keputusan teknis                                    |

Desain layar: [kanvas desain sawostudio](https://claude.ai/artifact/AD9VRYmTJtneRC8Rdmv2g4).

Riwayat perubahan ada di [CHANGELOG.md](CHANGELOG.md).
