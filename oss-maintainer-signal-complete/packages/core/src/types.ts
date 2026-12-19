export type Severity = 'low' | 'moderate' | 'high' | 'critical';

export type RiskBand = 'healthy' | 'watch' | 'stressed' | 'critical' | 'unavailable';

export interface RepositoryRef {
  owner: string;
  name: string;
}

export interface Contributor {
  /** GitHub login. */
  login: string;
  /** Human-readable name, when known. */
  name?: string | null;
  /** Commits authored within the analysis window. */
  contributions: number;
  /** True when the contributor has write/maintain access to the repository. */
  isMaintainer?: boolean;
  /** ISO timestamp of the first commit in the window. */
  firstContributionAt?: string;
  /** ISO timestamp of the last commit in the window. */
  lastContributionAt?: string;
}

export type IssueState = 'open' | 'closed';

export interface Issue {
  number: number;
  author: string;
  createdAt: string;
  closedAt?: string | null;
  state: IssueState;
  /** Number of comments (excludes the author's own description). */
  comments: number;
  /** Missing values mean the collector could not verify that observation. */
  assigned?: boolean;
  maintainerReplied?: boolean;
}

export type PullRequestState = 'open' | 'merged' | 'closed';

export interface PullRequest {
  number: number;
  author: string;
  createdAt: string;
  closedAt?: string | null;
  mergedAt?: string | null;
  state: PullRequestState;
  /** Number of observed reviews, capped at one by the collector. */
  reviews: number;
}

export interface Commit {
  sha: string;
  /** GitHub login when linked, otherwise the author email/name. */
  author: string;
  authoredAt: string;
}

export interface CoverageCount {
  analyzed: number;
  /** Null when pagination ended before the provider supplied a reliable total. */
  total: number | null;
}

export interface ScanCoverage {
  commits: CoverageCount;
  prs: CoverageCount;
  issues: CoverageCount;
}

export interface RepoSnapshot {
  synthetic?: boolean;
  coverage?: ScanCoverage;
  partial?: boolean;
  /** Missing evidence by collection stage. Never treat missing observations as measured zeros. */
  gaps?: Partial<
    Record<'commits' | 'openIssues' | 'openPrs' | 'closures' | 'comments' | 'reviews' | 'roles', string>
  >;
  reviewCoverage?: boolean;
  notes?: string[];
  repo: RepositoryRef;
  /** ISO timestamp when the snapshot was collected. */
  collectedAt: string;
  /** Analysis window in days. */
  windowDays: number;
  contributors: Contributor[];
  issues: Issue[];
  pullRequests: PullRequest[];
  commits: Commit[];
}

export interface SignalResult {
  /** Stable identifier, e.g. "bus-factor". */
  id: string;
  /** Short human label. */
  label: string;
  /** One-line description of what is measured. */
  description: string;
  severity: Severity;
  /** 0 (healthy) .. 100 (severe burnout/capacity risk). */
  score: number;
  /** The underlying measurement. */
  value: number;
  /** Human-readable unit for `value`. */
  unit: string;
  /** Additional context about the computation. */
  details: Record<string, unknown>;
  /** False when there was not enough data to compute the signal. */
  available?: boolean;
  confidence?: 'low_confidence';
}

export interface CompositeScore {
  /** Null when incomplete sampling prevents a final rating. */
  score: number | null;
  soloAdjustment?: boolean;
  band: RiskBand;
  /** Per-signal contribution to the composite score. */
  breakdown: Array<{
    id: string;
    /** Effective weight, as a percentage of the total. */
    weight: number;
    score: number;
    weighted: number;
  }>;
}

export interface SignalReport {
  partial?: boolean;
  status?: 'verified' | 'needs_review' | 'unknown';
  synthetic?: boolean;
  /** Reports generated before version 2 omit this field. */
  scoringVersion?: number;
  coverage?: ScanCoverage;
  notes?: string[];
  repo: RepositoryRef;
  collectedAt: string;
  windowDays: number;
  signals: SignalResult[];
  composite: CompositeScore;
}

export interface SignalContext {
  /** End of the analysis window, ms since epoch. */
  now: number;
  /** Start of the analysis window, ms since epoch. */
  windowStart: number;
  windowDays: number;
}

export type SignalFn = (snapshot: RepoSnapshot, ctx: SignalContext) => SignalResult;
