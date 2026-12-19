import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  resolve: {
    alias: Object.fromEntries(
      ['core', 'github'].map((pkg) => [
        '@oss-signal/' + pkg,
        fileURLToPath(new URL('./packages/' + pkg + '/src/index.ts', import.meta.url)),
      ]),
    ),
  },
  test: { include: ['packages/*/test/**/*.test.ts'] },
});
