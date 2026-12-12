import { Hono } from 'hono'
import { z } from 'zod'
import { generateId } from '../lib/session'
import { getUserIdByLogin, GitHubAuthError } from '../lib/github'
import { buildPageInfo, pageFromRequest } from '../lib/pagination'
import { PROJECT_SELECT, ProjectRow, toProject } from './projects'
import {
  canManageMembers,
  canTransition,
  COMMUNITY_LINK_TYPES,
  DEFAULT_ONBOARDING,
  EXPERIENCE_LEVELS,
  INTEREST_AREAS,
  INVITATION_MAX_TTL_MS,
  INVITATION_MIN_TTL_MS,
  INVITATION_TTL_MS,
  generateInvitationToken,
  hashInvitationToken,
  parseArray,
  parseCommunityLinks,
  parseOnboarding,
  toMembership,
  toPublicMember,
} from '../lib/membership'
import type {
  ContributorWorkspace,
  ExperienceLevel,
  InterestArea,
  InvitationStatus,
  JoiningPolicy,
  MembershipOverview,
  MembershipStatus,
  ProjectMembershipContext,
  PublicProjectMember,
} from '../../shared/types'
import type { AppEnv } from '../types'

/**
 * Project membership, follows, applications and invitations.
 *
 * Kindred membership never grants GitHub repository or Projects V2 access —
 * that separation is the point of this feature. Everything here runs under the
 * `/api/*` session middleware; all authorization checks are server-side.
 */

const membership = new Hono<AppEnv>()
const userMembership = new Hono<AppEnv>()
const invitationActions = new Hono<AppEnv>()

const InterestAreasSchema = z.array(z.enum(INTEREST_AREAS)).min(1).max(INTEREST_AREAS.length)
const ExperienceSchema = z.enum(EXPERIENCE_LEVELS)

const JoinSchema = z.object({
  interestAreas: InterestAreasSchema.optional(),
  experienceLevel: ExperienceSchema.optional(),
  introduction: z.string().trim().max(1000).optional(),
})

const JoinRequestSchema = z.object({
  interestAreas: InterestAreasSchema,
  experienceLevel: ExperienceSchema,
  introduction: z.string().trim().max(1000).optional(),
})

const VisibilitySchema = z.object({ isPublic: z.boolean() })

const OnboardingProgressSchema = z.object({
  itemId: z.string().min(1).max(64),
  completed: z.boolean(),
})

const CommunityLinkSchema = z.object({
  type: z.enum(COMMUNITY_LINK_TYPES),
  label: z.string().trim().min(1).max(60),
  url: z.string().trim().url().max(300).refine((value) => {
    try { return new URL(value).protocol === 'https:' } catch { return false }
  }, 'Community links must use HTTPS.'),
})

const MembershipSettingsSchema = z.object({
  joiningPolicy: z.enum(['open', 'approval', 'invitation']).optional(),
  contributionGuidelines: z.string().trim().max(5000).optional(),
  communityLinks: z.array(CommunityLinkSchema).max(6).optional(),
  onboardingItems: z.array(z.object({
    id: z.string().trim().min(1).max(64).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and dashes.'),
    label: z.string().trim().min(1).max(120),
  })).min(1).max(12).optional(),
})

const InvitationSchema = z.object({
  login: z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9-]+$/, 'Enter a valid GitHub username.'),
  expiresInDays: z.number().int().min(1).max(90).optional(),
})

interface ProjectContextRow {
  id: string
  slug: string
  owner_user_id: string
  owner_login: string
  name: string
  status: string
  repo_full_name: string
  joining_policy: JoiningPolicy
  contribution_guidelines: string | null
  community_links_json: string
  onboarding_json: string
  maintainer_role: 'owner' | 'maintainer' | null
}

interface ProjectContext {
  project: ProjectContextRow
  maintainerRole: 'owner' | 'maintainer' | null
  membershipRow: Parameters<typeof toMembership>[0] | null
  followRow: { project_id: string; notifications_enabled: number; created_at: number } | null
}

const PROJECT_CONTEXT_SELECT = `p.id, p.slug, p.owner_user_id, p.owner_login, p.name, p.status,
  p.repo_full_name, p.joining_policy, p.contribution_guidelines, p.community_links_json, p.onboarding_json`

/**
 * One load for every authorization decision: the project, the viewer's
 * maintainer role and the viewer's membership row. Accepts the project id or
 * its slug, since the public page works from the slug.
 */
async function loadProjectContext(
  db: D1Database,
  projectIdOrSlug: string,
  userId: string,
): Promise<ProjectContext | null> {
  const project = await db.prepare(
    `SELECT ${PROJECT_CONTEXT_SELECT}, m.role AS maintainer_role
       FROM kindred_projects p
       LEFT JOIN kindred_project_maintainers m ON m.project_id = p.id AND m.user_id = ?
      WHERE (p.id = ? OR p.slug = ?)
      LIMIT 1`,
  ).bind(userId, projectIdOrSlug, projectIdOrSlug).first<ProjectContextRow>()
  if (!project) return null

  const [membershipRow, followRow] = await Promise.all([
    db.prepare(
      'SELECT * FROM project_memberships WHERE project_id = ? AND user_id = ? LIMIT 1',
    ).bind(project.id, userId).first<Parameters<typeof toMembership>[0]>(),
    db.prepare(
      'SELECT id, project_id, notifications_enabled, created_at FROM project_follows WHERE project_id = ? AND user_id = ? LIMIT 1',
    ).bind(project.id, userId).first<{ id: string; project_id: string; notifications_enabled: number; created_at: number }>(),
  ])

  return {
    project,
    maintainerRole: project.maintainer_role ?? null,
    membershipRow,
    followRow,
  }
}

