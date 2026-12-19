# Evidence audit

Run `npm run verify:audit` for offline acceptance checks. Run `npm run --silent audit -- owner/repo [commit-sha]` for a live GitHub report. The default reference resolves to HEAD once.

File existence and reachable commit counts use the pinned commit. Counts are unknown if the first page is full. Stars, forks, releases, protection and response times are mutable observations marked needs_review. A commit SHA cannot freeze those settings.

Response time is median hours to the first non-author OWNER, MEMBER or COLLABORATOR issue comment on currently open items. PR review events are excluded. Large samples or missing access yield unknown. Dependency manifest presence is a basic check. Vulnerability health requires a separate advisory source and remains unverified.

Soft claims require exact quotes from pinned file lines. The audit does not call an LLM. The claim validator accepts grounded claims for review and rejects unsupported ones. Model integration and automatic evidence retrieval are not enabled.

Ten synthetic fixtures cover file existence rules. The reported hard accuracy is scoped to those rules. Live metadata and response timing require independent validation. The audit command is separate from the existing dashboard.

GitHub responses are cached with ETags in .audit-cache. Private data may be present there. Set GITHUB_TOKEN for authorized requests if needed.
