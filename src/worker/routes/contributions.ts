import { Hono } from 'hono'
import { z } from 'zod'
import {
  CreateContributionSchema,
  UpdateContributionSchema,
  CreateStepSchema,
  UpdateStepSchema,
  ReorderStepsSchema,
  RegeneratePlanSchema,
  IssueCardSchema,
} from '../lib/validation'
import { generateId } from '../lib/session'
import { buildPageInfo, pageFromRequest } from '../lib/pagination'
import { issueSnapshotFilter, readListFilter } from '../lib/list-filter'
import { generateBlurb } from '../lib/ai'
import { getTopLanguages } from '../lib/github'
import type {
  Contribution,
  ContributionDetail,
  ContributionEvent,
  ContributionPlan,
  ContributionStatus,
  ContributionStep,
  IssueCard,
  SessionData,
} from '../../shared/types'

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

const CONTRIBUTION_STATUSES: ContributionStatus[] = [
  'saved',
  'exploring',
  'in_progress',
  'pr_submitted',
  'merged',
  'not_pursuing',
]

const contributions = new Hono<{ Bindings: Bindings; Variables: Variables }>()

interface ContributionRow {
  issue_json: string
  status: ContributionStatus
  notes: string | null
  pull_request_url: string | null
  started_at: number
  updated_at: number
  completed_at: number | null
  plan_summary: string | null
  plan_generated_at: number | null
  plan_source: string | null
}

const CONTRIBUTION_COLUMNS =
  'issue_json, status, notes, pull_request_url, started_at, updated_at, completed_at, plan_summary, plan_generated_at, plan_source'

function toPlan(row: ContributionRow): ContributionPlan | null {
  if (row.plan_summary === null) return null
  return {
    summary: row.plan_summary,
    generatedAt: row.plan_generated_at,
    source: row.plan_source ?? 'saved',
  }
}

function toContribution(row: ContributionRow): Contribution | null {
  let value: unknown
  try {
    value = JSON.parse(row.issue_json)
  } catch {
    return null
  }
  const parsed = IssueCardSchema.safeParse(value)
  if (!parsed.success) return null

  return {
    issue: parsed.data,
    status: row.status,
    notes: row.notes,
    pullRequestUrl: row.pull_request_url,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  }
}