function eventStatement(
  db: D1Database,
  projectId: string,
  event: { userId?: string | null; actorId?: string | null; type: string; metadata?: Record<string, unknown> },
) {
  return db.prepare(
    `INSERT INTO project_membership_events (id, project_id, user_id, actor_id, event_type, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    generateId(16), projectId, event.userId ?? null, event.actorId ?? null,
    event.type, JSON.stringify(event.metadata ?? {}), Date.now(),
  )
}

function isMaintainer(ctx: ProjectContext): boolean {
  return canManageMembers(ctx.maintainerRole)
}

/** Published projects only, unless the viewer maintains the project. */
function projectVisibleToViewer(ctx: ProjectContext): boolean {
  return ctx.project.status === 'published' || isMaintainer(ctx)
}

function invitationRow(row: {
  id: string; project_id: string; invited_login: string; invited_by: string;
  status: InvitationStatus; expires_at: number; created_at: number; accepted_at: number | null
}) {
  // The token hash never leaves the database.
  return {
    id: row.id,
    projectId: row.project_id,
    invitedLogin: row.invited_login,
    invitedBy: row.invited_by,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    acceptedAt: row.accepted_at,
  }
}

/** Lazily expire pending invitations; no cron is needed for this volume. */
async function expireStaleInvitations(db: D1Database): Promise<void> {
  await db.prepare(
    `UPDATE project_invitations SET status = 'expired'
      WHERE status = 'pending' AND expires_at <= ?`,
  ).bind(Date.now()).run()
}

// ─── Viewer membership context ───────────────────────────────────────────────

membership.get('/:projectId/membership', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)

  const pendingInvitation = await c.env.DB.prepare(
    `SELECT id, expires_at FROM project_invitations
      WHERE project_id = ? AND invited_user_id = ? AND status = 'pending' AND expires_at > ?
      LIMIT 1`,
  ).bind(ctx.project.id, session.userId, Date.now()).first<{ id: string; expires_at: number }>()

  const body: ProjectMembershipContext = {
    policy: ctx.project.joining_policy,
    membership: ctx.membershipRow ? toMembership(ctx.membershipRow) : null,
    follow: ctx.followRow
      ? {
          projectId: ctx.followRow.project_id,
          notificationsEnabled: ctx.followRow.notifications_enabled === 1,
          createdAt: ctx.followRow.created_at,
        }
      : null,
    invitation: pendingInvitation
      ? { id: pendingInvitation.id, projectName: ctx.project.name, expiresAt: pendingInvitation.expires_at }
      : null,
  }
  return c.json(body)
})

// ─── Join / leave / visibility ───────────────────────────────────────────────

membership.post('/:projectId/join', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (ctx.project.joining_policy !== 'open') {
    return c.json({ error: 'join_requires_request' }, 409)
  }
  if (ctx.membershipRow?.status === 'active') return c.json({ error: 'already_member' }, 409)
  if (ctx.membershipRow?.status === 'pending') return c.json({ error: 'request_pending' }, 409)

  const body = await c.req.json().catch(() => ({}))
  const parsed = JoinSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)

  const now = Date.now()
  const rejoin = ctx.membershipRow !== null
  if (rejoin && !canTransition(ctx.membershipRow!.status, 'active')) {
    return c.json({ error: 'invalid_state' }, 409)
  }

  const statements: D1PreparedStatement[] = []
  if (rejoin) {
    statements.push(c.env.DB.prepare(
      `UPDATE project_memberships
          SET status = 'active', interest_areas_json = ?, experience_level = ?, introduction = ?,
              joined_at = ?, requested_at = NULL, updated_at = ?
        WHERE id = ?`,
    ).bind(
      JSON.stringify(parsed.data.interestAreas ?? []),
      parsed.data.experienceLevel ?? null,
      parsed.data.introduction ?? null,
      now, now, ctx.membershipRow!.id,
    ))
  } else {
    statements.push(c.env.DB.prepare(
      `INSERT INTO project_memberships (
         id, project_id, user_id, user_login, status, interest_areas_json, experience_level,
         introduction, is_public, onboarding_json, requested_at, joined_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, 0, '[]', NULL, ?, ?, ?)`,
    ).bind(
      generateId(16), ctx.project.id, session.userId, session.login,
      JSON.stringify(parsed.data.interestAreas ?? []),
      parsed.data.experienceLevel ?? null,
      parsed.data.introduction ?? null,
      now, now, now,
    ))
  }
  statements.push(eventStatement(c.env.DB, ctx.project.id, {
    userId: session.userId, actorId: session.userId, type: 'member_joined',
    metadata: rejoin ? { rejoin: true } : {},
  }))
  await c.env.DB.batch(statements)

  return c.json({ ok: true, status: 'active' as const }, rejoin ? 200 : 201)
})

membership.delete('/:projectId/membership', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (ctx.membershipRow?.status !== 'active') return c.json({ error: 'not_a_member' }, 409)

  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE project_memberships SET status = 'left', updated_at = ? WHERE id = ?`,
    ).bind(now, ctx.membershipRow.id),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: session.userId, actorId: session.userId, type: 'member_left',
    }),
  ])
  return c.json({ ok: true })
})

// Members choose whether their membership appears on the public page.
membership.patch('/:projectId/membership', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (ctx.membershipRow?.status !== 'active') return c.json({ error: 'not_a_member' }, 409)

  const body = await c.req.json().catch(() => null)
  const parsed = VisibilitySchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'invalid_input' }, 400)

  await c.env.DB.prepare(
    `UPDATE project_memberships SET is_public = ?, updated_at = ? WHERE id = ?`,
  ).bind(parsed.data.isPublic ? 1 : 0, Date.now(), ctx.membershipRow.id).run()
  return c.json({ ok: true, isPublic: parsed.data.isPublic })
})

// ─── Follow / unfollow (independent of membership) ──────────────────────────

