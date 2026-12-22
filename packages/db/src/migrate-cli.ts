import { migratePostgresUrl } from './node';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Isi DATABASE_URL dengan alamat database tujuan.');
  process.exit(1);
}
await migratePostgresUrl(url);
console.log(`Migrasi selesai: ${new URL(url).host}`);
