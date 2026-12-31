import { FILTER_IDS, type FilterId, type Look } from '@photobooth/imaging';
import type { Template } from '@photobooth/contracts';
import { useMemo, useState } from 'react';
import { lookOf } from '../edit/look';
import { PreviewCanvas, useBitmaps } from '../edit/PreviewCanvas';
import { useTexts } from '../lang';
import { editEnd } from '../session-machine/session-machine';
import { Clock, useSecondsLeft } from './Clock';
import type { SessionRecord } from '../session-store/store';

const WARN_SECONDS = 30;

/** Baru tampil saat layar ini sebentar lagi selesai sendiri. */
function AutoFinish({ deadline }: { deadline: number | null }) {
  const t = useTexts();
  const [end] = useState(() => editEnd(deadline, performance.now()));
  const left = useSecondsLeft(end);
  return left <= WARN_SECONDS ? <strong>{t.autoFinish(left)}</strong> : null;
}

interface Props {
  session: SessionRecord;
  photos: Blob[];
  /** Batas waktu sesi, bila dibatasi waktu. */
  deadline: number | null;
  failed: boolean;
  onFilter: (filter: FilterId) => void;
  onFinish: () => void;
}

export function EditScreen({ session, photos, deadline, failed, onFilter, onFinish }: Props) {
  const t = useTexts();
  const bitmaps = useBitmaps(photos);
  const { template, filter } = session;
  const { width, height } = template.canvas;
  const card = width / height > 0.5;

  const look = useMemo(() => lookOf(session), [session]);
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
      <div className="edit-strip">
        <PreviewCanvas
          template={template}
          bitmaps={bitmaps}
          look={look}
          box={{ width: 27.5, height: 40.5 }}
          label={t.preview}
        />
      </div>
      <div className="edit-side">
        <fieldset className="looks filters">
          <legend>
            <h1>{t.chooseFilter}</h1>
          </legend>
          <div>
            {filterLooks.map(([id, item]) => (
              <label key={id} className="pick">
                <input
                  type="radio"
                  name="filter"
                  checked={filter === id}
                  onChange={() => {
                    onFilter(id);
                  }}
                />
                <PreviewCanvas
                  template={photoOnly}
                  bitmaps={firstPhoto}
                  look={item}
                  box={{ width: 9.6, height: 6.6 }}
                />
                <span>{t.filters[id]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="edit-foot">
          <p className="edit-note" role={failed ? 'alert' : 'status'}>
            {failed && <span>{t.composeFailed}</span>}
            {deadline !== null && <Clock deadline={deadline} />}
            <AutoFinish key={`${filter}-${deadline}`} deadline={deadline} />
          </p>
          <button type="button" className="button big" onClick={onFinish}>
            {t.makeStrip(card)}
          </button>
        </div>
      </div>
    </main>
  );
}