membership.post('/:projectId/follow', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)

  const body = await c.req.json().catch(() => ({}))
  const notifications = typeof (body as { notificationsEnabled?: unknown }).notificationsEnabled === 'boolean'
    ? (body as { notificationsEnabled: boolean }).notificationsEnabled
    : true

  await c.env.DB.prepare(
    `INSERT INTO project_follows (id, project_id, user_id, notifications_enabled, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (project_id, user_id) DO UPDATE SET notifications_enabled = excluded.notifications_enabled`,
  ).bind(generateId(16), ctx.project.id, session.userId, notifications ? 1 : 0, Date.now()).run()
  return c.json({ ok: true, following: true }, 201)
})

membership.delete('/:projectId/follow', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)

  await c.env.DB.prepare(
    'DELETE FROM project_follows WHERE project_id = ? AND user_id = ?',
  ).bind(ctx.project.id, session.userId).run()
  return c.json({ ok: true, following: false })
})

// ─── Membership applications (approval / invitation policies) ───────────────

membership.post('/:projectId/join-requests', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (ctx.project.joining_policy === 'open') return c.json({ error: 'join_open' }, 409)
  if (ctx.membershipRow?.status === 'active') return c.json({ error: 'already_member' }, 409)
  if (ctx.membershipRow?.status === 'pending') return c.json({ error: 'request_pending' }, 409)
  if (ctx.membershipRow && !canTransition(ctx.membershipRow.status, 'pending')) {
    return c.json({ error: 'invalid_state' }, 409)
  }

  const body = await c.req.json().catch(() => null)
  const parsed = JoinRequestSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)

  const now = Date.now()
  const statements: D1PreparedStatement[] = []
  if (ctx.membershipRow) {
    statements.push(c.env.DB.prepare(
      `UPDATE project_memberships
          SET status = 'pending', interest_areas_json = ?, experience_level = ?, introduction = ?,
              requested_at = ?, reviewed_by = NULL, reviewed_at = NULL, updated_at = ?
        WHERE id = ?`,
    ).bind(
      JSON.stringify(parsed.data.interestAreas), parsed.data.experienceLevel,
      parsed.data.introduction ?? null, now, now, ctx.membershipRow.id,
    ))
  } else {
    statements.push(c.env.DB.prepare(
      `INSERT INTO project_memberships (
         id, project_id, user_id, user_login, status, interest_areas_json, experience_level,
         introduction, is_public, onboarding_json, requested_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, 0, '[]', ?, ?, ?)`,
    ).bind(
      generateId(16), ctx.project.id, session.userId, session.login,
      JSON.stringify(parsed.data.interestAreas), parsed.data.experienceLevel,
      parsed.data.introduction ?? null, now, now, now,
    ))
  }
  statements.push(eventStatement(c.env.DB, ctx.project.id, {
    userId: session.userId, actorId: session.userId, type: 'request_submitted',
    metadata: { policy: ctx.project.joining_policy },
  }))
  await c.env.DB.batch(statements)

  return c.json({ ok: true, status: 'pending' as const }, 201)
})

// Withdraw: only the applicant's own pending request, only by them.
membership.delete('/:projectId/join-requests', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (ctx.membershipRow?.status !== 'pending') return c.json({ error: 'no_pending_request' }, 409)

  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE project_memberships SET status = 'declined', reviewed_by = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?`,
    ).bind(session.userId, now, now, ctx.membershipRow.id),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: session.userId, actorId: session.userId, type: 'request_withdrawn',
    }),
  ])
  return c.json({ ok: true })
})

// ─── Maintainer operations ───────────────────────────────────────────────────

function requireMaintainer(ctx: ProjectContext): boolean {
  return isMaintainer(ctx)
}

membership.get('/:projectId/members', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  const { limit, offset } = pageFromRequest(c.req.url)
  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM project_memberships WHERE project_id = ? AND status = 'active'`,
  ).bind(ctx.project.id).first<{ total: number }>()
  const total = totalRow?.total ?? 0

  const { results } = await c.env.DB.prepare(
    `SELECT * FROM project_memberships WHERE project_id = ? AND status = 'active'
      ORDER BY joined_at DESC LIMIT ? OFFSET ?`,
  ).bind(ctx.project.id, limit, offset).all<Parameters<typeof toMembership>[0]>()

  return c.json({
    members: results.map((row) => ({ ...toMembership(row), userLogin: row.user_login })),
    total,
    page: buildPageInfo(limit, offset, total),
  })
})

membership.get('/:projectId/membership-requests', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  const { limit, offset } = pageFromRequest(c.req.url)
  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM project_memberships WHERE project_id = ? AND status = 'pending'`,
  ).bind(ctx.project.id).first<{ total: number }>()
  const total = totalRow?.total ?? 0

  const { results } = await c.env.DB.prepare(
    `SELECT * FROM project_memberships WHERE project_id = ? AND status = 'pending'
      ORDER BY requested_at ASC LIMIT ? OFFSET ?`,
  ).bind(ctx.project.id, limit, offset).all<Parameters<typeof toMembership>[0]>()

  return c.json({
    requests: results.map((row) => ({ ...toMembership(row), userLogin: row.user_login })),
    total,
    page: buildPageInfo(limit, offset, total),
  })
})

async function loadMembershipRequest(
  db: D1Database, projectId: string, requestId: string,
): Promise<Parameters<typeof toMembership>[0] | null> {
  return db.prepare(
    `SELECT * FROM project_memberships WHERE id = ? AND project_id = ? AND status = 'pending' LIMIT 1`,
  ).bind(requestId, projectId).first<Parameters<typeof toMembership>[0]>()
}

membership.post('/:projectId/membership-requests/:requestId/approve', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)
  if (ctx.project.joining_policy === 'invitation') {
    return c.json({ error: 'issue_invitation_instead' }, 409)
  }

  const request = await loadMembershipRequest(c.env.DB, ctx.project.id, c.req.param('requestId'))
  if (!request) return c.json({ error: 'request_not_found' }, 404)

  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE project_memberships
          SET status = 'active', joined_at = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?`,
    ).bind(now, session.userId, now, now, request.id),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: request.user_id, actorId: session.userId, type: 'request_approved',
    }),
  ])
  return c.json({ ok: true, status: 'active' as const })
})

