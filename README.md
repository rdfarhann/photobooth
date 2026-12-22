# sawostudio photobooth

Photobooth berbasis browser yang ditujukan untuk event. Repo ini sudah menyelesaikan kode **Phase 2**: prototipe booth, database, dan API. Booth belum terhubung ke API; login dibuat di Phase 3 dan upload foto di Phase 6.

## Menjalankan di Windows

Butuh [Node.js 22](https://nodejs.org) (minimal 22.12), Git, dan Chrome.

```powershell
npm install -g pnpm@10.28.0
pnpm install
pnpm dev
```

Buka <http://localhost:5173> di Chrome, lalu izinkan kamera. Alamat selain `localhost` harus memakai HTTPS, karena Chrome memblokir kamera di halaman HTTP biasa.

## Menjalankan API di laptop

```powershell
pnpm dev:api
```

API berjalan di <http://localhost:8787> dengan database di dalam folder `apps/api/.data`. Tidak perlu memasang PostgreSQL atau Docker. Hapus folder itu untuk memulai dari data kosong. Daftar endpoint ada di <http://localhost:8787/openapi.json>, yang bisa diimpor ke Postman.

Login belum ada, jadi server lokal menerima token uji `dev-owner`, `dev-staff`, `dev-booth`, dan `dev-admin`:

```powershell
curl.exe -H "Authorization: Bearer dev-owner" http://localhost:8787/v1/events
```

Token uji hanya dikenal server lokal. Versi yang dipasang ke internet menolak semua permintaan sampai Phase 3 selesai.

## Memasang skema ke Supabase

1. Di Supabase, buat proyek baru di region Singapore.
2. Klik **Connect**, lalu salin alamat **Session pooler** dan isi kata sandinya.
3. Jalankan perintah ini. Jangan simpan alamatnya di repo atau mengirimkannya lewat chat.

```powershell
$env:DATABASE_URL = "postgresql://..."
pnpm db:migrate
Remove-Item Env:DATABASE_URL
```

Perintah ini aman diulang: migrasi yang sudah terpasang dilewati.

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

| Perintah          | Fungsi                                           |
| ----------------- | ------------------------------------------------ |
| `pnpm dev`        | Server development                               |
| `pnpm dev:api`    | API lokal                                        |
| `pnpm db:migrate` | Memasang skema ke `DATABASE_URL`                 |
| `pnpm test`       | Unit test                                        |
| `pnpm test:e2e`   | Uji alur dengan kamera palsu, butuh `pnpm build` |
| `pnpm check`      | Semua pemeriksaan, sama dengan CI                |
| `pnpm format`     | Merapikan kode                                   |

Sebelum E2E pertama, pasang Chromium untuk tes:

```powershell
pnpm --filter @photobooth/booth exec playwright install chromium
```

## Struktur

| Folder               | Isi                                                         |
| -------------------- | ----------------------------------------------------------- |
| `apps/booth`         | Aplikasi booth: layar, state machine sesi, worker komposisi |
| `packages/camera`    | Akses webcam, pilihan perangkat, capture. Tanpa React       |
| `packages/imaging`   | Crop, komposisi, ekspor 300 DPI. Tanpa React                |
| `packages/contracts` | Skema template dan template bawaan                          |
| `packages/db`        | Skema, migrasi, RLS, dan akses database                     |
| `apps/api`           | API untuk dashboard, booth, dan galeri                      |
| `docs/adr`           | Catatan keputusan teknis                                    |

Desain layar: [kanvas desain sawostudio](https://claude.ai/artifact/AD9VRYmTJtneRC8Rdmv2g4).

Riwayat perubahan ada di [CHANGELOG.md](CHANGELOG.md).
