import type { Event, Order } from '@photobooth/contracts';
import { useSuspenseInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { queries } from '../lib/api';
import { planStateLabel, useMe } from '../lib/event';
import { rupiah } from '../lib/money';
import { longDate } from '../lib/time';
import { Notice } from '../ui';
import { PlanCards } from '../ui/PlanCards';

const ORDER_LABELS: Record<Order['status'], string> = {
  requested: 'Menunggu pemeriksaan',
  active: 'Aktif',
  rejected: 'Ditolak',
};

function ActivePlans({ events }: { events: Event[] }) {
  const paid = events.filter((e) => e.plan && e.plan.state !== 'expired');
  return (
    <section className="paper stack">
      <h2>Paket aktif</h2>
      {paid.length === 0 ? (
        <p>
          Belum ada. Buka salah satu <Link to="/events">event</Link>, lalu pilih tab Paket.
        </p>
      ) : (
        <ul className="lines">
          {paid.map((e) => (
            <li key={e.id}>
              <span>
                <Link to="/events/$id/activate" params={{ id: e.id }}>
                  {e.name}
                </Link>
                <small>
                  {e.plan?.name}, {e.plan && planStateLabel(e.plan)}
                </small>
              </span>
              <span>Sampai {e.plan && longDate(e.plan.endsAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Orders() {
  const { data } = useSuspenseQuery(queries.orders);
  if (data.length === 0) return null;
  return (
    <section className="paper stack">
      <h2>Riwayat pengajuan</h2>
      <div className="table" role="region" aria-label="Riwayat pengajuan" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Tanggal</th>
              <th scope="col">Paket</th>
              <th scope="col">Untuk</th>
              <th scope="col">Harga</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {data.map((o) => (
              <tr key={o.id}>
                <td>{longDate(o.requestedAt)}</td>
                <td>{o.planName}</td>
                <td>{o.eventName}</td>
                <td>{rupiah(o.price)}</td>
                <td>
                  {ORDER_LABELS[o.status]}
                  {o.status === 'rejected' && o.note && `: ${o.note}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function BillingPage() {
  const { canManage } = useMe();
  const { data: plans } = useSuspenseQuery(queries.plans);
  const { data } = useSuspenseInfiniteQuery(queries.events);
  return (
    <>
      <h1>Paket &amp; tagihan</h1>
      <ActivePlans events={data.pages.flatMap((p) => p.items)} />
      {canManage ? <Orders /> : <Notice>Riwayat pengajuan hanya untuk pemilik dan admin.</Notice>}
      <section className="stack">
        <h2>Daftar harga</h2>
        <PlanCards plans={plans.filter((p) => p.offered)} />
        <p>Butuh lebih banyak booth, laptop, atau waktu? Hubungi sawostudio untuk paket Custom.</p>
      </section>
    </>
  );
}
