import type { SignalFn } from '../types';
import { busFactor } from './bus-factor';
import { contributorConcentration } from './contributor-concentration';
import { workload } from './workload';
import { backlog } from './backlog';
import { stalePrs } from './stale-prs';
import { resolutionLatency } from './resolution-latency';
import { offHoursCommits } from './off-hours-commits';
import { contributorTurnover } from './contributor-turnover';

/** All signals, in report order. */
export const signals: (SignalFn & { id: string })[] = Object.entries({
  'bus-factor': busFactor,
  'contributor-concentration': contributorConcentration,
  workload,
  backlog,
  'stale-prs': stalePrs,
  'resolution-latency': resolutionLatency,
  'off-hours-commits': offHoursCommits,
  'contributor-turnover': contributorTurnover,
}).map(([id, fn]) => Object.assign(fn, { id }));

/** Default composite weights; sum to 1. */
export const signalWeights: Record<string, number> = {
  'bus-factor': 0.2,
  'contributor-concentration': 0.15,
  workload: 0.15,
  backlog: 0.1,
  'stale-prs': 0.1,
  'resolution-latency': 0.1,
  'off-hours-commits': 0.1,
  'contributor-turnover': 0.1,
};

export { busFactor } from './bus-factor';
export { contributorConcentration } from './contributor-concentration';
export { workload } from './workload';
export { backlog } from './backlog';
export { stalePrs } from './stale-prs';
export { resolutionLatency } from './resolution-latency';
export { offHoursCommits } from './off-hours-commits';
export { contributorTurnover } from './contributor-turnover';
