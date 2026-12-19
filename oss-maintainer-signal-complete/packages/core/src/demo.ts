import type { RepoSnapshot, RepositoryRef } from './types';
import { computeSignals } from './engine';

export const exampleRepo = { owner: 'northstar', name: 'orbit-ui' };
const day = 86_400_000;
const end = Date.parse('2026-12-18T12:00:00Z');
// Synthetic observations deliberately use the same eight functions as GitHub reports.
export function exampleSnapshot(
  repo: RepositoryRef = exampleRepo,
  step = 30,
  windowDays = 90,
): RepoSnapshot {
  const now = end - (30 - step) * 3 * day;
  const iso = (age: number) => new Date(now - age * day).toISOString();
  const wave =
    [
      2, 3, 4, 3, 2, 2, 4, 6, 8, 7, 6, 6, 7, 9, 10, 9, 7, 6, 7, 8, 10, 12, 13, 11, 10, 9, 10, 11, 13, 14,
      13,
    ][step] ?? 13;
  const open = wave * 2 + 7;
  const people = Array.from({ length: 12 }, (_, i) => 'author-' + i);
  const commits = Array.from({ length: 200 }, (_, i) => {
    const author = i < 30 + wave * 5 ? people[0] : people[1 + (i % 11)];
    const age = 1 + ((i * 13) % 86);
    return { sha: 'sample-' + i, author, authoredAt: iso(age - (i % 6 === 0 ? 0.46 : 0)) };
  }).filter((c) => Date.parse(c.authoredAt) >= now - windowDays * day);
  const complete = (count: number) => ({ analyzed: count, total: count });
  return {
    synthetic: true,
    coverage: {
      commits: complete(commits.length),
      issues: complete(open + 20),
      prs: complete(wave + 4),
    },
    repo,
    collectedAt: iso(0),
    windowDays,
    commits,
    contributors: people.map((login, i) => ({
      login,
      isMaintainer: i < 3,
      contributions: commits.filter((c) => c.author === login).length,
    })),
    issues: Array.from({ length: open + 20 }, (_, i) => ({
      number: i + 1,
      author: 'guest',
      state: i < open ? 'open' : 'closed',
      comments: i < wave + 3 ? 0 : 2,
      assigned: i >= wave + 6,
      maintainerReplied: i >= wave + 3,
      createdAt: iso(i < open ? 3 + i : 3 + wave + (i % 5)),
      closedAt: i < open ? null : iso(2),
    })),
    pullRequests: Array.from({ length: wave + 4 }, (_, i) => ({
      number: 100 + i,
      author: 'guest',
      state: 'open',
      reviews: i < Math.ceil(wave / 2) ? 0 : 1,
      createdAt: iso(i < Math.floor(wave / 2) ? 35 + i : 2 + i),
    })),
  };
}
export function exampleHistory() {
  return Array.from({ length: 31 }, (_, i) => computeSignals(exampleSnapshot(exampleRepo, i)));
}
