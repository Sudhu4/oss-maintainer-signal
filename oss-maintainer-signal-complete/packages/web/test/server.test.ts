import { it, expect, vi, afterEach } from 'vitest';
import { createServer } from 'vite';
import { resolve } from 'node:path';
import { validate } from '../src/reports';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it('keeps the scan token server-side, checks the origin and returns a validated report', async () => {
  vi.stubEnv('GITHUB_TOKEN', 'fake-server-test');
  const http = globalThis.fetch;
  const headers: string[] = [];
  vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit) => {
    const u = new URL(url);
    if (u.hostname !== 'api.github.com') throw Error('Unexpected URL');
    headers.push(new Headers(init.headers).get('authorization') ?? '');
    const date = new Date(Date.now() - 86400000).toISOString();
    return Response.json(
      u.pathname.endsWith('/commits')
        ? [{ sha: 'abc', author: { login: 'test' }, commit: { author: { date } } }]
        : [],
    );
  });
  const server = await createServer({
    root: resolve('packages/web'),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    await server.listen();
    const origin = new URL(server.resolvedUrls!.local[0]).origin;
    const send = (source: string) =>
      http(origin + '/api/analyze?repo=test/project&days=90', {
        method: 'POST',
        headers: { Origin: source, 'X-Maintainer-Signal': 'scan' },
      });
    expect((await send('https://example.invalid')).status).toBe(403);
    expect(headers).toHaveLength(0);
    const res = await send(origin);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('fake-server-test');
    expect(validate(JSON.parse(text)).coverage?.commits.analyzed).toBe(1);
    expect(headers).toHaveLength(4);
    expect(new Set(headers)).toEqual(new Set(['Bearer fake-server-test']));
  } finally {
    await server.close();
  }
}, 15000);
