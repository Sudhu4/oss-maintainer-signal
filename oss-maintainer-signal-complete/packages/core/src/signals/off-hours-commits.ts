import type { SignalFn } from '../types';
import { round1, round2, isWeekend, isOffHours, severityFromScore } from '../util';

/**
 * Off-hours commits: share of commits authored on weekends or 22:00–06:00 UTC.
 * UTC timestamps do not establish a contributor's schedule or time zone.
 */
export const offHoursCommits: SignalFn = (snapshot) => {
  const total = snapshot.commits.length;
  if (total === 0) {
    return {
      id: 'off-hours-commits',
      label: 'Off-hours commits',
      description: 'Share of commits on weekends or 22:00–06:00 UTC.',
      severity: 'low',
      score: 0,
      value: 0,
      unit: '0–1',
      details: { note: 'No commits in the window.' },
      available: false,
    };
  }

  const off = snapshot.commits.filter((c) => {
    const t = Date.parse(c.authoredAt);
    return isWeekend(t) || isOffHours(t);
  }).length;

  const value = round2(off / total);
  const score = round1(value * 100);

  return {
    id: 'off-hours-commits',
    label: 'Off-hours commits',
    description: 'Share of commits on weekends or 22:00–06:00 UTC.',
    severity: severityFromScore(score),
    score,
    value,
    unit: '0–1',
    details: {
      offHours: off,
      total,
      weekends: snapshot.commits.filter((c) => isWeekend(Date.parse(c.authoredAt))).length,
    },
  };
};
