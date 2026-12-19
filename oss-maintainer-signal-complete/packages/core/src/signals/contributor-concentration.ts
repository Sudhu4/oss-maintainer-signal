import type { SignalFn } from '../types';
import { round1, severityFromScore, unavailable } from '../util';

/**
 * Use the same positive commit counts as the bus factor.
 */
export const contributorConcentration: SignalFn = (snapshot) => {
  const active = snapshot.contributors.map((c) => c.contributions).filter((n) => n > 0);
  if (!active.length)
    return unavailable(
      'contributor-concentration',
      'Contributor concentration',
      'Fraction of commits by the most active author.',
      'No active authors.',
    );
  const commits = active.reduce((sum, count) => sum + count, 0);
  const topCommits = active.reduce((largest, count) => Math.max(largest, count), 0);
  const value = topCommits / commits;
  const score = round1(value * 100);

  return {
    id: 'contributor-concentration',
    label: 'Contributor concentration',
    description: 'Fraction of commits by the most active author.',
    severity: severityFromScore(score),
    score,
    value,
    unit: '0–1',
    details: { activeContributors: active.length, topCommits, commits },
  };
};
