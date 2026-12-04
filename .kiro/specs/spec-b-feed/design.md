# Spec B — Issue Feed and Scoring: Design

## Module design

### `src/worker/lib/github.ts` (feed-related additions)
```ts
// Search GitHub issues for one language. Returns raw GitHubIssue[].
export async function searchIssues(
  lang: string,
  page: number,
  token: string
): Promise<{ items: GitHubIssue[]; total: number }>

// Convert a raw GitHubIssue to a normalised IssueCard (no score/badges yet).
export function normalizeIssue(raw: GitHubIssue, lang: string): IssueCard

// Strip markdown for body excerpt.
export function stripMarkdown(text: string): string
```

### `src/worker/lib/scoring.ts`
```ts
export function scoreIssue(issue: IssueCard, userLangs: Language[]): number
export function getBadges(issue: IssueCard): Badge[]
// Badge type: 'ghost' | 'cursed' | 'fresh'
```

### `src/worker/lib/cache.ts`
```ts
export async function kvGet<T>(kv: KVNamespace, key: string): Promise<T | null>
export async function kvSet<T>(kv: KVNamespace, key: string, value: T, ttlSeconds: number): Promise<void>
export function issueCacheKey(langs: string[], page: number): string
// => "issues:JavaScript,TypeScript:1" (langs sorted alphabetically)
```

### `src/worker/routes/issues.ts`
```
1. Parse and validate query params with zod.
2. Read session from context (auth middleware already attached).
3. Compute cache key from sorted langs and page.
4. Try kvGet(CACHE, cacheKey) — if hit, skip to step 7.
5. For each lang (max 3): call searchIssues(lang, page, token).
   Collect all items, deduplicate by id. Mark each with its lang.
6. kvSet(CACHE, cacheKey, rawItems, 300).
7. Query D1: SELECT issue_id FROM swipes WHERE user_id = ? — build a Set of seen ids.
8. Filter: exclude swiped, PRs, locked, archived.
9. normalizeIssue each remaining item.
10. scoreIssue and getBadges each.
11. Sort by score desc.
12. Return { issues, nextPage }.
```

## D1 query for exclusion
```sql
SELECT issue_id FROM swipes WHERE user_id = ?
```
Runs once per request; result is a `Set<string>` for O(1) lookup.

## IssueCard type (add to `src/shared/types.ts`)
```ts
export interface IssueCard {
  id: string;             // GitHub node_id
  githubId: number;
  title: string;
  url: string;            // html_url
  repoFullName: string;
  repoStars: number;
  language: string;
  labels: string[];
  bodyExcerpt: string;    // 400 chars max, markdown stripped
  commentCount: number;
  assigned: boolean;
  createdAt: string;      // ISO 8601
  updatedAt: string;
  badges: Badge[];
  score: number;
}

export type Badge = 'ghost' | 'cursed' | 'fresh';
```

## Scoring implementation detail
```ts
export function scoreIssue(issue: IssueCard, userLangs: Language[]): number {
  const LANG_SCORES = [40, 26, 13];
  let score = 0;

  const langIdx = userLangs.slice(0, 3).findIndex(
    l => l.name.toLowerCase() === issue.language.toLowerCase()
  );
  if (langIdx !== -1) score += LANG_SCORES[langIdx];

  if (issue.labels.some(l => l.toLowerCase() === 'good first issue')) score += 20;

  const daysSince = (Date.now() - new Date(issue.updatedAt).getTime()) / 86_400_000;
  if (daysSince <= 30) score += 20;
  else if (daysSince < 180) score += Math.floor(20 * (180 - daysSince) / 150);

  if (!issue.assigned) score += 10;
  if (issue.bodyExcerpt.length > 100) score += 10;

  return Math.min(score, 100);
}
```

## Badge implementation
```ts
export function getBadges(issue: IssueCard): Badge[] {
  const badges: Badge[] = [];
  const now = Date.now();
  const updatedMs = new Date(issue.updatedAt).getTime();
  const createdMs = new Date(issue.createdAt).getTime();

  if ((now - updatedMs) / 86_400_000 > 90) badges.push('ghost');
  if (issue.commentCount === 0 && !issue.assigned) badges.push('cursed');
  if ((now - createdMs) / 86_400_000 < 14) badges.push('fresh');

  return badges;
}
```

## Markdown strip regex
```ts
export function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '')   // fenced code blocks
    .replace(/`[^`]*`/g, '')           // inline code
    .replace(/!\[.*?\]\(.*?\)/g, '')   // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links -> text
    .replace(/^#{1,6}\s+/gm, '')       // headings
    .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1') // bold/italic
    .replace(/<[^>]+>/g, '')           // HTML tags
    .replace(/\n{2,}/g, ' ')           // multi-newlines to space
    .trim()
    .slice(0, 400);
}
```

## GitHub search query construction
```
q=label:"good first issue" language:{lang} type:issue state:open -is:locked
```
For "help wanted" issues, run a second search per lang with `label:"help wanted"` or combine with OR: `label:"good first issue" OR label:"help wanted"` — verify GitHub API supports `OR` in label queries; if not, make two searches per lang (but cap total at 5 GitHub calls across all langs).

**Preferred approach** (stays within budget):
- Up to 3 langs × 1 search each = 3 GitHub calls max. Combine both labels in one query string using `+OR+label:%22help+wanted%22`.
- Verify: `q=label:"good+first+issue"+OR+label:"help+wanted"+language:TypeScript+type:issue+state:open`
- Use `per_page=20`, `page={page}`, `sort=updated`, `order=desc`.
