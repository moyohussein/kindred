import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { generateId } from '../lib/session'
import { parseCommunityLinks } from '../lib/membership'
import { buildPageInfo, pageFromRequest } from '../lib/pagination'
import {
  labelFacet,
  matchesProjectIssue,
  paginateIssues,
  projectFilterConditions,
  readProjectFilter,
  readProjectIssueFilter,
} from '../lib/project-query'
import {
  addIssueToGitHubProject,
  getGitHubProjectBoard,
  getRepositoryIssues,
  GitHubProjectError,
  listGitHubProjectBoards,
  updateGitHubProjectItemStatus,
  verifyProjectRepository,
} from '../lib/projects-github'
import type { JoiningPolicy, KindredProject, ProjectCategory } from '../../shared/types'
import type { AppEnv, SessionData } from '../types'

const projects = new Hono<AppEnv>()

const CATEGORIES = [
  'developer-tools', 'web', 'mobile', 'ai-data', 'infrastructure', 'education', 'community', 'other',
] as const
const CategorySchema = z.enum(CATEGORIES)
const WebsiteUrlSchema = z.string().trim().url().max(300)
  .refine((value: string) => {
    try { return new URL(value).protocol === 'https:' } catch { return false }
  }, 'Use an HTTPS website URL.')
  .optional().or(z.literal(''))

const VerifySchema = z.object({ repository: z.string().min(3).max(300) })
const CreateProjectSchema = z.object({
  repository: z.string().min(3).max(300),
  name: z.string().trim().min(2).max(80),
  tagline: z.string().trim().min(10).max(140),
  description: z.string().trim().min(40).max(2000),
  category: CategorySchema,
  websiteUrl: WebsiteUrlSchema,
  skills: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  contributionTypes: z.array(z.enum(['features', 'bug-fixes', 'documentation', 'testing', 'design', 'accessibility', 'translations'])).max(7).default([]),
})
const UpdateProjectSchema = z.object({
  name: z.string().trim().min(2).max(80),
  tagline: z.string().trim().min(10).max(140),
  description: z.string().trim().min(40).max(2000),
  category: CategorySchema,
  websiteUrl: WebsiteUrlSchema,
  skills: z.array(z.string().trim().min(1).max(40)).max(12),
  contributionTypes: z.array(z.enum(['features', 'bug-fixes', 'documentation', 'testing', 'design', 'accessibility', 'translations'])).max(7),
})
const AttachBoardSchema = z.object({ boardId: z.string().min(1).max(200) })
const AddBoardItemSchema = z.object({ issueNodeId: z.string().min(1).max(200) })
const UpdateBoardItemSchema = z.object({ optionId: z.string().min(1).max(200) })

export interface ProjectRow {
  id: string
  slug: string
  owner_user_id: string
  owner_login: string
  name: string
  tagline: string
  description: string
  category: ProjectCategory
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
  maintainer_role?: 'owner' | 'maintainer' | null
  github_project_id: string | null
  github_project_title: string | null
  github_project_url: string | null
  github_project_number: number | null
}

export const PROJECT_SELECT = `p.id, p.slug, p.owner_user_id, p.owner_login, p.name, p.tagline, p.description,
  p.category, p.website_url, p.repo_full_name, p.repo_url, p.repo_default_branch,
  p.primary_language, p.license_spdx, p.stars, p.forks, p.open_issues, p.topics_json,
  p.skills_json, p.contribution_types_json, p.created_at, p.published_at,
  p.joining_policy, p.contribution_guidelines, p.community_links_json,
  p.github_project_id, p.github_project_title, p.github_project_url, p.github_project_number`

