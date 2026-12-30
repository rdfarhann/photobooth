import { strip4 } from '@photobooth/contracts';
import { slotToPixels } from '@photobooth/imaging';
import { useEffect, useMemo, useState } from 'react';
import { useBoothLink } from '../booth-link/store';
import { eventVariables } from '../edit/look';
import { overlayOf } from '../edit/overlays';
import { PreviewCanvas } from '../edit/PreviewCanvas';
import { useTexts } from '../lang';
import { retentionDays, type BoothTemplate } from '../session-store/store';

/** Foto contoh untuk pratinjau susunan, dipotong dari gambar di layar pembuka. */
function useSamplePhotos(): ImageBitmap[] {
  const [photos, setPhotos] = useState<ImageBitmap[]>([]);
  useEffect(() => {
    let active = true;
    let created: ImageBitmap[] = [];
    const image = new Image(strip4.canvas.width, strip4.canvas.height);
    image.src = '/contoh-strip.svg';
    void image
      .decode()
      .then(() =>
        Promise.all(
          strip4.slots.map((slot) => {
            const { x, y, w, h } = slotToPixels(slot, strip4.canvas);
            return createImageBitmap(image, x, y, w, h);
          }),
        ),
      )
      .then((all) => {
        created = all;
        if (active) setPhotos(all);
      })
      // Tanpa contoh, kartunya tetap bisa dipilih dari namanya.
      .catch(() => undefined);
    return () => {
      active = false;
      for (const photo of created) photo.close();
    };
  }, []);
  return photos;
}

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
  const template = templates.find((x) => x.id === chosen);

  return (
    <main className="screen setup" data-single={templates.length === 1}>
      <fieldset className="layouts">
        <legend>
          <h1>{t.chooseLayout}</h1>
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
                bitmaps={
                  samples.length > 0
                    ? item.slots.map((_, i) => samples[i % 4]).filter((b) => b !== undefined)
                    : []
                }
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
        <button type="submit" className="button big" autoFocus>
          {t.agree}
        </button>
        <button type="button" className="button quiet" onClick={onBack}>
          {t.back}
        </button>
      </form>
    </main>
  );
}