membership.post('/:projectId/membership-requests/:requestId/decline', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  const request = await loadMembershipRequest(c.env.DB, ctx.project.id, c.req.param('requestId'))
  if (!request) return c.json({ error: 'request_not_found' }, 404)

  const now = Date.now()
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE project_memberships
          SET status = 'declined', reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(session.userId, now, now, request.id),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: request.user_id, actorId: session.userId, type: 'request_declined',
    }),
  ]
  // A declined request must not leave a live invitation behind.
  statements.push(c.env.DB.prepare(
    `UPDATE project_invitations SET status = 'revoked', revoked_at = ?
      WHERE project_id = ? AND invited_user_id = ? AND status = 'pending'`,
  ).bind(now, ctx.project.id, request.user_id))
  await c.env.DB.batch(statements)
  return c.json({ ok: true, status: 'declined' as const })
})

membership.delete('/:projectId/members/:userId', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  const targetId = c.req.param('userId')
  if (targetId === ctx.project.owner_user_id) {
    return c.json({ error: 'cannot_remove_owner' }, 403)
  }
  const target = await c.env.DB.prepare(
    `SELECT * FROM project_memberships WHERE project_id = ? AND user_id = ? AND status = 'active' LIMIT 1`,
  ).bind(ctx.project.id, targetId).first<Parameters<typeof toMembership>[0]>()
  if (!target) return c.json({ error: 'member_not_found' }, 404)

  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE project_memberships SET status = 'removed', reviewed_by = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?`,
    ).bind(session.userId, now, now, target.id),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: targetId, actorId: session.userId, type: 'member_removed',
    }),
  ])
  return c.json({ ok: true })
})

// ─── Invitations ─────────────────────────────────────────────────────────────

membership.get('/:projectId/invitations', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  await expireStaleInvitations(c.env.DB)
  const { limit, offset } = pageFromRequest(c.req.url)
  const totalRow = await c.env.DB.prepare(
    'SELECT COUNT(*) AS total FROM project_invitations WHERE project_id = ?',
  ).bind(ctx.project.id).first<{ total: number }>()
  const total = totalRow?.total ?? 0

  const { results } = await c.env.DB.prepare(
    `SELECT id, project_id, invited_login, invited_by, status, expires_at, created_at, accepted_at
       FROM project_invitations WHERE project_id = ?
      ORDER BY created_at DESC LIMIT ? OFFSET ?`,
  ).bind(ctx.project.id, limit, offset).all<{
    id: string; project_id: string; invited_login: string; invited_by: string;
    status: InvitationStatus; expires_at: number; created_at: number; accepted_at: number | null
  }>()

  return c.json({
    invitations: results.map(invitationRow),
    total,
    page: buildPageInfo(limit, offset, total),
  })
})

membership.post('/:projectId/invitations', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)
  if (ctx.project.joining_policy !== 'invitation') {
    return c.json({ error: 'policy_not_invitation' }, 409)
  }

  const body = await c.req.json().catch(() => null)
  const parsed = InvitationSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)

  let invitedUserId: string
  try {
    invitedUserId = await getUserIdByLogin(session.accessToken, parsed.data.login)
  } catch (error) {
    if (error instanceof GitHubAuthError) throw error
    return c.json({ error: error instanceof Error ? error.message : 'GitHub user lookup failed.' }, 400)
  }
  if (invitedUserId === ctx.project.owner_user_id) {
    return c.json({ error: 'already_maintainer' }, 409)
  }

  const existing = await c.env.DB.prepare(
    'SELECT * FROM project_memberships WHERE project_id = ? AND user_id = ? LIMIT 1',
  ).bind(ctx.project.id, invitedUserId).first<Parameters<typeof toMembership>[0]>()
  if (existing?.status === 'active') return c.json({ error: 'already_member' }, 409)

  const ttl = (parsed.data.expiresInDays ?? 14) * 24 * 60 * 60 * 1000
  if (ttl < INVITATION_MIN_TTL_MS || ttl > INVITATION_MAX_TTL_MS) {
    return c.json({ error: 'invalid_expiry' }, 400)
  }

  // "Resend" = revoke any pending invitation for this user, then issue a new one.
  const token = generateInvitationToken()
  const tokenHash = await hashInvitationToken(token, c.env.SESSION_SECRET)
  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE project_invitations SET status = 'revoked', revoked_at = ?
        WHERE project_id = ? AND invited_user_id = ? AND status = 'pending'`,
    ).bind(now, ctx.project.id, invitedUserId),
    c.env.DB.prepare(
      `INSERT INTO project_invitations (
         id, project_id, invited_user_id, invited_login, invited_by, token_hash,
         status, expires_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    ).bind(
      generateId(16), ctx.project.id, invitedUserId, parsed.data.login,
      session.login, tokenHash, now + ttl, now,
    ),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: invitedUserId, actorId: session.userId, type: 'invitation_sent',
      metadata: { login: parsed.data.login },
    }),
  ])

  return c.json({ ok: true, invitation: { id: 'issued', expiresAt: now + ttl } }, 201)
})

membership.delete('/:projectId/invitations/:invitationId', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  const invitation = await c.env.DB.prepare(
    `SELECT id, invited_user_id FROM project_invitations
      WHERE id = ? AND project_id = ? AND status = 'pending' LIMIT 1`,
  ).bind(c.req.param('invitationId'), ctx.project.id).first<{ id: string; invited_user_id: string }>()
  if (!invitation) return c.json({ error: 'invitation_not_found' }, 404)

  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE project_invitations SET status = 'revoked', revoked_at = ? WHERE id = ?`,
    ).bind(now, invitation.id),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: invitation.invited_user_id, actorId: session.userId, type: 'invitation_revoked',
    }),
  ])
  return c.json({ ok: true })
})

