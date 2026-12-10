import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, queryString } from './client'
import { queryKeys } from './keys'
import { PAGE_SIZE } from './queries'
import type { ProjectFilterKey, ProjectIssueFilterKey } from './keys'
import type {
  GitHubProjectBoard,
  GitHubProjectBoardDetail,
  KindredProject,
  ProjectIssuesResponse,
  ProjectListResponse,
  ProjectRepositoryVerification,
} from '../../shared/types'

function projectParams(filter: ProjectFilterKey, offset: number) {
  return queryString({
    q: filter.q?.trim() ? filter.q.trim() : undefined,
    category: filter.category && filter.category !== 'all' ? filter.category : undefined,
    language: filter.language && filter.language !== 'all' ? filter.language : undefined,
    limit: PAGE_SIZE,
    offset,
  })
}

/**
 * Public directory. Filtering and paging run in the worker, so a search covers
 * every published project rather than the pages already loaded.
 */
export function useProjectDirectoryQuery(filter: ProjectFilterKey = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.projectDirectory(filter),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<ProjectListResponse>(`/public/projects${projectParams(filter, pageParam)}`, { signal }),
    getNextPageParam: (last) => last.page?.nextOffset ?? undefined,
    staleTime: 60_000,
  })
}

/** The signed-in user's projects, with the same search and paging contract. */
export function useMyProjectsQuery(filter: ProjectFilterKey = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.projectsMine(filter),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<ProjectListResponse>(`/api/projects/mine${projectParams(filter, pageParam)}`, { signal }),
    getNextPageParam: (last) => last.page?.nextOffset ?? undefined,
    staleTime: 30_000,
  })
}

export function useProjectQuery(slug: string) {
  return useQuery({
    queryKey: queryKeys.project(slug),
    enabled: slug.length > 0,
    queryFn: async ({ signal }) => {
      try {
        return await apiRequest<{ project: KindredProject }>(`/api/projects/${encodeURIComponent(slug)}`, { signal })
      } catch (error) {
        if (!(error instanceof Error) || !('status' in error) || error.status !== 401) throw error
        return apiRequest<{ project: KindredProject }>(`/public/projects/${encodeURIComponent(slug)}`, { signal })
      }
    },
    staleTime: 30_000,
  })
}

/**
 * Open issues for a project, with server-side search, label filter and paging.
 * Signed-in visitors use the session token (a higher GitHub quota) and fall
 * back to the public endpoint when the session has expired.
 */
export function useProjectIssuesQuery(slug: string, filter: ProjectIssueFilterKey = {}, enabled = true) {
  return useInfiniteQuery({
    queryKey: queryKeys.projectIssues(slug, filter),
    enabled: enabled && slug.length > 0,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const search = queryString({
        q: filter.q?.trim() ? filter.q.trim() : undefined,
        label: filter.label && filter.label !== 'all' ? filter.label : undefined,
        limit: PAGE_SIZE,
        offset: pageParam,
      })
      const encoded = encodeURIComponent(slug)
      try {
        return await apiRequest<ProjectIssuesResponse>(`/api/projects/${encoded}/issues${search}`, { signal })
      } catch (error) {
        if (!(error instanceof Error) || !('status' in error) || error.status !== 401) throw error
        return apiRequest<ProjectIssuesResponse>(`/public/projects/${encoded}/issues${search}`, { signal })
      }
    },
    getNextPageParam: (last) => last.page?.nextOffset ?? undefined,
    staleTime: 60_000,
  })
}

export function useGitHubProjectBoardsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.githubBoards,
    enabled,
    queryFn: ({ signal }) => apiRequest<{ boards: GitHubProjectBoard[] }>('/api/projects/github/boards', { signal }),
    staleTime: 60_000,
    retry: false,
  })
}

export function useGitHubProjectBoardItemsQuery(slug: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.githubBoardItems(slug),
    enabled: enabled && slug.length > 0,
    queryFn: ({ signal }) => apiRequest<{ board: GitHubProjectBoardDetail }>(`/api/projects/${encodeURIComponent(slug)}/github-board/items`, { signal }),
    staleTime: 30_000,
    retry: false,
  })
}

export function useVerifyProjectRepositoryMutation() {
  return useMutation({
    mutationFn: (repository: string) => apiRequest<{ repository: ProjectRepositoryVerification; existingSlug: string | null }>(
      '/api/projects/verify', { method: 'POST', body: { repository } },
    ),
  })
}

export interface CreateProjectInput {
  repository: string
  name: string
  tagline: string
  description: string
  category: string
  websiteUrl: string
  skills: string[]
  contributionTypes: string[]
}

export function useCreateProjectMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateProjectInput) => apiRequest<{ project: KindredProject }>(
      '/api/projects', { method: 'POST', body: input },
    ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll })
    },
  })
}

export type UpdateProjectInput = Omit<CreateProjectInput, 'repository'>

export function useUpdateProjectMutation(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateProjectInput) => apiRequest<{ project: KindredProject }>(
      `/api/projects/${encodeURIComponent(projectId)}`, { method: 'PATCH', body: input },
    ),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(result.project.slug) })
    },
  })
}

export function useAttachGitHubProjectBoardMutation(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (boardId: string) => apiRequest<{ githubProject: KindredProject['githubProject'] }>(
      `/api/projects/${encodeURIComponent(slug)}/github-board`, { method: 'POST', body: { boardId } },
    ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(slug) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubBoardItems(slug) })
    },
  })
}

export function useDetachGitHubProjectBoardMutation(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => apiRequest<{ ok: boolean }>(`/api/projects/${encodeURIComponent(slug)}/github-board`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(slug) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubBoardItems(slug) })
    },
  })
}

export function useAddIssueToGitHubProjectMutation(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (issueNodeId: string) => apiRequest<{ ok: boolean; itemId: string }>(
      `/api/projects/${encodeURIComponent(slug)}/github-board/items`, { method: 'POST', body: { issueNodeId } },
    ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubBoardItems(slug) })
    },
  })
}

export function useUpdateGitHubProjectStatusMutation(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (variables: { itemId: string; optionId: string }) => apiRequest<{ ok: boolean }>(
      `/api/projects/${encodeURIComponent(slug)}/github-board/items/${encodeURIComponent(variables.itemId)}/status`,
      { method: 'PATCH', body: { optionId: variables.optionId } },
    ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubBoardItems(slug) })
    },
  })
}
