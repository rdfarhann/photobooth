# ADR 0004: Dashboard, booth, dan galeri

Status: diterima, 22 Desember 2026

| Keputusan                                                                 | Alasan                                                                                                                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setiap aplikasi memanggil `/v1` di alamatnya sendiri                      | Tidak perlu CORS. Di laptop diteruskan oleh Vite, di produksi oleh Cloudflare                                                                           |
| CSS biasa dengan warna bersama di `packages/ui`, tanpa Tailwind dan Radix | Berbeda dari blueprint. Gaya sawostudio tidak memakai komponen siap pakai, dan `<dialog>` serta isian bawaan browser sudah menangani fokus dan keyboard |
| Status "Selesai" dihitung dari waktu, bukan disimpan                      | Tidak perlu tugas terjadwal hanya untuk mengubah status                                                                                                 |
| Akun ber-2FA ditolak API selama tokennya masih `aal1`                     | Bila hanya diperiksa di layar, pencuri kata sandi bisa memanggil API langsung                                                                           |
| Tombol akun uji hanya ada di mode development                             | Dihapus saat build. Tokennya juga ditolak API produksi                                                                                                  |
| Token undangan berada setelah tanda `#`                                   | Tidak ikut tercatat di log server                                                                                                                       |
| PIN panel booth disimpan sebagai hash di laptop                           | Mencegah tamu, bukan pengaman dari orang yang menguasai laptopnya                                                                                       |
| E2E memakai API sungguhan dan tiruan Supabase Auth                        | Alur lintas aplikasi teruji tanpa internet dan tanpa akun asli                                                                                          |

## Dipindah ke fase fiturnya

| Halaman dalam sitemap                      | Fase | Alasan                                                               |
| ------------------------------------------ | ---- | -------------------------------------------------------------------- |
| Persetujuan, pilih layout, tinjau dan edit | 5    | Bagian dari urutan sesi, bersama retake dan filter                   |
| Galeri event bersama                       | 6    | Belum ada foto yang bisa ditampilkan                                 |
| Unggah frame                               | 6    | Membutuhkan penyimpanan R2. Pemilihan frame di booth tetap di fase 5 |