/** Records a status change so history survives (spec 6.5 acceptance criteria). */
async function recordEvent(
  db: D1Database,
  userId: string,
  issueId: string,
  from: string | null,
  to: string,
  actor: 'user' | 'github_sync' = 'user',
  eventType = 'status_change',
): Promise<D1PreparedStatement> {
  return db
    .prepare(
      'INSERT INTO contribution_events (id, user_id, issue_id, event_type, from_value, to_value, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(generateId(12), userId, issueId, eventType, from, to, actor, Date.now())
}

interface StepRow {
  id: string
  title: string
  completed: number
  position: number
  updated_at: number
  source: 'plan' | 'user'
  edited: number
}

function toStep(row: StepRow): ContributionStep {
  return {
    id: row.id,
    title: row.title,
    completed: row.completed === 1,
    position: row.position,
    updatedAt: row.updated_at,
    source: row.source,
    edited: row.edited === 1,
  }
}

const STEP_COLUMNS = 'id, title, completed, position, updated_at, source, edited'

async function loadSteps(db: D1Database, userId: string, issueId: string): Promise<ContributionStep[]> {
  const { results } = await db
    .prepare(
      `SELECT ${STEP_COLUMNS} FROM contribution_steps WHERE user_id = ? AND issue_id = ? ORDER BY position ASC, created_at ASC`,
    )
    .bind(userId, issueId)
    .all<StepRow>()
  return results.map(toStep)
}

/** A stored AI plan becomes the starting checklist (spec 6.6 section 4). */
function planSteps(stepsJson: string | null): string[] {
  if (stepsJson === null) return []
  try {
    const value: unknown = JSON.parse(stepsJson)
    if (!Array.isArray(value)) return []
    return value
      .filter((step): step is string => typeof step === 'string')
      .map((step) => step.trim())
      .filter((step) => step.length > 0)
      .slice(0, 8)
  } catch {
    return []
  }
}

// GET / — every contribution, newest activity first, with checklist progress
contributions.get('/', async (c) => {
  const session = c.get('session')
  const { limit, offset } = pageFromRequest(c.req.url)
  const searchParams = new URL(c.req.url).searchParams
  const filter = readListFilter(searchParams)
  const { conditions, params } = issueSnapshotFilter('c.issue_json', filter)
  const status = searchParams.get('status')
  const statusSql: string[] = []
  const statusParams: string[] = []
  if (status !== null && CONTRIBUTION_STATUSES.includes(status as ContributionStatus)) {
    statusSql.push('c.status = ?')
    statusParams.push(status)
  }
  const where = ['c.user_id = ?', ...statusSql, ...conditions].join(' AND ')
  const bindings = [session.userId, ...statusParams, ...params]

  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM contributions c WHERE ${where}`,
  )
    .bind(...bindings)
    .first<{ total: number }>()

  const { results } = await c.env.DB.prepare(
    `SELECT c.${CONTRIBUTION_COLUMNS.replace(/, /g, ', c.')},
       (SELECT COUNT(*) FROM contribution_steps s
          WHERE s.user_id = c.user_id AND s.issue_id = c.issue_id) AS steps_total,
       (SELECT COUNT(*) FROM contribution_steps s
          WHERE s.user_id = c.user_id AND s.issue_id = c.issue_id AND s.completed = 1) AS steps_done
     FROM contributions c
     WHERE ${where}
     ORDER BY c.updated_at DESC
     LIMIT ? OFFSET ?`,
  )
    .bind(...bindings, limit, offset)
    .all<ContributionRow & { steps_total: number; steps_done: number }>()

  const list: Contribution[] = []
  for (const row of results) {
    const contribution = toContribution(row)
    if (contribution) {
      list.push({ ...contribution, stepsTotal: row.steps_total, stepsDone: row.steps_done })
    }
  }

  return c.json({ contributions: list, page: buildPageInfo(limit, offset, totalRow?.total ?? 0) })
})

// POST / — start tracking a saved issue (idempotent per issue)
contributions.post('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  const parsed = CreateContributionSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)
  }

  const session = c.get('session')
  const { issueId, status } = parsed.data

  const existing = await c.env.DB.prepare(
    `SELECT ${CONTRIBUTION_COLUMNS} FROM contributions WHERE user_id = ? AND issue_id = ? LIMIT 1`,
  )
    .bind(session.userId, issueId)
    .first<ContributionRow>()

  if (existing) {
    // Already tracked — return the record unchanged so the UI can navigate to it.
    const contribution = toContribution(existing)
    if (!contribution) return c.json({ error: 'stored_data_invalid' }, 500)
    return c.json({ contribution })
  }

  // Snapshot comes from the saved match; fall back to the swipe row so a
  // skipped-then-restored issue can still be tracked.
  let issueJson: string | null = null
  const fromMatch = await c.env.DB.prepare(
    'SELECT issue_json FROM matches WHERE user_id = ? AND issue_id = ? LIMIT 1',
  )
    .bind(session.userId, issueId)
    .first<{ issue_json: string }>()
  if (fromMatch) {
    issueJson = fromMatch.issue_json
  } else {
    const fromSwipe = await c.env.DB.prepare(
      'SELECT issue_json FROM swipes WHERE user_id = ? AND issue_id = ? LIMIT 1',
    )
      .bind(session.userId, issueId)
      .first<{ issue_json: string | null }>()
    issueJson = fromSwipe?.issue_json ?? null
  }

  let issue: IssueCard
  try {
    const parsedIssue = IssueCardSchema.safeParse(JSON.parse(issueJson ?? ''))
    if (!parsedIssue.success) return c.json({ error: 'not_found' }, 404)
    issue = parsedIssue.data
  } catch {
    return c.json({ error: 'not_found' }, 404)
  }

  const now = Date.now()
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      'INSERT INTO contributions (user_id, issue_id, issue_json, status, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(session.userId, issueId, JSON.stringify(issue), status, now, now),
    await recordEvent(c.env.DB, session.userId, issueId, null, status),
  ]

  // Seed the checklist from the saved AI plan when one exists, so the
  // workspace opens with real first steps instead of an empty list.
  const match = await c.env.DB.prepare(
    'SELECT steps_json, blurb FROM matches WHERE user_id = ? AND issue_id = ? LIMIT 1',
  )
    .bind(session.userId, issueId)
    .first<{ steps_json: string | null; blurb: string | null }>()

  const seeded = planSteps(match?.steps_json ?? null)
  const planSummary = match?.blurb ?? null
  const existingSteps = await c.env.DB.prepare(
    'SELECT COUNT(*) AS count FROM contribution_steps WHERE user_id = ? AND issue_id = ?',
  )
    .bind(session.userId, issueId)
    .first<{ count: number }>()

  if ((existingSteps?.count ?? 0) === 0) {
    seeded.forEach((title, index) => {
      statements.push(
        c.env.DB.prepare(
          "INSERT INTO contribution_steps (id, user_id, issue_id, title, completed, position, created_at, updated_at, source) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 'plan')",
        ).bind(generateId(12), session.userId, issueId, title, index, now, now),
      )
    })
  }

  if (planSummary !== null) {
    statements.push(
      c.env.DB.prepare(
        "UPDATE contributions SET plan_summary = ?, plan_generated_at = ?, plan_source = 'saved' WHERE user_id = ? AND issue_id = ?",
      ).bind(planSummary, now, session.userId, issueId),
    )
  }

  await c.env.DB.batch(statements)

  const contribution: Contribution = {
    issue,
    status,
    notes: null,
    pullRequestUrl: null,
    startedAt: now,
    updatedAt: now,
    completedAt: null,
  }

  return c.json({ contribution }, 201)
})

// GET /:issueId — the workspace payload: contribution, checklist and history
contributions.get('/:issueId', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const session = c.get('session')

  const row = await c.env.DB.prepare(
    `SELECT ${CONTRIBUTION_COLUMNS} FROM contributions WHERE user_id = ? AND issue_id = ? LIMIT 1`,
  )
    .bind(session.userId, issueId.data)
    .first<ContributionRow>()

  if (!row) {
    return c.json({ error: 'not_found' }, 404)
  }

  const contribution = toContribution(row)
  if (!contribution) return c.json({ error: 'stored_data_invalid' }, 500)

  const steps = await loadSteps(c.env.DB, session.userId, issueId.data)

  const { results: eventRows } = await c.env.DB.prepare(
    'SELECT id, event_type, from_value, to_value, actor, created_at FROM contribution_events WHERE user_id = ? AND issue_id = ? ORDER BY created_at DESC LIMIT 20',
  )
    .bind(session.userId, issueId.data)
    .all<{
      id: string
      event_type: string
      from_value: string | null
      to_value: string | null
      actor: 'user' | 'github_sync'
      created_at: number
    }>()

  const events: ContributionEvent[] = eventRows.map((event) => ({
    id: event.id,
    eventType: event.event_type,
    fromValue: event.from_value,
    toValue: event.to_value,
    actor: event.actor,
    createdAt: event.created_at,
  }))

  const detail: ContributionDetail = { contribution, steps, events, plan: toPlan(row) }
  return c.json(detail)
})

// POST /:issueId/plan/regenerate — replace the plan and its checklist steps
contributions.post('/:issueId/plan/regenerate', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const body = await c.req.json().catch(() => null)
  const parsed = RegeneratePlanSchema.safeParse(body ?? {})
  if (!parsed.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const session = c.get('session')

  const row = await c.env.DB.prepare(
    `SELECT ${CONTRIBUTION_COLUMNS} FROM contributions WHERE user_id = ? AND issue_id = ? LIMIT 1`,
  )
    .bind(session.userId, issueId.data)
    .first<ContributionRow>()

  if (!row) return c.json({ error: 'not_found' }, 404)

  const contribution = toContribution(row)
  if (!contribution) return c.json({ error: 'stored_data_invalid' }, 500)

  // Regeneration discards plan steps the user has edited, so it must be
  // confirmed first. Steps the user added themselves are always preserved.
  const touched = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM contribution_steps WHERE user_id = ? AND issue_id = ? AND source = 'plan' AND edited = 1",
  )
    .bind(session.userId, issueId.data)
    .first<{ count: number }>()

  const editedCount = touched?.count ?? 0
  if (editedCount > 0 && parsed.data.confirm !== true) {
    return c.json({ error: 'confirmation_required', editedSteps: editedCount }, 409)
  }

  let languages
  try {
    languages = await getTopLanguages(session.userId, session.accessToken, c.env.CACHE)
  } catch {
    // Matching the saved plan needs the profile; fall back to the issue's own
    // language rather than failing the regeneration.
    languages = [{ name: contribution.issue.language, weight: 1 }]
  }

  const result = await generateBlurb(contribution.issue, languages, c.env.AI)
  const now = Date.now()

  const { results: keepRows } = await c.env.DB.prepare(
    "SELECT id FROM contribution_steps WHERE user_id = ? AND issue_id = ? AND source = 'user' ORDER BY position ASC",
  )
    .bind(session.userId, issueId.data)
    .all<{ id: string }>()

  // Only plan steps are replaced. Steps the user added are kept and moved to
  // the end of the regenerated list.
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      "DELETE FROM contribution_steps WHERE user_id = ? AND issue_id = ? AND source = 'plan'",
    ).bind(session.userId, issueId.data),
  ]

  result.steps.forEach((title, index) => {
    statements.push(
      c.env.DB.prepare(
        "INSERT INTO contribution_steps (id, user_id, issue_id, title, completed, position, created_at, updated_at, source) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 'plan')",
      ).bind(generateId(12), session.userId, issueId.data, title, index, now, now),
    )
  })

  keepRows.forEach((kept, offset) => {
    statements.push(
      c.env.DB.prepare(
        'UPDATE contribution_steps SET position = ?, updated_at = ? WHERE user_id = ? AND issue_id = ? AND id = ?',
      ).bind(result.steps.length + offset, now, session.userId, issueId.data, kept.id),
    )
  })

  statements.push(
    c.env.DB.prepare(
      'UPDATE contributions SET plan_summary = ?, plan_generated_at = ?, plan_source = ?, updated_at = ? WHERE user_id = ? AND issue_id = ?',
    ).bind(result.blurb, now, result.source, now, session.userId, issueId.data),
    await recordEvent(
      c.env.DB,
      session.userId,
      issueId.data,
      'plan',
      result.source,
      'user',
      'plan_regenerated',
    ),
  )

  await c.env.DB.batch(statements)

  const steps = await loadSteps(c.env.DB, session.userId, issueId.data)
  const updated = await c.env.DB.prepare(
    `SELECT ${CONTRIBUTION_COLUMNS} FROM contributions WHERE user_id = ? AND issue_id = ? LIMIT 1`,
  )
    .bind(session.userId, issueId.data)
    .first<ContributionRow>()

  const nextContribution = updated ? toContribution(updated) : null
  if (!nextContribution || !updated) return c.json({ error: 'stored_data_invalid' }, 500)

  const detail: ContributionDetail = {
    contribution: nextContribution,
    steps,
    events: [],
    plan: toPlan(updated),
  }
  return c.json(detail)
})

// POST /:issueId/steps/reorder — rewrite every position in one atomic call
contributions.post('/:issueId/steps/reorder', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const body = await c.req.json().catch(() => null)
  const parsed = ReorderStepsSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)
  }

  const session = c.get('session')

  const { results: existing } = await c.env.DB.prepare(
    'SELECT id FROM contribution_steps WHERE user_id = ? AND issue_id = ?',
  )
    .bind(session.userId, issueId.data)
    .all<{ id: string }>()

  const known = new Set(existing.map((row) => row.id))
  const requested = parsed.data.stepIds
  const unique = new Set(requested)

  // The client must send exactly the steps that exist: no additions, no
  // duplicates, nothing belonging to another contribution.
  if (
    unique.size !== requested.length ||
    requested.length !== known.size ||
    requested.some((id) => !known.has(id))
  ) {
    return c.json({ error: 'invalid_step_set' }, 400)
  }

  const now = Date.now()
  await c.env.DB.batch(
    requested.map((id, index) =>
      c.env.DB.prepare(
        'UPDATE contribution_steps SET position = ?, updated_at = ? WHERE user_id = ? AND issue_id = ? AND id = ?',
      ).bind(index, now, session.userId, issueId.data, id),
    ),
  )

  const steps = await loadSteps(c.env.DB, session.userId, issueId.data)
  return c.json({ steps })
})

// POST /:issueId/steps — add a checklist step
contributions.post('/:issueId/steps', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const body = await c.req.json().catch(() => null)
  const parsed = CreateStepSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)
  }

  const session = c.get('session')

  const owner = await c.env.DB.prepare(
    'SELECT issue_id FROM contributions WHERE user_id = ? AND issue_id = ? LIMIT 1',
  )
    .bind(session.userId, issueId.data)
    .first<{ issue_id: string }>()
  if (!owner) return c.json({ error: 'not_found' }, 404)

  const last = await c.env.DB.prepare(
    'SELECT COALESCE(MAX(position), -1) AS max_position FROM contribution_steps WHERE user_id = ? AND issue_id = ?',
  )
    .bind(session.userId, issueId.data)
    .first<{ max_position: number }>()

  const now = Date.now()
  const id = generateId(12)
  const position = (last?.max_position ?? -1) + 1

  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO contribution_steps (id, user_id, issue_id, title, completed, position, created_at, updated_at, source) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 'user')",
    ).bind(id, session.userId, issueId.data, parsed.data.title, position, now, now),
    await recordEvent(c.env.DB, session.userId, issueId.data, null, parsed.data.title, 'user', 'step_added'),
  ])

  const step: ContributionStep = {
    id,
    title: parsed.data.title,
    completed: false,
    position,
    updatedAt: now,
    source: 'user',
    edited: false,
  }
  return c.json({ step }, 201)
})

// PATCH /:issueId/steps/:stepId — tick, rename or move a step
contributions.patch('/:issueId/steps/:stepId', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  const stepId = IssueIdSchema.safeParse(c.req.param('stepId'))
  if (!issueId.success || !stepId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const body = await c.req.json().catch(() => null)
  const parsed = UpdateStepSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)
  }

  const session = c.get('session')

  const row = await c.env.DB.prepare(
    `SELECT ${STEP_COLUMNS} FROM contribution_steps WHERE user_id = ? AND issue_id = ? AND id = ? LIMIT 1`,
  )
    .bind(session.userId, issueId.data, stepId.data)
    .first<StepRow>()

  if (!row) return c.json({ error: 'not_found' }, 404)

  const now = Date.now()
  const nextTitle = parsed.data.title ?? row.title
  const titleChanged = nextTitle !== row.title
  await c.env.DB.prepare(
    'UPDATE contribution_steps SET title = ?, completed = ?, position = ?, updated_at = ?, edited = ? WHERE user_id = ? AND issue_id = ? AND id = ?',
  )
    .bind(
      nextTitle,
      parsed.data.completed === undefined ? row.completed : parsed.data.completed ? 1 : 0,
      parsed.data.position ?? row.position,
      now,
      titleChanged || row.edited === 1 ? 1 : 0,
      session.userId,
      issueId.data,
      stepId.data,
    )
    .run()

  const step: ContributionStep = {
    id: row.id,
    title: nextTitle,
    completed: parsed.data.completed === undefined ? row.completed === 1 : parsed.data.completed,
    position: parsed.data.position ?? row.position,
    updatedAt: now,
    source: row.source,
    edited: titleChanged || row.edited === 1,
  }
  return c.json({ step })
})

// DELETE /:issueId/steps/:stepId — remove a step
contributions.delete('/:issueId/steps/:stepId', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  const stepId = IssueIdSchema.safeParse(c.req.param('stepId'))
  if (!issueId.success || !stepId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const session = c.get('session')
  await c.env.DB.prepare(
    'DELETE FROM contribution_steps WHERE user_id = ? AND issue_id = ? AND id = ?',
  )
    .bind(session.userId, issueId.data, stepId.data)
    .run()

  return c.json({ ok: true })
})

// PATCH /:issueId — move a contribution through its statuses
contributions.patch('/:issueId', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const body = await c.req.json().catch(() => null)
  const parsed = UpdateContributionSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)
  }

  const session = c.get('session')

  const row = await c.env.DB.prepare(
    `SELECT ${CONTRIBUTION_COLUMNS} FROM contributions WHERE user_id = ? AND issue_id = ? LIMIT 1`,
  )
    .bind(session.userId, issueId.data)
    .first<ContributionRow>()

  if (!row) {
    return c.json({ error: 'not_found' }, 404)
  }

  const now = Date.now()

  // The linked PR must belong to the tracked repository (spec 6.6 acceptance).
  const current = toContribution(row)
  const nextPr = parsed.data.pullRequestUrl
  if (nextPr !== undefined && nextPr !== null && current !== null) {
    const path = new URL(nextPr).pathname.toLowerCase()
    const expected = `/${current.issue.repoFullName.toLowerCase()}/pull/`
    if (!path.startsWith(expected)) {
      return c.json({ error: 'pull_request_repo_mismatch' }, 400)
    }
  }

  const nextStatus = parsed.data.status ?? row.status
  const statusChanged = nextStatus !== row.status
  const prChanged =
    parsed.data.pullRequestUrl !== undefined && parsed.data.pullRequestUrl !== row.pull_request_url
  const completedAt =
    nextStatus === 'merged' ? row.completed_at ?? now : null

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      'UPDATE contributions SET status = ?, notes = ?, pull_request_url = ?, updated_at = ?, completed_at = ? WHERE user_id = ? AND issue_id = ?',
    ).bind(
      nextStatus,
      parsed.data.notes !== undefined ? parsed.data.notes : row.notes,
      parsed.data.pullRequestUrl !== undefined ? parsed.data.pullRequestUrl : row.pull_request_url,
      now,
      completedAt,
      session.userId,
      issueId.data,
    ),
  ]

  if (statusChanged) {
    statements.push(
      await recordEvent(c.env.DB, session.userId, issueId.data, row.status, nextStatus),
    )
  }

  if (prChanged) {
    statements.push(
      await recordEvent(
        c.env.DB,
        session.userId,
        issueId.data,
        row.pull_request_url,
        parsed.data.pullRequestUrl ?? '',
        'user',
        'pull_request_linked',
      ),
    )
  }

  await c.env.DB.batch(statements)

  const updated = await c.env.DB.prepare(
    `SELECT ${CONTRIBUTION_COLUMNS} FROM contributions WHERE user_id = ? AND issue_id = ? LIMIT 1`,
  )
    .bind(session.userId, issueId.data)
    .first<ContributionRow>()

  const contribution = updated ? toContribution(updated) : null
  if (!contribution) return c.json({ error: 'stored_data_invalid' }, 500)

  return c.json({ contribution })
})

// DELETE /:issueId — stop tracking. Saved matches are untouched.
contributions.delete('/:issueId', async (c) => {
  const issueId = IssueIdSchema.safeParse(c.req.param('issueId'))
  if (!issueId.success) {
    return c.json({ error: 'invalid_input' }, 400)
  }

  const session = c.get('session')

  // The steps belong to the contribution; leaving them behind would double-seed
  // the checklist if the same issue is tracked again later.
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM contribution_steps WHERE user_id = ? AND issue_id = ?')
      .bind(session.userId, issueId.data),
    c.env.DB.prepare('DELETE FROM contribution_events WHERE user_id = ? AND issue_id = ?')
      .bind(session.userId, issueId.data),
    c.env.DB.prepare('DELETE FROM contributions WHERE user_id = ? AND issue_id = ?')
      .bind(session.userId, issueId.data),
  ])

  return c.json({ ok: true })
})

export { contributions }
