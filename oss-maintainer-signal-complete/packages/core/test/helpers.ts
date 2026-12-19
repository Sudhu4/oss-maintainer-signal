import type { RepoSnapshot } from '../src/types';

export const NOW = '2026-01-01T12:00:00.000Z';

const MS_PER_DAY = 86_400_000;
const MS_PER_HOUR = 3_600_000;

/**
 * Build an ISO timestamp `offsetDays` from NOW, at the given UTC hour.
 * Defaults to noon so the timestamp is in "business hours" on its weekday.
 */
export function iso(offsetDaysFromNow: number, hourUtc = 12): string {
  const base = new Date(NOW).getTime();
  return new Date(base + offsetDaysFromNow * MS_PER_DAY + (hourUtc - 12) * MS_PER_HOUR).toISOString();
}

export function makeSnapshot(partial: Partial<RepoSnapshot> & Pick<RepoSnapshot, 'repo'>): RepoSnapshot {
  return {
    collectedAt: NOW,
    windowDays: 90,
    contributors: [],
    issues: [],
    pullRequests: [],
    commits: [],
    ...partial,
  };
}
