import type {
  AdjustPlan,
  AdminOrder,
  AdminSummary,
  CustomerDetail,
  Plan,
  UpdatePlan,
} from '@photobooth/contracts';
import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useDeferredValue, useState, type ReactNode } from 'react';
import { api, queries, queryClient } from '../lib/api';
import { ROLE_LABELS, useMe } from '../lib/event';
import { period, rupiah, shortRupiah } from '../lib/money';
import {
  ago,
  dateTime,
  fromLocalInput,
  longDate,
  monthName,
  shortDate,
  toLocalInput,
} from '../lib/time';
import { Button, Dialog, Empty, Failure, Field, Notice, toast } from '../ui';
import { Bars, Figure, Figures } from '../ui/Figures';

/** Server memeriksa hal yang sama; ini hanya supaya petunjuknya jelas. */
export function OwnerOnly({ title, children }: { title: string; children: ReactNode }) {
  const { user } = useMe();
  if (user.platformAdmin && user.twoFactor) return children;
  return (
    <>
      <h1>{title}</h1>
      {user.platformAdmin ? (
        <Notice>
          Pasang verifikasi dua langkah di <Link to="/settings">Pengaturan</Link> untuk membuka
          halaman ini.
        </Notice>
      ) : (
        <Notice tone="bad">Halaman ini khusus pemilik sawostudio.</Notice>
      )}
    </>
  );
}

const refreshAll = () => queryClient.invalidateQueries({ queryKey: ['admin'] });

// ---- Ringkasan
const ATTENTION = {
  order: (at: string) => `Menunggu aktivasi, ${ago(at)}`,
  expiring: (at: string) =>
    Date.parse(at) < Date.now() ? `Masa tenggang sejak ${longDate(at)}` : `Habis ${longDate(at)}`,
  offline: (at: string) => `Booth offline, terakhir terlihat ${ago(at)}`,
};

