import type { BoothConfig } from '@photobooth/contracts';

/** Diatur penyelenggara per event. */
export type SessionLimit =
  | { kind: 'time'; seconds: number }
  /** Nol berarti foto diambil beruntun tanpa dicek. */
  | { kind: 'retakes'; perPhoto: number }
  | { kind: 'free' };

export const limitOf = (event: BoothConfig['event'] | undefined): SessionLimit => {
  if (!event || event.sessionLimit === 'free') return { kind: 'free' };
  return event.sessionLimit === 'time'
    ? { kind: 'time', seconds: event.sessionMinutes * 60 }
    : { kind: 'retakes', perPhoto: event.maxRetakes };
};

/** Tamu yang diam atau pergi: fotonya dipakai dan sesinya berlanjut. */
export const REVIEW_MS = 20_000;
/** Waktu yang selalu disisakan untuk memilih warna film. */
export const CHOOSE_MS = 20_000;
/** Hasil foto selalu sempat terlihat, juga saat waktunya sudah tidak cukup untuk mengulang. */
export const LOOK_MS = 2_000;
/** Batas terpendek masih memberi waktu ini untuk memilih frame dan bersiap. */
const PREPARE_MS = 10_000;
/** Waktu berpikir di layar tinjau untuk setiap foto yang dijamin bisa diulang sekali. */
const DECIDE_MS = 6_000;

/** Hitung mundur, kilatan, dan sedikit kelonggaran untuk menyimpan. */
const shotMs = (countdownSeconds: number) => countdownSeconds * 1000 + 1_500;
const takeMs = (countdownSeconds: number) => shotMs(countdownSeconds) + LOOK_MS;

/** Batas yang terlalu singkat diperpanjang, supaya semua foto selalu sempat diambil. */
export function deadlineOf(
  limit: SessionLimit,
  shots: number,
  countdownSeconds: number,
  now: number,
): number | null {
  if (limit.kind !== 'time') return null;
  const least = PREPARE_MS + shots * takeMs(countdownSeconds) + CHOOSE_MS;
  return now + Math.max(limit.seconds * 1000, least);
}

export interface Progress {
  limit: SessionLimit;
  deadline: number | null;
  countdownSeconds: number;
  /** Foto yang belum diambil sama sekali. */
  shotsLeft: number;
  /** Berapa kali foto yang sedang ditinjau sudah diulang. */
  retaken: number;
  /** Jatah rata-rata per foto saat pemotretan dimulai. */
  shareMs: number;
}

/** Berapa lama tamu masih boleh bersiap sebelum foto harus mulai diambil. */
export const startWindow = (p: Progress, now: number) =>
  p.deadline === null
    ? Infinity
    : p.deadline - now - p.shotsLeft * takeMs(p.countdownSeconds) - CHOOSE_MS;

export const shareOf = (p: Progress, now: number) =>
  p.deadline === null ? Infinity : (p.deadline - now - CHOOSE_MS) / Math.max(1, p.shotsLeft);

/**
 * Berapa lama lagi foto ini boleh diulang. Setiap foto berikutnya tetap punya hak yang sama: waktu
 * untuk satu kali mengulang sudah disisihkan, selama batas waktunya memungkinkan.
 */
export function retakeWindow(p: Progress, now: number): number {
  if (p.limit.kind === 'retakes') return p.retaken < p.limit.perPhoto ? Infinity : 0;
  if (p.deadline === null) return Infinity;
  const take = takeMs(p.countdownSeconds);
  const promised = Math.max(take, Math.min(2 * shotMs(p.countdownSeconds) + DECIDE_MS, p.shareMs));
  return p.deadline - now - CHOOSE_MS - take - p.shotsLeft * promised;
}

/** Hanya foto beruntun yang melewati layar tinjau. */
export const reviews = ({ limit }: Progress) => limit.kind !== 'retakes' || limit.perPhoto > 0;

export function reviewMs(p: Progress, now: number): number {
  if (p.limit.kind !== 'time') return REVIEW_MS;
  return Math.max(LOOK_MS, Math.min(REVIEW_MS, retakeWindow(p, now)));
}
