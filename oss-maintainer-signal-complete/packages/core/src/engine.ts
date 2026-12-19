import type { CompositeScore, RepoSnapshot, SignalContext, SignalReport, SignalResult } from './types';
import { bandFromScore, round1, SCORING_VERSION, unavailable } from './util';
import { signalWeights, signals } from './signals';

export interface EngineOptions {
  /** Analysis window in days. Defaults to the snapshot's window, then 90. */
  windowDays?: number;
  /** Override "now" for deterministic results. ISO string or ms since epoch. */
  now?: string | number;
  /** Optional subset of signal ids to compute. Defaults to all signals. */
  only?: string[];
}

const MS_PER_DAY = 86_400_000;

function collectionGaps(s: RepoSnapshot) {
  const gaps = { ...s.gaps };
  if (s.reviewCoverage === false) gaps.reviews ??= 'Incomplete review coverage.';
  if (s.coverage) {
    const incomplete = (c: typeof s.coverage.commits) => c.total === null || c.analyzed < c.total;
    if (incomplete(s.coverage.commits)) gaps.commits ??= 'Incomplete commit history.';
    // For external snapshots with only overall coverage, neither open nor closed counts are reliable.
    if (incomplete(s.coverage.issues) && !gaps.openIssues && !gaps.closures)
      gaps.openIssues = gaps.closures = 'Incomplete issue sample.';
    if (incomplete(s.coverage.prs) && !gaps.openPrs && !gaps.closures)
      gaps.openPrs = gaps.closures = 'Incomplete pull request sample.';
  }
  const legacyLimit = s.notes?.some((note) =>
    /sampling limits reached|incomplete review coverage/i.test(note),
  );
  if ((s.partial || legacyLimit) && !Object.values(gaps).some(Boolean))
    gaps.openIssues =
      gaps.openPrs =
      gaps.closures =
      gaps.commits =
        'Sample incomplete. Missing scope unknown.';
  return gaps;
}

function gapFor(id: string, g: ReturnType<typeof collectionGaps>) {
  switch (id) {
    case 'backlog':
      return g.openIssues || g.openPrs || g.comments || g.reviews;
    case 'resolution-latency':
      return g.closures;
    case 'stale-prs':
      return g.openPrs;
    case 'workload':
      return g.openIssues || g.openPrs || g.commits || g.roles;
    default:
      return g.commits;
  }
}

export class SignalEngine {
  constructor(private readonly options: EngineOptions = {}) {}

