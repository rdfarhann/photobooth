import { CameraProblem } from '../camera-ui/CameraProblem';
import type { CameraState } from '../camera-ui/use-camera';
import { BRAND } from '../settings';

export function OpeningScreen({ camera, onStart }: { camera: CameraState; onStart: () => void }) {
  return (
    <main className="screen opening">
      <header className="sign">
        <span className="brand">{BRAND}</span>
        <a href="#cek">Cek perangkat</a>
      </header>
      <div className="opening-body">
        <div className="booth-window" aria-hidden="true">
          <img src="/lantai.svg" alt="" />
          <div className="curtain" />
        </div>
        <div className="opening-side">
          {camera.error ? (
            <div className="opening-problem">
              <CameraProblem error={camera.error} onRetry={camera.retry} />
            </div>
          ) : (
            <div className="opening-info">
              <div>
                <h1>Siap bergaya?</h1>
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
          <button type="button" className="button big" disabled={!camera.stream} onClick={onStart}>
            Mulai foto
          </button>
        </div>
      </div>
    </main>
  );
}
