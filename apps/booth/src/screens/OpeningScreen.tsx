import { useEffect } from 'react';
import { useBoothLink } from '../booth-link/store';
import { CameraProblem } from '../camera-ui/CameraProblem';
import type { CameraState } from '../camera-ui/use-camera';
import { BRAND } from '../settings';

export function OpeningScreen({ camera, onStart }: { camera: CameraState; onStart: () => void }) {
  const { config, revoked } = useBoothLink();
  const event = config?.event;
  // Dihitung dari data server terakhir. Sesi yang sudah berjalan tidak pernah dihentikan.
  const full =
    config !== null &&
    config.limits.maxSessions !== null &&
    config.limits.sessionsUsed >= config.limits.maxSessions;
  const closed = revoked || full;
  const canStart = camera.stream !== null && !closed;

  // Spasi, Enter, dan remote presentasi ikut memulai, jadi tamu tidak perlu mengarahkan mouse.
  useEffect(() => {
    if (!canStart) return;
    const press = (e: KeyboardEvent) => {
      const free = document.activeElement === document.body;
      if (free && !e.repeat && [' ', 'Enter', 'PageDown'].includes(e.key)) onStart();
    };
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('keydown', press);
    };
  }, [canStart, onStart]);

  return (
    <main className="screen opening">
      <header className="sign">
        <span className="brand">{BRAND}</span>
        {config ? (
          <a href="#panel">Operator</a>
        ) : (
          <nav>
            <a href="#cek">Cek perangkat</a>
            <a href="#hubungkan">Hubungkan booth</a>
          </nav>
        )}
      </header>
      <div className="opening-body">
        <div className="booth-window" aria-hidden="true">
          <img src="/lantai.svg" alt="" />
          <div className="curtain" />
        </div>
        <div className="opening-side">
          {closed ? (
            <div role="alert">
              <h1>Booth istirahat dulu</h1>
              <p className="lead">
                {full
                  ? 'Jatah sesi event ini sudah habis. Silakan hubungi operator.'
                  : 'Booth ini perlu dihubungkan lagi. Silakan hubungi operator.'}
              </p>
            </div>
          ) : camera.error ? (
            <div className="opening-problem">
              <CameraProblem error={camera.error} onRetry={camera.retry} />
            </div>
          ) : (
            <div className="opening-info">
              <div>
                {event && <p className="event-name">{event.name}</p>}
                <h1>{event?.branding.headline || 'Siap bergaya?'}</h1>
                <p className="lead">
                  Masuk ke bilik, tutup tirainya, dan bergaya empat kali. Stripnya langsung jadi.
                </p>
                <p>Foto tidak dikirim ke mana pun dan dihapus setelah sesi selesai.</p>
              </div>
              <div className="showcase" aria-hidden="true">
                <img src="/contoh-strip.svg" alt="" />
              </div>
            </div>
          )}
          <button type="button" className="button big" disabled={!canStart} onClick={onStart}>
            Mulai foto
          </button>
        </div>
      </div>
    </main>
  );
}
