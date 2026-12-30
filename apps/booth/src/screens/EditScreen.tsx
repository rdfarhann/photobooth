import { FILTER_IDS, FRAME_IDS, type FilterId, type FrameId, type Look } from '@photobooth/imaging';
import type { Template } from '@photobooth/contracts';
import { useEffect, useMemo, useState } from 'react';
import { lookOf } from '../edit/look';
import { PreviewCanvas, useBitmaps } from '../edit/PreviewCanvas';
import { useTexts } from '../lang';
import { EDIT_MS } from '../session-machine/session-machine';
import type { SessionRecord } from '../session-store/store';

const WARN_SECONDS = 30;

/** Baru tampil saat batas waktunya sudah dekat. */
function AutoFinish() {
  const t = useTexts();
  const [left, setLeft] = useState(EDIT_MS / 1000);
  useEffect(() => {
    const end = performance.now() + EDIT_MS;
    const timer = setInterval(() => {
      setLeft(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return left <= WARN_SECONDS ? <strong>{t.autoFinish(left)}</strong> : null;
}

const RetakeIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M16.5 10a6.5 6.5 0 1 1-2-4.7M16.8 1.8v4h-4" />
  </svg>
);

interface Props {
  session: SessionRecord;
  photos: Blob[];
  retakesLeft: number;
  failed: boolean;
  onLook: (change: { frame?: FrameId; filter?: FilterId }) => void;
  onRetake: (index: number) => void;
  onFinish: () => void;
}

export function EditScreen({
  session,
  photos,
  retakesLeft,
  failed,
  onLook,
  onRetake,
  onFinish,
}: Props) {
  const t = useTexts();
  const bitmaps = useBitmaps(photos);
  const { template, frame, filter } = session;
  const { width, height } = template.canvas;
  // Strip menyisakan ruang di samping untuk tombol; di kartu tombolnya menempel pada foto.
  const narrow = width / height < 0.5;

  const look = useMemo(() => lookOf(session), [session]);
  const frameLooks = useMemo(
    () => FRAME_IDS.map((id): [FrameId, Look] => [id, { ...lookOf(session), frame: id }]),
    [session],
  );
  const filterLooks = useMemo(
    () => FILTER_IDS.map((id): [FilterId, Look] => [id, { filter: id }]),
    [],
  );
  const firstPhoto = useMemo(() => bitmaps.slice(0, 1), [bitmaps]);
  const photoOnly = useMemo((): Template => {
    const slot = template.slots[0] ?? { x: 0, y: 0, w: 1, h: 1 };
    return {
      ...template,
      canvas: {
        ...template.canvas,
        width: Math.round(slot.w * width),
        height: Math.round(slot.h * height),
      },
      slots: [{ x: 0, y: 0, w: 1, h: 1 }],
      texts: [],
    };
  }, [template, width, height]);

  return (
    <main className="screen edit">
      <div className="edit-strip" data-narrow={narrow}>
        <PreviewCanvas
          template={template}
          bitmaps={bitmaps}
          look={look}
          box={{ width: narrow ? 14 : 27.5, height: 40.5 }}
          label={t.preview}
        >
          {retakesLeft > 0 &&
            template.slots.map((slot, i) => (
              <button
                key={i}
                type="button"
                className="retake"
                aria-label={t.retakePhoto(i + 1)}
                style={{
                  left: narrow ? '100%' : `${(slot.x + slot.w / 2) * 100}%`,
                  top: `${(narrow ? slot.y + slot.h / 2 : slot.y + slot.h) * 100}%`,
                }}
                onClick={() => {
                  onRetake(i);
                }}
              >
                <RetakeIcon />
                {t.retake}
              </button>
            ))}
        </PreviewCanvas>
      </div>
      <div className="edit-side">
        {!session.overlayId && (
          <fieldset className="looks frames">
            <legend>
              <h1>{t.chooseFrame}</h1>
            </legend>
            <div>
              {frameLooks.map(([id, item]) => (
                <label key={id} className="pick">
                  <input
                    type="radio"
                    name="frame"
                    checked={frame === id}
                    onChange={() => {
                      onLook({ frame: id });
                    }}
                  />
                  <PreviewCanvas
                    template={template}
                    bitmaps={bitmaps}
                    look={item}
                    box={{ width: 8.6, height: 11.5 }}
                  />
                  <span>{t.frames[id]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <fieldset className="looks filters">
          <legend>
            {session.overlayId ? <h1>{t.chooseFilter}</h1> : <h2>{t.chooseFilter}</h2>}
          </legend>
          <div>
            {filterLooks.map(([id, item]) => (
              <label key={id} className="pick">
                <input
                  type="radio"
                  name="filter"
                  checked={filter === id}
                  onChange={() => {
                    onLook({ filter: id });
                  }}
                />
                <PreviewCanvas
                  template={photoOnly}
                  bitmaps={firstPhoto}
                  look={item}
                  box={{ width: 6.4, height: 4.4 }}
                />
                <span>{t.filters[id]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="edit-note" role={failed ? 'alert' : 'status'}>
          {failed ? t.composeFailed : t.retakesLeft(retakesLeft)}{' '}
          <AutoFinish key={`${frame}-${filter}`} />
        </p>
        <button type="button" className="button big" onClick={onFinish}>
          {t.makeStrip(!narrow)}
        </button>
      </div>
    </main>
  );
}
