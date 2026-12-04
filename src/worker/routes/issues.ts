import { Hono } from 'hono'
import { z } from 'zod'
import { searchIssues, normalizeIssue, getTopLanguages, DEFAULT_LANGUAGES, RateLimitError } from '../lib/github'
import { scoreIssue, getBadges } from '../lib/scoring'
import { kvGet, kvSet, issueCacheKey } from '../lib/cache'
import type { SessionData, IssueCard, Language } from '../../shared/types'
import type { GitHubRawIssue } from '../lib/github'

type Bindings = {
  DB: D1Database;
  SESSIONS: KVNamespace;
  CACHE: KVNamespace;
  AI: Ai;
  ASSETS: Fetcher;
  SESSION_SECRET: string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
}

type Variables = {
  session: SessionData;
}

const QuerySchema = z.object({
  lang: z
    .string()
    .min(1)
    .refine(
      (val) => {
        const parts = val.split(',').map((p) => p.trim())
        return (
          parts.length >= 1 &&
          parts.length <= 3 &&
          parts.every((p) => p.length > 0 && p.length <= 50)
        )
      },
      { message: 'lang must be 1–3 comma-separated language names, each ≤ 50 chars' },
    ),
  page: z.coerce.number().int().min(1).default(1),
})

// Tagged raw issue — carries the language alongside the raw GitHub item
type TaggedRaw = GitHubRawIssue & { _lang: string }

const issues = new Hono<{ Bindings: Bindings; Variables: Variables }>()

issues.get('/', async (c) => {
  const rawQuery = {
    lang: c.req.query('lang') ?? '',
    page: c.req.query('page'),
  }

  const parsed = QuerySchema.safeParse(rawQuery)
  if (!parsed.success) {
    return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)
  }

  const { lang, page } = parsed.data
  const session = c.get('session')
  const langs = lang.split(',').map((l) => l.trim()).slice(0, 3)

  // 1. Check KV cache
  const cacheKey = issueCacheKey(langs, page)
  let taggedItems = await kvGet<TaggedRaw[]>(c.env.CACHE, cacheKey)
  let hasMore = false

  if (!taggedItems) {
    // 2. Search GitHub — one request per language (max 3)
    const allTagged: TaggedRaw[] = []
    const seenIds = new Set<string>()

    try {
      for (const l of langs) {
        const result = await searchIssues(l, page, session.accessToken)
        for (const item of result.items) {
          if (!seenIds.has(item.node_id)) {
            seenIds.add(item.node_id)
            allTagged.push({ ...item, _lang: l })
          }
        }
        if (result.hasMore) hasMore = true
      }
    } catch (err) {
      if (err instanceof RateLimitError) {
        return c.json({ error: 'rate_limited', retryAfter: err.retryAfter }, 429)
      }
      console.error('GitHub search failed:', err)
      return c.json({ error: 'upstream_error' }, 502)
    }

    taggedItems = allTagged
    // 3. Cache raw items for 5 minutes
    await kvSet(c.env.CACHE, cacheKey, taggedItems, 300)
  } else {
    hasMore = taggedItems.length >= 20
  }

  // 4. Load swiped issue IDs from D1 (one query)
  const swipedResult = await c.env.DB.prepare(
    'SELECT issue_id FROM swipes WHERE user_id = ?',
  )
    .bind(session.userId)
    .all<{ issue_id: string }>()

  const swipedIds = new Set(swipedResult.results.map((r) => r.issue_id))

  // 5. Load user languages for scoring (uses CACHE KV, 1-hour TTL).
  // A GitHub failure here must not kill the feed — fall back to defaults.
  let userLangs: Language[]
  try {
    userLangs = await getTopLanguages(session.userId, session.accessToken, c.env.CACHE)
  } catch {
    userLangs = DEFAULT_LANGUAGES.map((name) => ({ name, weight: 0 }))
  }

  // 6. Normalize → filter → score → badge → sort
  const cards: IssueCard[] = []

  for (const raw of taggedItems) {
    if (swipedIds.has(raw.node_id)) continue

    const card = normalizeIssue(raw, raw._lang)
    card.score = scoreIssue(card, userLangs)
    card.badges = getBadges(card)
    cards.push(card)
  }

  cards.sort((a, b) => b.score - a.score)

  return c.json({ issues: cards, nextPage: hasMore ? page + 1 : null })
})

export { issues }
