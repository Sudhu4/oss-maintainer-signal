import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { chmod } from 'node:fs/promises';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
for (const pkg of process.argv.length > 2
  ? process.argv.slice(2)
  : ['cli', 'pipeline', 'core', 'github']) {
  const outfile = 'packages/' + pkg + '/dist/index.js';
  await build({
    entryPoints: ['packages/' + pkg + '/src/index.ts'],
    outfile,
    banner: {
      js: "import {createRequire as __makeRequire} from 'node:module';const require=__makeRequire(import.meta.url);",
    },
    platform: 'node',
    format: 'esm',
    target: 'node22',
    bundle: true,
    logLevel: 'info',
    tsconfig: 'tsconfig.base.json',
    legalComments: 'eof',
  });
  if (['cli', 'pipeline'].includes(pkg)) await chmod(outfile, 0o755);
}