function parseArray(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function toProject(row: ProjectRow, includeGitHubProject = false): KindredProject {
  return {
    id: row.id,
    slug: row.slug,
    ownerLogin: row.owner_login,
    name: row.name,
    tagline: row.tagline,
    description: row.description,
    category: row.category,
    websiteUrl: row.website_url,
    repoFullName: row.repo_full_name,
    repoUrl: row.repo_url,
    defaultBranch: row.repo_default_branch,
    primaryLanguage: row.primary_language,
    licenseSpdx: row.license_spdx,
    stars: row.stars,
    forks: row.forks,
    openIssues: row.open_issues,
    topics: parseArray(row.topics_json),
    skills: parseArray(row.skills_json),
    contributionTypes: parseArray(row.contribution_types_json),
    createdAt: row.created_at,
    publishedAt: row.published_at,
    maintainerRole: row.maintainer_role ?? null,
    joiningPolicy: row.joining_policy,
    contributionGuidelines: row.contribution_guidelines,
    communityLinks: parseCommunityLinks(row.community_links_json),
    githubProject: includeGitHubProject && row.github_project_id && row.github_project_title && row.github_project_url
      ? {
          id: row.github_project_id,
          title: row.github_project_title,
          url: row.github_project_url,
          number: row.github_project_number ?? 0,
        }
      : null,
  }
}

function slugPart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'project'
}

async function findProjectBySlug(db: D1Database, slug: string, userId: string): Promise<ProjectRow | null> {
  return db.prepare(
    `SELECT ${PROJECT_SELECT}, m.role AS maintainer_role
       FROM kindred_projects p
       LEFT JOIN kindred_project_maintainers m ON m.project_id = p.id AND m.user_id = ?
      WHERE p.slug = ? AND (p.status = 'published' OR m.user_id IS NOT NULL)
      LIMIT 1`,
  ).bind(userId, slug).first<ProjectRow>()
}

async function findManagedProject(db: D1Database, projectId: string, userId: string): Promise<ProjectRow | null> {
  return db.prepare(
    `SELECT ${PROJECT_SELECT}, m.role AS maintainer_role
       FROM kindred_projects p
       JOIN kindred_project_maintainers m ON m.project_id = p.id
      WHERE p.id = ? AND m.user_id = ?
      LIMIT 1`,
  ).bind(projectId, userId).first<ProjectRow>()
}

function githubError(c: Context<AppEnv>, error: unknown) {
  if (error instanceof GitHubProjectError) {
    // The same dead-token case as the feed: use the reconnect code so the
    // client sends the user through OAuth instead of showing a dead end.
    if (error.status === 401) return c.json({ error: 'github_reconnect' }, 401)
    return c.json({ error: error.message }, error.status as 400 | 403 | 404 | 429 | 502)
  }
  console.error('Kindred projects error:', error)
  return c.json({ error: 'The project request failed. Please try again.' }, 502)
}

// GET /api/projects — published directory. Search, filters and paging are
// server-side, so they describe the whole table and not the loaded page.
projects.get('/', async (c) => {
  const parsed = readProjectFilter(new URL(c.req.url).searchParams)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const { limit, offset } = pageFromRequest(c.req.url)

  const { conditions, params } = projectFilterConditions(parsed.filter)
  const where = [`p.status = 'published'`, ...conditions].join(' AND ')

  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM kindred_projects p WHERE ${where}`,
  ).bind(...params).first<{ total: number }>()
  const total = totalRow?.total ?? 0

  const { results } = await c.env.DB.prepare(
    `SELECT ${PROJECT_SELECT}, NULL AS maintainer_role
       FROM kindred_projects p
      WHERE ${where}
      ORDER BY p.published_at DESC, p.stars DESC
      LIMIT ? OFFSET ?`,
  ).bind(...params, limit, offset).all<ProjectRow>()

  // The language picker is built from every published project, so choosing one
  // never hides the other options.
  const facetRows = await c.env.DB.prepare(
    `SELECT primary_language AS name, COUNT(*) AS count
       FROM kindred_projects
      WHERE status = 'published' AND primary_language IS NOT NULL
      GROUP BY primary_language ORDER BY count DESC, name ASC LIMIT 20`,
  ).all<{ name: string; count: number }>()

  return c.json({
    projects: results.map((row) => toProject(row)),
    total,
    page: buildPageInfo(limit, offset, total),
    facets: { languages: facetRows.results },
  })
})

// GET /api/projects/mine — projects the signed-in user can maintain.
projects.get('/mine', async (c) => {
  const session = c.get('session')
  const parsed = readProjectFilter(new URL(c.req.url).searchParams)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const { limit, offset } = pageFromRequest(c.req.url)

  const { conditions, params } = projectFilterConditions(parsed.filter)
  const where = ['m.user_id = ?', ...conditions].join(' AND ')
  const bindings = [session.userId, ...params]

  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total
       FROM kindred_projects p
       JOIN kindred_project_maintainers m ON m.project_id = p.id
      WHERE ${where}`,
  ).bind(...bindings).first<{ total: number }>()
  const total = totalRow?.total ?? 0

  const { results } = await c.env.DB.prepare(
    `SELECT ${PROJECT_SELECT}, m.role AS maintainer_role
       FROM kindred_projects p
       JOIN kindred_project_maintainers m ON m.project_id = p.id
      WHERE ${where}
      ORDER BY p.updated_at DESC
      LIMIT ? OFFSET ?`,
  ).bind(...bindings, limit, offset).all<ProjectRow>()

  return c.json({
    projects: results.map((row) => toProject(row, true)),
    total,
    page: buildPageInfo(limit, offset, total),
  })
})

