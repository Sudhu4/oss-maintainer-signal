import { describe, expect, it } from 'vitest';
import { computeSignals } from '../src';
import { iso, makeSnapshot } from './helpers';

const repo = { owner: 'example', name: 'test' };
function fixture(counts: number[]) {
  return makeSnapshot({
    repo,
    commits: counts.flatMap((count, author) =>
      Array.from({ length: count }, (_, i) => ({
        sha: `${author}-${i}`,
        author: `author-${author}`,
        authoredAt: iso(-1),
      })),
    ),
  });
}

describe('scoring verification v1 cases', () => {
  it.each([
    { counts: [40, 30, 20, 10], bus: 2, top: 40 },
    { counts: [50, 30, 20], bus: 1, top: 50 },
    { counts: [20, 20, 20, 20, 20], bus: 3, top: 20 },
    { counts: [100], bus: 1, top: 100 },
  ])('matches the agreed bus and top share for $counts', ({ counts, bus, top }) => {
    const report = computeSignals(fixture(counts));
    expect(report.signals.find((s) => s.id === 'bus-factor')?.value).toBe(bus);
    expect(report.signals.find((s) => s.id === 'contributor-concentration')?.score).toBe(top);
  });

  it('returns identical reports for identical snapshots', () => {
    const snapshot = fixture([40, 30, 20, 10]);
    expect(computeSignals(snapshot)).toEqual(computeSignals(snapshot));
  });

  it('excludes commits outside the window and duplicate SHAs', () => {
    const snapshot = fixture([50, 50]);
    snapshot.commits.push(snapshot.commits[0]);
    snapshot.commits.push({ sha: 'old', author: 'old', authoredAt: iso(-100) });
    const report = computeSignals(snapshot);
    expect(report.signals.find((s) => s.id === 'contributor-concentration')?.score).toBe(50);
  });

  it('marks both signals unavailable without commits', () => {
    const report = computeSignals(fixture([]));
    for (const id of ['bus-factor', 'contributor-concentration']) {
      expect(report.signals.find((s) => s.id === id)?.available).toBe(false);
    }
  });
});
