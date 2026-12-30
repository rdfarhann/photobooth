const FIRST_WAIT_MS = 2_000;
export const LONGEST_WAIT_MS = 60_000;

/** Jeda bertambah dua kali lipat setiap gagal, dengan sedikit acak supaya booth tidak serempak. */
export const waitAfter = (failures: number, random = Math.random) =>
  Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (failures - 1)) * (0.75 + random() * 0.5);