// POST /api/projects/verify — verify repo access before showing the form.
projects.post('/verify', async (c) => {
  const body = await c.req.json().catch(() => null)
  const parsed = VerifySchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'Enter a valid repository.' }, 400)

  const session = c.get('session')
  try {
    const repository = await verifyProjectRepository(session.accessToken, parsed.data.repository)
    const existing = await c.env.DB.prepare(
      `SELECT slug, owner_user_id FROM kindred_projects WHERE lower(repo_full_name) = lower(?) LIMIT 1`,
    ).bind(repository.fullName).first<{ slug: string; owner_user_id: string }>()
    if (existing && existing.owner_user_id !== session.userId) {
      return c.json({ error: 'This repository is already registered on Kindred.' }, 409)
    }
    return c.json({ repository, existingSlug: existing?.slug ?? null })
  } catch (error) {
    return githubError(c, error)
  }
})

// POST /api/projects — register a verified public repository on Kindred.
projects.post('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  const parsed = CreateProjectSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'Check the project details and try again.', details: parsed.error.flatten() }, 400)

  const session = c.get('session')
  try {
    // Never trust verification data supplied by the browser. Re-check access here.
    const repo = await verifyProjectRepository(session.accessToken, parsed.data.repository)
    const existing = await c.env.DB.prepare(
      'SELECT id FROM kindred_projects WHERE lower(repo_full_name) = lower(?) LIMIT 1',
    ).bind(repo.fullName).first<{ id: string }>()
    if (existing) return c.json({ error: 'This repository is already registered on Kindred.' }, 409)

    const id = generateId(16)
    const slug = `${slugPart(parsed.data.name)}-${id.slice(0, 6)}`
    const now = Date.now()
    const websiteUrl = parsed.data.websiteUrl?.trim() || null
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO kindred_projects (
          id, slug, owner_user_id, owner_login, name, tagline, description, category, website_url,
          repo_full_name, repo_node_id, repo_url, repo_default_branch, primary_language, license_spdx,
          stars, forks, open_issues, topics_json, skills_json, contribution_types_json,
          status, verified_permission, created_at, updated_at, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)`,
      ).bind(
        id, slug, session.userId, session.login, parsed.data.name, parsed.data.tagline,
        parsed.data.description, parsed.data.category, websiteUrl,
        repo.fullName, repo.nodeId, repo.url, repo.defaultBranch, repo.language, repo.licenseSpdx,
        repo.stars, repo.forks, repo.openIssues, JSON.stringify(repo.topics), JSON.stringify(parsed.data.skills),
        JSON.stringify(parsed.data.contributionTypes), repo.permission, now, now, now,
      ),
      c.env.DB.prepare(
        `INSERT INTO kindred_project_maintainers (project_id, user_id, login, role, created_at)
         VALUES (?, ?, ?, 'owner', ?)`,
      ).bind(id, session.userId, session.login, now),
    ])

    const row = await c.env.DB.prepare(
      `SELECT ${PROJECT_SELECT}, 'owner' AS maintainer_role FROM kindred_projects p WHERE p.id = ? LIMIT 1`,
    ).bind(id).first<ProjectRow>()
    if (!row) return c.json({ error: 'Project was created but could not be loaded.' }, 500)
    return c.json({ project: toProject(row, true) }, 201)
  } catch (error) {
    if (error instanceof GitHubProjectError) return githubError(c, error)
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      return c.json({ error: 'This repository is already registered on Kindred.' }, 409)
    }
    console.error('Kindred project registration failed:', error)
    return c.json({ error: 'Could not register this project. Please try again.' }, 500)
  }
})

// GET /api/projects/github/boards — accessible GitHub Projects V2 boards.
projects.get('/github/boards', async (c) => {
  const session = c.get('session')
  try {
    const boards = await listGitHubProjectBoards(session.accessToken)
    return c.json({ boards })
  } catch (error) {
    return githubError(c, error)
  }
})

// GET /api/projects/:slug — public project profile, with maintainer context.
projects.get('/:slug', async (c) => {
  const session = c.get('session')
  const row = await findProjectBySlug(c.env.DB, c.req.param('slug'), session.userId)
  if (!row) return c.json({ error: 'project_not_found' }, 404)
  return c.json({ project: toProject(row, row.maintainer_role !== null && row.maintainer_role !== undefined) })
})

// PATCH /api/projects/:id — update a project's Kindred listing.
projects.patch('/:id', async (c) => {
  const session = c.get('session')
  const id = c.req.param('id')
  const row = await findManagedProject(c.env.DB, id, session.userId)
  if (!row) return c.json({ error: 'project_not_found' }, 404)
  const body = await c.req.json().catch(() => null)
  const parsed = UpdateProjectSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'Check the project details and try again.', details: parsed.error.flatten() }, 400)

  await c.env.DB.prepare(
    `UPDATE kindred_projects
        SET name = ?, tagline = ?, description = ?, category = ?, website_url = ?, skills_json = ?,
            contribution_types_json = ?, updated_at = ?
      WHERE id = ?`,
  ).bind(
    parsed.data.name, parsed.data.tagline, parsed.data.description, parsed.data.category,
    parsed.data.websiteUrl?.trim() || null, JSON.stringify(parsed.data.skills),
    JSON.stringify(parsed.data.contributionTypes), Date.now(), id,
  ).run()

  const updated = await findManagedProject(c.env.DB, id, session.userId)
  return c.json({ project: updated ? toProject(updated, true) : null })
})

// GET /api/projects/:slug/issues — open issues from the registered repository,
// with server-side search, label filter and paging.
projects.get('/:slug/issues', async (c) => {
  const session = c.get('session')
  const project = await findProjectBySlug(c.env.DB, c.req.param('slug'), session.userId)
  if (!project) return c.json({ error: 'project_not_found' }, 404)
  const filter = readProjectIssueFilter(new URL(c.req.url).searchParams)
  const { limit, offset } = pageFromRequest(c.req.url)
  try {
    const all = await getRepositoryIssues(session.accessToken, project.repo_full_name)
    const matching = all.filter((issue) => matchesProjectIssue(issue, filter))
    return c.json({
      issues: paginateIssues(matching, limit, offset),
      page: buildPageInfo(limit, offset, matching.length),
      facets: { labels: labelFacet(all) },
    })
  } catch (error) {
    return githubError(c, error)
  }
})

// POST /api/projects/:id/github-board — connect an accessible GitHub Projects V2 board.
projects.post('/:id/github-board', async (c) => {
  const session = c.get('session')
  const id = c.req.param('id')
  const project = await findManagedProject(c.env.DB, id, session.userId)
  if (!project) return c.json({ error: 'project_not_found' }, 404)
  const body = await c.req.json().catch(() => null)
  const parsed = AttachBoardSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'Choose a GitHub Project.' }, 400)

  try {
    const boards = await listGitHubProjectBoards(session.accessToken)
    const board = boards.find((item) => item.id === parsed.data.boardId)
    if (!board) return c.json({ error: 'That GitHub Project is not accessible to your account.' }, 403)
    await getGitHubProjectBoard(session.accessToken, board.id)
    await c.env.DB.prepare(
      `UPDATE kindred_projects
          SET github_project_id = ?, github_project_title = ?, github_project_url = ?,
              github_project_number = ?, updated_at = ?
        WHERE id = ?`,
    ).bind(board.id, board.title, board.url, board.number, Date.now(), id).run()
    return c.json({ githubProject: { id: board.id, title: board.title, url: board.url, number: board.number } })
  } catch (error) {
    return githubError(c, error)
  }
})

// DELETE /api/projects/:id/github-board — detach only; the GitHub board is untouched.
projects.delete('/:id/github-board', async (c) => {
  const session = c.get('session')
  const project = await findManagedProject(c.env.DB, c.req.param('id'), session.userId)
  if (!project) return c.json({ error: 'project_not_found' }, 404)
  await c.env.DB.prepare(
    `UPDATE kindred_projects SET github_project_id = NULL, github_project_title = NULL,
      github_project_url = NULL, github_project_number = NULL, updated_at = ? WHERE id = ?`,
  ).bind(Date.now(), project.id).run()
  return c.json({ ok: true })
})

// GET /api/projects/:slug/github-board/items — mirror current items and field options.
projects.get('/:slug/github-board/items', async (c) => {
  const session = c.get('session')
  const project = await findManagedProjectBySlug(c.env.DB, c.req.param('slug'), session.userId)
  if (!project) return c.json({ error: 'project_not_found' }, 404)
  if (!project.github_project_id) return c.json({ error: 'no_github_project' }, 409)
  try {
    const board = await getGitHubProjectBoard(session.accessToken, project.github_project_id)
    return c.json({ board })
  } catch (error) {
    return githubError(c, error)
  }
})

// POST /api/projects/:slug/github-board/items — add a repository issue to the linked board.
projects.post('/:slug/github-board/items', async (c) => {
  const session = c.get('session')
  const project = await findManagedProjectBySlug(c.env.DB, c.req.param('slug'), session.userId)
  if (!project) return c.json({ error: 'project_not_found' }, 404)
  if (!project.github_project_id) return c.json({ error: 'no_github_project' }, 409)
  const body = await c.req.json().catch(() => null)
  const parsed = AddBoardItemSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'Choose an issue to add.' }, 400)

  try {
    const issues = await getRepositoryIssues(session.accessToken, project.repo_full_name)
    if (!issues.some((issue) => issue.id === parsed.data.issueNodeId)) {
      return c.json({ error: 'That issue does not belong to this registered repository or is no longer open.' }, 400)
    }
    const itemId = await addIssueToGitHubProject(
      session.accessToken, project.github_project_id, parsed.data.issueNodeId,
    )
    return c.json({ ok: true, itemId }, 201)
  } catch (error) {
    return githubError(c, error)
  }
})

// PATCH /api/projects/:slug/github-board/items/:itemId/status — update the Status field.
projects.patch('/:slug/github-board/items/:itemId/status', async (c) => {
  const session = c.get('session')
  const project = await findManagedProjectBySlug(c.env.DB, c.req.param('slug'), session.userId)
  if (!project) return c.json({ error: 'project_not_found' }, 404)
  if (!project.github_project_id) return c.json({ error: 'no_github_project' }, 409)
  const body = await c.req.json().catch(() => null)
  const parsed = UpdateBoardItemSchema.safeParse(body)
  if (!parsed.success) return c.json({ error: 'Choose a valid status.' }, 400)

  try {
    const board = await getGitHubProjectBoard(session.accessToken, project.github_project_id)
    if (!board.statusField) return c.json({ error: 'The linked GitHub Project has no single-select Status field.' }, 409)
    if (!board.items.some((item) => item.id === c.req.param('itemId'))) {
      return c.json({ error: 'That item does not belong to the linked GitHub Project.' }, 404)
    }
    if (!board.statusField.options.some((option) => option.id === parsed.data.optionId)) {
      return c.json({ error: 'Choose a status option from the linked GitHub Project.' }, 400)
    }
    await updateGitHubProjectItemStatus(
      session.accessToken,
      project.github_project_id,
      c.req.param('itemId'),
      board.statusField.id,
      parsed.data.optionId,
    )
    return c.json({ ok: true })
  } catch (error) {
    return githubError(c, error)
  }
})

async function findManagedProjectBySlug(db: D1Database, slug: string, userId: string): Promise<ProjectRow | null> {
  return db.prepare(
    `SELECT ${PROJECT_SELECT}, m.role AS maintainer_role
       FROM kindred_projects p
       JOIN kindred_project_maintainers m ON m.project_id = p.id
      WHERE p.slug = ? AND m.user_id = ?
      LIMIT 1`,
  ).bind(slug, userId).first<ProjectRow>()
}

export { projects }
