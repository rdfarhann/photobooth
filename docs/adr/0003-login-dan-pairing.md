# ADR 0003: Login, peran, dan pairing

Status: diterima, 22 Desember 2026

| Keputusan                                                                  | Alasan                                                                                                                                                                                          |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Token Supabase diperiksa di API dengan kunci publik, hanya ES256 dan RS256 | Tidak perlu memanggil Supabase di setiap permintaan, dan API tidak menyimpan kunci rahasia                                                                                                      |
| Peran dibaca dari database, bukan dari isi token                           | Pencabutan langsung berlaku. `user_metadata` di token bisa diubah penggunanya sendiri                                                                                                           |
| Penjaga peran dipasang di definisi route                                   | Berjalan sebelum isi permintaan diperiksa. Matriks izin ditulis terpisah sebagai tes, jadi endpoint baru tanpa izin tercatat membuat tes gagal                                                  |
| Akun dengan lebih dari satu organisasi mengirim `X-Org-Id`                 | Menebak organisasi bisa membuat operator mengubah event vendor lain                                                                                                                             |
| Admin platform wajib verifikasi dua langkah                                | Akun ini bisa mengaktifkan event berbayar di semua organisasi                                                                                                                                   |
| Token booth, undangan, dan kode pairing disimpan sebagai hash              | Kebocoran database tidak memberi akses                                                                                                                                                          |
| Kode pairing 8 karakter dari 32 huruf dan angka, 10 menit, sekali pakai    | 40 bit cukup karena tebakan juga dibatasi                                                                                                                                                       |
| Tebakan dibatasi 5 kali per 60 detik per IP                                | Blueprint menyebut jendela 10 menit, tetapi rate limit Cloudflare hanya menyediakan 10 atau 60 detik. Hitungannya per lokasi Cloudflare, jadi ini lapisan tambahan, bukan satu-satunya pengaman |
| Jatah gratis diperiksa saat event diterbitkan, sesi dibatasi di booth      | Foto tamu yang sudah diambil tidak boleh hilang karena batas paket                                                                                                                              |
| Maksimal 3 organisasi per akun                                             | Mencegah organisasi baru dibuat hanya untuk mengulang jatah gratis                                                                                                                              |

## Belum dikerjakan

- Email undangan belum dikirim otomatis. API mengembalikan token satu kali, dan dashboard Phase 4 menampilkannya sebagai tautan.
- Rate limit galeri QR dipasang bersama halaman galeri di Phase 6.
