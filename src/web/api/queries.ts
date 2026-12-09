import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query'
import { apiRequest, ApiError, queryString } from './client'
import { isContributionDetail } from './guards'
import { queryKeys } from './keys'
import type {
  Contribution,
  ContributionDetail,
  ContributionStatus,
  ContributionsResponse,
  IssueCard,
  IssuesResponse,
  Match,
  MatchesResponse,
  ProfileResponse,
  SkippedIssue,
  SkippedResponse,
} from '../../shared/types'

/** Rows per page for the list endpoints. The worker caps this at 50. */
export const PAGE_SIZE = 20

export interface ListFilter {
  /** Free text, matched by the worker against the whole table. */
  q?: string
  language?: string
  status?: ContributionStatus | 'all'
}

function filterParams(filter: ListFilter, extra: Record<string, string | number> = {}) {
  return {
    ...extra,
    q: filter.q?.trim() ? filter.q.trim() : undefined,
    language: filter.language && filter.language !== 'all' ? filter.language : undefined,
    status: filter.status && filter.status !== 'all' ? filter.status : undefined,
  }
}

/** The feed walks GitHub search pages, so it pages by page number. */
export function useIssuesQuery(languages: string[], enabled = true) {
  return useInfiniteQuery({
    queryKey: queryKeys.issues(languages),
    enabled: enabled && languages.length > 0,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<IssuesResponse>(
        `/api/issues${queryString({ lang: languages.join(','), page: pageParam })}`,
        { signal },
      ),
    getNextPageParam: (last) => last.nextPage ?? undefined,
    // Switching the language chip keeps the deck on screen instead of flashing
    // an empty feed while the worker answers.
    placeholderData: keepPreviousData,
    // A rate limit is a wait, not a failure: let React Query retry after the
    // window the worker asked for instead of showing an unactionable error.
    retry: (count, error) => error instanceof ApiError && error.status === 429 && count < 3,
    retryDelay: (_count, error) =>
      Math.min(error instanceof ApiError ? (error.retryAfter ?? 30) : 30, 60) * 1000,
    staleTime: 60_000,
  })
}

export function useProfileQuery() {
  return useQuery({
    queryKey: queryKeys.profile,
    queryFn: ({ signal }) => apiRequest<ProfileResponse>('/api/profile', { signal }),
    staleTime: 5 * 60_000,
  })
}

export function useMatchesQuery(filter: ListFilter = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.matches(filter),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<MatchesResponse>(
        `/api/matches${queryString(filterParams(filter, { limit: PAGE_SIZE, offset: pageParam }))}`,
        { signal },
      ),
    getNextPageParam: (last) => last.page?.nextOffset ?? undefined,
    staleTime: 30_000,
  })
}

/** The sidebar badge only needs the count, so ask for the smallest page. */
export function useMatchesCountQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.matchesCount,
    enabled,
    queryFn: ({ signal }) =>
      apiRequest<MatchesResponse>(`/api/matches${queryString({ limit: 1 })}`, { signal }),
    select: (data) => data.page?.total ?? data.matches.length,
    staleTime: 30_000,
  })
}

export function useSkippedQuery(filter: ListFilter = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.skipped(filter),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<SkippedResponse>(
        `/api/swipes/skipped${queryString(filterParams(filter, { limit: PAGE_SIZE, offset: pageParam }))}`,
        { signal },
      ),
    getNextPageParam: (last) => last.page?.nextOffset ?? undefined,
    staleTime: 30_000,
  })
}

export function useContributionsQuery(filter: ListFilter = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.contributions(filter),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<ContributionsResponse>(
        `/api/contributions${queryString(filterParams(filter, { limit: PAGE_SIZE, offset: pageParam }))}`,
        { signal },
      ),
    getNextPageParam: (last) => last.page?.nextOffset ?? undefined,
    staleTime: 30_000,
  })
}

