import { describe, it, expect } from 'vitest';
import { computeSignals, exampleHistory, exampleSnapshot } from '@oss-signal/core';
import { readReports, valueOf } from '../src/reports';

describe('dashboard import', () => {
  const report = computeSignals(exampleSnapshot());
  it('round-trips demo reports, including an optional BOM', () => {
    const data = readReports('\uFEFF' + JSON.stringify(report, null, 2));
    expect(data.reports[0]).toEqual(report);
    expect(data.reports[0].synthetic).toBe(true);
    expect(valueOf(report.signals[1])).toBe('47.5%');
    expect(readReports(JSON.stringify(exampleHistory())).reports).toHaveLength(31);
  });
  it('reads pipeline JSONL and counts unsuccessful rows', () => {
    const data = readReports(
      [
        { ok: true, report },
        { ok: false, repo: 'org/missing', error: '404' },
      ]
        .map((x) => JSON.stringify(x))
        .join('\r\n'),
    );
    expect(data).toEqual({ reports: [report], skipped: 1 });
    expect(() => readReports('{"ok":false}')).toThrow(/No successful/);
  });
  it('rejects unknown metrics, invalid dates, broken scores and broken JSONL', () => {
    for (const bad of [
      { collectedAt: 'bad' },
      { signals: [{ ...report.signals[0], id: 'other' }] },
      { composite: { ...report.composite, score: 26 } },
      { notes: [12] },
      { signals: [report.signals[0], report.signals[0]] },
    ])
      expect(() => readReports(JSON.stringify({ ...report, ...bad }))).toThrow();
    expect(() => readReports(JSON.stringify(report) + '\nbroken')).toThrow(/line 2/);
  });
  it('keeps an unmeasured subset distinct from a measured zero', () => {
    const r = computeSignals(exampleSnapshot(), { windowDays: 10, only: ['contributor-turnover'] });
    expect(readReports(JSON.stringify(r)).reports[0].composite.band).toBe('unavailable');
    expect(valueOf(r.signals[0])).toBe('Unavailable');
    expect(computeSignals(exampleSnapshot(), { only: ['contributor-turnover'] }).composite.band).toBe(
      'healthy',
    );
  });
});
