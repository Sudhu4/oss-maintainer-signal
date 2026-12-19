import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeSignals, exampleSnapshot } from '../packages/core/dist/index.js';
import { parseRepository } from '../packages/github/dist/index.js';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const run = (pkg, args, input = '', status = 0) => {
  const result = spawnSync(process.execPath, ['packages/' + pkg + '/dist/index.js', ...args], {
    encoding: 'utf8',
    input,
    timeout: 15000,
    env: { ...process.env, GITHUB_TOKEN: '', GH_TOKEN: '' },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, status, result.stderr);
  return result;
};
const target = 'northstar/orbit-ui';
const analyze = ['analyze', target, '--demo'];
assert.equal(run('cli', ['signals']).stdout.trim().split(/\r?\n/).length, 8);
const report = JSON.parse(run('cli', [...analyze, '--json']).stdout);
assert.ok(run('cli', analyze).stdout.includes('Capacity risk: ' + report.composite.score + ' / 100'));
assert.equal(report.synthetic, true);
assert.equal(report.scoringVersion, 3);
assert.equal(report.partial, false);
assert.equal(report.composite.score, 54);
assert.equal(report.signals.length, 8);
assert.deepEqual(report.composite, computeSignals(exampleSnapshot(parseRepository(target))).composite);
const single = JSON.parse(run('cli', [...analyze, '--signals', 'workload', '--json']).stdout);
assert.equal(single.composite.breakdown[0].weight, 100);
assert.equal(single.signals.length, 1);
assert.match(run('cli', [...analyze, '--signals', 'bad'], '', 1).stderr, /Invalid --signals/);
const batch = ['--input', '-', '--demo'];
const result = run('pipeline', batch, '# Examples\n' + target + '\ninvalid\norg/second\n', 2);
const rows = result.stdout
  .trim()
  .split(/\r?\n/)
  .map((s) => JSON.parse(s));
assert.equal(rows.length, 3);
assert.equal(rows.filter((row) => row.ok).length, 2);
assert.equal(rows.find((row) => !row.ok).repo, 'invalid');
assert.deepEqual(rows.find((row) => row.repo === target).report, report);
assert.match(result.stderr, /\[3\/3\]/);
assert.match(run('pipeline', batch, '# nothing here\n', 1).stderr, /No repositories/);
const temp = mkdtempSync(join(tmpdir(), 'oss-signal-smoke-'));
try {
  const output = join(temp, 'reports.jsonl');
  const args = [...batch, '--output', output];
  run('pipeline', args, target + '\norg/second');
  const saved = readFileSync(output, 'utf8');
  assert.equal(saved.trim().split(/\r?\n/).length, 2);
  assert.match(run('pipeline', args, target, 1).stderr, /EEXIST/);
  assert.equal(readFileSync(output, 'utf8'), saved);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
const html = readFileSync('Dashboard.html', 'utf8');
assert.match(html, /<script type="module">/);
assert.match(html, /Signal breakdown/);
assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+stylesheet|https?:\/\/fonts\./);
console.log(
  'Smoke checks passed for the packaged libraries, CLI, JSONL pipeline, file protection and standalone dashboard.',
);
