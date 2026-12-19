import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  clean: true,
  // Bundle the local workspace packages (TypeScript source) but keep
  // third-party packages (commander, octokit) as runtime imports.
  noExternal: [/@oss-signal\//],
  banner: { js: '#!/usr/bin/env node' },
});
