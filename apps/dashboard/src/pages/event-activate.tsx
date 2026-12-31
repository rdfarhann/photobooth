import { FREE_PLAN, type Order } from '@photobooth/contracts';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { api, queries, queryClient } from '../lib/api';
import { phaseOf, planStateLabel, useMe } from '../lib/event';
import { dateTime, zoneLabel } from '../lib/time';
import { Button, Failure, Notice, toast } from '../ui';
import { PlanCards } from '../ui/PlanCards';
import { useEvent } from './event';

export function EventActivatePage() {
  const event = useEvent();
  const { canManage, user } = useMe();
  const { data: plans } = useSuspenseQuery(queries.plans);
  const request = useMutation({
    mutationFn: (planId: string) => api<Order>('POST', `/v1/events/${event.id}/orders`, { planId }),
    onSuccess: async (order) => {
      toast(`${order.planName} diajukan.`);
      await Promise.all([
        queryClient.invalidateQueries(queries.event(event.id)),
        queryClient.invalidateQueries({ queryKey: ['events'] }),
        queryClient.invalidateQueries(queries.orders),
      ]);
    },
  });
  const { plan, kind } = event;
  const at = (time: string) => `${dateTime(time, event.timezone)} ${zoneLabel(event.timezone)}`;
  const over = phaseOf(event).label === 'Selesai';
  const offered = plans.filter((p) => p.offered && p.kind === kind);

  return (
    <section className="paper stack">
      <h2>{kind === 'booth' ? 'Paket booth tetap' : 'Paket event'}</h2>
      {plan ? (
        <dl className="facts">
          <div>
            <dt>Paket</dt>
            <dd>{plan.name}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{planStateLabel(plan)}</dd>
          </div>
          <div>
            <dt>Berlaku</dt>
            <dd>
              {at(plan.startsAt)} sampai {at(plan.endsAt)}
            </dd>
          </div>
          <div>
            <dt>{kind === 'booth' ? 'Booth' : 'Laptop'}</dt>
            <dd>{plan.devices}</dd>
          </div>
        </dl>
      ) : kind === 'booth' ? (
        <p>Booth tetap berjalan terus selama paketnya aktif. Pilih paket sebelum menerbitkannya.</p>
      ) : (
        <p>
          Event ini memakai demo gratis: {FREE_PLAN.sessionsPerEvent} sesi, foto disimpan{' '}
          {FREE_PLAN.retentionDays} hari, dan ada tanda sawostudio di strip. Dalam satu bulan bisa
          ada {FREE_PLAN.eventsPerMonth} event demo.
        </p>
      )}
      {plan?.state === 'grace' && (
        <Notice tone="bad">
          Paketnya sudah habis. Booth masih menerima tamu sampai {at(plan.usableUntil)}.
        </Notice>
      )}
      {event.requestedPlan && (
        <Notice tone="good">
          {event.requestedPlan} sudah diajukan dan menunggu pemeriksaan. Petunjuk pembayaran dikirim
          ke email pengaju.
        </Notice>
      )}
      {over ? (
        <Notice>Event ini sudah selesai, jadi paketnya tidak bisa ditambah.</Notice>
      ) : !canManage ? (
        <Notice>Hanya pemilik dan admin yang bisa mengajukan paket.</Notice>
      ) : (
        <>
          <h2>{plan ? 'Perpanjang' : 'Pilih paket'}</h2>
          {plan && plan.state !== 'expired' && <p>Perpanjangan menyambung masa aktif sekarang.</p>}
          <p>
            Mengajukan belum berarti membayar. Petunjuknya kami kirim ke{' '}
            <strong>{user.email}</strong>, dan paket aktif setelah pembayaran diterima.
          </p>
          <Failure of={[request]} />
          <PlanCards plans={offered}>
            {(p) => (
              <Button
                look={event.requestedPlan === p.name ? 'quiet' : 'main'}
                aria-label={
                  event.requestedPlan === p.name ? `Sudah diajukan, ${p.name}` : `Ajukan ${p.name}`
                }
                busy={request.isPending && request.variables === p.id}
                disabled={event.requestedPlan === p.name || request.isPending}
                onClick={() => {
                  request.mutate(p.id);
                }}
              >
                {event.requestedPlan === p.name ? 'Sudah diajukan' : 'Ajukan'}
              </Button>
            )}
          </PlanCards>
        </>
      )}
    </section>
  );
}
