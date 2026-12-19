import { expect, it } from 'vitest';
import { computeSignals, exampleSnapshot } from '@oss-signal/core';
import {
  runLabels,
  comparableHistory,
  notices,
  readReports,
  valueOf,
  reviewRequired,
} from '../src/reports';

it('labels actual same-day scans and disambiguates scans in the same minute', () => {
  const r = computeSignals(exampleSnapshot());
  const history = ['14:30:11', '14:30:15', '15:01:00'].map((time) => ({
    ...r,
    collectedAt: '2026-12-19T' + time + 'Z',
  }));
  expect(runLabels(history)).toEqual(['Dec 19 14:30 #1', 'Dec 19 14:30 #2', 'Dec 19 15:01']);
  expect(runLabels(history.slice(1))).toEqual(['Dec 19 14:30', 'Dec 19 15:01']);
});
it('reports exact reasons, separate and total excluded weights', () => {
  const s = exampleSnapshot();
  s.commits = s.commits.map((c) => ({ ...c, author: 'solo' }));
  s.reviewCoverage = false;
  const r = computeSignals(s);
  const lines = notices(r).join(' ');
  expect(lines).toContain('20% of base weight excluded');
  expect(lines).toMatch(/Unanswered backlog \(10% excluded\).*Incomplete review/);
  expect(lines).toMatch(/Contributor turnover \(10% excluded\).*Observed 1 of 5/);
  expect(valueOf(r.signals.find((v) => v.id === 'backlog')!)).toBe('Unavailable');
  expect(readReports(JSON.stringify(r)).reports[0]).toEqual(r);
  expect(() => readReports(JSON.stringify({ ...r, partial: false }))).toThrow();
  expect(() =>
    readReports(JSON.stringify({ ...r, composite: { ...r.composite, score: 90, band: 'critical' } })),
  ).toThrow();
});
it('keeps partial and older reports out of current trends and flags old capped imports', () => {
  const r = computeSignals(exampleSnapshot());
  const legacy = { ...r, scoringVersion: 2, notes: ['Sampling limits reached for pull requests.'] };
  expect(reviewRequired(legacy)).toBe(true);
  const current = { report: r, source: 'Imported' as const };
  const older = { ...r, collectedAt: '2026-11-01T14:30:00Z' };
  const series = comparableHistory(
    [
      current,
      { ...current, report: { ...older, scoringVersion: 2 } },
      { ...current, report: { ...older, partial: true } },
    ],
    current,
  );
  expect(series).toEqual([r]);
});
