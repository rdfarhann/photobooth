import type { Booth, PairingCode } from '@photobooth/contracts';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, queries, queryClient } from '../lib/api';
import { phaseOf, useMe } from '../lib/event';
import { ago } from '../lib/time';
import { Button, Confirm, Empty, Failure, Field, Notice, toast } from '../ui';
import { useEvent } from './event';

const BOOTH_URL = import.meta.env.VITE_BOOTH_URL ?? 'http://localhost:5173';
/** Booth melapor setiap menit; dua laporan boleh terlewat. */
const ONLINE_MS = 3 * 60_000;

function useNow(everyMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, everyMs);
    return () => {
      clearInterval(timer);
    };
  }, [everyMs]);
  return now;
}

const gigabytes = (bytes: number) =>
  `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(bytes / 1e9)} GB`;

function BoothRow({ booth, onRevoke }: { booth: Booth; onRevoke: (() => void) | undefined }) {
  const now = useNow(10_000);
  const connected = booth.status === 'connected';
  const online = booth.lastSeenAt && now - Date.parse(booth.lastSeenAt) < ONLINE_MS;
  const state = !connected
    ? { revoked: 'Dicabut', moved: 'Pindah ke event lain' }[booth.status as 'revoked' | 'moved']
    : !booth.lastSeenAt
      ? 'Menunggu laporan pertama'
      : online
        ? 'Online'
        : `Offline, terakhir terlihat ${ago(booth.lastSeenAt, now)}`;
  return (
    <li className="booth-row">
      <div>
        <h3>{booth.name}</h3>
        <p>
          <span className={`mark ${connected && online ? 'live' : 'plain'}`}>{state}</span>
        </p>
      </div>
      {connected && booth.health && (
        <dl className="health">
          <div data-bad={!booth.health.cameraOk}>
            <dt>Kamera</dt>
            <dd>{booth.health.cameraOk ? 'Siap' : 'Bermasalah'}</dd>
          </div>
          <div>
            <dt>Belum terkirim</dt>
            <dd>{booth.health.pendingUploads} foto</dd>
          </div>
          <div>
            <dt>Sisa ruang</dt>
            <dd>{booth.health.freeBytes === null ? '—' : gigabytes(booth.health.freeBytes)}</dd>
          </div>
        </dl>
      )}
      {onRevoke && booth.status !== 'revoked' && (
        <Button look="quiet" aria-label={`Cabut akses ${booth.name}`} onClick={onRevoke}>
          Cabut akses
        </Button>
      )}
    </li>
  );
}

interface Issued extends PairingCode {
  boothName: string;
  /** Booth yang sudah terhubung sebelum kode dibuat. */
  before: string[];
}
const keyOf = (b: Booth) => `${b.id}:${b.name}`;

