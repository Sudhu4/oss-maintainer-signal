import {
  signals,
  signalWeights,
  SCORING_VERSION,
  compositeFor,
  latencyText,
  type SignalReport,
  type SignalResult,
  type CompositeScore,
  bandFromScore,
  severityFromScore,
  round1,
} from '@oss-signal/core';

export type Entry = { report: SignalReport; source: 'Demo' | 'Imported' | 'GitHub' | 'Shared' };
export const repoKey = (r: SignalReport) => r.repo.owner + '/' + r.repo.name;
export const stamp = (r: SignalReport) => Date.parse(r.collectedAt);
export const version = (r: SignalReport) => r.scoringVersion ?? 1;
export const counts = (r: SignalReport) => {
  const scored = r.signals.filter((s) => s.available !== false).length;
  return { tracked: r.signals.length, scored, unavailable: r.signals.length - scored };
};
export function reviewRequired(r: SignalReport) {
  return !!(
    r.partial ||
    r.status === 'needs_review' ||
    (r.coverage &&
      [r.coverage.commits, r.coverage.issues, r.coverage.prs].some(
        (c) => c.total === null || c.analyzed < c.total,
      )) ||
    r.notes?.some((note) => /sampling limits reached|incomplete review coverage/i.test(note))
  );
}
export function notices(r: SignalReport) {
  const lines: string[] = [];
  if (version(r) < SCORING_VERSION)
    lines.push('Legacy scoring v' + version(r) + '. Run a new scan for updated rules.');
  if (reviewRequired(r)) lines.push('Partial scan. Final risk withheld until coverage is complete.');
  const excluded = r.signals.filter((s) => s.available === false);
  const weight = (s: SignalResult) => signalWeights[s.id] * 100;
  const total = excluded.reduce((n, s) => n + weight(s), 0);
  if (total) lines.push(round1(total) + '% of base weight excluded.');
  for (const s of excluded) {
    const note =
      typeof s.details?.note === 'string' ? s.details.note : 'Reason missing from the imported report.';
    lines.push(s.label + ' (' + round1(weight(s)) + '% excluded) — ' + note);
  }
  if (r.composite.soloAdjustment)
    lines.push('Healthy solo queue. Bus factor and concentration weights halved before normalization.');
  for (const note of r.notes ?? []) if (!lines.some((l) => l.endsWith(note))) lines.push(note);
  return lines;
}
const ids = (v: SignalReport) =>
  v.signals
    .filter((s) => s.available !== false)
    .map((s) => s.id)
    .sort()
    .join();
