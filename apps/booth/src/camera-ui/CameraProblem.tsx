import type { CameraError, CameraErrorCode } from '@photobooth/camera';

const messages: Record<CameraErrorCode, { title: string; help: string }> = {
  denied: {
    title: 'Chrome belum boleh memakai kamera',
    help: 'Klik ikon di sebelah kiri alamat situs, izinkan Kamera, lalu coba lagi.',
  },
  'not-found': {
    title: 'Kamera tidak ditemukan',
    help: 'Pasang webcam ke port USB, tunggu beberapa detik, lalu coba lagi.',
  },
  'in-use': {
    title: 'Kamera tidak bisa dibuka',
    help: 'Tutup aplikasi lain yang memakai kamera, seperti Zoom atau Teams, lalu coba lagi.',
  },
  insecure: {
    title: 'Halaman ini tidak aman untuk kamera',
    help: 'Buka lewat localhost atau alamat yang diawali https://.',
  },
  disconnected: {
    title: 'Kamera terlepas',
    help: 'Pasang kembali kabelnya, lalu coba lagi.',
  },
  'not-ready': {
    title: 'Kamera belum siap',
    help: 'Tunggu sampai gambar muncul, lalu coba lagi.',
  },
  unknown: {
    title: 'Kamera gagal dibuka',
    help: 'Cabut dan pasang kembali webcam, lalu coba lagi.',
  },
};

export function CameraProblem({ error, onRetry }: { error: CameraError; onRetry: () => void }) {
  const { title, help } = messages[error.code];
  return (
    <div className="stage-message" role="alert">
      <h2>{title}</h2>
      <p>{help}</p>
      <button type="button" className="button" onClick={onRetry}>
        Coba lagi
      </button>
    </div>
  );
}