// ─── Invitation acceptance (token-based, single-use) ─────────────────────────

interface InvitationAcceptRow {
  id: string
  project_id: string
  invited_user_id: string
  status: InvitationStatus
  expires_at: number
}

async function loadInvitationByToken(
  db: D1Database, token: string, secret: string,
): Promise<InvitationAcceptRow | 'not_found'> {
  const tokenHash = await hashInvitationToken(token, secret)
  const row = await db.prepare(
    `SELECT id, project_id, invited_user_id, status, expires_at
       FROM project_invitations WHERE token_hash = ? LIMIT 1`,
  ).bind(tokenHash).first<InvitationAcceptRow>()
  return row ?? 'not_found'
}

invitationActions.post('/:token/accept', async (c) => {
  const session = c.get('session')
  await expireStaleInvitations(c.env.DB)
  const invitation = await loadInvitationByToken(c.env.DB, c.req.param('token'), c.env.SESSION_SECRET)
  if (invitation === 'not_found') return c.json({ error: 'invitation_not_found' }, 404)
  if (invitation.status !== 'pending') return c.json({ error: 'invitation_not_pending' }, 409)
  if (invitation.expires_at <= Date.now()) return c.json({ error: 'invitation_expired' }, 409)
  if (invitation.invited_user_id !== session.userId) {
    return c.json({ error: 'invitation_not_yours' }, 403)
  }

  const project = await c.env.DB.prepare(
    `SELECT id, status FROM kindred_projects WHERE id = ? LIMIT 1`,
  ).bind(invitation.project_id).first<{ id: string; status: string }>()
  if (!project || project.status !== 'published') return c.json({ error: 'project_not_found' }, 404)

  const existing = await c.env.DB.prepare(
    'SELECT * FROM project_memberships WHERE project_id = ? AND user_id = ? LIMIT 1',
  ).bind(invitation.project_id, session.userId).first<Parameters<typeof toMembership>[0]>()
  if (existing?.status === 'active') return c.json({ error: 'already_member' }, 409)

  const now = Date.now()
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE project_invitations SET status = 'accepted', accepted_at = ? WHERE id = ?`,
    ).bind(now, invitation.id),
    eventStatement(c.env.DB, invitation.project_id, {
      userId: session.userId, actorId: session.userId, type: 'invitation_accepted',
    }),
  ]
  if (existing) {
    if (!canTransition(existing.status, 'active')) return c.json({ error: 'invalid_state' }, 409)
    statements.push(c.env.DB.prepare(
      `UPDATE project_memberships SET status = 'active', joined_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(now, now, existing.id),
    )
  } else {
    statements.push(c.env.DB.prepare(
      `INSERT INTO project_memberships (
         id, project_id, user_id, user_login, status, interest_areas_json, experience_level,
         introduction, is_public, onboarding_json, requested_at, joined_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'active', '[]', NULL, NULL, 0, '[]', NULL, ?, ?, ?)`,
    ).bind(generateId(16), invitation.project_id, session.userId, session.login, now, now, now))
  }
  await c.env.DB.batch(statements)

  return c.json({ ok: true, projectId: invitation.project_id, status: 'active' as const })
})

invitationActions.post('/:token/decline', async (c) => {
  const session = c.get('session')
  const invitation = await loadInvitationByToken(c.env.DB, c.req.param('token'), c.env.SESSION_SECRET)
  if (invitation === 'not_found') return c.json({ error: 'invitation_not_found' }, 404)
  if (invitation.status !== 'pending') return c.json({ error: 'invitation_not_pending' }, 409)
  if (invitation.invited_user_id !== session.userId) {
    return c.json({ error: 'invitation_not_yours' }, 403)
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE project_invitations SET status = 'declined', declined_at = ? WHERE id = ?`,
    ).bind(Date.now(), invitation.id),
    eventStatement(c.env.DB, invitation.project_id, {
      userId: session.userId, actorId: session.userId, type: 'invitation_declined',
    }),
  ])
  return c.json({ ok: true })
})

// The invited user can also accept/decline by invitation id from the project page.
membership.post('/:projectId/invitations/:invitationId/accept', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)

  const invitation = await c.env.DB.prepare(
    `SELECT id, invited_user_id, status, expires_at FROM project_invitations
      WHERE id = ? AND project_id = ? LIMIT 1`,
  ).bind(c.req.param('invitationId'), ctx.project.id).first<{
    id: string; invited_user_id: string; status: InvitationStatus; expires_at: number
  }>()
  if (!invitation || invitation.invited_user_id !== session.userId) {
    return c.json({ error: 'invitation_not_found' }, 404)
  }
  if (invitation.status !== 'pending') return c.json({ error: 'invitation_not_pending' }, 409)
  if (invitation.expires_at <= Date.now()) return c.json({ error: 'invitation_expired' }, 409)

  // Accept directly with the same guarantees as the token flow
  // (pending, unexpired, addressed to the signed-in user).
  if (ctx.membershipRow?.status === 'active') return c.json({ error: 'already_member' }, 409)
  const now = Date.now()
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE project_invitations SET status = 'accepted', accepted_at = ? WHERE id = ?`,
    ).bind(now, invitation.id),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: session.userId, actorId: session.userId, type: 'invitation_accepted',
    }),
  ]
  if (ctx.membershipRow) {
    if (!canTransition(ctx.membershipRow.status, 'active')) return c.json({ error: 'invalid_state' }, 409)
    statements.push(c.env.DB.prepare(
      `UPDATE project_memberships SET status = 'active', joined_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(now, now, ctx.membershipRow.id))
  } else {
    statements.push(c.env.DB.prepare(
      `INSERT INTO project_memberships (
         id, project_id, user_id, user_login, status, interest_areas_json, experience_level,
         introduction, is_public, onboarding_json, requested_at, joined_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'active', '[]', NULL, NULL, 0, '[]', NULL, ?, ?, ?)`,
    ).bind(generateId(16), ctx.project.id, session.userId, session.login, now, now, now))
  }
  await c.env.DB.batch(statements)
  return c.json({ ok: true, status: 'active' as const })
})

membership.post('/:projectId/invitations/:invitationId/decline', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)

  const invitation = await c.env.DB.prepare(
    `SELECT id, invited_user_id, status FROM project_invitations
      WHERE id = ? AND project_id = ? LIMIT 1`,
  ).bind(c.req.param('invitationId'), ctx.project.id).first<{
    id: string; invited_user_id: string; status: InvitationStatus
  }>()
  if (!invitation || invitation.invited_user_id !== session.userId) {
    return c.json({ error: 'invitation_not_found' }, 404)
  }
  if (invitation.status !== 'pending') return c.json({ error: 'invitation_not_pending' }, 409)

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE project_invitations SET status = 'declined', declined_at = ? WHERE id = ?`,
    ).bind(Date.now(), invitation.id),
    eventStatement(c.env.DB, ctx.project.id, {
      userId: session.userId, actorId: session.userId, type: 'invitation_declined',
    }),
  ])
  return c.json({ ok: true })
})

