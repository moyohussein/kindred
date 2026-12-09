import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, queryString } from './client'
import { queryKeys } from './keys'
import type {
  GitHubProjectBoard,
  GitHubProjectBoardDetail,
  KindredProject,
  ProjectIssue,
  ProjectRepositoryVerification,
} from '../../shared/types'

interface ProjectListResponse {
  projects: KindredProject[]
  total: number
}

export function useProjectDirectoryQuery(filters: { q?: string; category?: string; language?: string } = {}) {
  const q = filters.q?.trim() ?? ''
  const category = filters.category ?? ''
  const language = filters.language ?? ''
  return useQuery({
    queryKey: queryKeys.projectDirectory(q, category, language),
    queryFn: ({ signal }) => apiRequest<ProjectListResponse>(`/public/projects${queryString({ q, category, language })}`, { signal }),
    staleTime: 60_000,
  })
}

export function useMyProjectsQuery() {
  return useQuery({
    queryKey: queryKeys.projectsMine,
    queryFn: ({ signal }) => apiRequest<ProjectListResponse>('/api/projects/mine', { signal }),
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

export function useProjectIssuesQuery(slug: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.projectIssues(slug),
    enabled: enabled && slug.length > 0,
    queryFn: ({ signal }) => apiRequest<{ issues: ProjectIssue[] }>(`/public/projects/${encodeURIComponent(slug)}/issues`, { signal }),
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
