export const ZONES = [
  { id: 'Asia/Jakarta', label: 'WIB, Jakarta' },
  { id: 'Asia/Makassar', label: 'WITA, Makassar' },
  { id: 'Asia/Jayapura', label: 'WIT, Jayapura' },
];
const SHORT: Record<string, string> = {
  'Asia/Jakarta': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Jayapura': 'WIT',
};
export const zoneLabel = (zone: string) => SHORT[zone] ?? zone;

/** Waktu di zona event dalam bentuk isian `datetime-local`. */
export function toLocalInput(iso: string, zone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>;
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Kebalikannya. Zona laptop operator tidak berpengaruh. */
export function fromLocalInput(value: string, zone: string): string {
  const asUtc = Date.parse(`${value}:00Z`);
  const offsetAt = (at: number) => Date.parse(`${toLocalInput(iso(at), zone)}:00Z`) - at;
  // Tebakan kedua memperbaiki hasil di sekitar pergantian jam musim panas.
  const guess = asUtc - offsetAt(asUtc);
  return iso(asUtc - offsetAt(guess));
}
const iso = (ms: number) => new Date(ms).toISOString();

const format = (
  at: string | number,
  zone: string | undefined,
  options: Intl.DateTimeFormatOptions,
) =>
  new Intl.DateTimeFormat('id-ID', { ...(zone ? { timeZone: zone } : {}), ...options }).format(
    new Date(at),
  );

export const longDate = (at: string, zone?: string) => format(at, zone, { dateStyle: 'long' });
export const shortDate = (at: string) => format(at, undefined, { dateStyle: 'medium' });
export const dateTime = (at: string, zone?: string) =>
  format(at, zone, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const dayOf = (at: string, zone: string) => format(at, zone, { day: 'numeric' });
export const monthOf = (at: string, zone: string) =>
  format(at, zone, { month: 'short', year: 'numeric' });
const clock = (at: string, zone: string) =>
  format(at, zone, { hour: '2-digit', minute: '2-digit' });

/** Contoh: 14 Februari 2027, 09.00–17.00 WIB. */
export function schedule(event: {
  startsAt: string;
  endsAt: string | null;
  timezone: string;
}): string {
  const { startsAt, endsAt, timezone: zone } = event;
  if (endsAt === null) return `Booth tetap, sejak ${longDate(startsAt, zone)}`;
  const start = `${longDate(startsAt, zone)}, ${clock(startsAt, zone)}`;
  const sameDay = longDate(startsAt, zone) === longDate(endsAt, zone);
  const end = sameDay ? clock(endsAt, zone) : `${longDate(endsAt, zone)}, ${clock(endsAt, zone)}`;
  return `${start}–${end} ${zoneLabel(zone)}`;
}

export function ago(at: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000);
  if (minutes < 1) return 'baru saja';
  if (minutes < 60) return `${minutes} menit lalu`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} jam lalu`;
  return `${Math.floor(minutes / 1440)} hari lalu`;
}

/** `day` adalah tanggal tanpa jam, misalnya 2027-02-14. */
export const weekday = (day: string) => format(`${day}T00:00:00Z`, 'UTC', { weekday: 'short' });
export const monthName = (month: string) =>
  format(`${month}-01T00:00:00Z`, 'UTC', { month: 'short' });

export function until(at: string, now = Date.now()): string {
  const days = Math.ceil((Date.parse(at) - now) / 86_400_000);
  return days <= 1 ? 'kurang dari sehari lagi' : `${days} hari lagi`;
}
