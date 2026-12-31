import { useSyncExternalStore } from 'react';

const id = {
  other: 'English',
  ready: 'Siap bergaya?',
  lead: 'Masuk ke bilik, tutup tirainya, lalu bergaya. Hasilnya langsung jadi.',
  demo: 'Mode coba: foto tidak disimpan dan dihapus setelah sesi selesai.',
  start: 'Mulai foto',
  operator: 'Operator',
  closed: 'Booth istirahat dulu',
  closedFor: {
    full: 'Jatah sesi event ini sudah habis. Silakan hubungi operator.',
    expired: 'Masa aktif booth ini sudah habis. Silakan hubungi operator.',
    suspended: 'Booth ini sedang tidak aktif. Silakan hubungi operator.',
    offline: 'Booth ini perlu tersambung ke internet dulu. Silakan hubungi operator.',
  },
  revoked: 'Booth ini perlu dihubungkan lagi. Silakan hubungi operator.',
  layout: 'Susunan foto',
  chooseLayout: 'Pilih susunan foto',
  beforeStart: 'Sebelum mulai',
  consentKeep: (days: number) =>
    `Foto kalian disimpan secara online selama ${days} hari, lalu dihapus otomatis.`,
  consentHelp:
    'Kalian dapat kode QR untuk membuka atau menghapusnya dari HP. Yang bisa melihat hanya penyelenggara dan orang yang punya tautannya.',
  consentKids: 'Untuk anak-anak, minta izin orang tuanya dulu.',
  consentDemo: 'Booth ini belum terhubung ke event, jadi fotonya tidak disimpan.',
  gallery: 'Foto boleh tampil di galeri bersama event ini',
  agree: 'Setuju, mulai',
  back: 'Kembali',
  lens: 'Lihat ke lensa',
  photoOf: (n: number, total: number) => `Foto ${n} dari ${total}`,
  photo: (n: number) => `Foto ${n}`,
  retaking: (n: number) => `Mengulang foto ${n}`,
  cancel: 'Batal',
  composing: 'Menyusun foto…',
  stopped: 'Sesi terhenti',
  stoppedHelp: 'Foto terakhir gagal diambil. Pastikan gambar kamera muncul, lalu lanjutkan.',
  resume: 'Lanjutkan',
  chooseFrame: 'Pilih frame',
  chooseFilter: 'Pilih warna film',
  frames: { polos: 'Polos', tirai: 'Tirai', enamel: 'Enamel', film: 'Rol film' },
  filters: {
    warna: 'Warna',
    'hitam-putih': 'Hitam putih',
    sepia: 'Sepia',
    kontras: 'Kontras',
    hangat: 'Hangat',
    pudar: 'Pudar',
  },
  makeStrip: (card: boolean): string => (card ? 'Jadikan kartu' : 'Jadikan strip'),
  preview: 'Pratinjau hasil',
  useFrame: 'Pakai frame ini',
  getReady: 'Atur gaya kalian dulu',
  shoot: 'Ambil foto',
  retake: 'Ulang foto',
  nextPhoto: (n: number) => `Lanjut foto ${n}`,
  nextFilter: 'Lanjut pilih warna',
  adjust: 'Geser atau zoom foto',
  adjustPhoto: (n: number) => `Atur foto ${n}`,
  adjustArea: 'Geser foto dengan jari, mouse, atau tombol panah',
  adjustHelp: (many: boolean): string =>
    many
      ? 'Geser fotonya langsung. Tekan foto lain di strip untuk mengaturnya.'
      : 'Geser fotonya langsung, atau perbesar dengan zoom.',
  zoom: 'Zoom',
  adjustReset: 'Posisi awal',
  adjustDone: 'Simpan posisi',
  print: 'Cetak',
  printing: 'Mencetak…',
  check: 'Sudah pas?',
  reviewAlt: (n: number) => `Hasil foto ${n}`,
  timeLeft: 'Sisa waktu',
  sessionTime: (minutes: number) =>
    `Waktu kalian ${minutes} menit, dari memilih frame sampai memilih warna. Selama waktunya cukup, foto boleh diulang sesuka kalian.`,
  autoFinish: (s: number) => `Selesai otomatis dalam ${s} detik`,
  composeFailed: 'Hasilnya gagal dibuat. Fotonya masih ada, coba tekan sekali lagi.',
  result: (card: boolean): string => (card ? 'Ini kartu kalian!' : 'Ini strip kalian!'),
  resultAlt: 'Hasil foto kalian',
  save: 'Simpan sebelum pergi',
  saveHelp: 'Hasilnya siap cetak. Setelah layar kembali ke awal, fotonya dihapus.',
  scan: 'Pindai untuk simpan ke HP',
  qrLabel: 'Kode QR ke foto kalian',
  sending: 'Foto sedang dikirim. QR-nya sudah bisa dipindai.',
  sent: 'Foto sudah siap dibuka di HP.',
  waiting:
    'Internet booth sedang putus. Pindai dan simpan tautannya; fotonya muncul setelah tersambung lagi.',
  notSent: 'Foto ini belum bisa dikirim. Minta bantuan operator untuk mengambilnya.',
  download: (card: boolean): string => (card ? 'Unduh kartu' : 'Unduh strip'),
  backIn: (s: number) => `Kembali ke awal dalam ${s} detik`,
  addTime: (s: number) => `Tambah ${s} detik`,
  done: 'Selesai',
  again: 'Foto lagi',
  interrupted: 'Sesi tadi terputus',
  interruptedHelp: 'Fotonya masih tersimpan. Kalau ini sesi kalian, lanjutkan dari foto terakhir.',
  interruptedNo: 'Bukan sesi kami',
};
type Texts = typeof id;

