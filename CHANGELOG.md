# Changelog

## 0.9.0 — Dashboard baru, paket, dan booth tetap

- Dashboard memakai sidebar dan halaman **Ringkasan**, terpisah untuk penyewa dan pemilik sawostudio. Di ponsel, menunya dibuka dari tombol **Menu**.
- Penyewa: **Paket & tagihan** untuk melihat masa aktif, mengajukan, dan memperpanjang. **Tim** punya halaman sendiri. **Pembayaran QRIS** tampil sebagai "Segera hadir".
- Pemilik: **Pelanggan** (rincian, masa aktif, hentikan sementara), **Pesanan & aktivasi**, dan **Paket & harga**. Foto tamu penyewa tidak bisa dibuka.
- Paket: Event Pass 3 dan 7 hari, Photobox Bulanan dan Tahunan, serta Custom. Harganya bisa diubah dari dashboard.
- **Booth tetap**: jenis baru tanpa tanggal selesai, berjalan selama paketnya aktif, dengan tenggang 3 hari.
- Event Pass dihitung sejak event mulai. Setelah itu waktu mulai terkunci, jadi paket tidak bisa diperpanjang dengan menggeser tanggal.
- Booth berhenti menerima tamu saat masa aktif habis, juga tanpa internet dan walau jam laptopnya diundurkan. Booth tetap wajib terhubung minimal sekali dalam 7 hari.
- Jumlah laptop per paket dibatasi. Laptop yang sama boleh dihubungkan lagi.
- Tombol **Foto lagi** bisa dimatikan per event, dan mati dari awal di booth tetap.
- Foto disimpan paling lama 30 hari (sebelumnya 90). Event yang diatur lebih lama disesuaikan.
- Landing page menampilkan harga dan gambar layar terbaru.
- Dua migrasi baru: jalankan `pnpm db:migrate`.

## 0.8.2 — Arah foto, kotak bantu, geser dan zoom

- Hasil foto sekarang searah dengan gambar di layar. Sebelumnya layar seperti cermin, tetapi hasilnya tidak.
- **Cek perangkat** punya pilihan **Kamera seperti cermin**. Matikan bila tulisan di baju atau dekorasi harus terbaca benar; layar dan hasil berubah bersama.
- Kotak bantu dan garis tengah tampil saat tamu bersiap dan selama hitung mundur. Garisnya tidak ikut terfoto dan bisa dimatikan di **Cek perangkat**.
- Setelah semua foto selesai, tamu bisa menggeser dan memperbesar setiap foto: dengan mouse, jari, cubitan dua jari, roda mouse, atau tombol panah.
- Tidak ada migrasi baru.

## 0.8.1 — Urutan sesi: frame, foto, warna, cetak

- Tamu memilih frame sebelum memotret. Layar ini dilewati bila penyelenggara memakai frame sendiri.
- Hitung mundur pertama baru mulai setelah tamu menekan **Ambil foto**.
- Layar tinjau memakai tombol **Ulang foto** dan **Lanjut foto 2**. **Ulang foto** langsung menghitung mundur.
- Setiap foto punya hak mengulang yang sama. Pada sesi berbatas waktu, booth menyisihkan waktu mengulang untuk foto berikutnya.
- Foto yang tidak dijawab dipakai setelah 20 detik (sebelumnya 10).
- Setelah semua foto selesai, tamu hanya memilih warna film.
- Tombol **Cetak** di layar hasil. Booth tanpa printer bisa menyembunyikannya di **Cek perangkat**.
- Tidak ada migrasi baru.

## 0.8.0 — Cek setiap foto dan batas waktu sesi

- Setelah setiap foto, tamu melihat hasilnya dan memilih **Ulangi** atau **Pakai foto ini**. Tanpa jawaban dalam 10 detik, fotonya dipakai.
- Batas sesi diatur per event di form event: **Dibatasi waktu** (1 sampai 30 menit, termasuk memilih frame), **Dibatasi jumlah ulang** per foto, atau **Tanpa batas**. Event baru memakai 3 menit.
- Sisa waktu tampil di bilik dan di layar pilih frame. Strip selalu lengkap dan jadi sebelum waktunya habis.
- Jumlah ulang 0 berarti foto diambil beruntun seperti versi sebelumnya.
- Remote presentasi bisa memakai foto (maju) atau mengulangnya (mundur).
- Event yang sudah ada tetap memakai batas jumlah ulang. Angkanya sekarang berlaku per foto, bukan per sesi.
- Satu migrasi baru: jalankan `pnpm db:migrate`.

