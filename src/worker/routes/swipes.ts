import { Hono } from 'hono'
import { SwipeBodySchema } from '../lib/validation'
import type { SessionData } from '../../shared/types'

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
      'INSERT OR IGNORE INTO swipes (user_id, issue_id, direction, created_at) VALUES (?, ?, ?, ?)',
    ).bind(session.userId, issue.id, direction, now),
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
swipes.delete('/last', async (c) => {
  const session = c.get('session')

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

export { swipes }
