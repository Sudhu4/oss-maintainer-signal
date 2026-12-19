#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { open } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { Command, InvalidArgumentError } from 'commander';
import { computeSignals, exampleSnapshot } from '@oss-signal/core';
import { collectRepo, parseRepository } from '@oss-signal/github';

interface PipelineOptions {
  input: string;
  output: string;
  window: number;
  token?: string;
  demo?: boolean;
  concurrency: number;
}

function positiveInt(value: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 36500)
    throw new InvalidArgumentError('expected an integer from 1 to 36500');
  return n;
}

function parseRepos(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

async function readRepos(input: string): Promise<string[]> {
  if (input === '-') return parseRepos(await readStdin());
  return parseRepos(readFileSync(input, 'utf8'));
}

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = '';
    const rl = createInterface({ input: process.stdin });
    rl.on('line', (line) => {
      text += `${line}\n`;
    });
    rl.on('close', () => resolve(text));
    rl.on('error', reject);
  });
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (;;) {
      const i = index++;
      if (i >= items.length) return;
      await fn(items[i]);
    }
  });
  await Promise.all(workers);
}

async function runPipeline(repos: string[], opts: PipelineOptions): Promise<void> {
  const output = opts.output === '-' ? null : await open(opts.output, 'wx');
  let writing = Promise.resolve();
  let failed = false;
  let done = 0;
  const total = repos.length;

  await mapWithConcurrency(repos, Math.min(8, opts.concurrency), async (repo) => {
    let row: unknown;
    try {
      const { owner, name } = parseRepository(repo);
      const snapshot = opts.demo
        ? exampleSnapshot({ owner, name }, 30, opts.window)
        : (await collectRepo(owner, name, { token: opts.token, windowDays: opts.window })).snapshot;
      if (opts.demo) snapshot.notes = ['Synthetic example. No GitHub data collected.'];
      const report = computeSignals(snapshot, { windowDays: opts.window });
      row = { ok: true, repo, report };
    } catch (err) {
      failed = true;
      row = { ok: false, repo, error: err instanceof Error ? err.message : String(err) };
    } finally {
      done += 1;
      process.stderr.write(`\r[${done}/${total}] ${repo}${' '.repeat(Math.max(0, 24 - repo.length))}`);
    }
    const line = JSON.stringify(row) + '\n';
    writing = writing.then(() =>
      output
        ? output.writeFile(line)
        : new Promise<void>((resolve, reject) =>
            process.stdout.write(line, (err) => (err ? reject(err) : resolve())),
          ),
    );
    await writing.catch(() => {
      /* propagate the first error after workers finish */
    });
  });

  process.stderr.write('\n');
  try {
    await writing;
  } finally {
    await output?.close();
  }
  if (failed) process.exitCode = 2;
}

const program = new Command();

program
  .name('oss-signal-pipeline')
  .description('Batch-collect repositories and emit signal reports as JSONL.')
  .version('0.1.0')
  .requiredOption('-i, --input <path>', 'file with one repo per line, or "-" for stdin')
  .option('-o, --output <path>', 'output JSONL path, or "-" for stdout', '-')
  .option('-w, --window <days>', 'analysis window in days', positiveInt, 90)
  .option('-t, --token <token>', 'GitHub token (or set GITHUB_TOKEN)')
  .option('--demo', 'use synthetic snapshots without network access')
  .option('-c, --concurrency <n>', 'repositories collected concurrently', positiveInt, 3);

program.action(async (opts: PipelineOptions) => {
  try {
    const repos = await readRepos(opts.input);
    if (repos.length === 0) {
      process.stderr.write('No repositories to process.\n');
      process.exitCode = 1;
      return;
    }
    await runPipeline(repos, opts);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`oss-signal-pipeline: ${message}\n`);
    process.exitCode = 1;
  }
});

await program.parseAsync(process.argv);
