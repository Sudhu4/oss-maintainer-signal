import type { SignalFn } from '../types';
import { round1, round2, clamp, severityFromScore, unavailable } from '../util';

const MIN_WINDOW_DAYS = 30;

/**
 * Fraction of all unique authors who appear only in the first half.
 * This measure includes one-time contributions.
 */
export const contributorTurnover: SignalFn = (snapshot, ctx) => {
  if (ctx.windowDays < MIN_WINDOW_DAYS) {
    return unavailable(
      'contributor-turnover',
      'Contributor turnover',
      'Contributors active in the 1st half but not the 2nd half of the window.',
      `Needs a window of at least ${MIN_WINDOW_DAYS} days.`,
    );
  }

  const midpoint = ctx.windowStart + (ctx.windowDays * 86_400_000) / 2;
  const firstHalf = new Set<string>();
  const secondHalf = new Set<string>();

  for (const commit of snapshot.commits) {
    const t = Date.parse(commit.authoredAt);
    if (Number.isNaN(t)) continue;
    if (t < midpoint) firstHalf.add(commit.author);
    else secondHalf.add(commit.author);
  }

  const all = new Set([...firstHalf, ...secondHalf]);
  if (all.size === 0) {
    return unavailable(
      'contributor-turnover',
      'Contributor turnover',
      'Contributors active in the 1st half but not the 2nd half of the window.',
      'No commit activity in the window.',
    );
  }

  const departed = [...firstHalf].filter((author) => !secondHalf.has(author)).length;
  const value = round2(departed / all.size);
  const score = round1(clamp(value * 100, 0, 100));

  return {
    id: 'contributor-turnover',
    label: 'Contributor turnover',
    description: 'Contributors active in the 1st half but not the 2nd half of the window.',
    severity: severityFromScore(score),
    score,
    value,
    unit: '0–1',
    ...(all.size < 5 ? { available: false, confidence: 'low_confidence' as const } : {}),
    details: {
      firstHalf: firstHalf.size,
      secondHalf: secondHalf.size,
      departed,
      activeContributors: all.size,
      ...(all.size < 5
        ? { note: `Low confidence. Observed ${all.size} of 5 required active contributors.` }
        : {}),
    },
  };
};
