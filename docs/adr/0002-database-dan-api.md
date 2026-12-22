# ADR 0002: Database dan API

Status: diterima, 22 Desember 2026

| Keputusan                                                                | Alasan                                                                                                               |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Tabel berada di schema `app`, bukan `public`                             | Supabase membuka `public` lewat Data API. Dengan schema terpisah, satu-satunya jalan ke data adalah API ini          |
| Setiap transaksi berpindah ke role `app_api` dan menetapkan `app.org_id` | RLS tetap berlaku walau kode lupa memfilter organisasi. Keduanya hilang di akhir transaksi, jadi aman dengan pooling |
| Hak diberikan per tabel dan per kolom                                    | Bug di API tidak bisa menaikkan event menjadi berbayar atau mengubah audit log                                       |
| Aktivasi berbayar lewat fungsi `app.activate_event`                      | Fungsi itu memeriksa daftar platform admin sendiri, jadi token yang salah peran tidak cukup                          |
| Tabel `event_booths` ditambahkan                                         | Booth yang sudah pindah event tetap bisa mengirim sesi lama, dan hanya untuk event yang pernah terhubung             |
| Layout adalah katalog bawaan, tanpa `org_id`                             | Vendor membedakan diri lewat frame dan teks. Editor layout sendiri belum dibutuhkan                                  |
| ID sesi dari booth menjadi kunci idempotensi                             | Tidak perlu tabel tambahan. Isi yang berbeda dengan ID sama ditolak                                                  |
| Masa simpan tidak percaya penuh pada jam booth                           | Laptop dengan jam salah tidak boleh membuat foto langsung terhapus                                                   |
| PGlite untuk laptop dan tes, postgres.js untuk produksi                  | Tidak perlu Docker. Tes yang sama juga berjalan di Postgres sungguhan                                                |
| Worker menolak semua login sampai Phase 3                                | Tidak ada jalan pintas masuk yang bisa terbawa ke produksi                                                           |

## Belum diputuskan

Batas paket gratis (1 event per bulan, 30 sesi, simpan 7 hari) belum diterapkan. Menolak sesi di server bisa menghilangkan foto tamu, jadi batasnya lebih tepat diperiksa saat event diterbitkan dan di booth.
