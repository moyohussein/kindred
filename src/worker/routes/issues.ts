import { Hono } from 'hono'
import { z } from 'zod'
import { normalizeIssue, getTopLanguages, DEFAULT_LANGUAGES, RateLimitError } from '../lib/github'
import { buildScoreBreakdown, getBadges } from '../lib/scoring'
import { ISSUES_PER_PAGE, loadIssuePage } from '../lib/feed'
import { buildPageInfo } from '../lib/pagination'
import type { SessionData, IssueCard, Language } from '../../shared/types'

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

/** GitHub search pages hold 20 issues per language. */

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

  // 1–3. One cached page per language set, shared with the public API.
  let items
  let hasMore: boolean
  try {
    const page_ = await loadIssuePage({
      cache: c.env.CACHE,
      langs,
      page,
      token: session.accessToken,
    })
    items = page_.items
    hasMore = page_.hasMore
  } catch (err) {
    if (err instanceof RateLimitError) {
      return c.json({ error: 'rate_limited', retryAfter: err.retryAfter }, 429)
    }
    console.error('GitHub search failed:', err)
    // `detail` is for diagnosis only; the UI keys off `error`.
    const status = err instanceof Error ? /failed: (\d{3})/.exec(err.message)?.[1] : undefined
    return c.json({ error: 'upstream_error', detail: status ?? 'network' }, 502)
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

  for (const raw of items) {
    if (swipedIds.has(raw.node_id)) continue

    const card = normalizeIssue(raw, raw._lang)
    // The score and its explanation are produced together so the UI never has
    // to re-derive the rules.
    const breakdown = buildScoreBreakdown(card, userLangs)
    card.score = breakdown.total
    card.scoreBreakdown = breakdown
    card.badges = getBadges(card)
    cards.push(card)
  }

  cards.sort((a, b) => b.score - a.score)

  return c.json({
    issues: cards,
    nextPage: hasMore ? page + 1 : null,
    page: buildPageInfo(ISSUES_PER_PAGE, (page - 1) * ISSUES_PER_PAGE, null, hasMore),
  })
})

export { issues }
