import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type * as Contracts from '@photobooth/contracts';
import type * as Imaging from '@photobooth/imaging';
import { expect, test, type Page } from '@playwright/test';
import type * as Fonts from '../src/imaging-client/fonts';

/**
 * Menjaga supaya tampilan strip tidak berubah tanpa disengaja. Setelah perubahan yang memang
 * diinginkan, perbarui acuannya dengan UPDATE_GOLDEN=1 lalu periksa gambarnya.
 */
const folder = fileURLToPath(new URL('./golden/', import.meta.url));
const source = (path: string) =>
  `/@fs/${fileURLToPath(new URL(`../../../${path}`, import.meta.url))
    .replaceAll('\\', '/')
    .replace(/^\//, '')}`;
const MIN_SSIM = 0.98;

interface Case {
  name: string;
  layout: string;
  frame: Imaging.FrameId;
  filter: Imaging.FilterId;
  watermark?: string;
}
const cases: Case[] = [
  { name: 'strip-polos-warna', layout: 'strip-4', frame: 'polos', filter: 'warna' },
  { name: 'strip-tirai-hitam-putih', layout: 'strip-4', frame: 'tirai', filter: 'hitam-putih' },
  { name: 'strip-enamel-sepia', layout: 'strip-3', frame: 'enamel', filter: 'sepia' },
  { name: 'kartu-film-kontras', layout: 'kartu-4', frame: 'film', filter: 'kontras' },
  {
    name: 'kartu-tirai-hangat',
    layout: 'kartu-1',
    frame: 'tirai',
    filter: 'hangat',
    watermark: 'sawostudio',
  },
  {
    name: 'strip-film-pudar',
    layout: 'strip-4',
    frame: 'film',
    filter: 'pudar',
    watermark: 'sawostudio',
  },
];

/** Menggambar pada ukuran cetak dan ukuran pratinjau, lalu membandingkan keduanya. */
function render(page: Page, item: Case, golden: string | null) {
  return page.evaluate(
    async ([c, urls, goldenUrl]) => {
      const imaging = (await import(urls.imaging)) as typeof Imaging;
      const contracts = (await import(urls.contracts)) as typeof Contracts;
      const fonts = (await import(urls.fonts)) as typeof Fonts;
      await fonts.loadFonts(document.fonts);
      const layout = contracts.builtinLayouts.find((l) => l.id === c.layout);
      if (!layout) throw new Error('Susunan tidak ada');
      const template = { ...layout, texts: contracts.defaultTexts(layout.id) };

      // Foto buatan: warna kulit, gradasi, dan tepi tajam.
      const photos = layout.slots.map((_, i) => {
        const canvas = new OffscreenCanvas(1920, 1080);
        const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
        const sky = ctx.createLinearGradient(0, 0, 1920, 1080);
        sky.addColorStop(0, `hsl(${i * 80} 60% 70%)`);
        sky.addColorStop(1, `hsl(${i * 80 + 60} 50% 25%)`);
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, 1920, 1080);
        ctx.fillStyle = '#be8f70';
        ctx.beginPath();
        ctx.arc(700 + i * 120, 480, 230, 0, 7);
        ctx.fill();
        ctx.fillStyle = '#17352f';
        ctx.fillRect(500 + i * 120, 720, 420, 360);
        return canvas.transferToImageBitmap();
      });
      const look = {
        frame: c.frame,
        filter: c.filter,
        watermark: c.watermark,
        variables: { 'event.name': 'Rani & Bagas', 'event.date': '14 Februari 2027' },
      };
      const draw = (scale: number) => {
        const { width, height } = imaging.scaledSize(template.canvas, scale);
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
        imaging.drawTemplate(ctx, template, photos, look, scale);
        return canvas;
      };
      const SCALE = 0.4;
      const { width, height } = imaging.scaledSize(template.canvas, SCALE);
      const gray = (image: CanvasImageSource) => {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, width, height);
        return ctx.getImageData(0, 0, width, height).data;
      };
      /** SSIM rata-rata per kotak 8×8, dihitung per kanal warna. */
      const ssim = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
        let total = 0;
        let count = 0;
        for (let channel = 0; channel < 3; channel++) {
          for (let y = 0; y + 8 <= height; y += 8) {
            for (let x = 0; x + 8 <= width; x += 8) {
              let [sa, sb, saa, sbb, sab] = [0, 0, 0, 0, 0];
              for (let j = 0; j < 64; j++) {
                const at = ((y + (j >> 3)) * width + x + (j & 7)) * 4 + channel;
                const [p, q] = [a[at] ?? 0, b[at] ?? 0];
                sa += p;
                sb += q;
                saa += p * p;
                sbb += q * q;
                sab += p * q;
              }
              const [ma, mb] = [sa / 64, sb / 64];
              const [va, vb, cov] = [saa / 64 - ma * ma, sbb / 64 - mb * mb, sab / 64 - ma * mb];
              total +=
                ((2 * ma * mb + 6.5) * (2 * cov + 58.5)) /
                ((ma * ma + mb * mb + 6.5) * (va + vb + 58.5));
              count += 1;
            }
          }
        }
        return total / count;
      };

      const print = gray(draw(1));
      const preview = draw(SCALE);
      const blob = await preview.convertToBlob({ type: 'image/png' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let toGolden: number | null = null;
      if (goldenUrl) {
        const saved = await createImageBitmap(await (await fetch(goldenUrl)).blob());
        toGolden = ssim(gray(preview), gray(saved));
      }
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return { toPrint: ssim(gray(preview), print), toGolden, png: btoa(binary) };
    },
    [
      item,
      {
        imaging: source('packages/imaging/src/index.ts'),
        contracts: source('packages/contracts/src/index.ts'),
        fonts: '/src/imaging-client/fonts.ts',
      },
      golden,
    ] as const,
  );
}

for (const item of cases) {
  test(`strip acuan: ${item.name}`, async ({ page }) => {
    await page.goto('http://localhost:4180/icon.svg');
    const path = `${folder}${item.name}.png`;
    const update = process.env.UPDATE_GOLDEN !== undefined;
    expect(update || existsSync(path), 'Gambar acuan belum ada').toBe(true);
    const golden = update ? null : `data:image/png;base64,${readFileSync(path, 'base64')}`;
    const result = await render(page, item, golden);
    // Yang dilihat tamu di layar edit sama dengan yang tercetak.
    expect(result.toPrint).toBeGreaterThanOrEqual(MIN_SSIM);
    if (update) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(path, Buffer.from(result.png, 'base64'));
      return;
    }
    expect(result.toGolden).toBeGreaterThanOrEqual(MIN_SSIM);
  });
}
