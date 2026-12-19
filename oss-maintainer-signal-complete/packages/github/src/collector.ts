import type { Contributor, RepoSnapshot } from '@oss-signal/core';
import { createClient, parseRepository } from './client';
import { collectResponses } from './responses';
import type { CollectedRepo, GitHubOptions } from './types';

type Row = {
  number: number;
  node_id?: string;
  user?: { login: string };
  created_at: string;
  closed_at: string | null;
  comments: number;
  assignees?: unknown[];
  assignee?: unknown;
  pull_request?: { merged_at?: string | null };
};
type Change = {
  sha: string;
  author?: { login?: string };
  commit: { author?: { name: string; date: string }; committer?: { date: string } };
};
type Collaborator = {
  login: string;
  permissions?: { push?: boolean; maintain?: boolean; admin?: boolean };
};
const day = 86400000;
export async function collectRepo(
  owner: string,
  name: string,
  options: GitHubOptions = {},
): Promise<CollectedRepo> {
  const repo = parseRepository(owner + '/' + name);
  const path = '/repos/' + repo.owner + '/' + repo.name;
  const api = createClient(options);
  const now = Date.now();
  const windowDays = options.windowDays ?? 90;
  const limits = [
    windowDays,
    options.maxIssues,
    options.maxCommits,
    options.maxContributors,
    options.maxPullRequests,
    options.maxReviewChecks,
  ];
  if (limits.some((n) => n !== undefined && (!Number.isSafeInteger(n) || n < 1)))
    throw Error('Window and limits must be positive integers.');
  const since = now - windowDays * day;
  const start = new Date(since).toISOString();
  const notes: string[] = [];
  const gaps: NonNullable<RepoSnapshot['gaps']> = {};
  const snapshot: RepoSnapshot = {
    repo,
    collectedAt: new Date(now).toISOString(),
    windowDays,
    commits: [],
    issues: [],
    pullRequests: [],
    contributors: [],
    notes,
    gaps,
  };
  const { commits, issues, pullRequests } = snapshot;
  const contributors = new Map<string, Contributor>();
  const nodeIds = new Map<number, string>();
  const limit = api.authenticated ? Infinity : 500;
  const maxIssues = options.maxIssues ?? limit,
    maxPrs = options.maxPullRequests ?? limit;
  const seen = new Set<number>();
  const hashes = new Set<string>();
  const reason = (err: unknown) => {
    if (options.signal?.aborted) throw err;
    const code = (err as { status?: number })?.status;
    if (code === 401 || code === 404) throw err;
    return code ? 'GitHub HTTP ' + code : 'request failed or timed out';
  };
  const missing = new Set<'issues' | 'prs'>();
  async function items(state: 'open' | 'closed') {
    // Independent budgets prevent old open work from crowding out recent closures.
    let issueCount = 0,
      prCount = 0;
    function gap(message: string, kind?: 'issues' | 'prs') {
      if (kind !== 'issues') missing.add('prs');
      if (kind !== 'prs') missing.add('issues');
      if (state === 'closed') gaps.closures ??= message;
      else {
        if (kind !== 'prs') gaps.openIssues ??= message;
        if (kind !== 'issues') gaps.openPrs ??= message;
      }
    }
    for (let page = 1; ; page++) {
      let result;
      try {
        result = await api.page<Row>(path + '/issues', {
          state,
          sort: 'created',
          direction: 'desc',
          per_page: 100,
          page,
          ...(state === 'closed' ? { since: start } : {}),
        });
      } catch (err) {
        if (page === 1 && state === 'open' && !commits.length) throw err;
        gap(`Incomplete ${state} issues and PRs on page ${page} (${reason(err)}).`);
        break;
      }
      const before = seen.size;
      for (const row of result.rows) {
        const kind = row.pull_request ? 'prs' : 'issues';
        if (!Number.isSafeInteger(row.number) || !Number.isFinite(Date.parse(row.created_at))) {
          gap(`Invalid ${state} item or creation date on page ${page}.`, kind);
          continue;
        }
        if (seen.has(row.number)) continue;
        seen.add(row.number);
        const created = Date.parse(row.created_at);
        if (created > now) continue;
        const mergedAt = row.pull_request?.merged_at ?? null;
        if (state === 'closed') {
          const end = Date.parse(mergedAt ?? row.closed_at ?? '');
          if (!Number.isFinite(end) || end < created) {
            gap(`Invalid closure time on #${row.number}.`, kind);
            continue;
          }
          if (end < since || end > now) continue;
        }
        const shared = {
          number: row.number,
          author: row.user?.login ?? 'unknown',
          createdAt: row.created_at,
          closedAt: row.closed_at,
          state,
        };
        if (row.pull_request) {
          if (++prCount > maxPrs) {
            gap(`Sampling limits reached for ${state} pull requests (${maxPrs}).`, kind);
            continue;
          }
          pullRequests.push({ ...shared, mergedAt, state: mergedAt ? 'merged' : state, reviews: 0 });
        } else {
          if (++issueCount > maxIssues) {
            gap(`Sampling limits reached for ${state} issues (${maxIssues}).`, kind);
            continue;
          }
          issues.push({
            ...shared,
            comments: row.comments,
            assigned: !!row.assignee || !!row.assignees?.length,
          });
        }
        if (state === 'open' && row.node_id) nodeIds.set(row.number, row.node_id);
      }
      if (!result.next) break;
      if (before === seen.size || (issueCount >= maxIssues && prCount >= maxPrs)) {
        gap(
          before === seen.size
            ? `Repeated or empty ${state} page ${page}.`
            : `Sampling limits reached for ${state} queue.`,
        );
        break;
      }
    }
  }
  async function changes() {
    const max = options.maxCommits ?? limit;
    for (let page = 1; ; page++) {
      let result;
      try {
        result = await api.page<Change>(path + '/commits', {
          since: start,
          until: snapshot.collectedAt,
          per_page: 100,
          page,
        });
      } catch (err) {
        if (page === 1) throw err;
        gaps.commits = `Incomplete commits on page ${page} (${reason(err)}).`;
        break;
      }
      const before = hashes.size;
      for (const c of result.rows) {
        if (hashes.has(c.sha)) continue;
        hashes.add(c.sha);
        const authoredAt = c.commit.author?.date ?? c.commit.committer?.date;
        if (!authoredAt || !Number.isFinite(Date.parse(authoredAt))) {
          gaps.commits ??= 'Commit timestamp missing or invalid.';
          continue;
        }
        if (Date.parse(authoredAt) < since || Date.parse(authoredAt) > now) continue;
        if (commits.length >= max) {
          gaps.commits = `Sampling limits reached for commits (${max}).`;
          return;
        }
        const author = c.author?.login ?? c.commit.author?.name ?? 'unknown';
        commits.push({ sha: c.sha, author, authoredAt });
        const stats = contributors.get(author) ?? { login: author, contributions: 0 };
        stats.contributions++;
        contributors.set(author, stats);
      }
      if (!result.next) break;
      if (hashes.size === before) {
        gaps.commits = `Repeated or empty commit page ${page}.`;
        break;
      }
    }
  }
  await changes();
  await items('open');
  await items('closed');
  const active = [...contributors.values()].sort((a, b) => b.contributions - a.contributions);
  const maxAuthors = options.maxContributors ?? limit;
  if (active.length > maxAuthors) gaps.roles = `Sampling limits reached for authors (${maxAuthors}).`;
  snapshot.contributors = active.slice(0, maxAuthors);
  if (api.authenticated) {
    try {
      const writers = new Set<string>(),
        logins = new Set<string>();
      for (let page = 1; ; page++) {
        const result = await api.page<Collaborator>(path + '/collaborators', { per_page: 100, page });
        const before = logins.size;
        for (const c of result.rows) {
          logins.add(c.login);
          if (c.permissions?.push || c.permissions?.admin || c.permissions?.maintain)
            writers.add(c.login);
        }
        if (!result.next) break;
        if (logins.size === before) throw Error('Repeated collaborators page.');
      }
      for (const c of snapshot.contributors) c.isMaintainer = writers.has(c.login);
    } catch (err) {
      if (options.signal?.aborted) throw err;
      notes.push('Collaborator roles unavailable.');
    }
  }
  if (!snapshot.contributors.some((c) => c.isMaintainer))
    notes.push('Workload uses active commit authors as a proxy for maintainers.');
  if (!gaps.openIssues && !gaps.openPrs) await collectResponses(api, path, snapshot, nodeIds, options);
  snapshot.reviewCoverage = !gaps.reviews && !gaps.openPrs;
  const count = (n: number, incomplete: boolean) => ({ analyzed: n, total: incomplete ? null : n });
  snapshot.coverage = {
    commits: count(commits.length, !!gaps.commits),
    prs: count(pullRequests.length, missing.has('prs')),
    issues: count(issues.length, missing.has('issues')),
  };
  const reasons = [...new Set(Object.values(gaps))];
  notes.push(...reasons);
  snapshot.partial = reasons.length > 0;
  return { snapshot, rateLimit: api.limit() };
}
