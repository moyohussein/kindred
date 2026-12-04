# Spec B — Issue Feed and Scoring: Requirements

## Overview
Fetch candidate GitHub issues, score and badge them for relevance, cache results, and return a ranked, paginated feed. This is the data backbone of the swipe deck.

## Requirements (EARS notation)

### Issue search
1. **WHEN** `GET /api/issues` is called with `lang` (comma-separated, max 3) and `page` (default 1) query parameters, **THE SYSTEM SHALL** run one GitHub search API request per language for open issues with label `good first issue` OR `help wanted`.
2. **THE SYSTEM SHALL** exclude from results: items where `pull_request` is set, locked issues, and issues from archived repos.
3. **THE SYSTEM SHALL** exclude issues whose `id` already appears in the `swipes` D1 table for the current user.
4. **THE SYSTEM SHALL** make at most 5 GitHub API requests per single call to `/api/issues`.
5. **THE SYSTEM SHALL** validate `lang` with zod (string, comma-separated, 1–3 items, each a non-empty string ≤ 50 chars) and `page` (integer ≥ 1). Invalid inputs return HTTP 400 `{ "error": "invalid_input", "details": ... }`.

### Normalisation
6. **WHEN** an issue is retrieved from GitHub, **THE SYSTEM SHALL** normalise it into an `IssueCard` with: `id` (node_id), `githubId` (number), `title`, `url` (html_url), `repoFullName` (from `repository_url` or `url` parsing), `repoStars` (from a separate repo fetch or the search result if available), `language`, `labels` (array of label names), `bodyExcerpt` (first 400 chars of `body`, markdown stripped via regex, empty string if null), `commentCount`, `assigned` (true if `assignees` is non-empty), `createdAt`, `updatedAt`.
7. **THE SYSTEM SHALL** strip markdown from body excerpts using a regex that removes `#`, `*`, `` ` ``, `_`, `[...]()`, and HTML tags. No external markdown library.

### Scoring (0–100)
8. **THE SYSTEM SHALL** score each issue using exactly these rules, applied independently and summed:
   - **Language match (40 pts)**: user's #1 language = 40, #2 = 26, #3 = 13, no match = 0.
   - **Good-first-issue label (20 pts)**: 20 if any label name equals `good first issue` (case-insensitive), else 0.
   - **Recent activity (20 pts)**: if `updatedAt` is within 30 days = 20; between 30 and 180 days = `20 × (180 - daysSinceUpdate) / 150` (linear decay, floored at 0); older than 180 days = 0.
   - **Unassigned (10 pts)**: 10 if `assigned === false`, else 0.
   - **Clear body (10 pts)**: 10 if `bodyExcerpt.length > 100` after stripping, else 0.
9. **THE SYSTEM SHALL** return issues sorted by score descending within each page.

### Badges
10. **THE SYSTEM SHALL** compute badges for each issue:
    - `ghost`: `updatedAt` more than 90 days ago.
    - `cursed`: `commentCount === 0` AND `assigned === false`.
    - `fresh`: `createdAt` within the last 14 days.
11. An issue can have zero, one, or multiple badges simultaneously.

### Caching
12. **THE SYSTEM SHALL** cache the GitHub search results (before D1 exclusion) in `CACHE` KV under key `issues:{sortedLang1,lang2,...}:{page}` with a 5-minute TTL.
13. **WHEN** a valid cache entry exists, **THE SYSTEM SHALL** skip GitHub API requests entirely and serve from cache (excluding swiped issues from the cached set).
14. **THE SYSTEM SHALL** return `{ issues: IssueCard[], nextPage: number | null }` — `nextPage` is `page + 1` if the GitHub search returned a full page of results, else `null`.

### Rate limiting
15. **IF** GitHub responds with HTTP 403 or 429 and `X-RateLimit-Remaining: 0`, **THE SYSTEM SHALL** respond HTTP 429 `{ "error": "rate_limited", "retryAfter": N }` and not attempt further GitHub calls within that request.

## Acceptance criteria
- `GET /api/issues?lang=TypeScript` returns a JSON array of `IssueCard` objects with all required fields.
- All returned issues have score computed, sorted highest first.
- Issues with the user's top language score ≥ 40; issues with no language match score ≤ 60.
- Quiet badge appears on issues with `updatedAt` > 90 days; Recently opened badge on issues with `createdAt` < 14 days.
- A second call within 5 minutes with the same `lang` and `page` makes zero GitHub API requests (verified by test).
- A previously swiped issue (D1 row) never appears in the feed.
- Requesting `lang` with 4 items returns HTTP 400.
- A GitHub 429 response propagates as HTTP 429 to the client with a `retryAfter` value.
- Score boundaries: exactly 30 days since update = 20 pts; exactly 180 days = 0 pts; exactly 90 days since update does not yet qualify for the Quiet badge.
