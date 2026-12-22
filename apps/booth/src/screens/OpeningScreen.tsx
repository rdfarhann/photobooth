import { useEffect } from 'react';
import { useBoothLink } from '../booth-link/store';
import { CameraProblem } from '../camera-ui/CameraProblem';
import type { CameraState } from '../camera-ui/use-camera';
import { toggleLanguage, useTexts } from '../lang';
import { useStorage } from '../session-store/booth-store';
import { BRAND } from '../settings';

interface Props {
  camera: CameraState;
  hasTemplates: boolean;
  onStart: () => void;
}

export function OpeningScreen({ camera, hasTemplates, onStart }: Props) {
  const t = useTexts();
  const { localSessions } = useStorage();
  const { config, revoked } = useBoothLink();
  const event = config?.event;
  // Sesi yang sudah berjalan tidak pernah dihentikan; batas hanya diperiksa di sini.
  const full =
    config !== null &&
    config.limits.maxSessions !== null &&
    config.limits.sessionsUsed + localSessions >= config.limits.maxSessions;
  const closed = revoked || full;
  const canStart = camera.stream !== null && !closed && hasTemplates;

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
        <nav>
          <button type="button" className="text-button" onClick={toggleLanguage}>
            {t.other}
          </button>
          {config ? (
            <a href="#panel">{t.operator}</a>
          ) : (
            <>
              <a href="#cek">Cek perangkat</a>
              <a href="#hubungkan">Hubungkan booth</a>
            </>
          )}
        </nav>
      </header>
      <div className="opening-body">
        <div className="booth-window" aria-hidden="true">
          <img src="/lantai.svg" alt="" />
          <div className="curtain" />
        </div>
        <div className="opening-side">
          {closed ? (
            <div role="alert">
              <h1>{t.closed}</h1>
              <p className="lead">{full ? t.full : t.revoked}</p>
            </div>
          ) : camera.error ? (
            <div className="opening-problem">
              <CameraProblem error={camera.error} onRetry={camera.retry} />
            </div>
          ) : (
            <div className="opening-info">
              <div>
                {event && <p className="event-name">{event.name}</p>}
                <h1>{event?.branding.headline || t.ready}</h1>
                <p className="lead">{t.lead}</p>
                {!config && <p>{t.demo}</p>}
              </div>
              <div className="showcase" aria-hidden="true">
                <img src="/contoh-strip.svg" alt="" />
              </div>
            </div>
          )}
          <button type="button" className="button big" disabled={!canStart} onClick={onStart}>
            {t.start}
          </button>
        </div>
      </div>
    </main>
  );
}
