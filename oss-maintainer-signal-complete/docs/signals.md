# How to read the score

Start with the evidence. A high stale PR count suggests checking blocked work. A high concentration score suggests asking who else can review changes. A repository can have a small team by design. Discuss the context with maintainers before drawing conclusions.

## Calculation, version 3

A partial scan has no final rating. The report sets `partial: true`, `status: "needs_review"`, `composite.score: null` and band `unavailable`. Breakdown points then describe only the measured subset. Exclusions list the original percentages before rescaling. A complete scan with no measurements has status `unknown`. A verified collection status refers to the scoring inputs. Human capacity remains an estimate.

If there is one active author or exactly one identified active maintainer, halve the original bus and concentration weights to 10% and 7.5% before normalization, only when backlog, stale PRs and latency each score at most 30 on a complete scan. Raw measurements stay unchanged. This heuristic requires all three signals and never applies to missing evidence.

Each available signal contributes its score times its share of the available weight. The composite uses unrounded weights, then rounds to one decimal. Per-signal percentages and points are independently rounded for display. With only bus factor and workload measured, their effective weights are 20/35 and 15/35. A 78 and a 60 produce **70.3**, in the stressed band.

| Score | Composite band | Signal severity |
| --- | --- | --- |
| 0 through 30 | Healthy | Low |
| Above 30 through 50 | Watch | Moderate |
| Above 50 through 75 | Stressed | High |
| Above 75 through 100 | Critical | Critical |

Unavailable metrics have `available: false`, a reason and zero contribution. With no usable metrics the composite band is `unavailable`, the breakdown is empty and numeric zero is only a placeholder. A snapshot with no activity is unavailable. These cutoffs are configurable in source and have no clinical interpretation.

## Signals

Pairs below show (measurement, score). Interpolate linearly between neighboring pairs and hold the nearest endpoint outside their range. Off-hours and turnover ratios round to two decimals. Workload rounds to one decimal. Median latency uses full precision. Sub-day values display in hours or minutes.

| ID | Weight | Observation and scoring |
| --- | ---: | --- |
| `bus-factor` | 20% | Sort positive contributor commit counts descending. Find the fewest authors k covering at least half of all counted commits. Score is 100 − 22 × (k − 1), bounded to 5–100. |
| `contributor-concentration` | 15% | Share of deduplicated commits by the most active author, multiplied by 100. |
| `workload` | 15% | Open issues plus open PRs divided by active maintainers, falling back to active authors if roles cannot be established. (0,5), (2,15), (5,35), (10,60), (20,80), (40,95). |
| `backlog` | 10% | Unassigned open issues without a reply from a different owner, member or collaborator plus open PRs with no review. (0,5), (10,30), (50,60), (200,85), (500,95). Missing comment or review coverage excludes this signal. |
| `stale-prs` | 10% | Number of open PRs created more than 30 days ago, regardless of recent updates. (0,5), (1,30), (3,55), (10,80), (20,95). |
| `resolution-latency` | 10% | Median days between creation and closure for issues and PRs closed during the window, including merges. (0,5), (3,15), (7,35), (14,55), (30,75), (60,90), (90,95). Requires a closure. |
| `off-hours-commits` | 10% | Fraction of commits authored on Saturday or Sunday UTC or at 22:00–05:59 UTC. Count overlapping conditions once. |
| `contributor-turnover` | 10% | Unique authors who appear only in the first half divided by all distinct authors across the window. Requires at least 30 days and five active authors. Smaller groups have zero weight. |

## Collection boundaries

- Dates use UTC. The default 90-day window ends at collection time. GitHub's commits feed is sampled for the default branch. The collector uses author dates and falls back to committer dates. It groups by login or author name. Bots, one-off contributors, merge practices and aliases may distort measures.
- The issues feed contains both issues and pull requests. Rows with a pull request marker are counted only as PRs. Open items are fetched first, including older work. For updated closed items, actual closure time must fall inside the window. A merged PR uses its merge time when available.
- Authenticated scans paginate to exhaustion by default. Anonymous defaults are 500 commits, 500 authors and 500 each of issues and PRs per state. Callers can explicitly request smaller budgets. Each state has its own budget. Affected totals are unknown on truncation.
- When an authenticated request permits it, paginated collaborators provide push, maintain or admin role evidence. Only authors with commits in the window are active. A maintainer doing triage alone can be missed. Without roles, workload uses commit authors and the report explains that proxy.
- Authenticated GitHub.com scans batch open PR and issue node lookups in groups of 40. The collector falls back to REST for incomplete threads or missing nodes. One review is sufficient evidence. A reply from the opener alone is insufficient. Author association is a role proxy. Old snapshots with only counts retain their count-based backlog definition.
- Initial request failures and authentication errors stop the scan. Later page errors can yield a partial report. Check its notes and effective weights. A changed score can reflect changed coverage.

## Interpretation

UTC activity does not reveal a person's work hours. A high number of open items can reflect demand, and a low number can reflect inactivity. Avoid ranking individuals, inferring health from public work or treating the score as a prediction. Use comparable snapshots to plan triage, documentation, onboarding and reviewer coverage.
