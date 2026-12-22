import type { PendingActivation } from '@photobooth/contracts';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { api, queries, queryClient } from '../lib/api';
import { useMe } from '../lib/event';
import { ago, longDate } from '../lib/time';
import { Button, Dialog, Empty, Failure, Field, Notice, toast } from '../ui';

function ActivateDialog({ item, onClose }: { item: PendingActivation; onClose: () => void }) {
  const [reference, setReference] = useState('');
  const activate = useMutation({
    mutationFn: () =>
      api('POST', `/v1/admin/activations/${item.eventId}`, { paymentReference: reference }),
    onSuccess: async () => {
      await queryClient.invalidateQueries(queries.activations);
      toast(`${item.eventName} sudah aktif.`);
      onClose();
    },
  });
  return (
    <Dialog title={`Aktifkan ${item.eventName}?`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          activate.mutate();
        }}
      >
        <p>Pastikan pembayaran dari {item.organizationName} sudah masuk.</p>
        <Field label="Bukti pembayaran" hint="Nomor transfer atau catatan yang bisa dicari lagi.">
          {(p) => (
            <input
              {...p}
              required
              minLength={3}
              maxLength={120}
              value={reference}
              onChange={(e) => {
                setReference(e.target.value);
              }}
            />
          )}
        </Field>
        <Failure of={[activate]} />
        <div className="row end">
          <Button look="quiet" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" busy={activate.isPending}>
            Aktifkan event
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Pending() {
  const { data } = useSuspenseQuery(queries.activations);
  const [activating, setActivating] = useState<PendingActivation | null>(null);
  if (data.length === 0) {
    return (
      <Empty title="Tidak ada yang menunggu">
        <p>Permintaan aktivasi dari semua usaha akan tampil di sini.</p>
      </Empty>
    );
  }
  return (
    <section className="paper">
      <ul className="booths">
        {data.map((item) => (
          <li key={item.eventId} className="booth-row">
            <div>
              <h2>{item.eventName}</h2>
              <p>
                {item.organizationName}, {longDate(item.startsAt)}
              </p>
              <p>
                Diajukan {item.requestedBy || 'anggota yang sudah keluar'}, {ago(item.requestedAt)}
              </p>
            </div>
            <Button
              aria-label={`Aktifkan ${item.eventName}`}
              onClick={() => {
                setActivating(item);
              }}
            >
              Aktifkan
            </Button>
          </li>
        ))}
      </ul>
      {activating && (
        <ActivateDialog
          item={activating}
          onClose={() => {
            setActivating(null);
          }}
        />
      )}
    </section>
  );
}

export function ActivationsPage() {
  const { user } = useMe();
  return (
    <>
      <h1>Aktivasi event</h1>
      {!user.platformAdmin ? (
        <Notice tone="bad">Halaman ini khusus admin sawostudio.</Notice>
      ) : !user.twoFactor ? (
        <Notice>
          Pasang verifikasi dua langkah di <Link to="/settings">Pengaturan</Link> untuk membuka
          halaman ini.
        </Notice>
      ) : (
        <Pending />
      )}
    </>
  );
}
