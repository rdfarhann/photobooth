import { builtinLayouts, defaultTexts, type BoothConfig } from '@photobooth/contracts';
import { expect, type BrowserContext, type Page } from '@playwright/test';

type Event = NonNullable<BoothConfig['event']>;

export const linkedConfig = (
  changes: Partial<BoothConfig['limits']> = {},
  event: Partial<Event> = {},
  access: Partial<BoothConfig['access']> = {},
): BoothConfig => ({
  booth: { id: '00000000-0000-4000-8000-000000000001', name: 'Meja depan' },
  event: {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'Rani & Bagas',
    startsAt: '2027-02-14T02:00:00.000Z',
    endsAt: '2027-02-14T10:00:00.000Z',
    timezone: 'Asia/Jakarta',
    retentionDays: 30,
    sessionLimit: 'retakes',
    sessionMinutes: 3,
    maxRetakes: 1,
    shareRawPhotos: true,
    branding: {},
    status: 'live',
    tier: 'paid',
    kind: 'event',
    photoAgain: true,
    plan: null,
    requestedPlan: null,
    templateIds: [],
    ...event,
  },
  templates: builtinLayouts.map((layout, i) => ({
    id: `00000000-0000-4000-8000-00000000001${i}`,
    name: layout.name,
    version: 1,
    layout,
    texts: defaultTexts(layout.id),
    frame: null,
  })),
  limits: { maxSessions: null, sessionsUsed: 0, watermark: false, limitedUntil: null, ...changes },
  access: {
    suspended: false,
    until: null,
    paidUntil: null,
    offlineDays: null,
    serverTime: new Date().toISOString(),
    ...access,
  },
  galleryUrl: 'https://foto.contoh.test',
});

/** Booth yang sudah terhubung, dengan server tiruan. PIN: 2468. */
export async function linkBooth(context: BrowserContext, config = linkedConfig()) {
  await context.route('**/v1/booth/config', (route) => route.fulfill({ json: config }));
  await context.route('**/v1/booth/heartbeat', (route) => route.fulfill({ status: 204 }));
  await context.route('**/v1/booth/deletions', (route) =>
    route.fulfill({ json: { sessionIds: [] } }),
  );
  // Pengiriman diuji lengkap bersama API sungguhan di tes dashboard; di sini server selalu sibuk.
  await context.route('**/v1/booth/sessions', (route) => route.fulfill({ status: 503 }));
  await context.addInitScript(
    (saved) => {
      if (localStorage.getItem('booth.link')) return;
      // SHA-256 dari "garam:2468".
      localStorage.setItem('booth.link', JSON.stringify(saved));
    },
    {
      token: 'booth_uji',
      salt: 'garam',
      pinHash: await hash('garam:2468'),
      config,
      clock: { server: Date.now(), local: Date.now(), seen: Date.now() },
    },
  );
}

async function hash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Buffer.from(digest).toString('hex');
}

/** Dari layar pembuka sampai hitungan pertama. */
export async function begin(page: Page, layout?: string, frame?: string) {
  await page.getByRole('button', { name: 'Mulai foto' }).click();
  if (layout) await page.getByRole('radio', { name: layout }).check();
  await page.getByRole('button', { name: 'Setuju, mulai' }).click();
  await shoot(page, frame);
}

/** Dari layar pilih frame sampai hitungan pertama. */
export async function shoot(page: Page, frame?: string) {
  if (frame) await page.getByRole('radio', { name: frame }).check();
  await page.getByRole('button', { name: 'Pakai frame ini' }).click();
  await page.getByRole('button', { name: 'Ambil foto' }).click();
}

/** Menyelesaikan layar edit untuk strip maupun kartu. */
export const finish = (page: Page) => page.getByRole('button', { name: /^Jadikan/ }).click();

/** “Lanjut foto 2”, sampai “Lanjut pilih warna”. */
export const NEXT = /^Lanjut (foto|pilih)/;
export const keep = (page: Page) =>
  page.getByRole('button', { name: NEXT }).click({ timeout: 15_000 });

/** Memakai setiap foto yang ditawarkan sampai layar edit terbuka. */
export async function toEdit(page: Page) {
  const use = page.getByRole('button', { name: NEXT });
  const edit = page.getByRole('heading', { name: 'Pilih warna film' });
  while (!(await edit.isVisible())) {
    await expect(use.or(edit)).toBeVisible({ timeout: 30_000 });
    if (await use.isVisible()) await use.click();
  }
  await expect(page.getByRole('heading', { name: 'Pilih warna film' })).toBeVisible({
    timeout: 30_000,
  });
}

export interface StoredSession {
  id: string;
  status: string;
  frame: string;
  filter: string;
  files: Record<string, number>;
}

/** Isi penyimpanan booth, dibaca langsung dari IndexedDB. */
export const stored = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sawostudio-booth');
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(new Error('IndexedDB'));
      };
    });
    const all = <T>(table: string) =>
      new Promise<T[]>((resolve) => {
        const request = db.transaction(table).objectStore(table).getAll();
        request.onsuccess = () => {
          resolve(request.result as T[]);
        };
      });
    const sessions = await all<StoredSession>('sessions');
    const files = await all<{ sessionId: string; name: string; blob: Blob }>('files');
    db.close();
    return sessions.map((s) => ({
      id: s.id,
      status: s.status,
      frame: s.frame,
      filter: s.filter,
      files: Object.fromEntries(
        files.filter((f) => f.sessionId === s.id).map((f) => [f.name, f.blob.size]),
      ),
    }));
  });