// ─── Membership settings (maintainers) ──────────────────────────────────────

membership.get('/:projectId/membership-settings', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  return c.json({
    joiningPolicy: ctx.project.joining_policy,
    contributionGuidelines: ctx.project.contribution_guidelines,
    communityLinks: parseCommunityLinks(ctx.project.community_links_json),
    onboardingItems: parseOnboarding(ctx.project.onboarding_json),
  })
})

membership.patch('/:projectId/membership-settings', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  const body = await c.req.json().catch(() => null)
  const parsed = MembershipSettingsSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'invalid_input', details: parsed.error.flatten() }, 400)

  const sets: string[] = ['updated_at = ?']
  const values: Array<string | number | null> = [Date.now()]
  if (parsed.data.joiningPolicy !== undefined) {
    sets.push('joining_policy = ?')
    values.push(parsed.data.joiningPolicy)
  }
  if (parsed.data.contributionGuidelines !== undefined) {
    sets.push('contribution_guidelines = ?')
    values.push(parsed.data.contributionGuidelines || null)
  }
  if (parsed.data.communityLinks !== undefined) {
    sets.push('community_links_json = ?')
    values.push(JSON.stringify(parsed.data.communityLinks))
  }
  if (parsed.data.onboardingItems !== undefined) {
    sets.push('onboarding_json = ?')
    values.push(JSON.stringify(parsed.data.onboardingItems))
  }

  await c.env.DB.prepare(
    `UPDATE kindred_projects SET ${sets.join(', ')} WHERE id = ?`,
  ).bind(...values, ctx.project.id).run()

  const updated = await c.env.DB.prepare(
    `SELECT ${PROJECT_CONTEXT_SELECT} FROM kindred_projects p WHERE p.id = ? LIMIT 1`,
  ).bind(ctx.project.id).first<ProjectContextRow>()
  return c.json({
    joiningPolicy: updated?.joining_policy ?? ctx.project.joining_policy,
    contributionGuidelines: updated?.contribution_guidelines ?? null,
    communityLinks: parseCommunityLinks(updated?.community_links_json),
    onboardingItems: parseOnboarding(updated?.onboarding_json),
  })
})

// ─── Contributor workspace (active members) ─────────────────────────────────

membership.get('/:projectId/workspace', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (ctx.membershipRow?.status !== 'active') return c.json({ error: 'not_a_member' }, 403)

  const membership = toMembership(ctx.membershipRow)
  const items = parseOnboarding(ctx.project.onboarding_json).length > 0
    ? parseOnboarding(ctx.project.onboarding_json)
    : DEFAULT_ONBOARDING
  const progress = parseArray(ctx.membershipRow.onboarding_json)
  const completedById = new Map<string, number>()
  for (const raw of progress) {
    try {
      const entry = JSON.parse(raw) as { id?: unknown; completedAt?: unknown }
      if (typeof entry.id === 'string' && typeof entry.completedAt === 'number') {
        completedById.set(entry.id, entry.completedAt)
      }
    } catch { /* skip malformed entries */ }
  }

  const [savedRow, inProgressRow, submittedRow, mergedRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM matches
        WHERE user_id = ? AND json_extract(issue_json, '$.repoFullName') = ?`,
    ).bind(session.userId, ctx.project.repo_full_name).first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM contributions
        WHERE user_id = ? AND status = 'in_progress'
          AND json_extract(issue_json, '$.repoFullName') = ?`,
    ).bind(session.userId, ctx.project.repo_full_name).first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM contributions
        WHERE user_id = ? AND status = 'pr_submitted'
          AND json_extract(issue_json, '$.repoFullName') = ?`,
    ).bind(session.userId, ctx.project.repo_full_name).first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM contributions
        WHERE user_id = ? AND status = 'merged'
          AND json_extract(issue_json, '$.repoFullName') = ?`,
    ).bind(session.userId, ctx.project.repo_full_name).first<{ total: number }>(),
  ])

  const projectRow = await c.env.DB.prepare(
    `SELECT ${PROJECT_SELECT}, m.role AS maintainer_role
       FROM kindred_projects p
       LEFT JOIN kindred_project_maintainers m ON m.project_id = p.id AND m.user_id = ?
      WHERE p.id = ? LIMIT 1`,
  ).bind(session.userId, ctx.project.id).first<ProjectRow>()
  if (!projectRow) return c.json({ error: 'project_not_found' }, 404)

  const savedIssues = savedRow?.total ?? 0
  const body: ContributorWorkspace = {
    project: toProject(projectRow),
    membership,
    onboarding: items.map((item) => ({ ...item, completedAt: completedById.get(item.id) ?? null })),
    activity: {
      joinedAt: membership.joinedAt ?? membership.createdAt,
      savedIssues,
      inProgressIssues: inProgressRow?.total ?? 0,
      pullRequestsSubmitted: submittedRow?.total ?? 0,
      pullRequestsMerged: mergedRow?.total ?? 0,
    },
  }
  return c.json(body)
})

