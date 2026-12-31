import { useEffect, useState } from 'react';
import { freeBytes, refresh, unpair, useBoothLink, useClosed } from '../booth-link/store';
import { useOverlays } from '../edit/overlays';
import { retryRefused } from '../sync/sync';
import { installUpdate, useUpdateWaiting } from '../pwa';
import { recount, useStorage } from '../session-store/booth-store';
import type { CameraState } from '../camera-ui/use-camera';

interface Row {
  label: string;
  value: string;
  good: boolean;
  /** Yang perlu dilakukan operator bila belum beres. */
  help: string;
}

const CLOSED = {
  expired: 'Sudah habis',
  suspended: 'Dihentikan sementara',
  offline: 'Perlu tersambung ke internet',
} as const;
const date = (at: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(at));

export function PanelScreen({ camera, onLeave }: { camera: CameraState; onLeave: () => void }) {
  const { config, online, revoked } = useBoothLink();
  const storage = useStorage();
  const closed = useClosed(storage.localSessions);
  const overlays = useOverlays();
  const updateWaiting = useUpdateWaiting();
  const [free, setFree] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openedAt] = useState(Date.now);

  useEffect(() => {
    void recount(config);
  }, [config]);
  useEffect(() => {
    void freeBytes().then(setFree);
  }, []);
  if (!config) return null;

  const { event, limits, access } = config;
  const used = limits.sessionsUsed + storage.localSessions;
  const rows: Row[] = [
    {
      label: 'Koneksi',
      value: revoked ? 'Akses dicabut' : online ? 'Terhubung ke server' : 'Server tidak terjangkau',
      good: online && !revoked,
      help: revoked
        ? 'Buat kode baru di dashboard, lalu pilih Ganti event di sini.'
        : 'Booth tetap bisa dipakai. Periksa Wi-Fi supaya kondisinya terlihat di dashboard.',
    },
    {
      label: 'Kamera',
      value: camera.stream ? (camera.stream.getVideoTracks()[0]?.label ?? 'Siap') : 'Belum siap',
      good: camera.stream !== null,
      help: 'Pasang webcam ke port USB, tutup Zoom atau aplikasi kamera lain, lalu buka Cek perangkat.',
    },
    {
      label: 'Sisa ruang',
      value:
        free === null
          ? 'Tidak diketahui'
          : `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(free / 1e9)} GB`,
      good: free === null || free > 1e9,
      help: 'Kosongkan minimal 1 GB di laptop ini sebelum event dimulai.',
    },
    {
      label: 'Sesi',
      value:
        limits.maxSessions === null
          ? 'Tidak dibatasi'
          : `${used} dari ${limits.maxSessions} sesi ${limits.limitedUntil ? 'percobaan' : 'gratis'}`,
      good: limits.maxSessions === null || used < limits.maxSessions,
      help: limits.limitedUntil
        ? 'Batas ini lepas sendiri saat event mulai.'
        : 'Pilih paket di dashboard supaya tamu bisa berfoto lagi.',
    },
  ];

  if (access.paidUntil || closed) {
    const until = access.paidUntil;
    const soon = until !== null && Date.parse(until) - openedAt < 7 * 86_400_000;
    const reminding = event?.kind === 'booth' && soon;
    rows.push({
      label: 'Masa aktif',
      value:
        closed && closed !== 'full' ? CLOSED[closed] : until ? `Sampai ${date(until)}` : 'Aktif',
      good: !reminding && (closed === null || closed === 'full'),
      help:
        closed === 'offline'
          ? `Booth tetap harus terhubung minimal sekali dalam ${access.offlineDays ?? 7} hari. Sambungkan internet, lalu tekan Perbarui data event.`
          : closed === 'suspended'
            ? 'Hubungi sawostudio. Foto yang sudah ada tetap bisa dibuka.'
            : 'Perpanjang di dashboard, menu Paket & tagihan. Setelah aktif, tekan Perbarui data event.',
    });
  }
  rows.push({
    label: 'Kiriman foto',
    value:
      storage.refused > 0
        ? `${storage.refused} sesi ditolak server`
        : storage.pendingFiles > 0
          ? `${storage.pendingFiles} file menunggu`
          : 'Semua terkirim',
    good: storage.refused === 0,
    help: 'Fotonya aman di laptop ini. Tekan Kirim ulang, atau unduh dari Foto tersimpan.',
  });
  const missingFrames = config.templates.filter((t) => t.frame && !overlays.has(t.frame.id));
  if (missingFrames.length > 0) {
    rows.push({
      label: 'Frame',
      value: `${missingFrames.length} frame belum terunduh`,
      good: false,
      help: 'Sambungkan internet sebentar. Susunan foto dengan frame ini belum ditampilkan ke tamu.',
    });
  }
  if (storage.problem) {
    rows.push({
      label: 'Penyimpanan foto',
      value: 'Ada foto yang gagal disimpan',
      good: false,
      help: 'Kosongkan ruang di laptop, lalu tutup dan buka lagi booth ini.',
    });
  }
  // Tanpa internet booth tetap berjalan, jadi koneksi tidak menahan tombol Mulai.
  const ready =
    camera.stream !== null &&
    !revoked &&
    closed === null &&
    event !== null &&
    config.templates.length > missingFrames.length;
  const start = () => {
    onLeave();
    window.location.hash = '';
    // Browser boleh menolak; booth tetap terbuka di jendela biasa.
    void document.documentElement.requestFullscreen().catch(() => undefined);
  };

  return (
    <main className="check panel">
      <header className="check-head">
        <h1>{ready ? 'Booth siap dipakai' : 'Booth belum siap'}</h1>
      </header>
      <section className="ticket">
        <h2>{event?.name ?? 'Belum ada event'}</h2>
        <p>{config.booth.name}</p>
        <ul className="checks">
          {rows.map((row) => (
            <li key={row.label}>
              <span>{row.label}</span>
              <strong className={row.good ? 'good' : 'bad'}>{row.value}</strong>
              {!row.good && <p>{row.help}</p>}
            </li>
          ))}
        </ul>
      </section>
      <aside className="check-side">
        <button type="button" className="button big" disabled={!ready} onClick={start}>
          Mulai booth
        </button>
        <p>Panel terkunci dan booth tampil satu layar penuh. Tekan Esc untuk keluar.</p>
        {updateWaiting && (
          <button type="button" className="button dark" onClick={installUpdate}>
            Pasang versi baru
          </button>
        )}
        <a className="button quiet" href="#foto">
          Foto tersimpan
        </a>
        <button
          type="button"
          className="button quiet"
          disabled={busy || revoked}
          onClick={() => {
            setBusy(true);
            void refresh().finally(() => {
              setBusy(false);
            });
          }}
        >
          {busy ? 'Memperbarui…' : 'Perbarui data event'}
        </button>
        {storage.refused > 0 && (
          <button type="button" className="button dark" onClick={() => void retryRefused()}>
            Kirim ulang
          </button>
        )}
        <a className="button quiet" href="#cek">
          Cek perangkat
        </a>
        <a className="button quiet" href="#hubungkan">
          Ganti event
        </a>
        {confirming ? (
          <div className="confirm">
            <p>Booth ini tidak akan terhubung ke event apa pun. Lanjutkan?</p>
            <button
              type="button"
              className="button"
              onClick={() => {
                unpair();
                window.location.hash = '';
              }}
            >
              Ya, putuskan
            </button>
            <button
              type="button"
              className="button quiet"
              onClick={() => {
                setConfirming(false);
              }}
            >
              Batal
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="button quiet"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Putuskan booth
          </button>
        )}
      </aside>
    </main>
  );
}