export function EventBoothsPage() {
  const event = useEvent();
  const { canManage } = useMe();
  const { data: booths } = useSuspenseQuery(queries.booths(event.id));
  const now = useNow(1_000);
  const [name, setName] = useState(() => `Booth ${booths.length + 1}`);
  const [copied, setCopied] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [revoking, setRevoking] = useState<Booth | null>(null);
  const connected = booths.filter((b) => b.status === 'connected');

  const create = useMutation({
    mutationFn: () =>
      api<PairingCode>('POST', `/v1/events/${event.id}/pairing-codes`, { boothName: name }),
    onSuccess: (code) => {
      setIssued({ ...code, boothName: name.trim(), before: connected.map(keyOf) });
      setName(`Booth ${booths.length + 2}`);
      setCopied(false);
    },
  });
  const revoke = useMutation({
    mutationFn: (booth: Booth) => api('DELETE', `/v1/booths/${booth.id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries(queries.booths(event.id));
      toast('Akses booth dicabut.');
      setRevoking(null);
    },
  });

  const limit = event.plan?.devices ?? 1;
  const full = connected.length >= limit;

  const joined =
    issued &&
    connected.find((b) => b.name === issued.boothName && !issued.before.includes(keyOf(b)));
  const secondsLeft = issued
    ? Math.max(0, Math.floor((Date.parse(issued.expiresAt) - now) / 1000))
    : 0;
  const open = event.status !== 'draft' && phaseOf(event).label !== 'Selesai';

  return (
    <section className="paper stack">
      <h2>Booth</h2>
      {!open ? (
        <Notice>
          {event.status === 'draft'
            ? 'Terbitkan event dulu sebelum menghubungkan booth.'
            : 'Event sudah selesai, jadi booth baru tidak bisa dihubungkan.'}
        </Notice>
      ) : joined ? (
        <Notice tone="good">
          {joined.name} sudah terhubung. Lanjutkan di layar booth: buat PIN, lalu klik Mulai booth.
        </Notice>
      ) : issued && secondsLeft > 0 ? (
        <div className="pairing">
          <p className="pairing-code" aria-label={`Kode: ${issued.code.split('').join(' ')}`}>
            {issued.code}
          </p>
          <div className="pairing-ways">
            <div>
              <h3>Booth di laptop ini</h3>
              <p>Kodenya terisi sendiri.</p>
              <a
                className="button main"
                href={`${BOOTH_URL}/#hubungkan=${issued.code.replace('-', '')}`}
                target="_blank"
                rel="noreferrer"
              >
                Buka dan hubungkan
              </a>
            </div>
            <div>
              <h3>Booth di laptop lain</h3>
              <p>
                Buka <strong>{BOOTH_URL.replace(/^https?:\/\//, '')}</strong> di Chrome, klik{' '}
                <strong>Hubungkan booth</strong>, lalu ketik kode di atas.
              </p>
              <Button
                look="quiet"
                onClick={() => {
                  void navigator.clipboard.writeText(issued.code).then(() => {
                    setCopied(true);
                  });
                }}
              >
                {copied ? 'Kode tersalin' : 'Salin kode'}
              </Button>
            </div>
          </div>
          <p>
            Berlaku {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')} lagi
            dan hanya sekali.
          </p>
        </div>
      ) : (
        <form
          className="row bottom"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Nama booth" hint="Untuk membedakan bila boothnya lebih dari satu.">
            {(p) => (
              <input
                {...p}
                required
                maxLength={60}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            )}
          </Field>
          <Button type="submit" busy={create.isPending}>
            Buat kode
          </Button>
        </form>
      )}
      {issued && !joined && secondsLeft === 0 && <Notice>Kode tadi sudah lewat waktu.</Notice>}
      {joined && (
        <div>
          <Button
            look="quiet"
            onClick={() => {
              setIssued(null);
            }}
          >
            Hubungkan booth lain
          </Button>
        </div>
      )}
      {full && !joined && open && (
        <Notice>
          Paket ini untuk {limit} laptop dan semuanya sudah terhubung. Kode baru hanya berlaku di
          laptop yang sama. Untuk mengganti laptop, cabut akses booth lamanya dulu.
        </Notice>
      )}
      <Failure of={[create]} />
      {booths.length === 0 ? (
        <Empty title="Belum ada booth">
          <p>Kamera, sisa ruang, dan antrean foto setiap booth akan tampil di sini.</p>
        </Empty>
      ) : (
        <ul className="booths">
          {booths.map((booth) => (
            <BoothRow
              key={booth.id}
              booth={booth}
              onRevoke={
                canManage
                  ? () => {
                      setRevoking(booth);
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      {revoking && (
        <Confirm
          title={`Cabut akses ${revoking.name}?`}
          action="Cabut akses"
          busy={revoke.isPending}
          error={revoke.error}
          onConfirm={() => {
            revoke.mutate(revoking);
          }}
          onClose={() => {
            revoke.reset();
            setRevoking(null);
          }}
        >
          Booth langsung berhenti menerima data event ini. Foto yang belum terkirim dari laptop itu
          tidak akan bisa masuk.
        </Confirm>
      )}
    </section>
  );
}
