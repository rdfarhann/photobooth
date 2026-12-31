import type { ReactNode } from 'react';

function Soon({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div className="page-head start">
        <h1>{title}</h1>
        <span className="mark">Segera hadir</span>
      </div>
      <section className="paper stack prose">{children}</section>
    </>
  );
}

export const PaymentsPage = () => (
  <Soon title="Pembayaran QRIS">
    <p>
      Nanti tamu membayar lewat QRIS di layar booth sebelum berfoto. Uangnya langsung masuk ke akun
      Midtrans milik Anda, tanpa lewat sawostudio.
    </p>
    <h2>Yang akan tersedia di halaman ini</h2>
    <ul className="bullets">
      <li>Menghubungkan akun Midtrans, dengan mode uji tanpa uang sungguhan</li>
      <li>Harga per sesi, yang bisa berbeda untuk strip dan kartu</li>
      <li>Pilihan booth yang memakai pembayaran</li>
      <li>Riwayat transaksi</li>
      <li>Voucher untuk tamu yang membayar tunai</li>
    </ul>
    <p>Untuk sekarang belum ada yang perlu disiapkan.</p>
  </Soon>
);

export const AdminPaymentsPage = () => (
  <Soon title="Payment gateway">
    <p>
      Nanti penyewa membayar paket lewat akun Midtrans Anda, dan paketnya aktif sendiri setelah
      lunas.
    </p>
    <p>
      Sampai fitur ini jadi, periksa transfernya sendiri, lalu aktifkan paket di Pesanan &amp;
      aktivasi.
    </p>
  </Soon>
);
