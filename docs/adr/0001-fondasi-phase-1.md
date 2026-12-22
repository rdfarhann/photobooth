# ADR 0001: Fondasi Phase 1

Status: diterima, 22 Desember 2026

## Konteks

Repo dirawat satu orang. Perangkat utama adalah laptop Windows dengan Chrome dan webcam. Phase 1 harus membuktikan bahwa kamera browser cukup baik sebelum backend dibuat.

## Keputusan

| Keputusan                                                      | Alasan                                                                                             |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| pnpm workspaces tanpa Turborepo                                | Seluruh pemeriksaan statis selesai dalam hitungan detik. Turborepo ditambah bila CI terasa lambat  |
| Paket internal dipakai langsung sebagai sumber TypeScript      | Tidak ada langkah build antar paket                                                                |
| TypeScript 6, bukan 7                                          | `typescript-eslint` 8.77 baru mendukung TypeScript di bawah 6.1                                    |
| XState untuk urutan sesi                                       | Transisi terlarang, seperti Mulai ditekan dua kali, bisa diuji tanpa kamera                        |
| Foto diambil dengan `drawImage(video)`                         | Berlaku untuk semua webcam. `ImageCapture.takePhoto()` dinilai lagi bila hasil webcam kurang tajam |
| Komposisi di Web Worker, dengan jalur cadangan di thread utama | Layar tetap responsif                                                                              |
| DPI ditulis ke header JPEG                                     | Canvas tidak mengetahui ukuran cetak                                                               |
| Semua versi dependency dikunci                                 | Hasil build sama di laptop dan CI                                                                  |

## Konsekuensi

- `packages/camera` dan `packages/imaging` tidak boleh mengimpor React. ESLint menegakkannya.
- Tailwind, Radix, service worker, dan penyimpanan offline belum dipasang. Semuanya masuk pada fasenya.
- Bila webcam tidak lolos uji, stack ditinjau ulang ke arah Electron sebelum Phase 2.
