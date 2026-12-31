import type { Plan } from '@photobooth/contracts';

const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
export const rupiah = (value: number) => `Rp ${number.format(value)}`;

/** Untuk diagram dan angka ringkas: Rp 1,9 jt. */
export const shortRupiah = (value: number) =>
  value < 1_000_000
    ? value === 0
      ? '0'
      : `${number.format(Math.round(value / 1000))} rb`
    : `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(value / 1e6)} jt`;

export const period = (plan: Pick<Plan, 'days'>) =>
  plan.days === 365 ? '1 tahun' : `${plan.days} hari`;
