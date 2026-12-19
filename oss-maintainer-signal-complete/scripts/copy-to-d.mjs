import { copyFileSync, constants, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const file = fileURLToPath(import.meta.url);
const root = dirname(dirname(file));
const items = [
  '.editorconfig',
  '.gitignore',
  '.github/workflows/ci.yml',
  'LICENSE',
  'README.md',
  'docs',
  'Dashboard.html',
  'Copy-to-D.cmd',
  'package.json',
  'package-lock.json',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'tsconfig.json',
  'vitest.config.ts',
  'scripts',
  'packages',
];
export function copyRelease(to) {
  const destination = resolve(to);
  const fileList = [];
  function list(path) {
    const source = join(root, path);
    const st = lstatSync(source);
    if (st.isSymbolicLink()) throw Error('Cannot include a link in the distribution: ' + path);
    if (st.isFile()) {
      fileList.push(path);
      return;
    }
    for (const item of readdirSync(source)) {
      if (
        /^(node_modules|coverage|\.git|\.env.*|\.vite|\.npmrc|\.cache|.*\.log|.*\.tsbuildinfo|.*\.jsonl)$/i.test(
          item,
        )
      )
        continue;
      list(join(path, item));
    }
  }
  for (const item of items) list(item);
  for (const pkg of ['cli', 'pipeline', 'core', 'github'])
    lstatSync(join(root, 'packages', pkg, 'dist', 'index.js'));
  // Exclusive creation prevents merging into an older project or replacing user files.
  mkdirSync(destination);
  for (const path of fileList) {
    const from = join(root, path),
      target = join(destination, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(from, target, constants.COPYFILE_EXCL);
    if (!readFileSync(from).equals(readFileSync(target)))
      throw Error('Copy verification failed for ' + path);
  }
  console.log('Copied and verified ' + fileList.length + ' files in ' + destination);
}
if (process.argv[1] && resolve(process.argv[1]) === file) {
  try {
    mkdirSync('D:/PROJECT', { recursive: true });
    copyRelease('D:/PROJECT/oss-maintainer-signal-complete');
    console.log('Open Dashboard.html in the new folder to begin.');
  } catch (e) {
    console.error(
      e.code === 'EEXIST' ? 'Destination already exists. No files were replaced.' : e.message,
    );
    process.exitCode = 1;
  }
}
