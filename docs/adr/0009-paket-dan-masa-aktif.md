# ADR 0009: Paket, masa aktif, dan dua dashboard

Status: diterima, 31 Desember 2026

| Keputusan                                                                            | Alasan                                                                         |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Masa aktif menempel pada event, dan booth tetap adalah event tanpa waktu selesai     | Template, booth, sesi, dan galeri tidak perlu dibuat dua kali                  |
| Kolom masa aktif hanya bisa diubah fungsi database yang memeriksa pemilik sawostudio | Kesalahan di kode API tidak bisa memberi masa aktif gratis                     |
| Harga, hari, dan jumlah laptop disalin ke setiap pengajuan                           | Mengubah harga tidak mengubah pesanan lama                                     |
| Event Pass dihitung sejak event mulai, lalu waktu mulainya terkunci                  | Bisa dibeli jauh hari, tetapi tidak bisa diperpanjang dengan menggeser tanggal |
| Perpanjangan menyambung masa lama, juga saat tenggang                                | Membayar lebih awal tidak merugikan, dan tenggang bukan hari gratis            |
| Sebelum event mulai, booth boleh dicoba sampai 30 sesi                               | Penyewa perlu menguji alatnya sebelum hari acara                               |
| Booth menyimpan jam server dan waktu terakhir yang dicapainya                        | Jam laptop yang diundurkan tidak memperpanjang masa aktif                      |
| Booth tetap wajib terhubung sekali dalam 7 hari                                      | Penghentian dari pemilik pasti sampai ke booth                                 |
| Foto yang sudah diambil selalu diterima, sampai 7 hari setelah paket habis           | Tamu tidak kehilangan foto karena urusan tagihan                               |
| Pemilik hanya menerima angka dan status, tidak pernah alamat foto                    | Menjaga janji di layar persetujuan tamu                                        |

## Batasannya

Pemeriksaan di booth berjalan di laptop penyewa. Orang yang mengubah kode halaman atau isi penyimpanan Chrome masih bisa melewatinya selama offline. Server tetap menolak sesi yang dikirim lewat dari 7 hari setelah paket habis.
