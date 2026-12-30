# ADR 0006: Penyimpanan dan pengiriman foto

Status: diterima, 30 Desember 2026

| Keputusan                                                                | Alasan                                                                                                                      |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Foto dikirim langsung dari booth ke R2 lewat alamat bertanda tangan      | File besar tidak melewati API, dan kunci R2 tidak pernah sampai ke laptop booth                                             |
| Alamat unggah mengikat jenis dan ukuran file, lalu isinya diperiksa lagi | File yang lebih besar ditolak penyimpanan. API membaca byte pertamanya, jadi file yang bukan gambar tidak pernah tampil     |
| Checksum tidak dipakai                                                   | Dokumentasi R2 tidak mencantumkannya untuk PutObject, dan server S3 yang diuji mengabaikannya. HTTPS sudah menjaga keutuhan |
| Tamu bisa membuka galeri sebelum foto satuan selesai                     | Strip dan versi kecilnya jauh lebih ringan, jadi QR cepat berguna                                                           |
| Token QR dibuat di booth                                                 | QR tampil walau internet putus. Server hanya menyimpan hash-nya                                                             |
| Tamu yang baru selesai didahulukan dari antrean lama                     | Orangnya sedang berdiri di depan booth                                                                                      |
| File dihapus dua kali, berjarak minimal 20 menit                         | Unggahan yang sudah berjalan bisa selesai setelah penghapusan pertama. Alamat unggah paling lama berlaku 15 menit           |
| Baris sesi tetap ada setelah fotonya dihapus                             | Hitungan jatah event tidak berubah, dan kiriman ulang dari booth tidak menghidupkan sesinya lagi                            |
| Tebakan salah dibatasi per alamat IP, tautan yang benar tidak            | Tamu di satu gedung memakai alamat IP yang sama                                                                             |
| Kode galeri dibuat server, 8 karakter acak, dan hanya ditampilkan sekali | Tidak bisa ditebak, dan tidak pernah sama dengan kata sandi orang                                                           |
| Frame disimpan di `assets/`, foto di `org/`                              | Bucket menghapus isi `org/` setelah 100 hari sebagai pengaman. Frame tidak boleh ikut terhapus                              |
| Worker menghapus paling banyak 5 sesi setiap 5 menit                     | Worker gratis dibatasi 50 permintaan keluar per jalan. Cukup untuk sekitar 700 sesi per hari                                |
| `pnpm dev` menyimpan foto di laptop dengan aturan yang sama seperti R2   | Semua alur bisa dicoba tanpa akun Cloudflare. Tes yang sama juga dijalankan terhadap server S3 sungguhan                    |

## Risiko yang diketahui

- R2 sungguhan belum pernah dipakai. `pnpm r2:cek` memeriksanya begitu akunnya ada, dan wajib lulus sebelum Phase 8.
- Siapa pun yang punya tautan QR bisa melihat dan menghapus fotonya. Ini disebutkan di layar persetujuan dan halaman tamu.
- Alamat foto berlaku 10 menit. Dalam jangka itu, orang yang menerima alamat gambarnya langsung tetap bisa membukanya, kecuali filenya sudah dihapus.
