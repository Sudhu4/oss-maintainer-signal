import { it, expect } from 'vitest';
import { computeSignals, exampleSnapshot, signals, signalWeights } from '../src';
it('keeps signal IDs and scoring weights synchronized', () => {
  expect(signals.map((s) => s.id)).toEqual(Object.keys(signalWeights));
  const report = computeSignals(exampleSnapshot());
  expect(report.composite.score).toBe(54);
  const weight = report.signals
    .filter((s) => s.available !== false)
    .reduce((n, s) => n + signalWeights[s.id], 0);
  const expected =
    report.signals
      .filter((s) => s.available !== false)
      .reduce((n, s) => n + s.score * signalWeights[s.id], 0) / weight;
  expect(report.composite.score).toBe(Math.round(expected * 10) / 10);
});
it('uses the observation timestamp and excludes out-of-window data while retaining open work', () => {
  const s = exampleSnapshot();
  const r = computeSignals(s, { windowDays: 1 });
  expect(r.collectedAt).toBe(s.collectedAt);
  expect(r.signals.find((s) => s.id === 'stale-prs')?.value).toBe(6);
  expect(r.signals.find((s) => s.id === 'resolution-latency')?.available).toBe(false);
  const expected = new Set(
    s.commits
      .filter((c) => Date.parse(c.authoredAt) >= Date.parse(s.collectedAt) - 86400000)
      .map((c) => c.author),
  ).size;
  expect(r.signals[0].details.activeContributors).toBe(expected);
});
it('refuses invalid windows, dates, and signal selections', () => {
  for (const options of [
    { only: ['missing'] },
    { only: [] },
    { windowDays: 0 },
    { windowDays: 1.5 },
    { now: 'invalid' },
  ])
    expect(() => computeSignals(exampleSnapshot(), options)).toThrow();
});
