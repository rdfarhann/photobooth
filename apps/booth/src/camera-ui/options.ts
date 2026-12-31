/** Pengaturan per laptop, karena bergantung pada kameranya. Keduanya menyala dari awal. */
const option = (key: string) => ({
  on: () => localStorage.getItem(key) !== 'off',
  set: (on: boolean) => {
    localStorage.setItem(key, on ? 'on' : 'off');
  },
});

/** Kamera tampil seperti cermin. Foto hasil selalu searah dengan yang terlihat di layar. */
export const mirror = option('booth.mirror');
/** Kotak dan garis tengah saat tamu bersiap. Tidak ikut tercetak. */
export const guide = option('booth.guide');