function Attention({ items }: { items: AdminSummary['attention'] }) {
  return (
    <section className="paper stack">
      <h2>Perlu ditangani</h2>
      {items.length === 0 ? (
        <p>Tidak ada. Semua pesanan sudah diperiksa.</p>
      ) : (
        <ul className="lines">
          {items.map((x) => (
            <li key={`${x.kind}-${x.organizationId}-${x.subject}`}>
              <span>
                <Link to="/admin/customers/$id" params={{ id: x.organizationId }}>
                  {x.organizationName}
                </Link>
                <small>{x.subject}</small>
              </span>
              <span>{ATTENTION[x.kind](x.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Overview() {
  const { data } = useSuspenseQuery(queries.adminSummary);
  return (
    <>
      <h1>Ringkasan</h1>
      <Figures>
        <Figure label="Pendapatan bulan ini" value={rupiah(data.revenueThisMonth)} />
        <Figure
          to="/admin/customers"
          label="Pelanggan aktif"
          value={String(data.activeCustomers)}
          note={`dari ${data.customers} usaha terdaftar`}
        />
        <Figure to="/admin/orders" label="Menunggu aktivasi" value={String(data.pendingOrders)} />
        <Figure
          label="Booth online"
          value={`${data.boothsOnline} / ${data.boothsTotal}`}
          note={`${data.sessionsToday} sesi hari ini`}
        />
      </Figures>
      <div className="halves">
        <Attention items={data.attention} />
        <Bars
          title="Pendapatan 6 bulan"
          format={shortRupiah}
          items={data.revenueByMonth.map((m) => ({ label: monthName(m.month), value: m.total }))}
        />
      </div>
    </>
  );
}
export const AdminHomePage = () => (
  <OwnerOnly title="Ringkasan">
    <Overview />
  </OwnerOnly>
);

// ---- Pesanan
function ReasonDialog({
  title,
  label,
  hint,
  action,
  danger = false,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  label: string;
  hint: string;
  action: string;
  danger?: boolean;
  onSubmit: (text: string) => Promise<unknown>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [text, setText] = useState('');
  const submit = useMutation({
    mutationFn: () => onSubmit(text.trim()),
    onSuccess: async () => {
      await refreshAll();
      onClose();
    },
  });
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          submit.mutate();
        }}
      >
        <p>{children}</p>
        <Field label={label} hint={hint}>
          {(p) => (
            <input
              {...p}
              required
              minLength={3}
              maxLength={120}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          )}
        </Field>
        <Failure of={[submit]} />
        <div className="row end">
          <Button look="quiet" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" look={danger ? 'danger' : 'main'} busy={submit.isPending}>
            {action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function PendingOrder({ order }: { order: AdminOrder }) {
  const [open, setOpen] = useState<'activate' | 'reject' | null>(null);
  const close = () => {
    setOpen(null);
  };
  const path = `/v1/admin/orders/${order.id}`;
  return (
    <li className="booth-row">
      <div>
        <h3>
          {order.planName}, {rupiah(order.price)}
        </h3>
        <p>
          <Link to="/admin/customers/$id" params={{ id: order.organizationId }}>
            {order.organizationName}
          </Link>{' '}
          untuk {order.eventName}
        </p>
        <p>
          Diajukan {order.requestedBy || 'anggota yang sudah keluar'}, {ago(order.requestedAt)}
        </p>
      </div>
      <div className="row">
        <Button
          look="quiet"
          aria-label={`Tolak ${order.eventName}`}
          onClick={() => {
            setOpen('reject');
          }}
        >
          Tolak
        </Button>
        <Button
          aria-label={`Aktifkan ${order.eventName}`}
          onClick={() => {
            setOpen('activate');
          }}
        >
          Aktifkan
        </Button>
      </div>
      {open === 'activate' && (
        <ReasonDialog
          title={`Aktifkan ${order.planName}?`}
          label="Bukti pembayaran"
          hint="Nomor transfer atau catatan yang bisa dicari lagi."
          action="Aktifkan paket"
          onClose={close}
          onSubmit={async (paymentReference) => {
            await api('POST', `${path}/activation`, { paymentReference });
            toast(`${order.planName} untuk ${order.eventName} sudah aktif.`);
          }}
        >
          Pastikan {rupiah(order.price)} dari {order.organizationName} sudah masuk.
        </ReasonDialog>
      )}
      {open === 'reject' && (
        <ReasonDialog
          title="Tolak pengajuan ini?"
          label="Alasan"
          hint="Terlihat oleh penyewa di halaman Paket & tagihan."
          action="Tolak"
          danger
          onClose={close}
          onSubmit={async (reason) => {
            await api('POST', `${path}/rejection`, { reason });
            toast('Pengajuan ditolak.');
          }}
        >
          {order.organizationName} bisa mengajukan paket lagi setelah ini.
        </ReasonDialog>
      )}
    </li>
  );
}

function OrderHistory({ orders }: { orders: AdminOrder[] }) {
  return (
    <div className="table" role="region" aria-label="Riwayat pesanan" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Diputuskan</th>
            <th scope="col">Pelanggan</th>
            <th scope="col">Paket</th>
            <th scope="col">Harga</th>
            <th scope="col">Berlaku sampai</th>
            <th scope="col">Catatan</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td>{o.decidedAt && longDate(o.decidedAt)}</td>
              <td>{o.organizationName}</td>
              <td>{o.planName}</td>
              <td>{rupiah(o.price)}</td>
              <td>{o.endsAt ? longDate(o.endsAt) : 'Ditolak'}</td>
              <td>{o.paymentReference ?? o.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Orders() {
  const { data } = useSuspenseQuery(queries.adminOrders);
  const waiting = data.filter((o) => o.status === 'requested');
  const decided = data.filter((o) => o.status !== 'requested');
  return (
    <>
      <h1>Pesanan &amp; aktivasi</h1>
      {waiting.length === 0 ? (
        <Empty title="Tidak ada yang menunggu">
          <p>Pengajuan paket dari semua penyewa akan tampil di sini.</p>
        </Empty>
      ) : (
        <section className="paper">
          <h2>Menunggu diperiksa</h2>
          <ul className="booths">
            {waiting.map((o) => (
              <PendingOrder key={o.id} order={o} />
            ))}
          </ul>
        </section>
      )}
      {decided.length > 0 && (
        <section className="paper stack">
          <h2>Riwayat</h2>
          <OrderHistory orders={decided} />
        </section>
      )}
    </>
  );
}
export const AdminOrdersPage = () => (
  <OwnerOnly title="Pesanan & aktivasi">
    <Orders />
  </OwnerOnly>
);

// ---- Pelanggan
const size = (bytes: number) =>
  bytes < 1e9
    ? `${Math.round(bytes / 1e6)} MB`
    : `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(bytes / 1e9)} GB`;

function Customers() {
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const { data, error, isPending } = useQuery(queries.adminCustomers(term));
  return (
    <>
      <h1>Pelanggan</h1>
      <input
        type="search"
        className="search"
        aria-label="Cari pelanggan"
        placeholder="Nama usaha atau email"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
        }}
      />
      <Failure of={[{ error }]} />
      {isPending ? (
        <p role="status">Memuat…</p>
      ) : data?.length === 0 ? (
        <Empty title={term ? 'Tidak ditemukan' : 'Belum ada pelanggan'} />
      ) : (
        <section className="paper">
          <div className="table" role="region" aria-label="Daftar pelanggan" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Usaha</th>
                  <th scope="col">Paket aktif</th>
                  <th scope="col">Habis</th>
                  <th scope="col">Booth</th>
                  <th scope="col">Sesi 30 hari</th>
                  <th scope="col">Penyimpanan</th>
                </tr>
              </thead>
              <tbody>
                {data?.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">
                      <Link to="/admin/customers/$id" params={{ id: c.id }}>
                        {c.name}
                      </Link>
                      <small>
                        {c.ownerEmail}
                        {c.suspended && ', dihentikan sementara'}
                      </small>
                    </th>
                    <td>{c.plans.join(', ') || 'Demo'}</td>
                    <td>{c.nextExpiry ? longDate(c.nextExpiry) : '—'}</td>
                    <td>{c.booths}</td>
                    <td>{c.sessions30Days}</td>
                    <td>{size(c.storageBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
export const CustomersPage = () => (
  <OwnerOnly title="Pelanggan">
    <Customers />
  </OwnerOnly>
);

type CustomerEvent = CustomerDetail['events'][number];
const DAY = 86_400_000;

function AdjustDialog({ event, onClose }: { event: CustomerEvent; onClose: () => void }) {
  const { data: all } = useSuspenseQuery(queries.plans);
  const plans = all.filter((p) => p.kind === event.kind || p.kind === 'any');
  const zone = event.timezone;
  const [planId, setPlanId] = useState(event.planId ?? plans[0]?.id ?? '');
  const [until, setUntil] = useState(() =>
    toLocalInput(event.paidUntil ?? new Date(Date.now() + 3 * DAY).toISOString(), zone),
  );
  const [start, setStart] = useState(() => toLocalInput(event.startsAt, zone));
  const [devices, setDevices] = useState(event.devices);
  const [reason, setReason] = useState('');
  const moved = event.kind === 'event' && start !== toLocalInput(event.startsAt, zone);
  const save = useMutation({
    mutationFn: () => {
      const input: AdjustPlan = {
        planId,
        endsAt: fromLocalInput(until, zone),
        devices,
        reason: reason.trim(),
        ...(moved ? { eventStartsAt: fromLocalInput(start, zone) } : {}),
      };
      return api('PUT', `/v1/admin/events/${event.id}/plan`, input);
    },
    onSuccess: async () => {
      await refreshAll();
      toast('Masa aktif disimpan.');
      onClose();
    },
  });
  const add = (days: number) => {
    setUntil((u) => {
      const next = new Date(Date.parse(fromLocalInput(u, zone)) + days * DAY);
      return toLocalInput(next.toISOString(), zone);
    });
  };
  return (
    <Dialog title={`Masa aktif ${event.name}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Paket">
          {(p) => (
            <select
              {...p}
              value={planId}
              onChange={(e) => {
                setPlanId(e.target.value);
              }}
            >
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        {event.kind === 'event' && (
          <Field label="Event mulai" hint="Ubah hanya bila acaranya diundur.">
            {(p) => (
              <input
                {...p}
                type="datetime-local"
                required
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                }}
              />
            )}
          </Field>
        )}
        <Field label="Aktif sampai">
          {(p) => (
            <input
              {...p}
              type="datetime-local"
              required
              value={until}
              onChange={(e) => {
                setUntil(e.target.value);
              }}
            />
          )}
        </Field>
        <div className="row">
          {[1, 3, 7, 30].map((days) => (
            <Button
              key={days}
              look="quiet"
              onClick={() => {
                add(days);
              }}
            >
              +{days} hari
            </Button>
          ))}
        </div>
        <Field label={event.kind === 'booth' ? 'Jumlah booth' : 'Jumlah laptop'}>
          {(p) => (
            <input
              {...p}
              type="number"
              min={1}
              max={50}
              required
              value={devices}
              onChange={(e) => {
                setDevices(e.target.valueAsNumber);
              }}
            />
          )}
        </Field>
        <Field label="Alasan" hint="Tercatat di riwayat pelanggan.">
          {(p) => (
            <input
              {...p}
              required
              minLength={3}
              maxLength={200}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          )}
        </Field>
        <Failure of={[save]} />
        <div className="row end">
          <Button look="quiet" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" busy={save.isPending}>
            Simpan masa aktif
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const ACTIONS: Record<string, string> = {
  'organization.created': 'Mendaftarkan usaha',
  'event.published': 'Menerbitkan event',
  'event.activated': 'Mengaktifkan event',
  'event.activation_requested': 'Mengajukan aktivasi',
  'order.requested': 'Mengajukan paket',
  'order.activated': 'Mengaktifkan paket',
  'order.rejected': 'Menolak pengajuan',
  'plan.adjusted': 'Mengatur masa aktif',
  'organization.suspended': 'Menghentikan sementara',
  'organization.resumed': 'Melanjutkan kembali',
  'booth.code_created': 'Membuat kode booth',
  'booth.paired': 'Terhubung',
  'booth.revoked': 'Mencabut booth',
  'member.joined': 'Bergabung ke tim',
};

function Customer() {
  const { id } = useParams({ strict: false }) as { id: string };
  const { data: c } = useSuspenseQuery(queries.adminCustomer(id));
  const [adjusting, setAdjusting] = useState<CustomerEvent | null>(null);
  const [changing, setChanging] = useState(false);
  return (
    <>
      <p>
        <Link to="/admin/customers">Semua pelanggan</Link>
      </p>
      <div className="page-head">
        <h1>{c.name}</h1>
        <Button
          look={c.suspended ? 'main' : 'quiet'}
          onClick={() => {
            setChanging(true);
          }}
        >
          {c.suspended ? 'Lanjutkan kembali' : 'Hentikan sementara'}
        </Button>
      </div>
      {c.suspended && (
        <Notice tone="bad">
          Dihentikan sementara: {c.suspendedReason}. Booth tidak menerima tamu baru.
        </Notice>
      )}
      <Figures>
        <Figure label="Booth" value={String(c.booths)} />
        <Figure label="Sesi 30 hari" value={String(c.sessions30Days)} />
        <Figure label="Penyimpanan" value={size(c.storageBytes)} />
        <Figure label="Terdaftar" value={shortDate(c.createdAt)} />
      </Figures>
      <section className="paper">
        <h2>Event dan masa aktif</h2>
        {c.events.length === 0 && <p>Belum membuat event.</p>}
        <ul className="booths">
          {c.events.map((e) => (
            <li key={e.id} className="booth-row">
              <div>
                <h3>{e.name}</h3>
                <p>
                  {e.kind === 'booth' ? 'Booth tetap' : longDate(e.startsAt, e.timezone)},{' '}
                  {e.sessions} sesi
                </p>
                <p>
                  {e.planName && e.paidUntil
                    ? `${e.planName}, sampai ${dateTime(e.paidUntil, e.timezone)}, ${e.devices} ${e.kind === 'booth' ? 'booth' : 'laptop'}`
                    : 'Demo gratis'}
                </p>
              </div>
              <Button
                look="quiet"
                aria-label={`Atur masa aktif ${e.name}`}
                onClick={() => {
                  setAdjusting(e);
                }}
              >
                Atur masa aktif
              </Button>
            </li>
          ))}
        </ul>
      </section>
      {c.orders.length > 0 && (
        <section className="paper stack">
          <h2>Pesanan</h2>
          <OrderHistory orders={c.orders.filter((o) => o.status !== 'requested')} />
          {c.orders.some((o) => o.status === 'requested') && (
            <p>
              Ada pengajuan yang menunggu di <Link to="/admin/orders">Pesanan &amp; aktivasi</Link>.
            </p>
          )}
        </section>
      )}
      <div className="halves">
        <section className="paper stack">
          <h2>Tim</h2>
          <ul className="lines">
            {c.members.map((m) => (
              <li key={m.email}>
                <span>
                  <a href={`mailto:${m.email}`}>{m.email}</a>
                </span>
                <span>{ROLE_LABELS[m.role]}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="paper stack">
          <h2>Riwayat aktivitas</h2>
          <ul className="lines">
            {c.history.slice(0, 15).map((h) => (
              <li key={h.id}>
                <span>
                  {ACTIONS[h.action] ?? h.action}
                  <small>
                    {h.actor}
                    {h.note && `: ${h.note}`}
                  </small>
                </span>
                <span>{dateTime(h.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {adjusting && (
        <AdjustDialog
          event={adjusting}
          onClose={() => {
            setAdjusting(null);
          }}
        />
      )}
      {changing && (
        <ReasonDialog
          title={c.suspended ? `Lanjutkan ${c.name}?` : `Hentikan ${c.name}?`}
          label="Alasan"
          hint={c.suspended ? 'Tercatat di riwayat.' : 'Terlihat oleh penyewa di dashboardnya.'}
          action={c.suspended ? 'Lanjutkan' : 'Hentikan sementara'}
          danger={!c.suspended}
          onClose={() => {
            setChanging(false);
          }}
          onSubmit={async (reason) => {
            await api('PUT', `/v1/admin/customers/${c.id}/suspension`, {
              suspended: !c.suspended,
              reason,
            });
            toast(c.suspended ? `${c.name} aktif kembali.` : `${c.name} dihentikan sementara.`);
          }}
        >
          {c.suspended
            ? 'Booth menerima tamu lagi setelah terhubung ke internet.'
            : 'Booth berhenti menerima tamu baru begitu terhubung ke internet. Foto yang sudah ada tetap bisa dibuka.'}
        </ReasonDialog>
      )}
    </>
  );
}
export const CustomerPage = () => (
  <OwnerOnly title="Pelanggan">
    <Customer />
  </OwnerOnly>
);

// ---- Paket
function PlanForm({ plan }: { plan: Plan }) {
  const [form, setForm] = useState<UpdatePlan>({
    name: plan.name,
    price: plan.price,
    days: plan.days,
    devices: plan.devices,
    offered: plan.offered,
  });
  const set = (changes: Partial<UpdatePlan>) => {
    setForm((f) => ({ ...f, ...changes }));
  };
  const save = useMutation({
    mutationFn: () => api<Plan>('PUT', `/v1/admin/plans/${plan.id}`, form),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries(queries.plans);
      toast(`${saved.name} disimpan.`);
    },
  });
  const custom = plan.kind === 'any';
  const numbers = (
    [
      ['price', 'Harga (Rp)', 0, 1_000_000_000],
      ['days', 'Masa aktif (hari)', 1, 3650],
      ['devices', plan.kind === 'booth' ? 'Jumlah booth' : 'Jumlah laptop', 1, 50],
    ] as const
  ).filter(([key]) => !custom || key !== 'price');
  return (
    <form
      className="paper stack"
      aria-label={plan.name}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h2>{plan.name}</h2>
      <p>
        {custom
          ? 'Dipasang lewat halaman pelanggan setelah harganya disepakati. Penyewa tidak bisa mengajukannya sendiri.'
          : `Sekarang ${rupiah(plan.price)} untuk ${period(plan)}.`}
      </p>
      <div className="columns">
        <Field label="Nama">
          {(p) => (
            <input
              {...p}
              required
              maxLength={60}
              value={form.name}
              onChange={(e) => {
                set({ name: e.target.value });
              }}
            />
          )}
        </Field>
        {numbers.map(([key, label, min, max]) => (
          <Field key={key} label={label}>
            {(p) => (
              <input
                {...p}
                type="number"
                required
                min={min}
                max={max}
                value={Number.isNaN(form[key]) ? '' : form[key]}
                onChange={(e) => {
                  set({ [key]: e.target.valueAsNumber });
                }}
              />
            )}
          </Field>
        ))}
      </div>
      {!custom && (
        <label className="check">
          <input
            type="checkbox"
            checked={form.offered}
            onChange={(e) => {
              set({ offered: e.target.checked });
            }}
          />
          <span>Ditawarkan ke penyewa</span>
        </label>
      )}
      <Failure of={[save]} />
      <div>
        <Button type="submit" busy={save.isPending}>
          Simpan {plan.name}
        </Button>
      </div>
    </form>
  );
}

function Plans() {
  const { data } = useSuspenseQuery(queries.plans);
  return (
    <>
      <h1>Paket &amp; harga</h1>
      <p>
        Harga baru berlaku untuk pengajuan berikutnya. Paket yang sudah aktif dan yang sedang
        diajukan tidak berubah. Harga di landing page diubah terpisah.
      </p>
      {data.map((plan) => (
        <PlanForm key={plan.id} plan={plan} />
      ))}
    </>
  );
}
export const PlansPage = () => (
  <OwnerOnly title="Paket & harga">
    <Plans />
  </OwnerOnly>
);
