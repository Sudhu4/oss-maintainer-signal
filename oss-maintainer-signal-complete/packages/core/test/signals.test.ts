import { describe, expect, it } from 'vitest';
import { computeSignals, type SignalReport, type SignalResult } from '../src';
import { NOW, iso, makeSnapshot } from './helpers';

function signalOf(report: SignalReport, id: string): SignalResult {
  const found = report.signals.find((s) => s.id === id);
  if (!found) throw new Error(`signal "${id}" not found`);
  return found;
}

const repo = { owner: 'acme', name: 'widgets' };

describe('bus-factor', () => {
  it('is 1 when one contributor covers half the commits', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        contributors: [
          { login: 'alice', contributions: 60, isMaintainer: true },
          { login: 'bob', contributions: 30 },
          { login: 'carol', contributions: 10 },
        ],
      }),
      { now: NOW },
    );
    const s = signalOf(report, 'bus-factor');
    expect(s.value).toBe(1);
    expect(s.score).toBe(100);
    expect(s.severity).toBe('critical');
  });

  it('is higher when effort is spread across more contributors', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        contributors: Array.from({ length: 5 }, (_, i) => ({
          login: `u${i}`,
          contributions: 20,
        })),
      }),
      { now: NOW },
    );
    const s = signalOf(report, 'bus-factor');
    expect(s.value).toBe(3); // 3 x 20 = 60 >= 50
    expect(s.score).toBeLessThan(100);
  });
});

describe('contributor-concentration', () => {
  it('measures the top author commit share', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        contributors: [
          { login: 'alice', contributions: 60 },
          { login: 'bob', contributions: 30 },
          { login: 'carol', contributions: 10 },
        ],
      }),
      { now: NOW },
    );
    const s = signalOf(report, 'contributor-concentration');
    expect(s.value).toBe(0.6);
  });
});

describe('workload', () => {
  it('computes open items per active maintainer', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        contributors: [
          { login: 'alice', contributions: 10, isMaintainer: true },
          { login: 'bob', contributions: 0 },
        ],
        issues: [
          { number: 1, author: 'x', createdAt: iso(-10), state: 'open', comments: 0 },
          { number: 2, author: 'x', createdAt: iso(-10), state: 'open', comments: 2 },
          { number: 3, author: 'x', createdAt: iso(-10), state: 'open', comments: 0 },
        ],
        pullRequests: [
          { number: 10, author: 'x', createdAt: iso(-10), state: 'open', reviews: 0 },
          { number: 11, author: 'x', createdAt: iso(-10), state: 'open', reviews: 0 },
        ],
      }),
      { now: NOW },
    );
    const s = signalOf(report, 'workload');
    expect(s.value).toBe(5);
    expect(s.score).toBe(35);
  });
});

describe('backlog', () => {
  it('counts unanswered issues and unreviewed PRs', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        issues: [
          { number: 1, author: 'x', createdAt: iso(-40), state: 'open', comments: 0 },
          { number: 2, author: 'x', createdAt: iso(-10), state: 'open', comments: 0 },
          { number: 3, author: 'x', createdAt: iso(-10), state: 'open', comments: 1 },
        ],
        pullRequests: [
          { number: 10, author: 'x', createdAt: iso(-40), state: 'open', reviews: 0 },
          { number: 11, author: 'x', createdAt: iso(-10), state: 'open', reviews: 3 },
        ],
      }),
      { now: NOW },
    );
    const s = signalOf(report, 'backlog');
    expect(s.value).toBe(3); // 2 unanswered issues + 1 unreviewed PR
    expect(s.details.stale).toBe(2);
  });
});

describe('stale-prs', () => {
  it('counts open PRs older than 30 days', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        pullRequests: [
          { number: 1, author: 'x', createdAt: iso(-60), state: 'open', reviews: 1 },
          { number: 2, author: 'x', createdAt: iso(-45), state: 'open', reviews: 0 },
          { number: 3, author: 'x', createdAt: iso(-5), state: 'open', reviews: 0 },
          {
            number: 4,
            author: 'x',
            createdAt: iso(-20),
            state: 'closed',
            closedAt: iso(-10),
            reviews: 0,
          },
        ],
      }),
      { now: NOW },
    );
    const s = signalOf(report, 'stale-prs');
    expect(s.value).toBe(2);
  });
});

describe('resolution-latency', () => {
  it('takes the median open-to-close time', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        issues: [
          {
            number: 1,
            author: 'x',
            createdAt: iso(-30),
            state: 'closed',
            closedAt: iso(0),
            comments: 1,
          },
          { number: 2, author: 'x', createdAt: iso(-2), state: 'closed', closedAt: iso(0), comments: 1 },
        ],
      }),
      { now: NOW },
    );
    const s = signalOf(report, 'resolution-latency');
    expect(s.value).toBeCloseTo(16, 0); // median of [30, 2]
    expect(s.score).toBeGreaterThan(55);
  });
});

describe('off-hours-commits', () => {
  it('detects late-night and weekend commits', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        commits: [
          { sha: 'a', author: 'alice', authoredAt: iso(-10, 23) }, // 23:00 UTC
          { sha: 'b', author: 'alice', authoredAt: iso(-9, 12) }, // noon weekday
          { sha: 'c', author: 'alice', authoredAt: iso(-5, 12) }, // Saturday, 2025-12-27 at noon UTC
        ],
      }),
      { now: NOW },
    );
    const s = signalOf(report, 'off-hours-commits');
    expect(s.value).toBeCloseTo(2 / 3, 2);
  });
});

describe('contributor-turnover', () => {
  it('measures drop-off between the two halves of the window', () => {
    const report = computeSignals(
      makeSnapshot({
        repo,
        commits: [
          { sha: '1', author: 'alice', authoredAt: iso(-80) },
          { sha: '2', author: 'alice', authoredAt: iso(-10) },
          { sha: '3', author: 'bob', authoredAt: iso(-60) }, // only first half
          { sha: '4', author: 'carol', authoredAt: iso(-5) }, // only second half
        ],
      }),
      { now: NOW, windowDays: 90 },
    );
    const s = signalOf(report, 'contributor-turnover');
    expect(s.value).toBeCloseTo(1 / 3, 2);
  });
});
