# Spec B — Issue Feed and Scoring: Tasks

Prerequisite: Spec A is complete and all auth tests pass.

## Task B-1: Shared types extension
- [x] Add to `src/shared/types.ts`:
  - `IssueCard` interface (all fields from design.md).
  - `Badge` type: `'ghost' | 'cursed' | 'fresh'`.
  - `Language` interface: `{ name: string; weight: number }`.
  - `IssuesResponse`: `{ issues: IssueCard[]; nextPage: number | null }`.

## Task B-2: Scoring library
- [ ] Implement `src/worker/lib/scoring.ts`:
  - `scoreIssue(issue: IssueCard, userLangs: Language[]): number` — exact formula from design.md.
  - `getBadges(issue: IssueCard): Badge[]` — ghost/cursed/fresh logic from design.md.
- [~] Write `test/scoring.test.ts` covering every branch:
  - Language match: #1 lang = 40, #2 = 26, #3 = 13, no match = 0.
  - `good first issue` label (case-insensitive) = 20, missing = 0.
  - Activity: exactly 30 days = 20 pts; exactly 90 days ≈ 12 pts (compute exact); exactly 180 days = 0 pts; 181 days = 0 pts; 0 days = 20 pts.
  - Unassigned = 10, assigned = 0.
  - Body > 100 chars = 10, ≤ 100 = 0.
  - Total caps at 100.
  - Quiet badge: 90-day boundary (89 days = no Quiet badge, 91 days = Quiet).
  - Unassigned badge: commentCount=0 and unassigned = Unassigned; either condition false = no Unassigned badge.
  - Recently opened badge: 13 days = Recently opened, 15 days = not Recently opened.
  - Issue can have all three badges simultaneously.

## Task B-3: GitHub search and normalisation
- [~] Implement in `src/worker/lib/github.ts`:
  - `stripMarkdown(text: string): string` — regex from design.md, slice to 400 chars.
  - `normalizeIssue(raw: GitHubIssue, lang: string): IssueCard` — maps all fields; sets `badges: []` and `score: 0` as placeholders.
  - `searchIssues(lang, page, token): Promise<{ items: GitHubRawIssue[]; hasMore: boolean }>` — calls GitHub search API, throws `RateLimitError` on 403/429 with ratelimit header.
- [~] Add `GitHubRawIssue` and `RateLimitError` to `src/worker/lib/github.ts` (not in shared types — Worker-only).
- [~] Write `test/github.test.ts` additions:
  - `stripMarkdown` removes headings, bold, inline code, fenced blocks, links, images, HTML tags.
  - `normalizeIssue` maps all fields correctly from a fixture.
  - `normalizeIssue` with null body produces empty `bodyExcerpt`.

## Task B-4: Cache helpers
- [~] Implement `src/worker/lib/cache.ts`:
  - `kvGet<T>(kv, key): Promise<T | null>` — `kv.get(key, 'json')`.
  - `kvSet<T>(kv, key, value, ttl): Promise<void>` — `kv.put(...)`.
  - `issueCacheKey(langs: string[], page: number): string` — sorts langs alphabetically, returns `issues:{lang1,lang2}:{page}`.
- [~] Write `test/cache.test.ts`:
  - A mock that counts `searchIssues` calls: first call makes N GitHub calls, second call (within TTL) makes 0 GitHub calls.

## Task B-5: Issues route
- [~] Create `migrations/0001_init.sql` with `swipes` and `matches` tables as specified in the product doc (this sets up D1 for use by both Spec B and C).
- [~] Run `npx wrangler d1 migrations apply kindred` locally.
- [~] Implement `src/worker/routes/issues.ts`:
  - Zod schema: `{ lang: string (comma-sep, max 3), page: z.coerce.number().int().min(1).default(1) }`.
  - Full flow from design.md: cache check → GitHub search → D1 exclusion → normalize → score → badge → sort → return.
  - Return 429 JSON on `RateLimitError`.
- [~] Mount in `src/worker/index.ts`.

## Task B-6: Integration smoke test
- [~] With `npx wrangler dev` running and `.dev.vars` populated:
  - `GET /api/issues?lang=TypeScript` → returns array with scored and badged issues.
  - Second identical call → same result, check Worker logs show no GitHub fetch (cache hit).
  - `GET /api/issues?lang=A,B,C,D` → 400.
  - After swiping an issue manually in D1 → that issue is absent from subsequent feed results.
- [~] Run `npx vitest run` — all scoring, badge, normalisation, and cache tests pass.
