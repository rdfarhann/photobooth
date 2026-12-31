import { FREE_PLAN, type CreateEvent, type Event } from '@photobooth/contracts';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, eventChanged } from '../lib/api';
import { useMe } from '../lib/event';
import { fromLocalInput, toLocalInput, ZONES } from '../lib/time';
import { Button, Failure, Field, Notice, toast } from '../ui';

/** Tanggal dan jam dipisah: hampir semua event berlangsung satu hari. */
function times(event: Event | undefined) {
  if (!event) return { date: '', from: '10:00', until: '14:00', lastDate: '', manyDays: false };
  const start = toLocalInput(event.startsAt, event.timezone);
  const end = toLocalInput(event.endsAt, event.timezone);
  const [date = '', from = ''] = start.split('T');
  const [lastDate = '', until = ''] = end.split('T');
  const sameNight = lastDate === date || (lastDate === nextDay(date) && until <= from);
  return { date, from, until, lastDate, manyDays: !sameNight };
}

function nextDay(date: string): string {
  if (!date) return '';
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

const LIMITS: { value: Event['sessionLimit']; label: string; help: string }[] = [
  {
    value: 'time',
    label: 'Dibatasi waktu',
    help: 'Tamu bebas mengulang foto selama waktunya masih ada. Memilih frame ikut dihitung.',
  },
  {
    value: 'retakes',
    label: 'Dibatasi jumlah ulang',
    help: 'Antrean lebih cepat, karena setiap foto hanya boleh diulang beberapa kali.',
  },
  { value: 'free', label: 'Tanpa batas', help: 'Cocok untuk acara santai tanpa antrean.' },
];

function initial(event: Event | undefined) {
  return {
    name: event?.name ?? '',
    ...times(event),
    timezone: event?.timezone ?? 'Asia/Jakarta',
    retentionDays: event?.retentionDays ?? 30,
    sessionLimit: event?.sessionLimit ?? 'time',
    sessionMinutes: event?.sessionMinutes ?? 3,
    maxRetakes: event?.maxRetakes ?? 2,
    shareRawPhotos: event?.shareRawPhotos ?? true,
    headline: event?.branding.headline ?? '',
  };
}

export function EventForm({ event }: { event?: Event }) {
  const { canManage } = useMe();
  const navigate = useNavigate();
  const [form, setForm] = useState(() => initial(event));
  const [more, setMore] = useState(event !== undefined);
  const set = (changes: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...changes }));
  };
  /** Selesai jam 01.00 untuk event yang mulai jam 19.00 berarti besoknya. */
  const overnight = !form.manyDays && form.until !== '' && form.until <= form.from;
  const lastDate = form.manyDays ? form.lastDate : overnight ? nextDay(form.date) : form.date;

  const save = useMutation({
    mutationFn: () => {
      const input: CreateEvent = {
        name: form.name,
        timezone: form.timezone,
        retentionDays: form.retentionDays,
        sessionLimit: form.sessionLimit,
        sessionMinutes: form.sessionMinutes,
        maxRetakes: form.maxRetakes,
        shareRawPhotos: form.shareRawPhotos,
        startsAt: fromLocalInput(`${form.date}T${form.from}`, form.timezone),
        endsAt: fromLocalInput(`${lastDate}T${form.until}`, form.timezone),
        branding: { ...event?.branding, headline: form.headline.trim() },
      };
      if (Date.parse(input.endsAt) <= Date.parse(input.startsAt)) {
        throw new Error('Waktu selesai harus setelah waktu mulai.');
      }
      return event
        ? api<Event>('PATCH', `/v1/events/${event.id}`, input)
        : api<Event>('POST', '/v1/events', input);
    },
    onSuccess: (saved) => {
      eventChanged(saved);
      toast(event ? 'Perubahan disimpan.' : 'Event disimpan. Sekarang pilih templatenya.');
      return navigate({
        to: event ? '/events/$id' : '/events/$id/templates',
        params: { id: saved.id },
      });
    },
  });

  if (!canManage) return <Notice>Hanya pemilik dan admin yang bisa mengubah event.</Notice>;
  const zones = ZONES.some((z) => z.id === form.timezone)
    ? ZONES
    : [...ZONES, { id: form.timezone, label: form.timezone }];

  return (
    <form
      className="paper stack form"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Nama event" hint="Tercetak di strip dan tampil di layar booth.">
        {(p) => (
          <input
            {...p}
            required
            maxLength={120}
            value={form.name}
            onChange={(e) => {
              set({ name: e.target.value });
            }}
          />
        )}
      </Field>
      <div className="columns">
        <Field label={form.manyDays ? 'Hari pertama' : 'Tanggal'}>
          {(p) => (
            <input
              {...p}
              type="date"
              required
              value={form.date}
              onChange={(e) => {
                set({ date: e.target.value });
              }}
            />
          )}
        </Field>
        {form.manyDays && (
          <Field label="Hari terakhir">
            {(p) => (
              <input
                {...p}
                type="date"
                required
                min={form.date}
                value={form.lastDate}
                onChange={(e) => {
                  set({ lastDate: e.target.value });
                }}
              />
            )}
          </Field>
        )}
        <Field label="Jam mulai">
          {(p) => (
            <input
              {...p}
              type="time"
              required
              value={form.from}
              onChange={(e) => {
                set({ from: e.target.value });
              }}
            />
          )}
        </Field>
        <Field label="Jam selesai" {...(overnight ? { hint: 'Selesai keesokan harinya.' } : {})}>
          {(p) => (
            <input
              {...p}
              type="time"
              required
              value={form.until}
              onChange={(e) => {
                set({ until: e.target.value });
              }}
            />
          )}
        </Field>
      </div>
      <fieldset className="choices">
        <legend>Batas sesi foto</legend>
        {LIMITS.map(({ value, label, help }) => (
          <label key={value}>
            <input
              type="radio"
              name="sessionLimit"
              checked={form.sessionLimit === value}
              onChange={() => {
                set({ sessionLimit: value });
              }}
            />
            <span>
              <strong>{label}</strong> {help}
            </span>
          </label>
        ))}
      </fieldset>
      {form.sessionLimit === 'time' && (
        <Field label="Waktu per sesi (menit)" hint="Antara 1 dan 30 menit.">
          {(p) => (
            <input
              {...p}
              type="number"
              min={1}
              max={30}
              required
              value={form.sessionMinutes}
              onChange={(e) => {
                set({ sessionMinutes: e.target.valueAsNumber });
              }}
            />
          )}
        </Field>
      )}
      {form.sessionLimit === 'retakes' && (
        <Field
          label="Boleh mengulang per foto (kali)"
          hint="0 berarti foto diambil beruntun tanpa dicek satu per satu."
        >
          {(p) => (
            <input
              {...p}
              type="number"
              min={0}
              max={5}
              required
              value={form.maxRetakes}
              onChange={(e) => {
                set({ maxRetakes: e.target.valueAsNumber });
              }}
            />
          )}
        </Field>
      )}
      <details
        className="more"
        open={more}
        onToggle={(e) => {
          setMore(e.currentTarget.open);
        }}
        // Isian yang salah di bagian tertutup tidak bisa ditunjukkan browser.
        onInvalidCapture={() => {
          setMore(true);
        }}
      >
        <summary>Pengaturan lain</summary>
        <div className="stack">
          <p>Boleh dilewati. Isian ini sudah cocok untuk kebanyakan event.</p>
          <label className="check">
            <input
              type="checkbox"
              checked={form.manyDays}
              onChange={(e) => {
                set({ manyDays: e.target.checked, lastDate: form.lastDate || form.date });
              }}
            />
            <span>Event berlangsung lebih dari satu hari</span>
          </label>
          <Field label="Zona waktu">
            {(p) => (
              <select
                {...p}
                value={form.timezone}
                onChange={(e) => {
                  set({ timezone: e.target.value });
                }}
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Sapaan di layar booth" hint="Kosongkan untuk memakai “Siap bergaya?”.">
            {(p) => (
              <input
                {...p}
                maxLength={80}
                value={form.headline}
                onChange={(e) => {
                  set({ headline: e.target.value });
                }}
              />
            )}
          </Field>
          <div className="columns">
            <Field
              label="Simpan foto selama (hari)"
              hint={
                event?.tier === 'paid'
                  ? 'Setelah itu foto dihapus otomatis.'
                  : `Event gratis disimpan paling lama ${FREE_PLAN.retentionDays} hari.`
              }
            >
              {(p) => (
                <input
                  {...p}
                  type="number"
                  min={1}
                  max={90}
                  required
                  value={form.retentionDays}
                  onChange={(e) => {
                    set({ retentionDays: e.target.valueAsNumber });
                  }}
                />
              )}
            </Field>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={form.shareRawPhotos}
              onChange={(e) => {
                set({ shareRawPhotos: e.target.checked });
              }}
            />
            <span>Tamu juga boleh mengunduh foto satuan, bukan hanya stripnya</span>
          </label>
        </div>
      </details>
      <Failure of={[save]} />
      <div className="row end">
        {event ? (
          <Link to="/events/$id" params={{ id: event.id }} className="button quiet">
            Batal
          </Link>
        ) : (
          <Link to="/events" className="button quiet">
            Batal
          </Link>
        )}
        <Button type="submit" busy={save.isPending}>
          {event ? 'Simpan perubahan' : 'Lanjut pilih template'}
        </Button>
      </div>
    </form>
  );
}

export function NewEventPage() {
  return (
    <>
      <h1>Buat event</h1>
      <EventForm />
    </>
  );
}