// Members record their own checklist progress; nothing is auto-completed.
membership.patch('/:projectId/onboarding', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (ctx.membershipRow?.status !== 'active') return c.json({ error: 'not_a_member' }, 403)

  const body = await c.req.json().catch(() => null)
  const parsed = OnboardingProgressSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'invalid_input' }, 400)

  const items = parseOnboarding(ctx.project.onboarding_json).length > 0
    ? parseOnboarding(ctx.project.onboarding_json)
    : DEFAULT_ONBOARDING
  if (!items.some((item) => item.id === parsed.data.itemId)) {
    return c.json({ error: 'unknown_checklist_item' }, 400)
  }

  const completed = parseArray(ctx.membershipRow.onboarding_json)
    .map((raw) => {
      try { return JSON.parse(raw) as { id: string; completedAt: number } } catch { return null }
    })
    .filter((entry): entry is { id: string; completedAt: number } =>
      entry !== null && typeof entry.id === 'string' && typeof entry.completedAt === 'number')
    .filter((entry) => entry.id !== parsed.data.itemId)
  if (parsed.data.completed) completed.push({ id: parsed.data.itemId, completedAt: Date.now() })

  await c.env.DB.prepare(
    `UPDATE project_memberships SET onboarding_json = ?, updated_at = ? WHERE id = ?`,
  ).bind(JSON.stringify(completed), Date.now(), ctx.membershipRow.id).run()

  return c.json({ ok: true, completedItems: completed })
})

// ─── Maintainer membership overview (basic analytics) ────────────────────────

membership.get('/:projectId/membership-overview', async (c) => {
  const session = c.get('session')
  const ctx = await loadProjectContext(c.env.DB, c.req.param('projectId'), session.userId)
  if (!ctx || !projectVisibleToViewer(ctx)) return c.json({ error: 'project_not_found' }, 404)
  if (!requireMaintainer(ctx)) return c.json({ error: 'forbidden' }, 403)

  const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000
  const [active, pending, recent, levels, areas, publicCount] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM project_memberships WHERE project_id = ? AND status = 'active'`,
    ).bind(ctx.project.id).first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM project_memberships WHERE project_id = ? AND status = 'pending'`,
    ).bind(ctx.project.id).first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM project_memberships
        WHERE project_id = ? AND status = 'active' AND joined_at >= ?`,
    ).bind(ctx.project.id, monthAgo).first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT experience_level AS level, COUNT(*) AS count FROM project_memberships
        WHERE project_id = ? AND status = 'active' AND experience_level IS NOT NULL
        GROUP BY experience_level`,
    ).bind(ctx.project.id).all<{ level: ExperienceLevel; count: number }>(),
    c.env.DB.prepare(
      `SELECT interest_areas_json FROM project_memberships
        WHERE project_id = ? AND status = 'active'`,
    ).bind(ctx.project.id).all<{ interest_areas_json: string }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM project_memberships
        WHERE project_id = ? AND status = 'active' AND is_public = 1`,
    ).bind(ctx.project.id).first<{ total: number }>(),
  ])

  const areaCounts = new Map<InterestArea, number>()
  for (const row of areas.results) {
    for (const area of parseArray(row.interest_areas_json)) {
      if ((INTEREST_AREAS as readonly string[]).includes(area)) {
        areaCounts.set(area as InterestArea, (areaCounts.get(area as InterestArea) ?? 0) + 1)
      }
    }
  }

  const body: MembershipOverview = {
    policy: ctx.project.joining_policy,
    totalActiveMembers: active?.total ?? 0,
    pendingRequests: pending?.total ?? 0,
    newMembers30d: recent?.total ?? 0,
    byExperienceLevel: levels.results,
    byInterestArea: [...areaCounts.entries()]
      .map(([area, count]) => ({ area, count }))
      .sort((a, b) => b.count - a.count),
    publicMembers: publicCount?.total ?? 0,
  }
  return c.json(body)
})

// ─── The signed-in user's relationships (/api/users/me/*) ────────────────────

const JOINED_SELECT = `m.id AS membership_id, m.joined_at, m.created_at AS membership_created,
  m.interest_areas_json, m.status AS membership_status,
  p.id AS project_id, p.slug, p.owner_login, p.name, p.tagline, p.description, p.category,
  p.website_url, p.repo_full_name, p.repo_url, p.repo_default_branch, p.primary_language,
  p.license_spdx, p.stars, p.forks, p.open_issues, p.topics_json, p.skills_json,
  p.contribution_types_json, p.created_at, p.published_at, p.joining_policy,
  p.contribution_guidelines, p.community_links_json`

interface JoinedRow {
  membership_id: string
  joined_at: number | null
  membership_created: number
  membership_status: MembershipStatus
  interest_areas_json: string
  project_id: string
  slug: string
  owner_login: string
  name: string
  tagline: string
  description: string
  category: string
  website_url: string | null
  repo_full_name: string
  repo_url: string
  repo_default_branch: string
  primary_language: string | null
  license_spdx: string | null
  stars: number
  forks: number
  open_issues: number
  topics_json: string
  skills_json: string
  contribution_types_json: string
  created_at: number
  published_at: number | null
  joining_policy: JoiningPolicy
  contribution_guidelines: string | null
  community_links_json: string
}

userMembership.get('/projects/joined', async (c) => {
  const session = c.get('session')
  const { limit, offset } = pageFromRequest(c.req.url)
  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM project_memberships
      WHERE user_id = ? AND status = 'active'`,
  ).bind(session.userId).first<{ total: number }>()
  const total = totalRow?.total ?? 0

  const { results } = await c.env.DB.prepare(
    `SELECT ${JOINED_SELECT}
       FROM project_memberships m
       JOIN kindred_projects p ON p.id = m.project_id
      WHERE m.user_id = ? AND m.status = 'active'
      ORDER BY m.joined_at DESC LIMIT ? OFFSET ?`,
  ).bind(session.userId, limit, offset).all<JoinedRow>()

  return c.json({
    projects: results.map((row) => ({
      membershipId: row.membership_id,
      joinedAt: row.joined_at ?? row.membership_created,
      project: {
        id: row.project_id, slug: row.slug, ownerLogin: row.owner_login, name: row.name,
        tagline: row.tagline, description: row.description, category: row.category,
        websiteUrl: row.website_url, repoFullName: row.repo_full_name, repoUrl: row.repo_url,
        defaultBranch: row.repo_default_branch, primaryLanguage: row.primary_language,
        licenseSpdx: row.license_spdx, stars: row.stars, forks: row.forks,
        openIssues: row.open_issues, topics: parseArray(row.topics_json),
        skills: parseArray(row.skills_json),
        contributionTypes: parseArray(row.contribution_types_json),
        createdAt: row.created_at, publishedAt: row.published_at, maintainerRole: null,
        githubProject: null, joiningPolicy: row.joining_policy,
        contributionGuidelines: row.contribution_guidelines,
        communityLinks: parseCommunityLinks(row.community_links_json),
      },
    })),
    total,
    page: buildPageInfo(limit, offset, total),
  })
})

