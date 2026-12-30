import {
  builtinLayouts,
  defaultTexts,
  type CreateTemplate,
  type Event,
  type SavedTemplate,
} from '@photobooth/contracts';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { api, eventChanged, queries, queryClient } from '../lib/api';
import { useMe } from '../lib/event';
import { frameProblem, uploadFrame } from '../lib/frame';
import { longDate } from '../lib/time';
import { Button, Dialog, Empty, Failure, Field, Notice, toast } from '../ui';
import { StripPreview } from '../ui/StripPreview';
import { useEvent } from './event';

const MAX = 4;

function CreateDialog({
  event,
  onClose,
  onCreated,
}: {
  event: Event;
  onClose: () => void;
  onCreated: (template: SavedTemplate) => void;
}) {
  const [layoutId, setLayoutId] = useState('strip-4');
  const [name, setName] = useState('');
  const [lines, setLines] = useState(['', '']);
  const [frame, setFrame] = useState<{ file: File; url: string } | null>(null);
  const [frameError, setFrameError] = useState('');
  const [withText, setWithText] = useState(true);
  const eventDate = longDate(event.startsAt, event.timezone);
  const chosenLayout = builtinLayouts.find((l) => l.id === layoutId) ?? builtinLayouts[0];
  useEffect(
    () => () => {
      if (frame) URL.revokeObjectURL(frame.url);
    },
    [frame],
  );
  const chooseFrame = async (file: File | undefined) => {
    setFrame(null);
    setFrameError('');
    if (!file || !chosenLayout) return;
    const problem = await frameProblem(file, chosenLayout);
    if (problem) {
      setFrameError(problem);
      return;
    }
    setFrame({ file, url: URL.createObjectURL(file) });
    // Frame sendiri biasanya sudah berisi tulisan.
    setWithText(false);
  };
  const textsFor = (id: string) =>
    !withText && id === layoutId
      ? []
      : defaultTexts(id).map((text, i) => ({ ...text, value: lines[i]?.trim() || text.value }));

  const create = useMutation({
    mutationFn: async () => {
      const frameId = frame ? await uploadFrame(frame.file, name, layoutId) : null;
      const input: CreateTemplate = { name, layoutId, frameId, texts: textsFor(layoutId) };
      return api<SavedTemplate>('POST', '/v1/templates', input);
    },
    onSuccess: (template) => {
      void queryClient.invalidateQueries(queries.templates);
      onCreated(template);
    },
  });
  return (
    <Dialog title="Buat template" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <fieldset className="template-grid small">
          <legend>Susunan foto</legend>
          {builtinLayouts.map((layout) => (
            <label key={layout.id} className="template">
              <input
                type="radio"
                name="layout"
                checked={layoutId === layout.id}
                onChange={() => {
                  setLayoutId(layout.id);
                  setFrame(null);
                  setFrameError('');
                  setWithText(true);
                }}
              />
              <StripPreview
                layout={layout}
                texts={textsFor(layout.id)}
                eventName={event.name}
                eventDate={eventDate}
                frameUrl={layoutId === layout.id ? frame?.url : undefined}
              />
              <span>{layout.name}</span>
            </label>
          ))}
        </fieldset>
        <Field label="Nama template" hint="Untuk Anda sendiri dan pilihan di booth.">
          {(p) => (
            <input
              {...p}
              required
              maxLength={80}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          )}
        </Field>
        <Field
          label="Frame sendiri (opsional)"
          hint={
            chosenLayout &&
            `PNG ${chosenLayout.canvas.width} × ${chosenLayout.canvas.height} piksel, dengan bagian foto transparan. Digambar di atas foto.`
          }
        >
          {(p) => (
            <input
              {...p}
              key={layoutId}
              type="file"
              accept="image/png"
              onChange={(e) => void chooseFrame(e.target.files?.[0])}
            />
          )}
        </Field>
        {frameError && <Notice tone="bad">{frameError}</Notice>}
        {frame && (
          <label className="check-line">
            <input
              type="checkbox"
              checked={withText}
              onChange={(e) => {
                setWithText(e.target.checked);
              }}
            />
            Tambahkan nama dan tanggal event di atas frame
          </label>
        )}
        <div className="columns" hidden={!withText}>
          {['Tulisan pertama', 'Tulisan kedua'].map((label, i) => (
            <Field
              key={label}
              label={label}
              hint={`Kosongkan untuk ${i === 0 ? 'nama' : 'tanggal'} event.`}
            >
              {(p) => (
                <input
                  {...p}
                  maxLength={120}
                  value={lines[i]}
                  onChange={(e) => {
                    setLines((old) => old.map((line, at) => (at === i ? e.target.value : line)));
                  }}
                />
              )}
            </Field>
          ))}
        </div>
        <Failure of={[create]} />
        <div className="row end">
          <Button look="quiet" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" busy={create.isPending}>
            Buat template
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function EventTemplatesPage() {
  const event = useEvent();
  const { canManage } = useMe();
  const navigate = useNavigate();
  const { data: templates } = useSuspenseQuery(queries.templates);
  // Event baru langsung menawarkan template pertama, jadi operator cukup menyetujuinya.
  const [chosen, setChosen] = useState(() =>
    event.templateIds.length > 0 || !canManage
      ? event.templateIds
      : templates.slice(0, 1).map((t) => t.id),
  );
  const [creating, setCreating] = useState(false);
  const changed = chosen.join() !== event.templateIds.join();
  const save = useMutation({
    mutationFn: () =>
      api<Event>('PUT', `/v1/events/${event.id}/templates`, { templateIds: chosen }),
    onSuccess: (saved) => {
      eventChanged(saved);
      toast('Pilihan template disimpan.');
      return navigate({ to: '/events/$id', params: { id: event.id } });
    },
  });
  const toggle = (id: string) => {
    setChosen((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  };

  return (
    <section className="paper stack">
      <div className="page-head">
        <h2>Template</h2>
        {canManage && (
          <Button
            look="quiet"
            onClick={() => {
              setCreating(true);
            }}
          >
            Buat template
          </Button>
        )}
      </div>
      {templates.length === 0 ? (
        <Empty title="Belum ada template">
          <p>Buat satu dari empat susunan foto yang tersedia.</p>
        </Empty>
      ) : (
        <fieldset className="template-grid" disabled={!canManage}>
          <legend>Pilih 1 sampai {MAX}. Tamu melihatnya sesuai urutan Anda memilih.</legend>
          {templates.map((template) => {
            const order = chosen.indexOf(template.id);
            return (
              <label key={template.id} className="template">
                <input
                  type="checkbox"
                  checked={order >= 0}
                  disabled={order < 0 && chosen.length >= MAX}
                  onChange={() => {
                    toggle(template.id);
                  }}
                />
                <StripPreview
                  layout={template.layout}
                  texts={template.texts}
                  eventName={event.name}
                  eventDate={longDate(event.startsAt, event.timezone)}
                  frameUrl={template.frame?.url}
                />
                <span>{template.name}</span>
                {order >= 0 && (
                  <span className="order">
                    <span className="hidden">Urutan </span>
                    {order + 1}
                  </span>
                )}
              </label>
            );
          })}
        </fieldset>
      )}
      <Failure of={[save]} />
      {canManage && templates.length > 0 && (
        <div className="save-bar">
          <span>
            {chosen.length === 0
              ? 'Pilih minimal satu template'
              : `${chosen.length} dari ${MAX} template dipilih`}
          </span>
          <Button
            disabled={!changed || chosen.length === 0}
            busy={save.isPending}
            onClick={() => {
              save.mutate();
            }}
          >
            {changed ? 'Simpan pilihan' : 'Sudah tersimpan'}
          </Button>
        </div>
      )}
      {creating && (
        <CreateDialog
          event={event}
          onClose={() => {
            setCreating(false);
          }}
          onCreated={(template) => {
            setCreating(false);
            if (chosen.length < MAX) toggle(template.id);
          }}
        />
      )}
    </section>
  );
}
