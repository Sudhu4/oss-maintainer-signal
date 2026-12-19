import type { SignalFn } from '../types';
import { round1, piecewiseLinear, severityFromScore, unavailable } from '../util';

/**
 * Workload: open issues + open PRs divided by the number of active maintainers.
 * High values mean each maintainer is juggling a large queue.
 */
export const workload: SignalFn = (snapshot) => {
  const maintainers = snapshot.contributors.filter((c) => c.isMaintainer);
  const pool = maintainers.length > 0 ? maintainers : snapshot.contributors;
  const active = pool.filter((c) => c.contributions > 0);

  const openItems =
    snapshot.issues.filter((i) => i.state === 'open').length +
    snapshot.pullRequests.filter((p) => p.state === 'open').length;

  if (!active.length)
    return unavailable(
      'workload',
      'Maintainer workload',
      'Open items per active maintainer.',
      'No active contributors.',
    );
  const denom = active.length;
  const value = round1(openItems / denom);
  const score = round1(
    piecewiseLinear(value, [
      [0, 5],
      [2, 15],
      [5, 35],
      [10, 60],
      [20, 80],
      [40, 95],
    ]),
  );

  return {
    id: 'workload',
    label: 'Maintainer workload',
    description: 'Open issues and PRs per active maintainer.',
    severity: severityFromScore(score),
    score,
    value,
    unit: maintainers.length ? 'items / maintainer' : 'items / author',
    details: {
      openItems,
      activeMaintainers: active.length,
      maintainersDetected: maintainers.length > 0,
    },
  };
};
