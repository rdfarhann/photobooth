import { FRAME_IDS, type FrameId, type Look } from '@photobooth/imaging';
import { useMemo } from 'react';
import { lookOf } from '../edit/look';
import { PreviewCanvas } from '../edit/PreviewCanvas';
import { samplesFor, useSamplePhotos } from '../edit/samples';
import { useTexts } from '../lang';
import type { SessionRecord } from '../session-store/store';
import { Clock } from './Clock';

interface Props {
  session: SessionRecord;
  deadline: number | null;
  onChoose: (frame: FrameId) => void;
  onNext: () => void;
  onBack: () => void;
}

export function FrameScreen({ session, deadline, onChoose, onNext, onBack }: Props) {
  const t = useTexts();
  const samples = useSamplePhotos();
  const { template } = session;
  const bitmaps = useMemo(() => samplesFor(template, samples), [template, samples]);
  const looks = useMemo(
    () => FRAME_IDS.map((id): [FrameId, Look] => [id, { ...lookOf(session), frame: id }]),
    [session],
  );
  return (
    <main className="screen framing">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onNext();
        }}
      >
        <fieldset className="layouts">
          <legend>
            <h1>{t.chooseFrame}</h1>
          </legend>
          <div>
            {looks.map(([id, look]) => (
              <label key={id} className="pick">
                <input
                  type="radio"
                  name="frame"
                  checked={session.frame === id}
                  onChange={() => {
                    onChoose(id);
                  }}
                />
                <PreviewCanvas
                  template={template}
                  bitmaps={bitmaps}
                  look={look}
                  box={{ width: 13, height: 26 }}
                />
                <span>{t.frames[id]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="framing-foot">
          <button type="button" className="button quiet" onClick={onBack}>
            {t.back}
          </button>
          {deadline !== null && <Clock deadline={deadline} />}
          <button type="submit" className="button big">
            {t.useFrame}
          </button>
        </div>
      </form>
    </main>
  );
}
