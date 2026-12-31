# ADR 0007: Cek setiap foto dan batas sesi

Status: diterima, 31 Desember 2026

| Keputusan                                                                             | Alasan                                                                                                      |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Setiap foto dicek sebelum foto berikutnya diambil                                     | Tamu langsung tahu hasilnya. Tombol ulang di layar frame dihapus                                            |
| Batas sesi dipilih per event: waktu, jumlah ulang per foto, atau tanpa batas          | Photobox menjual waktu, sedangkan event yang antre butuh sesi singkat                                       |
| Batas waktu mencakup memilih frame dan warna film                                     | Permintaan pemilik produk                                                                                   |
| Booth menyisakan waktu untuk foto yang belum diambil dan 20 detik untuk memilih warna | Strip selalu lengkap dan sesinya tidak lewat batas                                                          |
| Batas yang mustahil diperpanjang                                                      | Contohnya 1 menit untuk 4 foto dengan hitung mundur 10 detik. Strip lengkap lebih penting daripada batasnya |
| Foto dipakai sendiri setelah 20 detik                                                 | Booth tidak macet bila tamunya pergi                                                                        |
| Waktu berhenti selama kamera bermasalah                                               | Bukan salah tamu                                                                                            |
| Sesi yang terputus mendapat waktu penuh lagi saat dilanjutkan                         | Booth yang mati mendadak juga bukan salah tamu                                                              |

Batas mengulang yang lama berlaku untuk satu sesi. Sekarang angkanya berlaku per foto, jadi event lama menjadi sedikit lebih longgar.

## Perubahan di 0.8.1

Pemilik produk menetapkan urutan: frame, ambil foto, tinjau (ulang atau lanjut), warna film, cetak dan QR.

- Hitungan waktu mulai dari layar pilih frame. Tanpa sentuhan 90 detik sebelum foto pertama, booth kembali ke awal.
- Waktu untuk satu kali mengulang disisihkan bagi setiap foto berikutnya, sehingga foto pertama tidak menghabiskan jatah foto lain. Tes membuktikannya mulai dari sesi 3 menit.
- Pencetakan memakai jendela cetak Chrome. Tanpa jendela itu, Chrome perlu dibuka dengan `--kiosk-printing`.
