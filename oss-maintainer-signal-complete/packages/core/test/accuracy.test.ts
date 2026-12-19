import { expect, it } from 'vitest';
import { computeSignals, latencyText, type RepoSnapshot } from '../src';
import { makeSnapshot, iso, NOW } from './helpers';
const repo = { owner: 'example', name: 'single' };
function sample(n = 1): RepoSnapshot {
  return makeSnapshot({
    repo,
    commits: Array.from({ length: n }, (_, i) => ({
      sha: String(i),
      author: 'person' + i,
      authoredAt: iso(-1),
    })),
    issues: [
      { number: 1, author: 'member', state: 'closed', createdAt: iso(-1), closedAt: NOW, comments: 0 },
    ],
  });
}
function measure(s: RepoSnapshot, id: string) {
  return computeSignals(s).signals.find((v) => v.id === id)!;
}

it('keeps real zero separate from an even median of five minutes and handles merge-only PRs', () => {
  const s = sample();
  s.issues[0].createdAt = NOW;
  expect(latencyText(measure(s, 'resolution-latency').value)).toBe('0 days');
  s.pullRequests = [
    {
      number: 2,
      author: 'peer',
      state: 'merged',
      reviews: 1,
      mergedAt: NOW,
      createdAt: iso(-10 / 1440),
    },
  ];
  const latency = measure(s, 'resolution-latency');
  expect(latency.value).toBeCloseTo(5 / 1440, 9);
  expect(latencyText(latency.value)).toBe('5 min');
  expect(latencyText(1 / 86400)).toBe('<1 min');
  expect(latency.details.closedItems).toBe(2);
});
it('excludes an impossible negative lifetime and deduplicates closed items', () => {
  const s = sample();
  s.issues.push({ ...s.issues[0] });
  expect(measure(s, 'resolution-latency').details.closedItems).toBe(1);
  s.issues[1].closedAt = iso(-2);
  expect(measure(s, 'resolution-latency').available).toBe(false);
});
it('guards turnover at four and restores it at five including the exact boundary', () => {
  for (const count of [1, 4, 5, 6]) {
    const s = sample(count);
    s.commits[0].authoredAt = iso(-80);
    s.commits.push(s.commits[0]);
    const turnover = measure(s, 'contributor-turnover');
    expect(computeSignals(s).composite.breakdown.some((b) => b.id === turnover.id)).toBe(count >= 5);
    if (count < 5) expect(turnover).toMatchObject({ available: false, confidence: 'low_confidence' });
    else expect(turnover.details.activeContributors).toBe(count);
  }
});
it('halves the continuity weights only on a measured healthy solo queue', () => {
  const s = sample();
  const result = computeSignals(s);
  expect(result).toEqual(computeSignals(s));
  expect(result.composite.soloAdjustment).toBe(true);
  expect(result.composite.breakdown.slice(0, 2).map((b) => b.weight)).toEqual([13.8, 10.3]);
  expect(result.signals.slice(0, 2).map((b) => b.value)).toEqual([1, 1]);
  expect(result.composite.band).toBe('healthy');
  expect(computeSignals(sample(2)).composite.soloAdjustment).toBeUndefined();
  expect(computeSignals({ ...s, issues: [] }).composite.soloAdjustment).toBeUndefined();
  expect(computeSignals({ ...s, reviewCoverage: false }).composite.soloAdjustment).toBeUndefined();
  s.issues[0].createdAt = iso(-42);
  expect(computeSignals(s).composite.soloAdjustment).toBeUndefined();
});
it('does not mask a real stale queue and preserves risk on a busy solo repo', () => {
  const s = sample();
  s.pullRequests = Array.from({ length: 30 }, (_, i) => ({
    number: i + 2,
    author: 'peer',
    state: 'open',
    reviews: 0,
    createdAt: iso(-40),
  }));
  const report = computeSignals(s);
  expect(report.composite.soloAdjustment).toBeUndefined();
  expect(report.composite.band).toBe('stressed');
});
it('treats a coverage deficit in imported snapshots as missing evidence', () => {
  const s = sample();
  s.coverage = {
    issues: { analyzed: 1, total: 2 },
    prs: { analyzed: 0, total: 0 },
    commits: { analyzed: 1, total: 1 },
  };
  expect(computeSignals(s)).toMatchObject({
    partial: true,
    status: 'needs_review',
    composite: { score: null, band: 'unavailable' },
  });
  expect(measure(s, 'resolution-latency').available).toBe(false);
});