export function useContributionQuery(issueId: string) {
  return useQuery({
    queryKey: queryKeys.contribution(issueId),
    enabled: issueId.length > 0,
    queryFn: async ({ signal }) => {
      const payload = await apiRequest<unknown>(
        `/api/contributions/${encodeURIComponent(issueId)}`,
        { signal },
      )
      // A document the page cannot render is an error, not a blank workspace.
      if (!isContributionDetail(payload)) throw new Error('Unexpected workspace response.')
      return payload
    },
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 1,
  })
}

// ---------------------------------------------------------------- page helpers

type IssuePages = InfiniteData<IssuesResponse, unknown>
type MatchPages = InfiniteData<MatchesResponse, unknown>
type SkippedPages = InfiniteData<SkippedResponse, unknown>
type ContributionPages = InfiniteData<ContributionsResponse, unknown>

/** Collect every row of an infinite query, preserving order. */
export function flattenPages<TPage, TRow>(
  data: InfiniteData<TPage, unknown> | undefined,
  pick: (page: TPage) => TRow[],
): TRow[] {
  if (!data) return []
  return data.pages.flatMap((page) => pick(page))
}

function updateIssuePages(queryClient: QueryClient, update: (issues: IssueCard[]) => IssueCard[]) {
  queryClient.setQueriesData<IssuePages>({ queryKey: ['issues'] }, (current) => {
    if (!current) return current
    return {
      ...current,
      pages: current.pages.map((page) => ({ ...page, issues: update(page.issues) })),
    }
  })
}

/** Drop a card from the feed as soon as it is decided. */
export function dropIssueFromFeed(queryClient: QueryClient, issueId: string) {
  updateIssuePages(queryClient, (issues) => issues.filter((issue) => issue.id !== issueId))
}

/** Put an undone card back at the front of the feed. */
export function restoreIssueToFeed(queryClient: QueryClient, issue: IssueCard) {
  updateIssuePages(queryClient, (issues) =>
    issues.some((item) => item.id === issue.id) ? issues : [issue, ...issues],
  )
}

/** Apply a change to every cached saved-matches page. */
function updateMatchPages(queryClient: QueryClient, update: (matches: Match[]) => Match[]) {
  queryClient.setQueriesData<MatchPages>({ queryKey: ['matches', 'list'] }, (current) => {
    if (!current) return current
    return {
      ...current,
      pages: current.pages.map((page) => ({ ...page, matches: update(page.matches) })),
    }
  })
}

export function removeMatchFromCache(queryClient: QueryClient, issueId: string) {
  updateMatchPages(queryClient, (matches) =>
    matches.filter((match) => match.issue.id !== issueId),
  )
  // Keep the saved count honest without waiting for a refetch.
  queryClient.setQueriesData<MatchPages>({ queryKey: ['matches', 'list'] }, (current) => {
    if (!current) return current
    return {
      ...current,
      pages: current.pages.map((page) => ({
        ...page,
        page: { ...page.page, total: Math.max(0, (page.page?.total ?? 1) - 1) },
      })),
    }
  })
}

export function removeSkippedFromCache(queryClient: QueryClient, issueId: string) {
  queryClient.setQueriesData<SkippedPages>({ queryKey: ['skipped'] }, (current) => {
    if (!current) return current
    return {
      ...current,
      pages: current.pages.map((page) => ({
        ...page,
        skipped: page.skipped.filter((item) => item.issue.id !== issueId),
      })),
    }
  })
}

/** Write a blurb into the saved list so the card renders it without a refetch. */
export function patchMatchBlurb(
  queryClient: QueryClient,
  issueId: string,
  blurb: string,
  steps: string[],
) {
  updateMatchPages(queryClient, (matches) =>
    matches.map((match) => (match.issue.id === issueId ? { ...match, blurb, steps } : match)),
  )
}

export function patchContributionInList(
  queryClient: QueryClient,
  issueId: string,
  patch: Partial<Contribution>,
) {
  queryClient.setQueriesData<ContributionPages>({ queryKey: ['contributions'] }, (current) => {
    if (!current) return current
    return {
      ...current,
      pages: current.pages.map((page) => ({
        ...page,
        contributions: page.contributions.map((item) =>
          item.issue.id === issueId ? { ...item, ...patch } : item,
        ),
      })),
    }
  })
}

export type { SkippedIssue }
