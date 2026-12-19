import { localAnalysis } from './server.ts';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  base: './',
  plugins: [localAnalysis()],
  resolve: {
    alias: Object.fromEntries(
      ['core', 'github'].map((pkg) => [
        '@oss-signal/' + pkg,
        fileURLToPath(new URL('../' + pkg + '/src/index.ts', import.meta.url)),
      ]),
    ),
  },
  build: { assetsInlineLimit: 200000, modulePreload: false },
  server: { host: '127.0.0.1' },
});
