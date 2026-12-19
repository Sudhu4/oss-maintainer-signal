#!/usr/bin/env node
import { Command, InvalidArgumentError } from 'commander';
import { computeSignals, exampleSnapshot, signalWeights, signals } from '@oss-signal/core';
import { collectRepo, parseRepository } from '@oss-signal/github';
import { formatReport } from './format';

function positiveInt(value: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 36500)
    throw new InvalidArgumentError('expected 1 to 36500 days');
  return n;
}

const program = new Command();

program
  .name('oss-signal')
  .description('Analyze OSS maintainer burnout and capacity signals for a GitHub repository.')
  .version('0.1.0');

program
  .command('analyze')
  .description('Collect and score a repository.')
  .argument('<repo>', 'repository in owner/name form (e.g. sveltejs/svelte)')
  .option('-t, --token <token>', 'GitHub token (or set GITHUB_TOKEN)')
  .option('-w, --window <days>', 'analysis window in days', positiveInt, 90)
  .option('-s, --signals <ids>', 'comma-separated signal ids to compute')
  .option('--demo', 'use a synthetic snapshot without network access')
  .option('--json', 'print the full report as JSON')
  .action(async (repoArg: string, opts: Record<string, unknown>) => {
    try {
      const { owner, name } = parseRepository(repoArg);
      const windowDays = opts.window as number;
      const only =
        opts.signals !== undefined
          ? String(opts.signals)
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;

      if (only && (!only.length || only.some((id) => !signals.some((s) => s.id === id))))
        throw Error('Invalid --signals. Run oss-signal signals for available IDs.');
      const snapshot = opts.demo
        ? exampleSnapshot({ owner, name }, 30, windowDays)
        : (await collectRepo(owner, name, { token: opts.token as string | undefined, windowDays }))
            .snapshot;
      if (opts.demo) snapshot.notes = ['Synthetic example. No GitHub data collected.'];
      const report = computeSignals(snapshot, { windowDays, only });

      if (opts.json) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      } else {
        process.stdout.write(
          `${formatReport(report, Boolean(process.stdout.isTTY) && !process.env.NO_COLOR)}\n`,
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`oss-signal: ${message}\n`);
      process.exitCode = 1;
    }
  });

program
  .command('signals')
  .description('List the available signals.')
  .action(() => {
    for (const signal of signals) {
      const weight = signalWeights[signal.id] ?? 0;
      process.stdout.write(`${signal.id.padEnd(26)} weight=${(weight * 100).toFixed(0)}%\n`);
    }
  });

await program.parseAsync(process.argv);
