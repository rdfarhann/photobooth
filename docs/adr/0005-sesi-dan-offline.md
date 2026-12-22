# ADR 0005: Sesi foto dan mode offline

Status: diterima, 22 Desember 2026

| Keputusan                                                               | Alasan                                                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Filter dihitung sendiri per piksel, bukan `ctx.filter`                  | Hasilnya sama di semua browser, dan nilainya bisa diuji                                |
| Pratinjau dan hasil cetak memakai fungsi gambar yang sama               | Tamu mendapat persis yang dilihatnya. Tes menuntut SSIM minimal 0,98                   |
| Dexie dengan transaksi `strict`                                         | Foto baru dianggap tersimpan setelah tertulis ke disk, jadi tahan laptop mati mendadak |
| Kegagalan menyimpan tidak menghentikan sesi                             | Tamu tetap mendapat strip. Panel operator menampilkan peringatan                       |
| Sesi terputus ditawarkan lagi selama 5 menit, tanpa menampilkan fotonya | Orang berikutnya di depan booth belum tentu tamu yang sama                             |
| Versi baru aplikasi hanya dipasang dari panel operator                  | Halaman yang memuat ulang sendiri bisa memutus sesi dan keluar dari layar penuh        |
| Sesi yang dihapus tetap dihitung ke jatah event gratis                  | Menghapus foto tidak boleh mengembalikan jatah                                         |
| Mode coba tidak menyimpan foto                                          | Tanpa event tidak ada masa simpan dan tidak ada yang bertanggung jawab atas fotonya    |

## Belum dikerjakan

- Pengiriman foto ke server, QR, dan galeri: Phase 6. Token QR setiap sesi sudah dibuat dan disimpan di laptop.
- Unggah frame sendiri: Phase 6, bersama penyimpanan R2.
