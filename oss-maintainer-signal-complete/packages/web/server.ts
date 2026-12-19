import type { Plugin } from 'vite';

// Serve only the fixed analysis operation. The browser never receives a credential or a raw snapshot.
export function localAnalysis(): Plugin {
  const enabled = Boolean(process.env.GITHUB_TOKEN || process.env.GH_TOKEN);
  return {
    name: 'local-analysis',
    apply: 'serve',
    config() {
      return { define: { 'import.meta.env.LOCAL_ANALYSIS': JSON.stringify(enabled) } };
    },
    configureServer(server) {
      if (!enabled) return;
      server.middlewares.use('/api/analyze', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        const host = '127.0.0.1:' + req.socket.localPort;
        if (
          req.socket.remoteAddress !== '127.0.0.1' ||
          req.method !== 'POST' ||
          req.headers.host !== host ||
          req.headers.origin !== 'http://' + host ||
          req.headers['x-maintainer-signal'] !== 'scan'
        ) {
          res.statusCode = 403;
          res.end(JSON.stringify({ error: 'Use the local dashboard on 127.0.0.1.' }));
          return;
        }
        const abort = new AbortController();
        res.once('close', () => abort.abort());
        try {
          const params = new URL(req.url!, 'http://' + host).searchParams;
          const windowDays = Number(params.get('days'));
          if (![30, 60, 90, 180, 365].includes(windowDays)) throw Error('Invalid analysis window.');
          const github = (await server.ssrLoadModule(
            '@oss-signal/github',
          )) as typeof import('@oss-signal/github');
          const core = (await server.ssrLoadModule(
            '@oss-signal/core',
          )) as typeof import('@oss-signal/core');
          const { owner, name } = github.parseRepository(params.get('repo') ?? '');
          const { snapshot } = await github.collectRepo(owner, name, {
            token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN,
            windowDays,
            signal: abort.signal,
          });
          res.end(JSON.stringify(core.computeSignals(snapshot)));
        } catch (err) {
          if (abort.signal.aborted) return;
          const code = (err as { status?: number })?.status;
          res.statusCode = code ?? 502;
          const error =
            code && err instanceof Error
              ? err.message
              : 'Local scan failed. Check the repository and network connection.';
          res.end(JSON.stringify({ error }));
        }
      });
    },
  };
}
