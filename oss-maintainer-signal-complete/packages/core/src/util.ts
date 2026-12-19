import type { RiskBand, Severity, SignalResult } from './types';

const MS_PER_DAY = 86_400_000;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function daysBetween(startMs: number, endMs: number): number {
  return Math.max(0, (endMs - startMs) / MS_PER_DAY);
}

export function latencyText(days: number): string {
  if (days === 0) return '0 days';
  if (days < 1 / 1440) return '<1 min';
  if (days < 1 / 24) return round1(days * 1440) + ' min';
  if (days < 1) return round1(days * 24) + ' h';
  return round1(days) + (round1(days) === 1 ? ' day' : ' days');
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Interpolate a score (0..100) from breakpoints sorted by their x value. */
export function piecewiseLinear(value: number, points: Array<[number, number]>): number {
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  if (sorted.length === 0) return 0;
  if (value <= sorted[0][0]) return sorted[0][1];
  if (value >= sorted[sorted.length - 1][0]) return sorted[sorted.length - 1][1];
  for (let i = 0; i < sorted.length - 1; i++) {
    const [x0, y0] = sorted[i];
    const [x1, y1] = sorted[i + 1];
    if (value >= x0 && value <= x1) {
      return y0 + ((value - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return sorted[sorted.length - 1][1];
}

export const SCORING_VERSION = 3;

function zone(score: number, version: number): number {
  if (version === 1) return score >= 75 ? 3 : score >= 50 ? 2 : score >= 25 ? 1 : 0;
  return score > 75 ? 3 : score > 50 ? 2 : score > 30 ? 1 : 0;
}

export function severityFromScore(score: number, version = SCORING_VERSION): Severity {
  return (['low', 'moderate', 'high', 'critical'] as const)[zone(score, version)];
}

export function bandFromScore(score: number, version = SCORING_VERSION): RiskBand {
  return (['healthy', 'watch', 'stressed', 'critical'] as const)[zone(score, version)];
}

/** Herfindahl-Hirschman index of a distribution. 1 = total concentration. */
export function hhi(values: number[]): number {
  const total = values.reduce((a, b) => a + b, 0);
  if (total === 0) return 1;
  return values.reduce((acc, v) => acc + (v / total) ** 2, 0);
}

/** HHI normalized to [0, 1] for a given number of participants. */
export function normalizedHhi(values: number[]): number {
  const n = values.length;
  if (n <= 1) return 1;
  const h = hhi(values);
  return clamp((h - 1 / n) / (1 - 1 / n), 0, 1);
}

export function isWeekend(ms: number): boolean {
  const day = new Date(ms).getUTCDay();
  return day === 0 || day === 6;
}

/** UTC 22:00–06:00, used as a timezone-agnostic proxy for "off hours". */
export function isOffHours(ms: number): boolean {
  const hour = new Date(ms).getUTCHours();
  return hour >= 22 || hour < 6;
}

export function unavailable(
  id: string,
  label: string,
  description: string,
  reason: string,
): SignalResult {
  return {
    id,
    label,
    description,
    severity: 'low',
    score: 0,
    value: 0,
    unit: 'n/a',
    details: { note: reason },
    available: false,
  };
}
