import { Hono } from 'hono'
import { getRepositoryIssues } from '../lib/projects-github'
import type { JoiningPolicy, KindredProject, ProjectCategory } from '../../shared/types'
import { normalizeIssue, RateLimitError } from '../lib/github'
import { parseCommunityLinks } from '../lib/membership'
import { publicProjectMembers } from './membership'
import { buildScoreBreakdown, getBadges } from '../lib/scoring'
import { ISSUES_PER_PAGE, loadIssuePage } from '../lib/feed'
import { buildPageInfo } from '../lib/pagination'
import { MAX_PUBLIC_PAGE, readPublicIssuesQuery, toProfile } from '../lib/public-query'
import {
  labelFacet,
  matchesProjectIssue,
  paginateIssues,
  projectFilterConditions,
  readProjectFilter,
  readProjectIssueFilter,
} from '../lib/project-query'
import { pageFromRequest } from '../lib/pagination'
import type { IssueCard } from '../../shared/types'
import type { Bindings } from '../types'

/**
 * Read-only, cookie-free API for agents and scripts. It answers the smallest
 * useful question — "which open issues in these languages look worth doing?" —
 * with no per-user data, so it needs no OAuth and cannot leak anyone's history.
 *
 * Everything here is capped and cached: 1–3 languages, pages 1–5, and the same
 * five-minute KV cache the signed-in feed uses.
 */
const publicApi = new Hono<{ Bindings: Bindings }>()

publicApi.use('*', async (c, next) => {
  await next()
  c.header('Access-Control-Allow-Origin', '*')
  c.header('Access-Control-Allow-Methods', 'GET, OPTIONS')
  c.header('Access-Control-Allow-Headers', 'Accept, Content-Type')
  // Cache at the edge briefly so a chatty agent does not hit the worker for
  // every call; the KV layer behind this holds the page for five minutes.
  if (c.res.status === 200 && !c.res.headers.has('Cache-Control')) {
    c.header('Cache-Control', 'public, max-age=60')
  }
})

publicApi.options('*', (c) => c.body(null, 204))

publicApi.get('/issues', async (c) => {
  const parsed = readPublicIssuesQuery(new URL(c.req.url).searchParams)
  if (!parsed.ok) {
    return c.json({ error: 'invalid_input', details: parsed.details }, 400)
  }

  const { langs, page, label, profileNames, profileProvided } = parsed.value
  const profile = toProfile(profileNames)

  let items
  let hasMore: boolean
  try {
    const result = await loadIssuePage({
      cache: c.env.CACHE,
      langs,
      page,
      label,
      // Unauthenticated when no server token is configured; GitHub then applies
      // its public search limit, which the KV cache absorbs.
      token: c.env.GITHUB_TOKEN ?? '',
    })
    items = result.items
    hasMore = result.hasMore
  } catch (error) {
    if (error instanceof RateLimitError) {
      return c.json({ error: 'rate_limited', retryAfter: error.retryAfter }, 429)
    }
    console.error('Public search failed:', error)
    const status =
      error instanceof Error ? /failed: (\d{3})/.exec(error.message)?.[1] : undefined
    return c.json({ error: 'upstream_error', detail: status ?? 'network' }, 502)
  }

  const cards: IssueCard[] = []
  for (const raw of items) {
    const card = normalizeIssue(raw, raw._lang)
    // Without a supplied profile, every result would take the full language
    // term and the ranking would be flat, so the language rule is dropped.
    const breakdown = buildScoreBreakdown(card, profile, {
      ignoreLanguage: !profileProvided,
    })
    card.score = breakdown.total
    card.scoreBreakdown = breakdown
    card.badges = getBadges(card)
    cards.push(card)
  }

  // Score first; ties go to the least-discussed issue (less likely to be
  // claimed already), then to the most recently updated one.
  cards.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (a.commentCount !== b.commentCount) return a.commentCount - b.commentCount
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  })

  const nextPage = hasMore && page < MAX_PUBLIC_PAGE ? page + 1 : null

  return c.json({
    issues: cards,
    nextPage,
    page: buildPageInfo(ISSUES_PER_PAGE, (page - 1) * ISSUES_PER_PAGE, null, nextPage !== null),
    // Echo the resolved query so a caller can see how `profile` was defaulted.
    query: {
      langs,
      page,
      label,
      profile: profileProvided ? profileNames : null,
      rankedWithLanguageFit: profileProvided,
    },
    source: 'GitHub search, read-only',
  })
})


