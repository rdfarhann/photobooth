import { capturePhoto, measureFps } from '@photobooth/camera';
import { strip4 } from '@photobooth/contracts';
import { useRef, useState } from 'react';
import { useBoothLink } from '../booth-link/store';
import { CameraProblem } from '../camera-ui/CameraProblem';
import { CameraStage } from '../camera-ui/CameraStage';
import type { CameraState } from '../camera-ui/use-camera';
import { guide, mirror } from '../camera-ui/options';
import { compose, usesWorker } from '../imaging-client/compose';
import { COUNTDOWNS } from '../settings';
import { setSound, soundOn } from '../sound';
import { printerOn, setPrinter } from './print';
import { evaluate, LIMITS, percentile, type Measurements } from './device-report';

const COMPOSE_RUNS = 20;

interface Props {
  camera: CameraState;
  countdown: number;
  onCountdown: (seconds: number) => void;
}

export function CheckScreen({ camera, countdown, onCountdown }: Props) {
  const linked = useBoothLink().config !== null;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [sound, setSoundState] = useState(soundOn);
  const [mirrored, setMirrored] = useState(mirror.on);
  const [guided, setGuided] = useState(guide.on);
  const [printer, setPrinterState] = useState(printerOn);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<Measurements | null>(null);
  const checks = result && evaluate(result);
  const allPass = checks?.every((c) => c.pass);

  const run = async () => {
    const video = videoRef.current;
    if (!video || !camera.stream) return;
    setRunning(true);
    setFailed(false);
    setResult(null);
    try {
      const fps = await measureFps(video);
      const photo = await capturePhoto(video, mirror.on());
      const composeMs: number[] = [];
      for (let i = 0; i < COMPOSE_RUNS; i++) {
        const photos = strip4.slots.map(() => photo);
        composeMs.push(
          (
            await compose(strip4, photos, {
              variables: { 'event.name': 'Uji' },
              filter: 'sepia',
              frame: 'tirai',
            })
          ).ms,
        );
      }
      setResult({
        camera: camera.stream.getVideoTracks()[0]?.label ?? '',
        width: video.videoWidth,
        height: video.videoHeight,
        fps,
        composeMs,
        worker: usesWorker(),
      });
    } catch {
      setFailed(true);
    } finally {
      setRunning(false);
    }
  };

  const save = () => {
    if (!result) return;
    const report = {
      version: 1,
      createdAt: new Date().toISOString(),
      userAgent: navigator.userAgent,
      cpuThreads: navigator.hardwareConcurrency,
      limits: LIMITS,
      pass: allPass,
      ...result,
      composeP50: percentile(result.composeMs, 50),
      composeP95: percentile(result.composeMs, 95),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sawostudio-cek-perangkat.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="check">
      <header className="check-head">
        <h1>Cek perangkat</h1>
        <a className="button quiet" href={linked ? '#panel' : '#'}>
          {linked ? 'Kembali ke panel' : 'Kembali ke booth'}
        </a>
      </header>
      <CameraStage stream={camera.stream} videoRef={videoRef} mirror={mirrored}>
        {camera.error && <CameraProblem error={camera.error} onRetry={camera.retry} />}
      </CameraStage>
      <aside className="check-side">
        <label className="field">
          <span>Kamera</span>
          <select
            value={camera.activeId ?? ''}
            disabled={running || camera.devices.length === 0}
            onChange={(e) => {
              setResult(null);
              camera.select(e.target.value);
            }}
          >
            {camera.devices.length === 0 && <option value="">Belum ada kamera</option>}
            {camera.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="choices">
          <legend>Hitung mundur sebelum foto</legend>
          {COUNTDOWNS.map((seconds) => (
            <label key={seconds}>
              <input
                type="radio"
                name="countdown"
                checked={countdown === seconds}
                onChange={() => {
                  onCountdown(seconds);
                }}
              />
              <span>{seconds} dtk</span>
            </label>
          ))}
        </fieldset>
        <label className="tick">
          <input
            type="checkbox"
            checked={mirrored}
            aria-describedby="mirror-help"
            onChange={(e) => {
              setMirrored(e.target.checked);
              mirror.set(e.target.checked);
            }}
          />
          <span>Kamera seperti cermin</span>
        </label>
        <p className="muted tick-help" id="mirror-help">
          Hasil foto selalu searah dengan gambar di layar. Matikan bila tulisan di baju atau
          dekorasi harus terbaca benar.
        </p>
        <label className="tick">
          <input
            type="checkbox"
            checked={guided}
            onChange={(e) => {
              setGuided(e.target.checked);
              guide.set(e.target.checked);
            }}
          />
          <span>Kotak bantu posisi saat memotret</span>
        </label>
        <label className="tick">
          <input
            type="checkbox"
            checked={sound}
            onChange={(e) => {
              setSoundState(e.target.checked);
              setSound(e.target.checked);
            }}
          />
          <span>Suara saat hitung mundur</span>
        </label>
        <label className="tick">
          <input
            type="checkbox"
            checked={printer}
            onChange={(e) => {
              setPrinterState(e.target.checked);
              setPrinter(e.target.checked);
            }}
          />
          <span>Tamu bisa mencetak sendiri</span>
        </label>
        <button
          type="button"
          className="button"
          disabled={running || !camera.stream}
          onClick={() => void run()}
        >
          {running ? 'Memeriksa…' : 'Periksa perangkat'}
        </button>
        <div aria-live="polite">
          {failed && <p className="bad">Pemeriksaan gagal. Pastikan gambar muncul, lalu ulangi.</p>}
          {checks && (
            <>
              <h2 className={allPass ? 'good' : 'bad'}>
                {allPass ? 'Perangkat siap' : 'Belum memenuhi syarat'}
              </h2>
              <ul className="checks">
                {checks.map((c) => (
                  <li key={c.label}>
                    <span>{c.label}</span>
                    <strong className={c.pass ? 'good' : 'bad'}>
                      {c.value} {c.pass ? 'Lolos' : 'Gagal'}
                    </strong>
                    {!c.pass && <p className="muted">{c.help}</p>}
                  </li>
                ))}
              </ul>
              <button type="button" className="button quiet" onClick={save}>
                Simpan laporan
              </button>
            </>
          )}
        </div>
      </aside>
    </main>
  );
}
