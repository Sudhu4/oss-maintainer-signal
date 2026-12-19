import { describe, expect, it } from 'vitest';
import { computeSignals, type RepoSnapshot } from '../src';
import { NOW, iso } from './helpers';

const repo = { owner: 'acme', name: 'widgets' };

function healthySnapshot(): RepoSnapshot {
  return {
    repo,
    collectedAt: NOW,
    windowDays: 90,
    contributors: [
      { login: 'alice', contributions: 30, isMaintainer: true },
      { login: 'bob', contributions: 25, isMaintainer: true },
      { login: 'carol', contributions: 20, isMaintainer: true },
      { login: 'dave', contributions: 15 },
    ],
    issues: [
      { number: 1, author: 'x', createdAt: iso(-5), state: 'closed', closedAt: iso(-2), comments: 3 },
      { number: 2, author: 'x', createdAt: iso(-1), state: 'open', comments: 2 },
    ],
    pullRequests: [
      {
        number: 10,
        author: 'x',
        createdAt: iso(-6),
        state: 'merged',
        mergedAt: iso(-3),
        closedAt: iso(-3),
        reviews: 2,
      },
    ],
    commits: Array.from({ length: 40 }, (_, i) => ({
      sha: `c${i}`,
      author: ['alice', 'bob', 'carol', 'dave'][i % 4],
      authoredAt: iso(-(i % 20), 11),
    })),
  };
}

describe('SignalEngine composite score', () => {
  it('produces a bounded score with a band', () => {
    const report = computeSignals(healthySnapshot(), { now: NOW });
    expect(report.composite.score).toBeGreaterThanOrEqual(0);
    expect(report.composite.score).toBeLessThanOrEqual(100);
    expect(['healthy', 'watch', 'stressed', 'critical']).toContain(report.composite.band);
  });

  it('normalizes weights so they sum to ~100', () => {
    const report = computeSignals(healthySnapshot(), { now: NOW });
    const totalWeight = report.composite.breakdown.reduce((a, b) => a + b.weight, 0);
    expect(totalWeight).toBeCloseTo(100, 0);
  });

  it('ranks a stressed snapshot above a healthy one', () => {
    const healthy = computeSignals(healthySnapshot(), { now: NOW });

    const stressed: RepoSnapshot = {
      ...healthySnapshot(),
      contributors: [{ login: 'alice', contributions: 100, isMaintainer: true }],
      issues: Array.from({ length: 60 }, (_, i) => ({
        number: i,
        author: 'x',
        createdAt: iso(-50),
        state: 'open',
        comments: 0,
      })),
      pullRequests: Array.from({ length: 20 }, (_, i) => ({
        number: i + 100,
        author: 'x',
        createdAt: iso(-45),
        state: 'open',
        reviews: 0,
      })),
    };
    const stressedReport = computeSignals(stressed, { now: NOW });

    expect(healthy.composite.score).not.toBeNull();
    expect(stressedReport.composite.score).toBeGreaterThan(healthy.composite.score!);
  });

  it('renormalizes when a signal is unavailable', () => {
    const report = computeSignals(
      { ...healthySnapshot(), commits: [] },
      { now: NOW, only: ['off-hours-commits', 'bus-factor'] },
    );
    // off-hours is unavailable (no commits); bus-factor carries all the weight.
    const offHours = report.signals.find((s) => s.id === 'off-hours-commits');
    expect(offHours?.available).toBe(false);
    expect(report.composite.breakdown).toHaveLength(1);
    expect(report.composite.breakdown[0].weight).toBe(100);
  });
});
