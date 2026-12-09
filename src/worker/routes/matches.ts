import { Hono } from 'hono'
import { z } from 'zod'
import { IssueCardSchema } from '../lib/validation'
import { generateBlurb } from '../lib/ai'
import { getTopLanguages } from '../lib/github'
import { buildPageInfo, pageFromRequest } from '../lib/pagination'
import { issueSnapshotFilter, readListFilter } from '../lib/list-filter'
import type { IssueCard, Match, SessionData } from '../../shared/types'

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

const IssueIdSchema = z.string().min(1)

const matches = new Hono<{ Bindings: Bindings; Variables: Variables }>()

interface MatchRow {
  issue_json: string;
  blurb: string | null;
  steps_json: string | null;
  saved_at: number;
}

function parseIssueJson(raw: string): IssueCard | null {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  const parsed = IssueCardSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

function parseStepsJson(raw: string | null): string[] | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value) || value.some((s) => typeof s !== 'string')) {
      return null
    }
    const steps: string[] = []
    for (const s of value) steps.push(s as string)
    return steps
  } catch {
    return null
  }
}

// POST /:issueId/blurb — generate and store an AI blurb for a saved match
matches.post('/:issueId/blurb', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const session = c.get('session')

  const row = await c.env.DB.prepare(
    'SELECT issue_json, blurb, steps_json FROM matches WHERE user_id = ? AND issue_id = ? LIMIT 1',
  )
    .bind(session.userId, issueId.data)
    .first<MatchRow>()

  if (!row) {
    return c.json({ error: 'not_found' }, 404)
  }

  const issue = parseIssueJson(row.issue_json)
  if (!issue) {
    return c.json({ error: 'stored_data_invalid' }, 500)
  }

  const langs = await getTopLanguages(
    session.userId,
    session.accessToken,
    c.env.CACHE,
  )

  const result = await generateBlurb(issue, langs, c.env.AI)

  await c.env.DB.prepare(
    'UPDATE matches SET blurb = ?, steps_json = ? WHERE user_id = ? AND issue_id = ?',
  )
    .bind(result.blurb, JSON.stringify(result.steps), session.userId, issueId.data)
    .run()

  return c.json({ blurb: result.blurb, steps: result.steps })
})

// GET / — saved matches, newest first, page by page
matches.get('/', async (c) => {
  const session = c.get('session')
  const { limit, offset } = pageFromRequest(c.req.url)
  const filter = readListFilter(new URL(c.req.url).searchParams)
  const { conditions, params } = issueSnapshotFilter('issue_json', filter)
  const where = ['user_id = ?', ...conditions].join(' AND ')
  const bindings = [session.userId, ...params]

  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM matches WHERE ${where}`,
  )
    .bind(...bindings)
    .first<{ total: number }>()

  const { results } = await c.env.DB.prepare(
    `SELECT issue_json, blurb, steps_json, saved_at FROM matches WHERE ${where} ORDER BY saved_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(...bindings, limit, offset)
    .all<MatchRow>()

  // The language picker is built from the whole shortlist, not from the rows
  // on this page, so filtering stays a backend concern.
  const facetRows = await c.env.DB.prepare(
    `SELECT json_extract(issue_json, '$.language') AS language, COUNT(*) AS count
       FROM matches WHERE user_id = ?
      GROUP BY language ORDER BY count DESC`,
  )
    .bind(session.userId)
    .all<{ language: string | null; count: number }>()

  const languages = facetRows.results
    .filter((row): row is { language: string; count: number } => typeof row.language === 'string')
    .map((row) => ({ name: row.language, count: row.count }))

  const list: Match[] = []
  for (const row of results) {
    const issue = parseIssueJson(row.issue_json)
    if (!issue) continue
    list.push({
      issue,
      blurb: row.blurb,
      steps: parseStepsJson(row.steps_json),
      savedAt: row.saved_at,
    })
  }

  return c.json({
    matches: list,
    page: buildPageInfo(limit, offset, totalRow?.total ?? 0),
    facets: { languages },
  })
})

// DELETE /:issueId — remove a match (never the swipe row)
matches.delete('/:issueId', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const session = c.get('session')

  await c.env.DB.prepare('DELETE FROM matches WHERE user_id = ? AND issue_id = ?')
    .bind(session.userId, issueId.data)
    .run()

  return c.json({ ok: true })
})

export { matches }
