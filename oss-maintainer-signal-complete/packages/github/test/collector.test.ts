import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeSignals } from '@oss-signal/core';
import { collectRepo, createClient, parseRepository } from '../src';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const date = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
const change = (n: number, login = 'sam', age = 4) => ({
  sha: String(n),
  author: { login },
  commit: { author: { name: login, date: date(age) } },
});
const pr = (number: number) => ({
  number,
  created_at: date(160),
  closed_at: null,
  pull_request: {},
  comments: 0,
});
const mock = (respond: (url: URL, init: RequestInit) => Response) => {
  const fn = vi.fn(async (url: URL, init: RequestInit) => respond(url, init));
  vi.stubGlobal('fetch', fn);
  return fn;
};
describe('GitHub snapshot', () => {
  it('keeps old open work, separates PRs, checks roles and filters closed work by date', async () => {
    const requests = mock((url, init) => {
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer test-only');
      expect(url.pathname.startsWith('/repos/org/project/')).toBe(true);
      if (url.pathname.endsWith('/commits'))
        return Response.json([change(1), change(2, 'alex'), change(3, 'old', 120)]);
      if (url.pathname.endsWith('/collaborators'))
        return Response.json([
          { login: 'sam', permissions: { maintain: true } },
          { login: 'alex', permissions: { push: false } },
        ]);
      if (url.pathname.endsWith('/pulls/1/reviews')) return Response.json([{ id: 14 }]);
      if (url.searchParams.get('state') === 'open') {
        expect(url.searchParams.has('since')).toBe(false);
        return Response.json([
          pr(1),
          { number: 2, created_at: date(150), comments: 0, closed_at: null },
        ]);
      }
      expect(url.searchParams.has('since')).toBe(true);
      return Response.json([
        { ...pr(3), closed_at: date(2), pull_request: { merged_at: date(2) } },
        { ...pr(4), closed_at: date(100) },
      ]);
    });
    const { snapshot } = await collectRepo('org', 'project', { token: 'test-only' });
    expect(requests).toHaveBeenCalledTimes(5);
    expect(snapshot.commits).toHaveLength(2);
    expect(snapshot.issues).toHaveLength(1);
    expect(snapshot.pullRequests.map((p) => p.state)).toEqual(['open', 'merged']);
    expect(snapshot.contributors.find((c) => c.login === 'sam')?.isMaintainer).toBe(true);
    const report = computeSignals(snapshot);
    const values = Object.fromEntries(report.signals.map((s) => [s.id, s.value]));
    expect(values).toMatchObject({ 'stale-prs': 1, workload: 2, backlog: 1, 'resolution-latency': 158 });
    expect(JSON.stringify(report)).not.toContain('test-only');
  });
  it('marks missing reviews as a coverage gap and rescores', async () => {
    mock((url) => Response.json(url.searchParams.get('state') === 'open' ? [pr(1), pr(2)] : []));
    const { snapshot } = await collectRepo('org', 'project', { token: '', maxReviewChecks: 1 });
    expect(snapshot.reviewCoverage).toBe(false);
    expect(computeSignals(snapshot).composite.breakdown).toEqual([
      { id: 'stale-prs', weight: 100, score: 42.5, weighted: 42.5 },
    ]);
  });
  it('handles inaccessible collaborators and failed review requests separately', async () => {
    mock((url) =>
      url.pathname.endsWith('/commits')
        ? Response.json([change(1)])
        : url.pathname.endsWith('/issues')
          ? Response.json(url.searchParams.get('state') === 'open' ? [pr(7)] : [])
          : new Response(null, { status: 403 }),
    );
    const { snapshot } = await collectRepo('org', 'project', { token: 'test-only' });
    expect(snapshot.notes?.join(' ')).toMatch(/roles unavailable.*proxy.*Incomplete review/);
    expect(computeSignals(snapshot).signals.find((s) => s.id === 'workload')?.unit).toBe(
      'items / author',
    );
  });
  it('paginates commits and reports truncation plus rate-limit metadata', async () => {
    mock((url) =>
      Response.json(
        url.pathname.endsWith('/commits')
          ? Array.from({ length: 100 }, (_, i) => change(i + 100 * Number(url.searchParams.get('page'))))
          : [],
        {
          headers: {
            'x-ratelimit-remaining': '24',
            'x-ratelimit-limit': '60',
            'x-ratelimit-reset': '1800000000',
          },
        },
      ),
    );
    const { snapshot, rateLimit } = await collectRepo('org', 'project', { token: '', maxCommits: 101 });
    expect(snapshot.commits).toHaveLength(101);
    expect(snapshot.contributors[0].contributions).toBe(101);
    expect(snapshot.notes?.join(' ')).toMatch(/Sampling limits reached for commits/);
    expect(rateLimit?.remaining).toBe(24);
  });
  it('does not label a completely empty repository healthy', async () => {
    mock((url) =>
      url.pathname.endsWith('/commits') ? new Response(null, { status: 409 }) : Response.json([]),
    );
    const { snapshot } = await collectRepo('org', 'project', { token: '' });
    expect(computeSignals(snapshot).composite.band).toBe('unavailable');
  });
  it('reports rate limits without reflecting server response bodies', async () => {
    mock(() => new Response('test-only', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }));
    await expect(createClient({ token: '' }).get('/repos/org/project/issues')).rejects.toThrow(
      /rate limit reached.*403/,
    );
  });
  it('never forwards an ambient token to a custom API or anonymous browser call', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'test-only');
    const fn = mock(() => Response.json([]));
    await createClient({ baseUrl: 'https://example.invalid/api/v3' }).get('/repos/o/p/issues');
    await createClient({ token: '' }).get('/repos/o/p/issues');
    for (const [, init] of fn.mock.calls)
      expect(new Headers(init.headers).has('authorization')).toBe(false);
    expect(() => createClient({ baseUrl: 'http://example.invalid' })).toThrow(/HTTPS/);
  });
  it('rejects invalid names and options before any requests', async () => {
    const fn = mock(() => Response.json([]));
    for (const id of ['foo', '../bar', 'owner/..', 'org/foo?x', 'org/foo/bar', 'user/repo#1'])
      expect(() => parseRepository(id)).toThrow();
    await expect(collectRepo('org', 'repo', { windowDays: 0 })).rejects.toThrow(/positive/);
    expect(fn).not.toHaveBeenCalled();
  });
});
