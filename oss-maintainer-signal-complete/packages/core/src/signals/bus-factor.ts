import type { SignalFn } from '../types';
import { clamp, round1, severityFromScore } from '../util';

/**
 * Bus factor: the smallest set of contributors that together account for at
 * least 50% of the commits in the window. A bus factor of 1 means one person
 * carries half the project — the classic single-point-of-failure.
 */
export const busFactor: SignalFn = (snapshot) => {
  const counts = snapshot.contributors
    .map((c) => c.contributions)
    .filter((n) => n > 0)
    .sort((a, b) => b - a);

  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) {
    return {
      id: 'bus-factor',
      label: 'Bus factor',
      description: 'Smallest set of contributors covering 50% of commits.',
      available: false,
      severity: 'low',
      score: 0,
      value: 0,
      unit: 'contributors',
      details: { note: 'No commit activity in the window.' },
    };
  }

  let covered = 0;
  let bus = 0;
  for (const n of counts) {
    covered += n;
    bus += 1;
    if (covered >= total * 0.5) break;
  }

  const topShare = round1((counts[0] / total) * 100);
  const score = round1(clamp(100 - (bus - 1) * 22, 5, 100));

  return {
    id: 'bus-factor',
    label: 'Bus factor',
    description: 'How many contributors carry half of the commit volume.',
    severity: severityFromScore(score),
    score,
    value: bus,
    unit: 'contributors',
    details: { activeContributors: counts.length, topContributorShare: topShare },
  };
};
