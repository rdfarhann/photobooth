# sawostudio photobooth

Photobooth berbasis browser yang ditujukan untuk event. Repo ini berada di **Phase 1**: prototipe kamera, komposisi strip, dan pemeriksaan perangkat. Belum ada backend, penyimpanan, atau QR.

## Menjalankan di Windows

Butuh [Node.js 22](https://nodejs.org) (minimal 22.12), Git, dan Chrome.

```powershell
npm install -g pnpm@10.28.0
pnpm install
pnpm dev
```

Buka <http://localhost:5173> di Chrome, lalu izinkan kamera. Alamat selain `localhost` harus memakai HTTPS, karena Chrome memblokir kamera di halaman HTTP biasa.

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

| Perintah        | Fungsi                                           |
| --------------- | ------------------------------------------------ |
| `pnpm dev`      | Server development                               |
| `pnpm test`     | Unit test                                        |
| `pnpm test:e2e` | Uji alur dengan kamera palsu, butuh `pnpm build` |
| `pnpm check`    | Semua pemeriksaan, sama dengan CI                |
| `pnpm format`   | Merapikan kode                                   |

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
| `docs/adr`           | Catatan keputusan teknis                                    |

Desain layar: [kanvas desain sawostudio](https://claude.ai/artifact/AD9VRYmTJtneRC8Rdmv2g4).

Riwayat perubahan ada di [CHANGELOG.md](CHANGELOG.md).