userMembership.get('/projects/following', async (c) => {
  const session = c.get('session')
  const { limit, offset } = pageFromRequest(c.req.url)
  const totalRow = await c.env.DB.prepare(
    'SELECT COUNT(*) AS total FROM project_follows WHERE user_id = ?',
  ).bind(session.userId).first<{ total: number }>()
  const total = totalRow?.total ?? 0

  const { results } = await c.env.DB.prepare(
    `SELECT ${JOINED_SELECT}, f.notifications_enabled, f.created_at AS followed_at
       FROM project_follows f
       JOIN kindred_projects p ON p.id = f.project_id
       LEFT JOIN project_memberships m ON m.project_id = f.project_id AND m.user_id = f.user_id
      WHERE f.user_id = ?
      ORDER BY f.created_at DESC LIMIT ? OFFSET ?`,
  ).bind(session.userId, limit, offset).all<JoinedRow & { notifications_enabled: number; followed_at: number }>()

  return c.json({
    projects: results.map((row) => ({
      followedAt: row.followed_at,
      notificationsEnabled: row.notifications_enabled === 1,
      membershipStatus: row.membership_status,
      project: {
        id: row.project_id, slug: row.slug, ownerLogin: row.owner_login, name: row.name,
        tagline: row.tagline, description: row.description, category: row.category,
        websiteUrl: row.website_url, repoFullName: row.repo_full_name, repoUrl: row.repo_url,
        defaultBranch: row.repo_default_branch, primaryLanguage: row.primary_language,
        licenseSpdx: row.license_spdx, stars: row.stars, forks: row.forks,
        openIssues: row.open_issues, topics: parseArray(row.topics_json),
        skills: parseArray(row.skills_json),
        contributionTypes: parseArray(row.contribution_types_json),
        createdAt: row.created_at, publishedAt: row.published_at, maintainerRole: null,
        githubProject: null, joiningPolicy: row.joining_policy,
        contributionGuidelines: row.contribution_guidelines,
        communityLinks: parseCommunityLinks(row.community_links_json),
      },
    })),
    total,
    page: buildPageInfo(limit, offset, total),
  })
})

userMembership.get('/join-requests', async (c) => {
  const session = c.get('session')
  const { results } = await c.env.DB.prepare(
    `SELECT m.*, p.name AS project_name, p.slug AS project_slug
       FROM project_memberships m
       JOIN kindred_projects p ON p.id = m.project_id
      WHERE m.user_id = ? AND m.status = 'pending'
      ORDER BY m.requested_at DESC`,
  ).bind(session.userId).all<Parameters<typeof toMembership>[0] & { project_name: string; project_slug: string }>()

  return c.json({
    requests: results.map((row) => ({
      ...toMembership(row),
      projectName: row.project_name,
      projectSlug: row.project_slug,
    })),
  })
})

userMembership.get('/invitations', async (c) => {
  const session = c.get('session')
  await expireStaleInvitations(c.env.DB)
  const { results } = await c.env.DB.prepare(
    `SELECT i.id, i.project_id, i.invited_login, i.invited_by, i.status, i.expires_at,
            i.created_at, i.accepted_at, p.name AS project_name, p.slug AS project_slug
       FROM project_invitations i
       JOIN kindred_projects p ON p.id = i.project_id
      WHERE i.invited_user_id = ? AND i.status = 'pending'
      ORDER BY i.created_at DESC`,
  ).bind(session.userId).all<{
    id: string; project_id: string; invited_login: string; invited_by: string;
    status: InvitationStatus; expires_at: number; created_at: number; accepted_at: number | null;
    project_name: string; project_slug: string
  }>()

  return c.json({
    invitations: results.map((row) => ({
      ...invitationRow(row),
      projectName: row.project_name,
      projectSlug: row.project_slug,
    })),
  })
})

// ─── Public member list (opt-in only) ────────────────────────────────────────

export async function publicProjectMembers(db: D1Database, projectId: string): Promise<PublicProjectMember[]> {
  const { results } = await db.prepare(
    `SELECT user_login, joined_at, created_at, interest_areas_json
       FROM project_memberships
      WHERE project_id = ? AND status = 'active' AND is_public = 1
      ORDER BY joined_at DESC LIMIT 100`,
  ).bind(projectId).all<Parameters<typeof toPublicMember>[0]>()
  return results.map(toPublicMember)
}

export {
  membership,
  userMembership,
  invitationActions,
}
