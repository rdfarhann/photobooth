import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/dist-e2e/**', '**/test-results/**', '**/playwright-report/**'] },
  ...tseslint.configs.strict,
  { ...reactHooks.configs.flat.recommended, files: ['apps/**/*.{ts,tsx}'] },
  {
    // Paket kamera dan pengolahan foto harus bisa dipakai Electron dan worker, jadi tanpa React.
    files: ['packages/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-dom', 'react/*'], message: 'Jaga paket ini bebas React.' },
          ],
        },
      ],
    },
  },
);
