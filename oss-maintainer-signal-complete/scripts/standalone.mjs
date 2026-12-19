import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = resolve('packages/web/dist');
let html = await readFile(resolve(root, 'index.html'), 'utf8');
const js = html.match(/<script [^>]*src="([^"]+)"[^>]*><\/script>/);
const css = html.match(/<link [^>]*href="([^"]+\.css)"[^>]*>/);
if (!js || !css) throw Error('Expected one JS bundle and stylesheet.');
const read = (asset) => readFile(resolve(root, asset.replace(/^\//, '')), 'utf8');
const code = await read(js[1]),
  style = await read(css[1]);
html = html
  .replace(js[0], '')
  .replace(css[0], () => '<style>' + style + '</style>')
  .replace(
    '</body>',
    () => '<script type="module">' + code.replace(/<\/script/gi, '<\\/script') + '</script></body>',
  );
const dependencies = [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/geist',
  'commander',
];
const notices = await Promise.all(
  dependencies.map(async (pkg) => {
    const license = await readFile(resolve('node_modules', pkg, 'LICENSE'), 'utf8');
    return pkg + '\n' + license.trim();
  }),
);
const licenses = notices.join('\n\n') + '\n';
await writeFile('docs/Third-Party-Notices.txt', licenses);
const embedded = licenses.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
html = html.replace(
  '</body>',
  () => '<pre hidden id="third-party-notices">' + embedded + '</pre></body>',
);
await writeFile('Dashboard.html', html);
