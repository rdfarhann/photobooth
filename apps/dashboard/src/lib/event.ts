import type { Event, EventPlan, Me } from '@photobooth/contracts';
import { useSuspenseQuery } from '@tanstack/react-query';
import { queries } from './api';

/** Status di server tidak berubah sendiri saat waktunya habis, jadi dihitung di sini. */
export function phaseOf(event: Event): { label: string; tone: 'plain' | 'ready' | 'live' } {
  if (event.status === 'draft') return { label: 'Draft', tone: 'plain' };
  if (event.status === 'archived') return { label: 'Diarsipkan', tone: 'plain' };
  if (event.status === 'ended' || (event.endsAt && Date.parse(event.endsAt) <= Date.now())) {
    return { label: 'Selesai', tone: 'plain' };
  }
  if (event.kind === 'booth' && event.plan?.state === 'expired') {
    return { label: 'Paket habis', tone: 'plain' };
  }
  return event.status === 'live'
    ? { label: 'Berjalan', tone: 'live' }
    : { label: 'Siap', tone: 'ready' };
}

/** Satu tindakan yang paling masuk akal untuk event ini sekarang. */
export function nextStep(event: Event) {
  if (phaseOf(event).label === 'Selesai' || event.status === 'archived') {
    return { to: '/events/$id/sessions', label: 'Lihat sesi' } as const;
  }
  if (event.kind === 'booth' && event.templateIds.length > 0 && !isActive(event)) {
    return { to: '/events/$id/activate', label: 'Pilih paket' } as const;
  }
  if (event.status === 'live') return { to: '/events/$id/booths', label: 'Pantau booth' } as const;
  if (event.status === 'published') {
    return { to: '/events/$id/booths', label: 'Hubungkan booth' } as const;
  }
  return event.templateIds.length > 0
    ? ({ to: '/events/$id', label: 'Terbitkan' } as const)
    : ({ to: '/events/$id/templates', label: 'Pilih template' } as const);
}

export const isActive = (event: Event) => event.plan !== null && event.plan.state !== 'expired';

export const tierLabel = (event: Event) =>
  event.requestedPlan
    ? 'Menunggu aktivasi'
    : (event.plan?.name ?? (event.kind === 'booth' ? 'Belum ada paket' : 'Demo gratis'));

const PLAN_STATES: Record<EventPlan['state'], string> = {
  scheduled: 'mulai dihitung saat event mulai',
  active: 'aktif',
  grace: 'habis, masih dalam tenggang',
  expired: 'habis',
};
export const planStateLabel = (plan: EventPlan) => PLAN_STATES[plan.state];

export const ROLE_LABELS = { owner: 'Pemilik', admin: 'Admin', staff: 'Staf' } as const;

export function useMe(): Me & { canManage: boolean; isOwner: boolean } {
  const { data } = useSuspenseQuery(queries.me);
  const role = data.current?.role;
  return { ...data, canManage: role === 'owner' || role === 'admin', isOwner: role === 'owner' };
}
