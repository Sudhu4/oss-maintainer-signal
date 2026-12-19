import type { SignalFn } from '../types';
import { round1, daysBetween, median, piecewiseLinear, severityFromScore } from '../util';

/**
 * Stale PRs: open PRs older than 30 days. Long-lived PRs indicate that review
 * capacity is saturated or that contributions are not being unblocked.
 */
export const stalePrs: SignalFn = (snapshot, ctx) => {
  const open = snapshot.pullRequests.filter((p) => p.state === 'open');
  const ages = open.map((p) => daysBetween(Date.parse(p.createdAt), ctx.now));
  const value = ages.filter((age) => age > 30).length;
  const medianAge = round1(median(ages));

  const score = round1(
    piecewiseLinear(value, [
      [0, 5],
      [1, 30],
      [3, 55],
      [10, 80],
      [20, 95],
    ]),
  );

  return {
    id: 'stale-prs',
    label: 'Stale pull requests',
    description: 'Open PRs older than 30 days.',
    severity: severityFromScore(score),
    score,
    value,
    unit: 'PRs',
    details: { openPrs: open.length, medianOpenAgeDays: medianAge },
  };
};