## 0.7.1 — Ukuran dan tata letak booth

- Tombol dan tulisan membesar lebih pelan daripada foto, jadi tidak lagi terlalu besar di layar Full HD ke atas. Strip dan gambar kamera tetap memakai tinggi layar.
- Tombol utama dan pendampingnya sejajar dalam satu baris di layar persetujuan dan layar edit.
- Layar tegak mendapat susunan sendiri: gambar di atas, pilihan di bawah.
- Tes baru memeriksa setiap layar tamu di 10 ukuran, dari 1024×600 sampai 3840×2160: tidak ada tombol yang terpotong, bertumpuk, atau terlalu kecil.
- Halaman depan galeri menjelaskan bahwa foto dibuka lewat kode QR.

## 0.7.0 — Phase 6: foto terkirim, QR, dan galeri

- Layar hasil menampilkan kode QR. Tamu membuka foto di ponsel, menyimpan strip dan foto satuan, membagikan tautan, atau menghapusnya.
- Booth mengirim foto sendiri di belakang layar. Bila internet putus, QR tetap tampil dan fotonya menyusul setelah tersambung lagi, juga setelah booth ditutup dan dibuka ulang.
- Galeri bersama per event di halaman **Sesi**: tutup, dengan tautan, atau dengan kode. Isinya hanya foto yang diizinkan tamunya.
- Frame sendiri: unggah PNG saat membuat template. Ukuran dan bagian transparannya diperiksa sebelum dikirim, dan booth menyimpannya untuk dipakai tanpa internet.
- Penghapusan berlaku di semua tempat: server, penyimpanan, dan laptop booth. Foto yang masa simpannya habis dihapus otomatis.
- Panel booth menampilkan jumlah kiriman yang menunggu. **Foto tersimpan** bisa menampilkan ulang QR.
- Teks persetujuan menyebutkan bahwa foto disimpan secara online. Versinya sekarang `2027-01`.
- `pnpm dev:hp` membuka galeri untuk HP di Wi-Fi yang sama. `pnpm r2:cek` menguji bucket Cloudflare R2.
- Foto yang tersimpan dari versi 0.6 ikut dikirim saat booth pertama kali tersambung.
- Dua migrasi baru: jalankan `pnpm db:migrate`.

## 0.6.1 — Halaman pemasaran

- Landing page untuk mencari vendor uji coba, dengan booth contoh yang bisa dicoba langsung. Stripnya digambar oleh kode yang sama dengan booth.
- Pendaftaran dikirim lewat WhatsApp; halaman tidak menyimpan data pengunjung.

## 0.6.0 — Phase 5: sesi foto lengkap dan mode offline

- Tamu memilih susunan foto dari template event, membaca persetujuan, lalu memotret.
- Layar edit: ulangi foto satu per satu sesuai batas dari operator, empat frame (Polos, Tirai, Enamel, Rol film), dan enam warna film.
- Foto disimpan ke laptop sebelum layar berikutnya tampil. Sesi yang terputus bisa dilanjutkan selama 5 menit; setelah itu stripnya disusun otomatis bila fotonya lengkap.
- Aplikasi booth terbuka dan berjalan tanpa internet setelah pernah dibuka sekali.
- Panel operator punya halaman **Foto tersimpan** untuk mengunduh, mencetak, dan menghapus. Foto dihapus otomatis setelah masa simpan event habis.
- Event gratis memakai watermark, dan jatah 30 sesi dihitung di laptop walau sedang offline.
- Teks untuk tamu tersedia dalam Bahasa Indonesia dan Inggris. Hitung mundur bersuara, bisa dimatikan di **Cek perangkat**.
- Kamera yang terlepas di tengah sesi tidak lagi menghapus foto yang sudah diambil.
- Tidak ada migrasi baru.

## 0.5.1 — Alur operator lebih sederhana

