export function resolveToken(token?: string): string {
  if (token !== undefined) return token;
  return typeof process === 'undefined' ? '' : (process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? '');
}

export function parseRepository(value: string) {
  const m = /^([a-z\d][a-z\d-]{0,38})\/([a-z\d._-]{1,100})$/i.exec(value.trim());
  if (!m || /^\.{1,2}$/.test(m[2])) throw Error('Use owner/repository, for example sveltejs/svelte.');
  return { owner: m[1], name: m[2] };
}

export function createClient(options: { token?: string; baseUrl?: string; signal?: AbortSignal }) {
  const base = new URL(options.baseUrl ?? 'https://api.github.com');
  if (base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname))
    throw Error('GitHub API connections require HTTPS.');
  const token = options.baseUrl ? options.token : resolveToken(options.token);
  let rateLimit: { remaining: number; limit: number; resetAt: string } | undefined;
  const headers = {
    Accept: 'application/vnd.github+json',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  };
  const signal = () =>
    AbortSignal.any([AbortSignal.timeout(20000), ...(options.signal ? [options.signal] : [])]);
  async function page<T>(path: string, query: Record<string, string | number> = {}) {
    const url = new URL(base.href.replace(/\/$/, '') + path);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    const response = await fetch(url, { headers, signal: signal() });
    const remaining = response.headers.get('x-ratelimit-remaining');
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    if (remaining && reset)
      rateLimit = {
        remaining: +remaining,
        limit: Number(response.headers.get('x-ratelimit-limit')),
        resetAt: new Date(reset * 1000).toISOString(),
      };
    if (response.status === 409 && path.endsWith('/commits')) return { rows: [] as T[], next: false };
    if (!response.ok) {
      const message =
        response.status === 404
          ? 'Repository not found or access denied.'
          : response.status === 429 || remaining === '0'
            ? 'GitHub rate limit reached. Retry later or use the CLI with GITHUB_TOKEN.'
            : response.status === 401
              ? 'GitHub rejected the token.'
              : 'GitHub request failed.';
      throw Object.assign(Error(message + ' (' + response.status + ')'), { status: response.status });
    }
    const data: unknown = await response.json();
    if (!Array.isArray(data)) throw Error('Unexpected GitHub response.');
    const link = response.headers.get('link');
    // Follow page numbers only. Never send credentials to a URL supplied in a header.
    const next = link ? /rel="next"/.test(link) : data.length >= Number(query.per_page ?? 30);
    return { rows: data as T[], next };
  }
  async function get<T>(path: string, query: Record<string, string | number> = {}) {
    return (await page<T>(path, query)).rows;
  }
  async function nodes<T>(ids: string[]): Promise<T[]> {
    if (!token || options.baseUrl) throw Error('Batch lookup unavailable.');
    const query = `query Coverage($ids:[ID!]!) {
      nodes(ids:$ids) {
        ... on PullRequest { number reviews(first:1) { totalCount } }
        ... on Issue { number comments(first:30) { totalCount pageInfo { hasNextPage }
          nodes { authorAssociation author { login } } } }
      }
    }`;
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { ids } }),
      signal: signal(),
    });
    if (!response.ok) throw Error('Batch lookup failed.');
    const data = await response.json();
    if (data.errors?.length || !Array.isArray(data.data?.nodes)) throw Error('Incomplete batch.');
    return data.data.nodes;
  }
  return { get, page, nodes, authenticated: !!token, limit: () => rateLimit };
}