  compute(snapshot: RepoSnapshot): SignalReport {
    const windowDays = this.options.windowDays ?? snapshot.windowDays ?? 90;
    const now = new Date(this.options.now ?? snapshot.collectedAt).getTime();
    if (!Number.isFinite(now) || !Number.isSafeInteger(windowDays) || windowDays <= 0)
      throw new Error('Expected a valid observation date and a positive window.');
    if (this.options.only) {
      const unknown = this.options.only.filter((id) => !signals.some((s) => s.id === id));
      if (unknown.length || !this.options.only.length)
        throw new Error('Unknown or empty signal selection: ' + unknown.join(', '));
    }
    const ctx: SignalContext = {
      now,
      windowDays,
      windowStart: now - windowDays * MS_PER_DAY,
    };

    const selected = signals.filter(
      (signal) => !this.options.only || this.options.only.includes(signal.id),
    );
    const inWindow = (date?: string | null) =>
      !!date && Date.parse(date) >= ctx.windowStart && Date.parse(date) <= now;
    const commits = [
      ...new Map(snapshot.commits.filter((c) => inWindow(c.authoredAt)).map((c) => [c.sha, c])).values(),
    ];
    const counts = new Map<string, number>();
    for (const c of commits) counts.set(c.author, (counts.get(c.author) ?? 0) + 1);
    // One author population drives bus factor, concentration and workload.
    // Aggregate-only snapshots remain usable for their original window.
    const roles = new Map(snapshot.contributors.map((c) => [c.login, c]));
    const contributors =
      snapshot.commits.length || windowDays !== snapshot.windowDays
        ? Array.from(counts, ([login, contributions]) => ({ ...roles.get(login), login, contributions }))
        : snapshot.contributors;
    const gaps = collectionGaps(snapshot);
    const partial = Object.values(gaps).some(Boolean);
    const scoped: RepoSnapshot = {
      ...snapshot,
      commits,
      contributors,
      issues: [...new Map(snapshot.issues.map((i) => [i.number, i])).values()].filter(
        (i) => Date.parse(i.createdAt) <= now && (i.state === 'open' || inWindow(i.closedAt)),
      ),
      pullRequests: [...new Map(snapshot.pullRequests.map((p) => [p.number, p])).values()].filter(
        (p) =>
          Date.parse(p.createdAt) <= now && (p.state === 'open' || inWindow(p.mergedAt ?? p.closedAt)),
      ),
    };
    const empty =
      !scoped.commits.length &&
      !scoped.issues.length &&
      !scoped.pullRequests.length &&
      !scoped.contributors.some((c) => c.contributions > 0);
    const results = selected.map((signal) => {
      const result = signal(scoped, ctx);
      const reason = gapFor(result.id, gaps);
      if (reason) return unavailable(result.id, result.label, result.description, reason);
      return empty
        ? unavailable(result.id, result.label, result.description, 'No activity in this snapshot.')
        : result;
    });

    const active = contributors.filter((c) => c.contributions > 0);
    const solo = active.length === 1 || active.filter((c) => c.isMaintainer).length === 1;
    const smooth =
      !partial &&
      solo &&
      ['backlog', 'stale-prs', 'resolution-latency'].every((id) =>
        results.some((s) => s.id === id && s.available !== false && s.score <= 30),
      ) &&
      results.some((s) => continuity.has(s.id) && s.available !== false);
    const composite = compositeFor(results, partial, smooth);
    return {
      scoringVersion: SCORING_VERSION,
      partial,
      status: partial ? 'needs_review' : composite.breakdown.length ? 'verified' : 'unknown',
      ...(snapshot.coverage ? { coverage: snapshot.coverage } : {}),
      repo: snapshot.repo,
      ...(snapshot.synthetic ? { synthetic: true } : {}),
      collectedAt: new Date(now).toISOString(),
      ...(snapshot.notes?.length ? { notes: snapshot.notes } : {}),
      windowDays,
      signals: results,
      composite,
    };
  }
}
const continuity = new Set(['bus-factor', 'contributor-concentration']);
export function compositeFor(results: SignalResult[], partial = false, smooth = false): CompositeScore {
  const weightFor = (id: string) => signalWeights[id] * (smooth && continuity.has(id) ? 0.5 : 1);
  const available = results.filter((r) => r.available !== false);
  const totalWeight = available.reduce((acc, r) => acc + weightFor(r.id), 0);

  const breakdown = available.map((r) => {
    const weight = weightFor(r.id);
    const effectiveWeight = totalWeight > 0 ? weight / totalWeight : 0;
    return {
      id: r.id,
      weight: round1(effectiveWeight * 100),
      score: r.score,
      weighted: round1(effectiveWeight * r.score),
    };
  });

  const score = totalWeight
    ? round1(available.reduce((sum, r) => sum + r.score * weightFor(r.id), 0) / totalWeight)
    : 0;
  return {
    score: partial ? null : score,
    band: !partial && totalWeight ? bandFromScore(score) : 'unavailable',
    breakdown,
    ...(smooth ? { soloAdjustment: true } : {}),
  };
}

/** One-shot helper: compute a full report for a snapshot. */
export function computeSignals(snapshot: RepoSnapshot, options: EngineOptions = {}): SignalReport {
  return new SignalEngine(options).compute(snapshot);
}