const en: Texts = {
  other: 'Bahasa Indonesia',
  ready: 'Ready to pose?',
  lead: 'Step in, close the curtain, and strike a pose. Your photos are ready right away.',
  demo: 'Demo mode: photos are not saved and are deleted after the session.',
  start: 'Start',
  operator: 'Operator',
  closed: 'The booth is taking a break',
  closedFor: {
    full: 'This event has used all its sessions. Please ask the operator.',
    expired: 'This booth is no longer active. Please ask the operator.',
    suspended: 'This booth is not active right now. Please ask the operator.',
    offline: 'This booth needs to go online first. Please ask the operator.',
  },
  revoked: 'This booth needs to be connected again. Please ask the operator.',
  layout: 'Photo layout',
  chooseLayout: 'Choose a layout',
  beforeStart: 'Before you start',
  consentKeep: (days) =>
    `Your photos are stored online for ${days} days, then they are deleted automatically.`,
  consentHelp:
    'You get a QR code to open or delete them on your phone. Only the host and people with your link can see them.',
  consentKids: 'For children, please ask their parents first.',
  consentDemo: 'This booth is not connected to an event, so photos are not saved.',
  gallery: 'My photos may appear in this event’s shared gallery',
  agree: 'Agree and start',
  back: 'Back',
  lens: 'Look at the lens',
  photoOf: (n, total) => `Photo ${n} of ${total}`,
  photo: (n) => `Photo ${n}`,
  retaking: (n) => `Retaking photo ${n}`,
  cancel: 'Cancel',
  composing: 'Putting it together…',
  stopped: 'Session paused',
  stoppedHelp: 'The last photo failed. Check that the camera picture shows, then continue.',
  resume: 'Continue',
  chooseFrame: 'Choose a frame',
  chooseFilter: 'Choose a film look',
  frames: { polos: 'Plain', tirai: 'Curtain', enamel: 'Enamel', film: 'Film roll' },
  filters: {
    warna: 'Color',
    'hitam-putih': 'Black & white',
    sepia: 'Sepia',
    kontras: 'Contrast',
    hangat: 'Warm',
    pudar: 'Faded',
  },
  makeStrip: (card) => (card ? 'Make my card' : 'Make my strip'),
  preview: 'Preview',
  useFrame: 'Use this frame',
  getReady: 'Strike your pose first',
  shoot: 'Take photo',
  retake: 'Retake',
  nextPhoto: (n) => `Next: photo ${n}`,
  nextFilter: 'Next: film look',
  adjust: 'Move or zoom photos',
  adjustPhoto: (n) => `Adjust photo ${n}`,
  adjustArea: 'Move the photo with your finger, mouse, or arrow keys',
  adjustHelp: (many) =>
    many
      ? 'Drag the photo. Tap another photo on the strip to adjust it.'
      : 'Drag the photo, or use zoom to enlarge it.',
  zoom: 'Zoom',
  adjustReset: 'Reset',
  adjustDone: 'Save position',
  print: 'Print',
  printing: 'Printing…',
  check: 'Happy with it?',
  reviewAlt: (n) => `Photo ${n} result`,
  timeLeft: 'Time left',
  sessionTime: (minutes) =>
    `You have ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, from choosing a frame to choosing the film look. Retake photos as often as you like while there is time.`,
  autoFinish: (s) => `Finishing automatically in ${s} seconds`,
  composeFailed: 'That did not work. Your photos are safe, please try once more.',
  result: (card) => (card ? 'Here is your card!' : 'Here is your strip!'),
  resultAlt: 'Your finished photos',
  save: 'Save it before you go',
  saveHelp: 'It is ready to print. It is deleted when the screen goes back to the start.',
  scan: 'Scan to save it to your phone',
  qrLabel: 'QR code to your photos',
  sending: 'Your photos are being sent. You can scan the code now.',
  sent: 'Your photos are ready to open on your phone.',
  waiting:
    'The booth is offline. Scan and keep the link; your photos appear once it is back online.',
  notSent: 'These photos could not be sent. Please ask the operator for help.',
  download: (card) => (card ? 'Download card' : 'Download strip'),
  backIn: (s) => `Back to start in ${s} seconds`,
  addTime: (s) => `Add ${s} seconds`,
  done: 'Done',
  again: 'Take another',
  interrupted: 'The last session was interrupted',
  interruptedHelp: 'The photos are safe. If this was your session, continue from the last photo.',
  interruptedNo: 'Not our session',
};

let current: 'id' | 'en' = 'id';
const listeners = new Set<() => void>();

export function setLanguage(next: 'id' | 'en') {
  current = next;
  document.documentElement.lang = next;
  listeners.forEach((notify) => {
    notify();
  });
}
export const toggleLanguage = () => {
  setLanguage(current === 'id' ? 'en' : 'id');
};

/** Teks untuk tamu. Layar operator selalu memakai Bahasa Indonesia. */
export function useTexts(): Texts {
  const language = useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => current,
  );
  return language === 'id' ? id : en;
}
