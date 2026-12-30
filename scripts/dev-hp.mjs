import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';

// Sama dengan `pnpm dev`, ditambah galeri yang bisa dibuka dari HP di Wi-Fi yang sama. Hanya
// halaman galeri yang dibuka ke jaringan; dashboard, booth, dan API tetap khusus laptop ini.
const VIRTUAL = /vethernet|virtual|vmware|wsl|docker|bluetooth|tailscale|zerotier/i;
const found = Object.entries(networkInterfaces())
  .filter(([name]) => !VIRTUAL.test(name))
  .flatMap(([, addresses]) => addresses ?? [])
  .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
  .map((a) => a.address)
  // Alamat rumahan paling mungkin milik Wi-Fi.
  .sort((a, b) => Number(b.startsWith('192.168.')) - Number(a.startsWith('192.168.')));
const address = process.argv[2] ?? found[0];

if (!address) {
  console.error('Alamat Wi-Fi laptop ini tidak ditemukan. Sambungkan ke Wi-Fi, lalu ulangi.');
  process.exit(1);
}
console.log(`Kode QR akan membuka http://${address}:5175`);
if (found.length > 1 && !process.argv[2]) {
  console.log(`Alamat lain di laptop ini: ${found.slice(1).join(', ')}`);
  console.log('Bila HP tidak bisa membukanya: pnpm dev:hp ALAMAT-LAIN');
}
spawn('pnpm dev', {
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, GALLERY_HOST: '0.0.0.0', GALLERY_URL: `http://${address}:5175` },
}).on('exit', (code) => process.exit(code ?? 0));
