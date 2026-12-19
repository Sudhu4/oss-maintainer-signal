# Scoring verification

Use this process for each change. Work on one scoring rule at a time.

1. Write the rule, fixed input data, and expected output before changing code.
2. Use a fixed observation time and window. Include empty, boundary, and duplicate data.
3. Run the deterministic code and compare actual results with the expected results.
4. Repeat with identical input and compare the full reports.
5. Show the result to the user and wait for their manual test feedback before starting the next task.

The model may extract or interpret evidence. Code and versioned rules decide scores. Cache model outputs by input hash, model, prompt version and extraction schema. Store the extracted result and evidence so it can be reviewed. Recompute scores from the stored data with the same rules.

## First task

Bus factor is the smallest number of authors covering at least half the commits. Concentration is the largest author's share of commits. Both use the same filtered, deduplicated commits.

Run from the project root with `npm test -- packages/core/test/scoring-verification.test.ts`.

| Commit counts | Bus factor | Top share |
| --- | --- | --- |
| 40, 30, 20, 10 | 2 | 40% |
| 50, 30, 20 | 1 | 50% |
| 20, 20, 20, 20, 20 | 3 | 20% |
| 100 | 1 | 100% |
| No commits | Unavailable | Unavailable |

Also verify repeated reports match and old or duplicate commits do not change the result.
 
## Dashboard accuracy, version 3

Run `npm run verify`. Compare identical snapshots, including the UTC observation time.

| Fixed case | Expected |
| --- | --- |
| Authenticated list with 501 issues and 501 PRs | Both sets complete. No default sample cutoff. |
| Capped list, repeated page or interrupted scan | Partial, needs_review, no composite number or risk band. Exclude dependent signals. |
| 31 or more PR reviews, assigned issue, owner reply and self-comment | Full coverage includes backlog at 10% base weight. Count unassigned issues without a maintainer reply plus unreviewed PRs. |
| Closed and merged lifetimes of 0 and 10 minutes | Median 5 minutes. Truncation or invalid timestamps never imply zero. |
| 4 versus 5 active authors | Turnover excluded at 4, scored at 5. |
| One active author, all three queue risks at most 30 | Halve the two continuity weights before normalization. Preserve raw metrics. No discount if data is missing. |
| Several runs in one UTC day or minute | Distinct timestamps or run IDs at actual samples. |
| Missing review data and low author count | Show both reasons, 10% each, 20% of original weights excluded. |
