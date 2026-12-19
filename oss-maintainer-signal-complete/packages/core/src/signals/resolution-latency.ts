import type { SignalFn } from '../types';
import { round1, median, piecewiseLinear, severityFromScore, unavailable } from '../util';

/**
 * Resolution latency: median time from creation to close/merge across closed
 * issues and PRs. A proxy for how quickly maintainers can get through the queue.
 */
export const resolutionLatency: SignalFn = (snapshot) => {
  const latencies: number[] = [];
  const add = (start: string, end?: string | null) => {
    const elapsed = Date.parse(end ?? '') - Date.parse(start);
    latencies.push(elapsed / 86400000);
  };

  for (const issue of snapshot.issues) {
    if (issue.state === 'closed') add(issue.createdAt, issue.closedAt);
  }
  for (const pr of snapshot.pullRequests) {
    if (pr.state !== 'open') add(pr.createdAt, pr.mergedAt ?? pr.closedAt);
  }

  if (snapshot.gaps?.closures || latencies.some((v) => !Number.isFinite(v) || v < 0))
    return unavailable(
      'resolution-latency',
      'Resolution latency',
      'Median open-to-close time across issues and PRs.',
      snapshot.gaps?.closures ?? 'Invalid creation or closure timestamps.',
    );
  if (latencies.length === 0) {
    return unavailable(
      'resolution-latency',
      'Resolution latency',
      'Median open-to-close time across issues and PRs.',
      'No closed issues or PRs in the window.',
    );
  }

  const value = median(latencies);
  const score = round1(
    piecewiseLinear(value, [
      [0, 5],
      [3, 15],
      [7, 35],
      [14, 55],
      [30, 75],
      [60, 90],
      [90, 95],
    ]),
  );

  return {
    id: 'resolution-latency',
    label: 'Resolution latency',
    description: 'Median open-to-close time across issues and PRs.',
    severity: severityFromScore(score),
    score,
    value,
    unit: 'days',
    details: { closedItems: latencies.length, maxDays: latencies.reduce((a, b) => Math.max(a, b), 0) },
  };
};
