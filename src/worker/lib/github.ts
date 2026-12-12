import type { GitHubAccountDetails, GitHubUser, Language } from '../../shared/types'

const GH_API = 'https://api.github.com'
const GH_HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'kindred/1.0',
}

export class GitHubAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GitHubAuthError'
  }
}

export class RateLimitError extends Error {
  retryAfter: number
  constructor(retryAfter: number) {
    super('GitHub rate limit exceeded')
    this.name = 'RateLimitError'
    this.retryAfter = retryAfter
  }
}

function checkRateLimit(res: Response): void {
  if (res.status !== 403 && res.status !== 429) return

  const retryAfterHeader = res.headers.get('retry-after')
  const remaining = res.headers.get('X-RateLimit-Remaining')
  const reset = parseInt(res.headers.get('X-RateLimit-Reset') ?? '0', 10)

  // GitHub answers with 403 for both the primary limit (remaining 0) and the
  // secondary/abuse limit (a retry-after header, sometimes no remaining count).
  // Both mean "wait", so neither should surface as an upstream failure.
  const isRateLimited = remaining === '0' || retryAfterHeader !== null || res.status === 429
  if (!isRateLimited) return

  const fromHeader = retryAfterHeader === null ? 0 : parseInt(retryAfterHeader, 10)
  const fromReset = Number.isFinite(reset) ? Math.max(0, reset - Math.floor(Date.now() / 1000)) : 0
  const retryAfter = Math.max(0, fromHeader || fromReset || 60)

  throw new RateLimitError(retryAfter)
}

export async function exchangeCode(
  code: string,
  clientId: string,
  clientSecret: string,
  redirectUri: string,
): Promise<string> {
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { ...GH_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  })

  if (!res.ok) throw new GitHubAuthError(`Token exchange failed: ${res.status}`)

  const data = (await res.json()) as Record<string, string>
  if (data['error']) throw new GitHubAuthError(data['error_description'] ?? data['error'] ?? 'unknown error')
  if (!data['access_token']) throw new GitHubAuthError('No access_token in response')

  return data['access_token']
}

export async function getUser(token: string): Promise<GitHubUser> {
  const res = await fetch(`${GH_API}/user`, {
    headers: { ...GH_HEADERS, Authorization: `Bearer ${token}` },
  })

  checkRateLimit(res)
  if (res.status === 401) throw new GitHubAuthError('GitHub rejected the stored token (401)')
  if (!res.ok) throw new Error(`Failed to fetch user: ${res.status}`)

  const data = (await res.json()) as { id: number; login: string; avatar_url: string }
  return {
    id: String(data.id),
    login: data.login,
    avatarUrl: data.avatar_url,
  }
}

interface GitHubRepo {
  language: string | null;
  pushed_at: string;
}

export const DEFAULT_LANGUAGES = ['TypeScript', 'Python', 'JavaScript']

/**
 * Resolve a GitHub login to its numeric user id, used to tie project
 * invitations to the intended Kindred user (session ids are GitHub ids).
 */
export async function getUserIdByLogin(token: string, login: string): Promise<string> {
  const res = await fetch(`${GH_API}/users/${encodeURIComponent(login)}`, {
    headers: { ...GH_HEADERS, Authorization: `Bearer ${token}` },
  })
  checkRateLimit(res)
  if (res.status === 404) throw new Error(`GitHub user @${login} was not found.`)
  if (res.status === 401) throw new GitHubAuthError('GitHub rejected the stored token (401)')
  if (!res.ok) throw new Error(`GitHub user lookup failed: ${res.status}`)
  const data = (await res.json()) as { id?: number }
  if (typeof data.id !== 'number') throw new Error(`GitHub user @${login} could not be resolved.`)
  return String(data.id)
}

export async function getTopLanguages(
  userId: string,
  token: string,
  cache: KVNamespace,
): Promise<Language[]> {
  const cacheKey = `profile:${userId}`
  const cached = await cache.get<Language[]>(cacheKey, 'json')
  if (cached) return cached

  const res = await fetch(`${GH_API}/user/repos?per_page=100&sort=pushed&type=owner`, {
    headers: { ...GH_HEADERS, Authorization: `Bearer ${token}` },
  })

  checkRateLimit(res)
  if (res.status === 401) throw new GitHubAuthError('GitHub rejected the stored token (401)')
  if (!res.ok) throw new Error(`Failed to fetch repos: ${res.status}`)

  const repos = (await res.json()) as GitHubRepo[]
  const langMap = new Map<string, number>()
  const ninetyDaysAgo = Date.now() - 90 * 24 * 60 * 60 * 1000

  for (const repo of repos) {
    if (!repo.language) continue
    const isRecent = new Date(repo.pushed_at).getTime() > ninetyDaysAgo
    const increment = isRecent ? 2 : 1
    langMap.set(repo.language, (langMap.get(repo.language) ?? 0) + increment)
  }

  const sorted = Array.from(langMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, weight]) => ({ name, weight }))

  // Fill defaults if fewer than 3
  const names = new Set(sorted.map((l) => l.name))
  for (const def of DEFAULT_LANGUAGES) {
    if (sorted.length >= 3) break
    if (!names.has(def)) {
      sorted.push({ name: def, weight: 0 })
      names.add(def)
    }
  }

  await cache.put(cacheKey, JSON.stringify(sorted), { expirationTtl: 3600 })
  return sorted
}

