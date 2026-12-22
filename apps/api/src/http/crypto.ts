const encoder = new TextEncoder();

export async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

/** 256 bit acak dalam base64url. */
export function randomToken(prefix = ''): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const base64 = btoa(String.fromCharCode(...bytes));
  return prefix + base64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Panjang alfabet harus 32 supaya setiap karakter punya peluang yang sama. */
export function randomCode(alphabet: string, length: number): string {
  if (alphabet.length !== 32) throw new Error('Alfabet harus 32 karakter');
  return Array.from(
    crypto.getRandomValues(new Uint8Array(length)),
    (byte) => alphabet[byte % 32],
  ).join('');
}
