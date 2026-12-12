import type { ListFilter } from './queries'
import type { ContributionStatus } from '../../shared/types'

/**
 * Stable key fragment for a project filter. Every field is normalised so
 * `{}`, `{ q: '' }` and `{ q: '   ' }` share one cache entry.
 */
export interface ProjectFilterKey {
  q?: string
  category?: string
  language?: string
}

export interface ProjectIssueFilterKey {
  q?: string
  label?: string
}

function projectFilterKey(filter: ProjectFilterKey): string {
  return JSON.stringify({
    q: filter.q?.trim() ?? '',
    category: filter.category ?? 'all',
    language: filter.language ?? 'all',
  })
}

/** Stable key fragment for a list filter, so caches do not collide. */
function filterKey(filter: ListFilter): string {
  return JSON.stringify({
    q: filter.q?.trim() ?? '',
    language: filter.language ?? 'all',
    status: filter.status ?? 'all',
  })
}

/**
 * Every query key used by the app, in one place so invalidations cannot drift
 * from the hooks that read the data. List keys start with a base array
 * (`['matches']`) so one invalidation refreshes every filtered variant.
 */
export const queryKeys = {
  profile: ['profile'] as const,
  issues: (languages: string[]) => ['issues', [...languages].sort().join(',')] as const,
  matches: (filter: ListFilter = {}) => ['matches', 'list', filterKey(filter)] as const,
  /** Header badge only needs the total, not the rows. */
  matchesCount: ['matches', 'count'] as const,
  skipped: (filter: ListFilter = {}) => ['skipped', filterKey(filter)] as const,
  contributions: (filter: ListFilter = {}) => ['contributions', filterKey(filter)] as const,
  contribution: (issueId: string) => ['contribution', issueId] as const,
  projectDirectory: (filter: ProjectFilterKey = {}) =>
    ['projects', 'directory', projectFilterKey(filter)] as const,
  projectsMine: (filter: ProjectFilterKey = {}) =>
    ['projects', 'mine', projectFilterKey(filter)] as const,
  project: (slug: string) => ['projects', 'detail', slug] as const,
  projectIssues: (slug: string, filter: ProjectIssueFilterKey = {}) =>
    ['projects', 'issues', slug, projectFilterKey(filter), filter.label ?? ''] as const,
  githubBoards: ['projects', 'github-boards'] as const,
  githubBoardItems: (slug: string) => ['projects', 'github-board-items', slug] as const,

  // Base keys for invalidating every filtered variant at once.
  issuesAll: ['issues'] as const,
  matchesAll: ['matches'] as const,
  skippedAll: ['skipped'] as const,
  contributionsAll: ['contributions'] as const,
  projectsAll: ['projects'] as const,

  // Project membership, follows and invitations.
  membership: (projectId: string) => ['membership', projectId] as const,
  workspace: (projectId: string) => ['workspace', projectId] as const,
  joinedProjects: ['projects', 'joined'] as const,
  followingProjects: ['projects', 'following'] as const,
  myJoinRequests: ['join-requests', 'me'] as const,
  myInvitations: ['invitations', 'me'] as const,
  projectMembers: (projectId: string) => ['members', projectId] as const,
  membershipRequests: (projectId: string) => ['membership-requests', projectId] as const,
  projectInvitations: (projectId: string) => ['project-invitations', projectId] as const,
  membershipOverview: (projectId: string) => ['membership-overview', projectId] as const,
  membershipSettings: (projectId: string) => ['membership-settings', projectId] as const,
}

export type { ContributionStatus }
