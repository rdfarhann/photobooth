import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** Mode `satu-file` menghasilkan satu HTML mandiri untuk dibagikan sebagai pratinjau. */
export default defineConfig(({ mode }) => ({
  plugins: mode === 'satu-file' ? [viteSingleFile()] : [],
  server: { port: 5176, strictPort: true },
  preview: { port: 4176, strictPort: true },
}));
