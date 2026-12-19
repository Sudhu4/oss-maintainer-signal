import type { RepoSnapshot } from '@oss-signal/core';

export interface GitHubOptions {
  signal?: AbortSignal;
  /** Optional caller budget. No default cap on review checks. */
  maxReviewChecks?: number;
  /** GitHub personal access token. Falls back to GITHUB_TOKEN / GH_TOKEN. */
  token?: string;
  /** Analysis window in days. Defaults to 90. */
  windowDays?: number;
  /** Optional limit on commits. Default is unlimited with authentication, 500 otherwise. */
  maxCommits?: number;
  /** Optional limit on issues. Default is unlimited with authentication, 500 otherwise. */
  maxIssues?: number;
  /** Optional limit on pull requests. Default is unlimited with authentication, 500 otherwise. */
  maxPullRequests?: number;
  /** Optional limit on contributors. Default is unlimited with authentication, 500 otherwise. */
  maxContributors?: number;
  /** Override the base URL, for GitHub Enterprise. */
  baseUrl?: string;
}

export interface CollectedRepo {
  snapshot: RepoSnapshot;
  /** Remaining rate-limit budget after the collection, when available. */
  rateLimit?: { remaining: number; limit: number; resetAt: string };
}
