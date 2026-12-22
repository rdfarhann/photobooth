export const PIN_PATTERN = '[0-9]{4,6}';

/**
 * PIN hanya mencegah tamu membuka panel, bukan melindungi laptop dari orang yang paham komputer.
 * Hash dengan salt cukup supaya PIN tidak terbaca begitu saja di penyimpanan browser.
 */
export async function hashPin(pin: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
