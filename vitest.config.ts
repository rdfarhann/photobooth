import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Di Postgres sungguhan, role dipakai bersama semua database tes, jadi file berjalan bergantian.
    fileParallelism: !process.env.TEST_DATABASE_URL,
    include: ['packages/**/*.test.ts', 'apps/*/{src,test}/**/*.test.ts'],
  },
});
