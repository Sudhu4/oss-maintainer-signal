import type { SignalFn } from '../types';
import { round1, daysBetween, piecewiseLinear, severityFromScore, unavailable } from '../util';

/**
 * Unassigned issues with no maintainer response, plus PRs with no review.
 * This estimates the size of a queue that may need attention.
 */
export const backlog: SignalFn = (snapshot, ctx) => {
  if (snapshot.reviewCoverage === false)
    return unavailable(
      'backlog',
      'Unanswered backlog',
      'Unanswered issues and unreviewed PRs.',
      'Review coverage is incomplete.',
    );
  const open = snapshot.issues.filter((i) => i.state === 'open' && !i.assigned);
  // Legacy snapshots contain only comment counts. Never infer who posted them.
  const legacy = open.some((i) => i.comments > 0 && i.maintainerReplied === undefined);
  const unansweredIssues = open.filter((i) => !(i.maintainerReplied ?? i.comments > 0));
  const unreviewedPrs = snapshot.pullRequests.filter((p) => p.state === 'open' && p.reviews === 0);
  const value = unansweredIssues.length + unreviewedPrs.length;

  const stale = [...unansweredIssues, ...unreviewedPrs].filter(
    (x) => daysBetween(Date.parse(x.createdAt), ctx.now) > 30,
  ).length;

  const score = round1(
    piecewiseLinear(value, [
      [0, 5],
      [10, 30],
      [50, 60],
      [200, 85],
      [500, 95],
    ]),
  );

  return {
    id: 'backlog',
    label: 'Unanswered backlog',
    description: legacy
      ? 'Unassigned open issues without comments and open PRs without a review.'
      : 'Unassigned open issues without a maintainer reply and open PRs without a review.',
    severity: severityFromScore(score),
    score,
    value,
    unit: 'items',
    details: { unansweredIssues: unansweredIssues.length, unreviewedPrs: unreviewedPrs.length, stale },
  };
};
