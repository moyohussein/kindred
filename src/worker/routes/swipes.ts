import { Hono } from 'hono'
import { z } from 'zod'
import { SwipeBodySchema, IssueCardSchema } from '../lib/validation'
import { buildPageInfo, pageFromRequest } from '../lib/pagination'
import { issueSnapshotFilter, readListFilter } from '../lib/list-filter'
import type { SessionData, SkippedIssue } from '../../shared/types'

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

const swipes = new Hono<{ Bindings: Bindings; Variables: Variables }>()

const IssueIdSchema = z.string().min(1)

// POST /api/swipes — record a swipe, optionally create a match
swipes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  const parsed = SwipeBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)
  }

  const { issue, direction } = parsed.data
  const session = c.get('session')
  const now = Date.now()

  // Use db.batch for atomicity
  const ops: D1PreparedStatement[] = [
    c.env.DB.prepare(
      'INSERT OR IGNORE INTO swipes (user_id, issue_id, direction, created_at, issue_json) VALUES (?, ?, ?, ?, ?)',
    ).bind(session.userId, issue.id, direction, now, JSON.stringify(issue)),
  ]

  if (direction === 'right') {
    ops.push(
      c.env.DB.prepare(
        'INSERT OR IGNORE INTO matches (user_id, issue_id, issue_json, saved_at) VALUES (?, ?, ?, ?)',
      ).bind(session.userId, issue.id, JSON.stringify(issue), now),
    )
  }

  await c.env.DB.batch(ops)

  return c.json({ ok: true, matchCreated: direction === 'right' })
})

// DELETE /api/swipes/last — undo the most recent swipe
swipes.delete('/last', async (c) => {  const session = c.get('session')

  // Find the most recent swipe
  const latest = await c.env.DB.prepare(
    'SELECT issue_id FROM swipes WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
  )
    .bind(session.userId)
    .first<{ issue_id: string }>()

  if (!latest) {
    return c.json({ ok: true, issueId: null })
  }

  const issueId = latest.issue_id

  // Delete swipe and any match row
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM swipes WHERE user_id = ? AND issue_id = ?').bind(
      session.userId,
      issueId,
    ),
    c.env.DB.prepare('DELETE FROM matches WHERE user_id = ? AND issue_id = ?').bind(
      session.userId,
      issueId,
    ),
  ])

  return c.json({ ok: true, issueId })
})

// GET /api/swipes/skipped — issues passed on, so they can be reconsidered
swipes.get('/skipped', async (c) => {
  const session = c.get('session')
  const { limit, offset } = pageFromRequest(c.req.url)
  const filter = readListFilter(new URL(c.req.url).searchParams)
  const { conditions, params } = issueSnapshotFilter('issue_json', filter)
  const where = ['user_id = ?', 'direction = ?', 'issue_json IS NOT NULL', ...conditions].join(
    ' AND ',
  )
  const bindings = [session.userId, 'left', ...params]

  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM swipes WHERE ${where}`,
  )
    .bind(...bindings)
    .first<{ total: number }>()

  const { results } = await c.env.DB.prepare(
    `SELECT issue_id, issue_json, created_at FROM swipes WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(...bindings, limit, offset)
    .all<{ issue_id: string; issue_json: string; created_at: number }>()

  const list: SkippedIssue[] = []
  for (const row of results) {
    let value: unknown
    try {
      value = JSON.parse(row.issue_json)
    } catch {
      continue
    }
    const parsed = IssueCardSchema.safeParse(value)
    if (!parsed.success) continue
    list.push({ issue: parsed.data, skippedAt: row.created_at })
  }

  return c.json({ skipped: list, page: buildPageInfo(limit, offset, totalRow?.total ?? 0) })
})

// DELETE /api/swipes/:issueId — restore a skipped issue to the feed
swipes.delete('/:issueId', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const session = c.get('session')

  // Only a passed issue can be restored; a saved swipe owns a match row.
  await c.env.DB.prepare(
    'DELETE FROM swipes WHERE user_id = ? AND issue_id = ? AND direction = ?',
  )
    .bind(session.userId, issueId.data, 'left')
    .run()

  return c.json({ ok: true })
})

export { swipes }
