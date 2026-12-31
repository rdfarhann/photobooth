import { chromium, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { begin, finish, keep, linkBooth, stored, toEdit } from './booth-fixture';

test('booth terbuka dan menyelesaikan sesi tanpa internet', async ({ page, context }) => {
  await linkBooth(context);
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.unrouteAll();
  await context.setOffline(true);
  await page.reload();
  await begin(page, 'Strip 4 foto', 'Rol film');
  await toEdit(page);
  await finish(page);
  await expect(page.getByRole('heading', { name: 'Ini strip kalian!' })).toBeVisible();
  const [session] = await stored(page);
  expect(session).toMatchObject({ status: 'done', frame: 'film' });
  expect(Object.keys(session?.files ?? {}).length).toBeGreaterThanOrEqual(5);
  await expect(page.getByRole('img', { name: 'Kode QR ke foto kalian' })).toBeVisible();
  await expect(page.getByText('Internet booth sedang putus.')).toBeVisible();
});

test('halaman yang ditutup di tengah sesi bisa dilanjutkan', async ({ page, context }) => {
  await linkBooth(context);
  await page.goto('/');
  await begin(page);
  await keep(page);
  await expect(page.getByRole('img', { name: 'Foto 2', exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await page.close();

  const next = await context.newPage();
  await next.goto('/');
  await expect(next.getByRole('heading', { name: 'Sesi tadi terputus' })).toBeVisible();
  await next.getByRole('button', { name: 'Lanjutkan' }).click();
  await expect(next.getByText('Foto 3 dari 4')).toBeVisible();
  await next.getByRole('button', { name: 'Ambil foto' }).click();
  await toEdit(next);
  await next.close();

  // Ditinggalkan di layar edit: stripnya tetap dibuat dan disimpan.
  const last = await context.newPage();
  await last.goto('/');
  await last.getByRole('button', { name: 'Bukan sesi kami' }).click();
  await expect.poll(async () => (await stored(last))[0]?.status).toBe('done');
  expect(Object.keys((await stored(last))[0]?.files ?? {}).length).toBeGreaterThanOrEqual(5);
});

test('browser yang dimatikan paksa tidak menghilangkan foto', async ({}, info) => {
  const { launchOptions, baseURL, permissions } = info.project.use;
  const profile = mkdtempSync(join(tmpdir(), 'booth-'));
  const open = async () => {
    const context = await chromium.launchPersistentContext(profile, {
      ...launchOptions,
      baseURL: baseURL ?? '',
      permissions: permissions ?? [],
      viewport: { width: 1366, height: 768 },
    });
    await linkBooth(context);
    const page = await context.newPage();
    await page.goto('/');
    return { context, page };
  };
  const first = await open();
  await begin(first.page);
  await keep(first.page);
  await keep(first.page);
  await expect(first.page.getByRole('img', { name: 'Foto 3', exact: true })).toBeVisible({
    timeout: 20_000,
  });
  const saved = await stored(first.page);
  // Seluruh proses Chrome dihentikan, sama seperti laptop yang mendadak mati.
  const session = await first.context.newCDPSession(first.page);
  const closed = first.context.waitForEvent('close');
  await session.send('Browser.crash').catch(() => undefined);
  await closed;

  const second = await open();
  await expect(second.page.getByRole('heading', { name: 'Sesi tadi terputus' })).toBeVisible();
  const kept = (await stored(second.page))[0]?.files ?? {};
  expect(kept).toEqual(saved[0]?.files);
  await second.page.getByRole('button', { name: 'Lanjutkan' }).click();
  await second.page.getByRole('button', { name: 'Ambil foto' }).click();
  await toEdit(second.page);
  await second.context.close();
});