export async function getAccountDetails(
  userId: string,
  token: string,
  cache: KVNamespace,
): Promise<GitHubAccountDetails | null> {
  const cacheKey = `account:${userId}`
  const cached = await cache.get<GitHubAccountDetails>(cacheKey, 'json')
  if (cached) return cached

  try {
    const res = await fetch(`${GH_API}/user`, {
      headers: { ...GH_HEADERS, Authorization: `Bearer ${token}` },
    })
    checkRateLimit(res)
    if (!res.ok) return null

    const data = (await res.json()) as {
      public_repos?: number
      followers?: number
      following?: number
      created_at?: string
    }

    const details: GitHubAccountDetails = {
      publicRepos: data.public_repos ?? 0,
      followers: data.followers ?? 0,
      following: data.following ?? 0,
      memberSince: data.created_at ?? '',
    }

    await cache.put(cacheKey, JSON.stringify(details), { expirationTtl: 3600 })
    return details
  } catch {
    // Supplementary detail: the profile still renders when this fails.
    return null
  }
}

// ─── Feed: search, normalise, strip markdown ─────────────────────────────────

export interface GitHubRawIssue {
  node_id: string;
  number: number;
  title: string;
  html_url: string;
  repository_url: string;
  body: string | null;
  labels: Array<{ name: string }>;
  comments: number;
  assignees: Array<unknown>;
  created_at: string;
  updated_at: string;
  pull_request?: unknown;
  locked: boolean;
}

interface GitHubSearchResponse {
  total_count: number;
  items: GitHubRawIssue[];
}

import type { IssueCard } from '../../shared/types'

export function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '')                    // fenced code blocks
    .replace(/`[^`]*`/g, '')                            // inline code
    .replace(/!\[.*?\]\(.*?\)/g, '')                    // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')            // links → text
    .replace(/^#{1,6}\s+/gm, '')                        // headings
    .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1')      // bold / italic
    .replace(/<[^>]+>/g, '')                            // HTML tags
    .replace(/\n{2,}/g, ' ')                            // multi-newlines → space
    .trim()
    .slice(0, 400)
}

function repoFullNameFromUrl(repositoryUrl: string): string {
  // https://api.github.com/repos/owner/repo  →  owner/repo
  const match = /\/repos\/([^/]+\/[^/]+)/.exec(repositoryUrl)
  return match?.[1] ?? repositoryUrl
}

export function normalizeIssue(raw: GitHubRawIssue, lang: string): IssueCard {
  return {
    id: raw.node_id,
    githubId: raw.number,
    title: raw.title,
    url: raw.html_url,
    repoFullName: repoFullNameFromUrl(raw.repository_url),
    repoStars: 0,          // not available from search results without an extra fetch
    language: lang,
    labels: raw.labels.map((l) => l.name),
    bodyExcerpt: raw.body ? stripMarkdown(raw.body) : '',
    commentCount: raw.comments,
    assigned: raw.assignees.length > 0,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    badges: [],
    score: 0,
  }
}

/** Labels the feed can search for, mapped to their GitHub spelling. */
export const ISSUE_LABELS = {
  'good-first-issue': 'good first issue',
  'help-wanted': 'help wanted',
} as const

export type IssueLabel = keyof typeof ISSUE_LABELS

export async function searchIssues(
  lang: string,
  page: number,
  token: string,
  labelOverride?: IssueLabel,
): Promise<{ items: GitHubRawIssue[]; hasMore: boolean }> {
  // GitHub search API cannot OR qualifiers (422 "logical operators only apply
  // to text"), so the feed alternates the label by page: odd pages fetch "good
  // first issue", even pages fetch "help wanted". One search per language per
  // request, per the subrequest budget. Callers that need stable pagination
  // (the public API) pass the label explicitly.
  const label = labelOverride
    ? ISSUE_LABELS[labelOverride]
    : page % 2 === 1
      ? 'good first issue'
      : 'help wanted'
  const q = encodeURIComponent(
    `label:"${label}" language:${lang} type:issue state:open`,
  )
  const url = `${GH_API}/search/issues?q=${q}&per_page=20&page=${page}&sort=updated&order=desc`

  // An empty token means an unauthenticated search (public API callers), which
  // GitHub rejects if the header is still sent.
  const headers = token.length > 0 ? { ...GH_HEADERS, Authorization: `Bearer ${token}` } : GH_HEADERS
  const res = await fetch(url, { headers })

  checkRateLimit(res)
  if (res.status === 401) throw new GitHubAuthError('GitHub rejected the stored token (401)')
  if (!res.ok) throw new Error(`GitHub search failed: ${res.status}`)

  const data = (await res.json()) as GitHubSearchResponse
  const items = data.items.filter(
    (item) => !item.pull_request && !item.locked,
  )

  return {
    items,
    hasMore: data.items.length === 20,
  }
}
