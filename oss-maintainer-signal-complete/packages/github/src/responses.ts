import type { Issue, PullRequest, RepoSnapshot } from '@oss-signal/core';
import type { createClient } from './client';
import type { GitHubOptions } from './types';

type Comment = { author?: { login: string } | null; authorAssociation?: string };
type Batch = {
  number: number;
  reviews?: { totalCount: number };
  comments?: { totalCount: number; pageInfo: { hasNextPage: boolean }; nodes: Comment[] };
};
type RestComment = { id: number; user?: { login: string }; author_association?: string };
type Target = Issue | PullRequest;
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
function reply(issue: Issue, c: Comment) {
  return (
    !!c.author?.login &&
    c.author.login.toLowerCase() !== issue.author.toLowerCase() &&
    ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(c.authorAssociation ?? '')
  );
}

export async function collectResponses(
  api: ReturnType<typeof createClient>,
  path: string,
  snapshot: RepoSnapshot,
  ids: Map<number, string>,
  options: GitHubOptions,
) {
  const gaps = snapshot.gaps!;
  const queue: Target[] = [];
  for (const issue of snapshot.issues) {
    if (issue.state !== 'open' || issue.assigned) continue;
    if (issue.comments === 0) issue.maintainerReplied = false;
    else queue.push(issue);
  }
  const prs = snapshot.pullRequests.filter((pr) => pr.state === 'open');
  const budget = options.maxReviewChecks ?? Infinity;
  if (prs.length > budget)
    gaps.reviews = `Incomplete review coverage. Limit of ${budget} checks for ${prs.length} open PRs.`;
  for (const pr of prs.slice(0, budget)) queue.push(pr);
  const done = new Set<number>();
  // Only use node IDs on github.com. Missing IDs, long threads or GraphQL errors fall back to REST.
  if (api.authenticated && !options.baseUrl) {
    const batchable = queue.filter((t) => ids.has(t.number));
    for (let i = 0; i < batchable.length; i += 40) {
      const group = batchable.slice(i, i + 40);
      try {
        const nodes = await api.nodes<Batch | null>(group.map((t) => ids.get(t.number)!));
        group.forEach((target, j) => {
          const row = nodes[j];
          if (!row || row.number !== target.number) return;
          if ('reviews' in target) {
            if (!row.reviews || !count(row.reviews.totalCount)) return;
            target.reviews = Number(row.reviews.totalCount > 0);
          } else {
            const thread = row.comments;
            if (!thread || !Array.isArray(thread.nodes)) return;
            const answered = thread.nodes.some((c) => c && reply(target, c));
            if (
              !answered &&
              (thread.pageInfo?.hasNextPage !== false ||
                thread.nodes.length !== thread.totalCount ||
                thread.nodes.length !== target.comments ||
                thread.nodes.some((c) => !c?.authorAssociation))
            )
              return;
            target.maintainerReplied = answered;
          }
          done.add(target.number);
        });
      } catch (err) {
        if (options.signal?.aborted) throw err;
        break;
      }
    }
  }

  async function hasReply(issue: Issue) {
    const seen = new Set<number>();
    for (let page = 1; ; page++) {
      const result = await api.page<RestComment>(path + '/issues/' + issue.number + '/comments', {
        per_page: 100,
        page,
      });
      const before = seen.size;
      for (const c of result.rows) {
        if (reply(issue, { author: c.user, authorAssociation: c.author_association })) return true;
        if (!c.author_association || !Number.isSafeInteger(c.id))
          throw Error('Missing comment metadata.');
        seen.add(c.id);
      }
      if (!result.next) {
        if (count(issue.comments) && seen.size < issue.comments) throw Error('Missing comments.');
        issue.comments = seen.size;
        return false;
      }
      if (before === seen.size) throw Error('Repeated comments page.');
    }
  }
  for (const item of queue) {
    if (done.has(item.number)) continue;
    try {
      if ('reviews' in item) {
        const reviews = await api.get<unknown>(path + '/pulls/' + item.number + '/reviews', {
          per_page: 1,
        });
        item.reviews = Number(reviews.length > 0);
      } else item.maintainerReplied = await hasReply(item);
      done.add(item.number);
    } catch (err) {
      if (options.signal?.aborted) throw err;
      const status = (err as { status?: number })?.status;
      const reason = status ? 'HTTP ' + status : 'missing data or request failure';
      const key = 'reviews' in item ? 'reviews' : 'comments';
      const name = key === 'reviews' ? 'review' : 'issue comment';
      gaps[key] =
        `Incomplete ${name} coverage on #${item.number} (${reason}). Checked ${done.size}/${queue.length} pending items.`;
      break;
    }
  }
}