// A total is comparable only when the effective weights and formulas are the same.
export function comparableHistory(entries: Entry[], current: Entry, requireSameSignals = true) {
  const { report: r, source } = current;
  const key = repoKey(r).toLowerCase();
  if (reviewRequired(r)) return [r];
  const signalSet = ids(r);
  const matches = entries.filter(
    ({ report: v, source: other }) =>
      !reviewRequired(v) &&
      !!v.composite.soloAdjustment === !!r.composite.soloAdjustment &&
      (other === 'Shared') === (source === 'Shared') &&
      !!r.synthetic === !!v.synthetic &&
      key === repoKey(v).toLowerCase() &&
      version(r) === version(v) &&
      v.windowDays === r.windowDays &&
      stamp(v) <= stamp(r) &&
      (!requireSameSignals || signalSet === ids(v)),
  );
  return [...new Map([...matches.map((e) => e.report), r].map((v) => [stamp(v), v])).values()].sort(
    (a, b) => stamp(a) - stamp(b),
  );
}
export function previousDelta(values: number[]) {
  if (values.length < 2) return;
  const delta = round1(values[values.length - 1] - values[values.length - 2]);
  return { delta, label: delta > 0 ? '↑ +' + delta : delta < 0 ? '↓ −' + Math.abs(delta) : '0' };
}
const bounded = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 100;
export function validate(raw: unknown): SignalReport {
  const r = raw as SignalReport;
  if (
    !r ||
    !r.repo ||
    typeof r.repo.owner !== 'string' ||
    typeof r.repo.name !== 'string' ||
    !/^[-a-z0-9]+\/[a-z0-9._-]+$/i.test(repoKey(r)) ||
    typeof r.collectedAt !== 'string' ||
    !Number.isFinite(stamp(r)) ||
    !Number.isSafeInteger(r.windowDays) ||
    r.windowDays < 1 ||
    !Array.isArray(r.signals) ||
    (r.scoringVersion !== undefined &&
      r.scoringVersion !== 1 &&
      r.scoringVersion !== 2 &&
      r.scoringVersion !== SCORING_VERSION) ||
    !r.signals.length ||
    r.signals.length > 8 ||
    (r.partial !== undefined && typeof r.partial !== 'boolean') ||
    (r.partial ? r.composite?.score !== null : !bounded(r.composite?.score)) ||
    !Array.isArray(r.composite.breakdown) ||
    r.composite.band !==
      (r.composite.breakdown.length && r.composite.score !== null
        ? bandFromScore(r.composite.score, version(r))
        : 'unavailable') ||
    (r.synthetic !== undefined && typeof r.synthetic !== 'boolean')
  )
    throw Error('Expected a CLI report with a repository, date, signals and score.');
  if (r.coverage !== undefined) {
    for (const key of ['commits', 'issues', 'prs'] as const) {
      const c = r.coverage?.[key];
      if (
        !c ||
        !Number.isSafeInteger(c.analyzed) ||
        c.analyzed < 0 ||
        (c.total !== null && (!Number.isSafeInteger(c.total) || c.total < c.analyzed))
      )
        throw Error('Invalid report coverage.');
    }
  }
  const seen = new Set<string>();
  for (const s of r.signals) {
    if (
      !s ||
      !signals.some((def) => def.id === s.id) ||
      seen.has(s.id) ||
      !bounded(s.score) ||
      !Number.isFinite(s.value) ||
      typeof s.label !== 'string' ||
      typeof s.description !== 'string' ||
      typeof s.unit !== 'string' ||
      s.severity !== severityFromScore(s.score, version(r)) ||
      (s.available !== undefined && typeof s.available !== 'boolean')
    )
      throw Error('Invalid signal data.');
    if (s.available !== false) seen.add(s.id);
  }
  const parts = r.composite.breakdown;
  if (
    (!r.partial && !parts.length && r.composite.score !== 0) ||
    new Set(r.signals.map((s) => s.id)).size !== r.signals.length ||
    parts.length !== seen.size ||
    !parts.every(
      (b) =>
        b &&
        seen.delete(b.id) &&
        bounded(b.weight) &&
        bounded(b.weighted) &&
        b.score === r.signals.find((s) => s.id === b.id)?.score &&
        Math.abs((b.weight * b.score) / 100 - b.weighted) < 0.11,
    ) ||
    (r.composite.score !== null &&
      Math.abs(parts.reduce((n, b) => n + b.weighted, 0) - r.composite.score) > 0.5) ||
    (parts.length && Math.abs(parts.reduce((n, b) => n + b.weight, 0) - 100) > 0.5)
  )
    throw Error('Invalid score breakdown.');
  if (r.notes !== undefined && (!Array.isArray(r.notes) || r.notes.some((n) => typeof n !== 'string')))
    throw Error('Invalid notes.');
  if (version(r) === SCORING_VERSION) {
    if (
      typeof r.partial !== 'boolean' ||
      reviewRequired(r) !== r.partial ||
      r.status !== (r.partial ? 'needs_review' : parts.length ? 'verified' : 'unknown') ||
      (r.composite.soloAdjustment !== undefined && r.composite.soloAdjustment !== true)
    )
      throw Error('Invalid report coverage status.');
    const expected = compositeFor(r.signals, r.partial, r.composite.soloAdjustment);
    if (
      expected.score !== r.composite.score ||
      expected.breakdown.some(
        (b, i) =>
          parts[i].id !== b.id || parts[i].weight !== b.weight || parts[i].weighted !== b.weighted,
      )
    )
      throw Error('Invalid score weights.');
  }
  return r;
}
export function readReports(input: string) {
  const text = input.replace(/^\uFEFF/, '').trim();
  if (!text) throw Error('This file is empty.');
  let rows: unknown[];
  try {
    const data = JSON.parse(text);
    rows = Array.isArray(data) ? data : [data];
  } catch {
    rows = text
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line, i) => {
        try {
          return JSON.parse(line);
        } catch {
          throw Error('Invalid JSON on line ' + (i + 1) + '.');
        }
      });
  }
  if (rows.length > 1000) throw Error('Import up to 1,000 reports at a time.');
  const reports: SignalReport[] = [];
  let skipped = 0;
  for (const row of rows) {
    if (row && typeof row === 'object' && 'ok' in row && row.ok === false) {
      skipped++;
      continue;
    }
    reports.push(validate(row && typeof row === 'object' && 'report' in row ? row.report : row));
  }
  if (!reports.length) throw Error('No successful reports found.');
  return { reports, skipped };
}
export const fmtDate = (date: string, year = true) =>
  new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
export const fmtTime = (date: string) => new Date(date).toISOString().slice(11, 19);
export function runLabels(history: SignalReport[]) {
  const dates = history.map((r) => fmtDate(r.collectedAt, false));
  // History is ordered. A collision must have a neighbor with the same displayed timestamp.
  const repeated = (labels: string[], i: number) =>
    labels[i] === labels[i - 1] || labels[i] === labels[i + 1];
  const withTime = dates.map((day, i) =>
    repeated(dates, i) ? day + ' ' + fmtTime(history[i].collectedAt).slice(0, 5) : day,
  );
  return withTime.map((v, i) => (repeated(withTime, i) ? v + ' #' + (i + 1) : v));
}
export function observed(r: SignalReport, s: SignalResult) {
  if (
    version(r) < 3 &&
    s.id === 'resolution-latency' &&
    s.available !== false &&
    (s.value === 0 || reviewRequired(r))
  )
    return 'Rescan needed';
  return valueOf(s);
}
export function valueOf(s: SignalResult) {
  if (s.available === false) return 'Unavailable';
  if (s.id === 'resolution-latency' && s.unit === 'days') return latencyText(s.value);
  if (s.unit === '0-1' || s.unit === '0\u20131') return round1(s.value * 100) + '%';
  return s.value + ' ' + (s.value === 1 ? s.unit.replace(/s$/, '') : s.unit);
}
export const risk = (c: CompositeScore) => (c.breakdown.length ? c.band : 'unavailable');
export function saveReport(r: SignalReport) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = repoKey(r).replace('/', '-') + '-' + r.collectedAt.slice(0, 10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
