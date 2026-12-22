# Changelog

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
