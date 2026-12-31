import type { SessionRecord } from '../session-store/store';

const KEY = 'booth.printer';
/** Booth tanpa printer menyembunyikan tombol Cetak dari tamu. */
export const printerOn = () => localStorage.getItem(KEY) !== 'off';
export const setPrinter = (on: boolean) => {
  localStorage.setItem(KEY, on ? 'on' : 'off');
};

/**
 * Mencetak satu gambar pada ukuran aslinya, tanpa bagian halaman yang lain. Chrome menampilkan
 * jendela cetak, kecuali dibuka dengan `--kiosk-printing`. Selesai setelah jendelanya ditutup.
 */
export function printStrip(
  url: string,
  canvas: SessionRecord['template']['canvas'],
): Promise<void> {
  const inches = (pixels: number) => `${pixels / canvas.dpi}in`;
  const frame = document.createElement('iframe');
  frame.style.display = 'none';
  frame.srcdoc = `<style>@page{size:${inches(canvas.width)} ${inches(canvas.height)};margin:0}
    body{margin:0}img{display:block;width:100vw}</style><img src="${url}">`;
  return new Promise((resolve) => {
    frame.onload = () => {
      const page = frame.contentWindow;
      page?.addEventListener('afterprint', () => {
        frame.remove();
        resolve();
      });
      page?.print();
    };
    document.body.append(frame);
  });
}
