import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computeSignals } from '@oss-signal/core';
import { collectRepo, type GitHubOptions } from '../src';
import { readReports } from '../../web/src/reports';
const now = '2026-12-19T14:30:00Z';
const created = '2026-12-17T14:30:00Z';
const closed = '2026-12-18T14:30:00Z';
const issue = (number: number) => ({
  number,
  created_at: created,
  user: { login: 'guest' },
  comments: 0,
  closed_at: null,
  node_id: 'id' + number,
});
const pr = (number: number) => ({ ...issue(number), pull_request: {} });
const commits = Array.from({ length: 5 }, (_, i) => ({
  sha: 'c' + i,
  author: { login: 'user' + i },
  commit: { author: { date: created } },
}));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(now));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function setup(handler: (url: URL, init: RequestInit) => Response) {
  const fetcher = vi.fn(async (url: URL | string, init: RequestInit) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/commits')) return Response.json(commits);
    if (u.pathname.endsWith('/collaborators')) return Response.json([]);
    return handler(u, init);
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
async function scan(options: GitHubOptions = {}) {
  const { snapshot } = await collectRepo('owner', 'repo', options);
  const report = computeSignals(snapshot);
  expect(report).toEqual(computeSignals(snapshot));
  expect(readReports(JSON.stringify(report)).reports[0]).toEqual(report);
  return { snapshot, report, signal: (id: string) => report.signals.find((s) => s.id === id)! };
}

it('paginates both queues beyond 500 with an environment token, batches reviews and keeps backlog', async () => {
  vi.stubEnv('GITHUB_TOKEN', 'fake-test');
  const open = Array.from({ length: 501 }, (_, i) => [issue(2 * i + 1), pr(2 * i + 2)]).flat();
  const done = Array.from({ length: 501 }, (_, i) => [issue(2000 + 2 * i), pr(2001 + 2 * i)])
    .flat()
    .map((r) => ({ ...r, closed_at: closed }));
  let batches = 0;
  setup((u, init) => {
    if (new Headers(init.headers).get('authorization') !== 'Bearer fake-test') throw Error('No token');
    if (u.pathname === '/graphql') {
      batches++;
      const ids = JSON.parse(String(init.body)).variables.ids as string[];
      return Response.json({
        data: { nodes: ids.map((id) => ({ number: Number(id.slice(2)), reviews: { totalCount: 1 } })) },
      });
    }
    const start = (Number(u.searchParams.get('page')) - 1) * 100;
    const list = u.searchParams.get('state') === 'open' ? open : done;
    return Response.json(list.slice(start, start + 100));
  });
  const { report, signal } = await scan();
  expect(report).toMatchObject({
    partial: false,
    status: 'verified',
    coverage: {
      issues: { analyzed: 1002, total: 1002 },
      prs: { analyzed: 1002, total: 1002 },
    },
  });
  expect(signal('backlog').value).toBe(501);
  expect(report.composite.breakdown.find((b) => b.id === 'backlog')?.weight).toBe(10);
  expect(signal('resolution-latency').details.closedItems).toBe(1002);
  expect(batches).toBe(13);
  expect(JSON.stringify(report)).not.toContain('fake-test');
});
it('checks actual responders, skips assigned issues and reads past the first comments page', async () => {
  const open = [1, 2, 3, 4].map((n) => ({
    ...issue(n),
    comments: n === 1 ? 101 : 1,
    assignees: n === 4 ? [{}] : [],
  }));
  const calls = setup((u) => {
    if (u.pathname.endsWith('/issues'))
      return Response.json(u.searchParams.get('state') === 'open' ? open : []);
    if (u.pathname.endsWith('/1/comments') && u.searchParams.get('page') === '1')
      return Response.json(
        Array.from({ length: 100 }, (_, i) => ({
          id: i,
          user: { login: 'other' },
          author_association: 'NONE',
        })),
      );
    return Response.json([
      {
        id: 101,
        user: { login: u.pathname.endsWith('/2/comments') ? 'guest' : 'admin' },
        author_association: u.pathname.endsWith('/3/comments') ? 'NONE' : 'OWNER',
      },
    ]);
  });
  const { signal, report } = await scan({ token: '' });
  expect(report.partial).toBe(false);
  expect(signal('backlog').value).toBe(2);
  expect(calls.mock.calls.some(([u]) => String(u).includes('/4/comments'))).toBe(false);
});
it('uses REST when a batch is denied and does not cap review checks at 30', async () => {
  const open = Array.from({ length: 35 }, (_, i) => pr(i + 1));
  const calls = setup((u) => {
    if (u.pathname === '/graphql') return new Response(null, { status: 403 });
    if (u.pathname.endsWith('/issues'))
      return Response.json(u.searchParams.get('state') === 'open' ? open : []);
    return Response.json([]);
  });
  const { signal, report } = await scan({ token: 'fake' });
  expect(calls.mock.calls.filter(([u]) => String(u).includes('/reviews'))).toHaveLength(35);
  expect(report.partial).toBe(false);
  expect(signal('backlog').value).toBe(35);
});
it('uses batch issue evidence and fetches unresolved long threads from REST', async () => {
  setup((u) => {
    if (u.pathname === '/graphql')
      return Response.json({
        data: {
          nodes: [1, 2].map((number) => ({
            number,
            comments: {
              totalCount: 1,
              pageInfo: { hasNextPage: number === 2 },
              nodes: number === 2 ? [] : [{ author: { login: 'lead' }, authorAssociation: 'MEMBER' }],
            },
          })),
        },
      });
    if (u.pathname.endsWith('/2/comments'))
      return Response.json([{ id: 3, user: { login: 'peer' }, author_association: 'NONE' }]);
    if (u.pathname.endsWith('/issues'))
      return Response.json(
        u.searchParams.get('state') === 'open' ? [1, 2].map((n) => ({ ...issue(n), comments: 1 })) : [],
      );
    return new Response(null, { status: 403 });
  });
  const { report, signal } = await scan({ token: 'fake' });
  expect(report.partial).toBe(false);
  expect(signal('backlog').value).toBe(1);
});
it('does not return a definitive high score for a capped open sample', async () => {
  setup((u) =>
    Response.json(u.searchParams.get('state') === 'open' ? [issue(1), issue(2), issue(3)] : []),
  );
  const { signal, report } = await scan({ maxIssues: 2, token: '' });
  expect(report).toMatchObject({
    partial: true,
    status: 'needs_review',
    composite: { score: null, band: 'unavailable' },
  });
  expect(signal('workload').available).toBe(false);
  expect(signal('backlog').available).toBe(false);
  expect(report.coverage?.issues).toEqual({ analyzed: 2, total: null });
});
it.each(['limit', 'denied', 'repeat'])(
  'withholds truncated closure median and risk on %s',
  async (mode) => {
    const page = Array.from({ length: 100 }, (_, i) => ({ ...issue(i + 1), closed_at: created }));
    setup((u) => {
      if (u.searchParams.get('state') !== 'closed') return Response.json([]);
      if (mode === 'denied' && u.searchParams.get('page') === '2')
        return new Response(null, { status: 429 });
      return Response.json(page);
    });
    const { report, signal } = await scan({ token: '', maxIssues: mode === 'limit' ? 5 : 500 });
    expect(report).toMatchObject({
      partial: true,
      status: 'needs_review',
      composite: { score: null, band: 'unavailable' },
    });
    expect(signal('resolution-latency')).toMatchObject({ available: false, unit: 'n/a' });
    expect(report.composite.breakdown.some((b) => b.id === 'resolution-latency')).toBe(false);
  },
);
it('keeps open and closed budgets separate, follows Link and deduplicates overlaps', async () => {
  setup((u) => {
    if (u.searchParams.get('state') === 'open') return Response.json([issue(1), issue(2)]);
    if (u.searchParams.get('page') === '1')
      return Response.json([{ ...issue(3), closed_at: closed }], {
        headers: { link: '<https://example.invalid?page=2>; rel="next"' },
      });
    return Response.json([3, 4].map((n) => ({ ...issue(n), closed_at: closed })));
  });
  const { report, signal } = await scan({ token: '', maxIssues: 2 });
  expect(report.partial).toBe(false);
  expect(report.coverage?.issues.analyzed).toBe(4);
  expect(signal('resolution-latency').details.closedItems).toBe(2);
});
it('fails closed if expected comments are missing', async () => {
  setup((u) =>
    Response.json(u.searchParams.get('state') === 'open' ? [{ ...issue(2), comments: 4 }] : []),
  );
  const { report, signal } = await scan({ token: '' });
  expect(report.partial).toBe(true);
  expect(signal('backlog').details.note).toMatch(/comment coverage on #2/);
});
it('preserves authentication errors instead of inventing a sample', async () => {
  setup(() => new Response(null, { status: 401 }));
  await expect(scan({ token: 'fake' })).rejects.toThrow(/rejected/);
});
