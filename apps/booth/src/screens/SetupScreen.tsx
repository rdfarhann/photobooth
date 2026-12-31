import { useMemo, useState } from 'react';
import { useBoothLink } from '../booth-link/store';
import { eventVariables } from '../edit/look';
import { overlayOf } from '../edit/overlays';
import { PreviewCanvas } from '../edit/PreviewCanvas';
import { limitOf } from '../session-machine/limit';
import { samplesFor, useSamplePhotos } from '../edit/samples';
import { useTexts } from '../lang';
import { retentionDays, type BoothTemplate } from '../session-store/store';

interface Props {
  templates: BoothTemplate[];
  onAgree: (template: BoothTemplate, galleryOptIn: boolean) => void;
  onBack: () => void;
}

export function SetupScreen({ templates, onAgree, onBack }: Props) {
  const t = useTexts();
  const { config } = useBoothLink();
  const [chosen, setChosen] = useState(templates[0]?.id);
  const [optIn, setOptIn] = useState(false);
  const samples = useSamplePhotos();
  const looks = useMemo(() => {
    const variables = eventVariables();
    return new Map(
      templates.map(({ id, overlayId }) => [id, { variables, overlay: overlayOf(overlayId) }]),
    );
  }, [templates]);
  const limit = limitOf(config?.event);
  const template = templates.find((x) => x.id === chosen);

  return (
    <main className="screen setup" data-single={templates.length === 1}>
      <fieldset className="layouts">
        <legend>
          <h1>{templates.length === 1 ? t.layout : t.chooseLayout}</h1>
        </legend>
        <div>
          {templates.map((item) => (
            <label key={item.id} className="pick">
              <input
                type="radio"
                name="layout"
                checked={item.id === chosen}
                onChange={() => {
                  setChosen(item.id);
                }}
              />
              <PreviewCanvas
                template={item}
                bitmaps={samplesFor(item, samples)}
                look={looks.get(item.id) ?? {}}
                box={{ width: 9.4, height: 19 }}
              />
              <span>{item.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <form
        className="consent"
        onSubmit={(e) => {
          e.preventDefault();
          if (template) onAgree(template, optIn);
        }}
      >
        <div className="ticket">
          <h2>{t.beforeStart}</h2>
          {limit.kind === 'time' && <p>{t.sessionTime(limit.seconds / 60)}</p>}
          {config ? (
            <>
              <p>{t.consentKeep(retentionDays(config))}</p>
              <p>{t.consentHelp}</p>
            </>
          ) : (
            <p>{t.consentDemo}</p>
          )}
          <p>{t.consentKids}</p>
          {config && (
            <label className="tick">
              <input
                type="checkbox"
                checked={optIn}
                onChange={(e) => {
                  setOptIn(e.target.checked);
                }}
              />
              <span>{t.gallery}</span>
            </label>
          )}
        </div>
        <div className="consent-actions">
          <button type="button" className="button quiet" onClick={onBack}>
            {t.back}
          </button>
          <button type="submit" className="button big" autoFocus>
            {t.agree}
          </button>
        </div>
      </form>
    </main>
  );
}
