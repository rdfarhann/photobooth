import { FILTER_IDS, type Crop, type FilterId, type Look } from '@photobooth/imaging';
import { useEffect, useMemo, useState } from 'react';
import { lookOf } from '../edit/look';
import { PreviewCanvas, useBitmaps } from '../edit/PreviewCanvas';
import { useTexts } from '../lang';
import { editEnd } from '../session-machine/session-machine';
import { AdjustPhoto, singlePhoto } from './AdjustPhoto';
import { Clock, useSecondsLeft } from './Clock';
import type { SessionRecord } from '../session-store/store';

const WARN_SECONDS = 30;
const UNTOUCHED: readonly undefined[] = [];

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
  onCrops: (crops: readonly (Crop | undefined)[]) => void;
  onFinish: () => void;
}

export function EditScreen({
  session,
  photos,
  deadline,
  failed,
  onFilter,
  onCrops,
  onFinish,
}: Props) {
  const t = useTexts();
  const bitmaps = useBitmaps(photos);
  const { template, filter } = session;
  const { width, height } = template.canvas;
  const card = width / height > 0.5;

  const saved = session.crops ?? UNTOUCHED;
  const [crops, setCrops] = useState<readonly (Crop | undefined)[]>(saved);
  /** Foto yang sedang digeser. Null berarti tamu memilih warna. */
  const [adjusting, setAdjusting] = useState<number | null>(null);
  // Disimpan setelah jarinya berhenti, bukan di setiap gerakan.
  useEffect(() => {
    if (crops === saved) return;
    const timer = setTimeout(() => {
      onCrops(crops);
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, [crops, saved, onCrops]);

  const look = useMemo(() => ({ ...lookOf(session), crops }), [session, crops]);
  const filterLooks = useMemo(
    () => FILTER_IDS.map((id): [FilterId, Look] => [id, { filter: id, crops }]),
    [crops],
  );
  const firstPhoto = useMemo(() => bitmaps.slice(0, 1), [bitmaps]);
  const photoOnly = useMemo(() => singlePhoto(template, 0), [template]);

  return (
    <main className="screen edit">
      <div className="edit-strip">
        <PreviewCanvas
          template={template}
          bitmaps={bitmaps}
          look={look}
          box={{ width: 27.5, height: 40.5 }}
          label={t.preview}
        >
          {template.slots.map((slot, i) => (
            <button
              key={i}
              type="button"
              className="slot"
              aria-label={t.adjustPhoto(i + 1)}
              aria-pressed={adjusting === i}
              style={{
                left: `${slot.x * 100}%`,
                top: `${slot.y * 100}%`,
                width: `${slot.w * 100}%`,
                height: `${slot.h * 100}%`,
              }}
              onClick={() => {
                setAdjusting(i);
              }}
            />
          ))}
        </PreviewCanvas>
      </div>
      <div className="edit-side">
        {adjusting === null ? (
          <>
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
            <button
              type="button"
              className="button soft adjust-open"
              onClick={() => {
                setAdjusting(0);
              }}
            >
              {t.adjust}
            </button>
          </>
        ) : (
          <AdjustPhoto
            key={adjusting}
            template={template}
            index={adjusting}
            bitmap={bitmaps[adjusting]}
            filter={filter}
            crop={crops[adjusting]}
            onChange={(crop) => {
              setCrops(template.slots.map((_, i) => (i === adjusting ? crop : crops[i])));
            }}
          />
        )}
        <div className="edit-foot">
          <p className="edit-note" role={failed ? 'alert' : 'status'}>
            {failed && <span>{t.composeFailed}</span>}
            {deadline !== null && <Clock deadline={deadline} />}
            <AutoFinish
              key={`${filter}-${deadline}-${JSON.stringify(saved)}`}
              deadline={deadline}
            />
          </p>
          {adjusting === null ? (
            <button
              type="button"
              className="button big"
              onClick={() => {
                if (crops !== saved) onCrops(crops);
                onFinish();
              }}
            >
              {t.makeStrip(card)}
            </button>
          ) : (
            <button
              type="button"
              className="button big"
              onClick={() => {
                setAdjusting(null);
              }}
            >
              {t.adjustDone}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