- Membuat event cukup mengisi nama dan tanggal. Jam, template pertama, dan nama booth sudah terisi; isian lain ada di **Pengaturan lain**.
- Setiap event menampilkan satu tombol untuk langkah berikutnya. Setelah terbit, halaman langsung pindah ke Booth.
- Tombol **Buka dan hubungkan** membawa kode ke booth di laptop yang sama. Kode yang diketik langsung dikirim setelah lengkap.
- PIN dibuat di layar sendiri setelah booth terhubung, dan tidak langsung ditanyakan lagi.
- Panel booth menyebut apakah booth siap dan cara memperbaiki yang bermasalah. **Mulai booth** mengunci panel dan membuka layar penuh.
- Tamu bisa memulai dengan spasi, Enter, atau remote presentasi.
- Pesan singkat muncul setiap kali perubahan tersimpan. Area sentuh tombol diperbesar.
- Tidak ada migrasi baru.

## 0.5.0 — Phase 4: tampilan

- Dashboard operator: masuk, daftar, reset kata sandi, event, template, booth, sesi, aktivasi, tim, dan halaman aktivasi admin.
- Verifikasi dua langkah, dipaksa di server: kata sandi saja tidak cukup untuk akun yang memasangnya.
- Booth bisa dihubungkan dengan kode, menampilkan nama dan sapaan event, melapor setiap menit, dan punya panel operator ber-PIN. Data event tersimpan, jadi booth tetap jalan tanpa internet.
- Strip memuat nama dan tanggal event yang terhubung.
- Galeri tamu dengan halaman privasi dan hapus foto. Fotonya masih gambar contoh sampai Phase 6.
- Usaha baru langsung mendapat empat template siap pakai.
- `pnpm dev` menjalankan semua aplikasi dan API sekaligus.
- Satu migrasi baru: jalankan `pnpm db:migrate`.

## 0.4.0 — Phase 3: login, peran, dan pairing booth

- Login operator lewat Supabase. Tanda tangan, penerbit, masa berlaku, dan peran token diperiksa di setiap permintaan.
- Organisasi, anggota, dan undangan lewat email dengan peran owner, admin, dan staff. Pemilik terakhir tidak bisa dikeluarkan.
- Booth dihubungkan dengan kode 8 karakter yang berlaku 10 menit dan hanya sekali. Tokennya berlaku 90 hari dan bisa dicabut seketika.
- Batas paket gratis: 1 event per bulan diperiksa saat event diterbitkan, dan 30 sesi diberitahukan ke booth. Server tidak menolak foto yang sudah diambil.
- Mengaktifkan event berbayar memperpanjang masa simpan foto yang sudah masuk.
- `pnpm auth:cek` untuk menguji login Supabase sungguhan.
- Dua migrasi baru: jalankan `pnpm db:migrate`.

## 0.3.0 — Phase 2: database dan backend

- Database: 18 tabel di schema `app`, dengan RLS di semua tabel dan role API yang haknya dibatasi per tabel.
- API: 19 endpoint untuk event, template, booth, galeri, tamu, dan aktivasi berbayar, dengan kontrak OpenAPI 3.1.
- Empat layout bawaan: strip 4 foto, strip 3 foto, kartu 4 foto, dan kartu 1 foto. Booth masih memakai strip 4 foto sampai Phase 5.
- Server lokal tanpa Docker, lengkap dengan data contoh.
- CI menguji database di Postgres sungguhan.

## 0.2.0 — Desain sawostudio

- Merek dan tampilan baru bergaya bilik foto lama: layar pembuka bertirai, bilik kamera dengan empat lampu, dan strip yang keluar dari celah mesin.
- Tirai terbuka selama 1 detik sebelum hitungan pertama.
- Preview dipotong persis seperti foto hasil.
- Layar hasil kembali ke pembuka setelah 45 detik, bisa ditambah 30 detik. "Foto lagi" langsung memulai sesi baru.
- Hitung mundur dipindah ke halaman **Cek perangkat** dan diingat di laptop.
- Strip memakai font merek, yang ikut dibundel sehingga tidak butuh internet.

## 0.1.0 — Phase 1

- Monorepo pnpm, TypeScript strict, ESLint, Prettier, Vitest, Playwright, dan CI di Ubuntu serta Windows.
- Akses webcam: pilihan kamera, fallback bila kamera dicabut, dan pesan kesalahan yang bisa ditindaklanjuti.
- Sesi foto: countdown 3, 5, atau 10 detik, empat foto berurutan, batal, dan ulangi.
- Komposisi strip 600×1800 pada 300 DPI di Web Worker.
- Halaman cek perangkat dengan laporan JSON.
