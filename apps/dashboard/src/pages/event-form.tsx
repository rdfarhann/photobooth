import { FREE_PLAN, MAX_RETENTION_DAYS, type CreateEvent, type Event } from '@photobooth/contracts';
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
  const end = toLocalInput(event.endsAt ?? event.startsAt, event.timezone);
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

const KINDS: { value: Event['kind']; label: string; help: string }[] = [
  {
    value: 'event',
    label: 'Event sekali acara',
    help: 'Berlangsung di hari tertentu, misalnya pernikahan atau wisuda.',
  },
  {
    value: 'booth',
    label: 'Booth tetap',
    help: 'Berjalan terus di satu tempat, misalnya photobox di mal. Butuh paket Bulanan atau Tahunan.',
  },
];

function initial(event: Event | undefined) {
  return {
    kind: event?.kind ?? 'event',
    name: event?.name ?? '',
    ...times(event),
    timezone: event?.timezone ?? 'Asia/Jakarta',
    retentionDays: event?.retentionDays ?? 30,
    sessionLimit: event?.sessionLimit ?? 'time',
    sessionMinutes: event?.sessionMinutes ?? 3,
    maxRetakes: event?.maxRetakes ?? 2,
    shareRawPhotos: event?.shareRawPhotos ?? true,
    photoAgain: event?.photoAgain ?? true,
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

  const fixed = form.kind === 'booth';
  /** Masa aktif paket sudah berjalan, jadi waktu mulainya terkunci. */
  const locked = !fixed && event?.plan != null && event.plan.state !== 'scheduled';
  /** Yang tidak diubah dikirim apa adanya, karena isian jam tidak menyimpan detik. */
  const keep = (value: string, saved: string | null | undefined) =>
    saved && toLocalInput(saved, form.timezone) === value
      ? saved
      : fromLocalInput(value, form.timezone);

  const save = useMutation({
    mutationFn: () => {
      const startsAt = fixed
        ? (event?.startsAt ?? new Date().toISOString())
        : keep(`${form.date}T${form.from}`, event?.startsAt);
      const endsAt = fixed ? null : keep(`${lastDate}T${form.until}`, event?.endsAt);
      const input: CreateEvent = {
        name: form.name,
        timezone: form.timezone,
        retentionDays: form.retentionDays,
        sessionLimit: form.sessionLimit,
        sessionMinutes: form.sessionMinutes,
        maxRetakes: form.maxRetakes,
        shareRawPhotos: form.shareRawPhotos,
        photoAgain: form.photoAgain,
        startsAt,
        endsAt,
        branding: { ...event?.branding, headline: form.headline.trim() },
      };
      if (endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
        throw new Error('Waktu selesai harus setelah waktu mulai.');
      }
      return event
        ? api<Event>('PATCH', `/v1/events/${event.id}`, input)
        : api<Event>('POST', '/v1/events', { ...input, kind: form.kind });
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
      {!event && (
        <fieldset className="choices">
          <legend>Jenis</legend>
          {KINDS.map(({ value, label, help }) => (
            <label key={value}>
              <input
                type="radio"
                name="kind"
                checked={form.kind === value}
                onChange={() => {
                  set({ kind: value, photoAgain: value === 'event' });
                }}
              />
              <span>
                <strong>{label}</strong> {help}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <Field
        label={fixed ? 'Nama booth tetap' : 'Nama event'}
        hint="Tercetak di strip dan tampil di layar booth."
      >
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
      {!fixed && (
        <div className="columns">
          <Field label={form.manyDays ? 'Hari pertama' : 'Tanggal'}>
            {(p) => (
              <input
                {...p}
                type="date"
                required
                disabled={locked}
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
                disabled={locked}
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
      )}
      {locked && (
        <Notice>
          Masa aktif paket sudah berjalan, jadi waktu mulai tidak bisa diubah. Hubungi sawostudio
          bila acaranya diundur.
        </Notice>
      )}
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
          {!fixed && (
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
          )}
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
                fixed || event?.tier === 'paid'
                  ? 'Setelah itu foto dihapus otomatis.'
                  : `Demo gratis disimpan paling lama ${FREE_PLAN.retentionDays} hari.`
              }
            >
              {(p) => (
                <input
                  {...p}
                  type="number"
                  min={1}
                  max={MAX_RETENTION_DAYS}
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
          <label className="check">
            <input
              type="checkbox"
              checked={form.photoAgain}
              onChange={(e) => {
                set({ photoAgain: e.target.checked });
              }}
            />
            <span>Tampilkan tombol “Foto lagi” di layar hasil</span>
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