interface PublicProjectRow {
  id: string
  slug: string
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
}

const PUBLIC_PROJECT_SELECT = `id, slug, owner_login, name, tagline, description, category,
  website_url, repo_full_name, repo_url, repo_default_branch, primary_language, license_spdx,
  stars, forks, open_issues, topics_json, skills_json, contribution_types_json, created_at, published_at,
  joining_policy, contribution_guidelines, community_links_json`

function safeJsonArray(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function publicProject(row: PublicProjectRow): KindredProject {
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
    topics: safeJsonArray(row.topics_json),
    skills: safeJsonArray(row.skills_json),
    contributionTypes: safeJsonArray(row.contribution_types_json),
    createdAt: row.created_at,
    publishedAt: row.published_at,
    maintainerRole: null,
    githubProject: null,
    joiningPolicy: row.joining_policy,
    contributionGuidelines: row.contribution_guidelines,
    communityLinks: parseCommunityLinks(row.community_links_json),
  }
}

// Public Kindred project directory. Responses include the public GitHub maintainer
// handle, but omit private board IDs and account-specific management metadata.
publicApi.get('/projects', async (c) => {
  const parsed = readProjectFilter(new URL(c.req.url).searchParams)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const { limit, offset } = pageFromRequest(c.req.url)

  // The public listing has no table alias, so the lib is asked for `kindred_projects`.
  const { conditions, params } = projectFilterConditions(parsed.filter, 'kindred_projects')
  const where = [`status = 'published'`, ...conditions].join(' AND ')

  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM kindred_projects WHERE ${where}`,
  ).bind(...params).first<{ total: number }>()
  const total = totalRow?.total ?? 0

  const result = await c.env.DB.prepare(
    `SELECT ${PUBLIC_PROJECT_SELECT} FROM kindred_projects WHERE ${where}
      ORDER BY published_at DESC, stars DESC LIMIT ? OFFSET ?`,
  ).bind(...params, limit, offset).all<PublicProjectRow>()

  return c.json({
    projects: result.results.map(publicProject),
    total,
    page: buildPageInfo(limit, offset, total),
  })
})

publicApi.get('/projects/:slug', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT ${PUBLIC_PROJECT_SELECT} FROM kindred_projects WHERE slug = ? AND status = 'published' LIMIT 1`,
  ).bind(c.req.param('slug')).first<PublicProjectRow>()
  if (!row) return c.json({ error: 'project_not_found' }, 404)
  return c.json({ project: publicProject(row) })
})

// Contributors appear on the public page only when they opted in.
publicApi.get('/projects/:slug/members', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT id FROM kindred_projects WHERE slug = ? AND status = 'published' LIMIT 1`,
  ).bind(c.req.param('slug')).first<{ id: string }>()
  if (!row) return c.json({ error: 'project_not_found' }, 404)
  return c.json({ members: await publicProjectMembers(c.env.DB, row.id) })
})

publicApi.get('/projects/:slug/issues', async (c) => {
  const row = await c.env.DB.prepare(
    'SELECT repo_full_name FROM kindred_projects WHERE slug = ? AND status = \'published\' LIMIT 1',
  ).bind(c.req.param('slug')).first<{ repo_full_name: string }>()
  if (!row) return c.json({ error: 'project_not_found' }, 404)
  const filter = readProjectIssueFilter(new URL(c.req.url).searchParams)
  const { limit, offset } = pageFromRequest(c.req.url)
  try {
    const all = await getRepositoryIssues(c.env.GITHUB_TOKEN ?? '', row.repo_full_name)
    const matching = all.filter((issue) => matchesProjectIssue(issue, filter))
    return c.json({
      issues: paginateIssues(matching, limit, offset),
      page: buildPageInfo(limit, offset, matching.length),
      facets: { labels: labelFacet(all) },
    })
  } catch (error) {
    console.error('Public project issues failed:', error)
    return c.json({ error: 'Could not load repository issues right now.' }, 502)
  }
})

export { publicApi }
