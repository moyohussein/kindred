import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest, queryString } from './client'
import { queryKeys } from './keys'
import { PAGE_SIZE } from './queries'
import type {
  ContributorWorkspace,
  ExperienceLevel,
  InterestArea,
  JoiningPolicy,
  KindredProject,
  MembershipOverview,
  MembershipSettings,
  ProjectInvitation,
  ProjectMember,
  ProjectMembership,
  ProjectMembershipContext,
} from '../../shared/types'
import type { PageInfo } from '../../shared/types'

/**
 * React Query hooks for project membership, follows, applications and
 * invitations. Pages never call these endpoints directly.
 */

export function useMembershipQuery(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.membership(projectId ?? ''),
    enabled: enabled && typeof projectId === 'string' && projectId.length > 0,
    queryFn: ({ signal }) =>
      apiRequest<ProjectMembershipContext>(`/api/projects/${encodeURIComponent(projectId!)}/membership`, { signal }),
    staleTime: 15_000,
  })
}

export function useWorkspaceQuery(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.workspace(projectId ?? ''),
    enabled: enabled && typeof projectId === 'string' && projectId.length > 0,
    queryFn: ({ signal }) =>
      apiRequest<ContributorWorkspace>(`/api/projects/${encodeURIComponent(projectId!)}/workspace`, { signal }),
    staleTime: 15_000,
  })
}

interface JoinedProjectRow {
  membershipId: string
  joinedAt: number
  project: KindredProject
}

export function useJoinedProjectsQuery() {
  return useInfiniteQuery({
    queryKey: queryKeys.joinedProjects,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<{ projects: JoinedProjectRow[]; total: number; page: PageInfo }>(
        `/api/users/me/projects/joined${queryString({ limit: PAGE_SIZE, offset: pageParam })}`, { signal },
      ),
    getNextPageParam: (last) => last.page?.nextOffset ?? undefined,
    staleTime: 30_000,
  })
}

interface FollowedProjectRow {
  followedAt: number
  membershipStatus: ProjectMembership['status'] | null
  project: KindredProject
}

export function useFollowingProjectsQuery() {
  return useInfiniteQuery({
    queryKey: queryKeys.followingProjects,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<{ projects: FollowedProjectRow[]; total: number; page: PageInfo }>(
        `/api/users/me/projects/following${queryString({ limit: PAGE_SIZE, offset: pageParam })}`, { signal },
      ),
    getNextPageParam: (last) => last.page?.nextOffset ?? undefined,
    staleTime: 30_000,
  })
}

export type { JoinedProjectRow, FollowedProjectRow }

// ─── Mutations ───────────────────────────────────────────────────────────────

export interface ApplicationInput {
  interestAreas: InterestArea[]
  experienceLevel: ExperienceLevel
  introduction?: string
}

function useInvalidateMembership(projectId: string) {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.membership(projectId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.joinedProjects })
    void queryClient.invalidateQueries({ queryKey: queryKeys.followingProjects })
    void queryClient.invalidateQueries({ queryKey: queryKeys.myJoinRequests })
    void queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations })
    void queryClient.invalidateQueries({ queryKey: queryKeys.membershipRequests(projectId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.projectMembers(projectId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.membershipOverview(projectId) })
  }
}

export function useJoinProjectMutation(projectId: string) {
  const invalidate = useInvalidateMembership(projectId)
  return useMutation({
    mutationFn: (input: Partial<ApplicationInput>) =>
      apiRequest<{ status: 'active' }>(`/api/projects/${encodeURIComponent(projectId)}/join`, {
        method: 'POST', body: input,
      }),
    onSuccess: invalidate,
  })
}

export function useLeaveProjectMutation(projectId: string) {
  const invalidate = useInvalidateMembership(projectId)
  return useMutation({
    mutationFn: () =>
      apiRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/membership`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })
}

export function useUpdateMembershipVisibilityMutation(projectId: string) {
  return useMutation({
    mutationFn: (isPublic: boolean) =>
      apiRequest<{ isPublic: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/membership`, {
        method: 'PATCH', body: { isPublic },
      }),
  })
}

export function useFollowProjectMutation(projectId: string) {
  const invalidate = useInvalidateMembership(projectId)
  return useMutation({
    mutationFn: () =>
      apiRequest<{ following: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/follow`, {
        method: 'POST', body: { notificationsEnabled: true },
      }),
    onSuccess: invalidate,
  })
}

export function useUnfollowProjectMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (projectId: string) =>
      apiRequest<{ following: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/follow`, { method: 'DELETE' }),
    onSuccess: (_result, projectId) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.membership(projectId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.followingProjects })
    },
  })
}

export function useSubmitJoinRequestMutation(projectId: string) {
  const invalidate = useInvalidateMembership(projectId)
  return useMutation({
    mutationFn: (input: { interestAreas: InterestArea[]; experienceLevel: string; introduction?: string }) =>
      apiRequest<{ status: 'pending' }>(`/api/projects/${encodeURIComponent(projectId)}/join-requests`, {
        method: 'POST', body: input,
      }),
    onSuccess: invalidate,
  })
}

export function useWithdrawJoinRequestMutation(projectId: string) {
  const invalidate = useInvalidateMembership(projectId)
  return useMutation({
    mutationFn: () =>
      apiRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/join-requests`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })
}

export function useRespondToInvitationMutation(projectId: string) {
  const invalidate = useInvalidateMembership(projectId)
  return useMutation({
    mutationFn: (variables: { invitationId: string; accept: boolean }) =>
      apiRequest<{ ok: true }>(
        `/api/projects/${encodeURIComponent(projectId)}/invitations/${encodeURIComponent(variables.invitationId)}/${variables.accept ? 'accept' : 'decline'}`,
        { method: 'POST' },
      ),
    onSuccess: invalidate,
  })
}

export function useOnboardingMutation(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (variables: { itemId: string; completed: boolean }) =>
      apiRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/onboarding`, {
        method: 'PATCH', body: variables,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspace(projectId) })
    },
  })
}

// ─── Maintainer mutations ────────────────────────────────────────────────────

export function useMembersQuery(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.projectMembers(projectId ?? ''),
    enabled: enabled && typeof projectId === 'string' && projectId.length > 0,
    queryFn: ({ signal }) =>
      apiRequest<{ members: ProjectMember[]; total: number }>(
        `/api/projects/${encodeURIComponent(projectId!)}/members${queryString({ limit: PAGE_SIZE, offset: 0 })}`, { signal },
      ),
    staleTime: 15_000,
  })
}

export function useMembershipRequestsQuery(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.membershipRequests(projectId ?? ''),
    enabled: enabled && typeof projectId === 'string' && projectId.length > 0,
    queryFn: ({ signal }) =>
      apiRequest<{ requests: ProjectMember[]; total: number }>(
        `/api/projects/${encodeURIComponent(projectId!)}/membership-requests${queryString({ limit: PAGE_SIZE, offset: 0 })}`, { signal },
      ),
    staleTime: 15_000,
  })
}

export function useProjectInvitationsQuery(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.projectInvitations(projectId ?? ''),
    enabled: enabled && typeof projectId === 'string' && projectId.length > 0,
    queryFn: ({ signal }) =>
      apiRequest<{ invitations: ProjectInvitation[]; total: number }>(
        `/api/projects/${encodeURIComponent(projectId!)}/invitations${queryString({ limit: PAGE_SIZE, offset: 0 })}`, { signal },
      ),
    staleTime: 15_000,
  })
}

export function useMembershipSettingsQuery(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.membershipSettings(projectId ?? ''),
    enabled: enabled && typeof projectId === 'string' && projectId.length > 0,
    queryFn: ({ signal }) =>
      apiRequest<MembershipSettings>(`/api/projects/${encodeURIComponent(projectId!)}/membership-settings`, { signal }),
    staleTime: 15_000,
  })
}

export function useMembershipOverviewQuery(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.membershipOverview(projectId ?? ''),
    enabled: enabled && typeof projectId === 'string' && projectId.length > 0,
    queryFn: ({ signal }) =>
      apiRequest<MembershipOverview>(`/api/projects/${encodeURIComponent(projectId!)}/membership-overview`, { signal }),
    staleTime: 15_000,
  })
}

function useInvalidateManaged(projectId: string) {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.projectMembers(projectId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.membershipRequests(projectId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.projectInvitations(projectId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.membershipOverview(projectId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.membership(projectId) })
  }
}

export function useApproveRequestMutation(projectId: string) {
  const invalidate = useInvalidateManaged(projectId)
  return useMutation({
    mutationFn: (requestId: string) =>
      apiRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/membership-requests/${encodeURIComponent(requestId)}/approve`, { method: 'POST' }),
    onSuccess: invalidate,
  })
}

export function useDeclineRequestMutation(projectId: string) {
  const invalidate = useInvalidateManaged(projectId)
  return useMutation({
    mutationFn: (requestId: string) =>
      apiRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/membership-requests/${encodeURIComponent(requestId)}/decline`, { method: 'POST' }),
    onSuccess: invalidate,
  })
}

export function useRemoveMemberMutation(projectId: string) {
  const invalidate = useInvalidateManaged(projectId)
  return useMutation({
    mutationFn: (userId: string) =>
      apiRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })
}

export function useInviteMutation(projectId: string) {
  const invalidate = useInvalidateManaged(projectId)
  return useMutation({
    mutationFn: (input: { login: string; expiresInDays?: number }) =>
      apiRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/invitations`, {
        method: 'POST', body: input,
      }),
    onSuccess: invalidate,
  })
}

export function useRevokeInvitationMutation(projectId: string) {
  const invalidate = useInvalidateManaged(projectId)
  return useMutation({
    mutationFn: (invitationId: string) =>
      apiRequest<{ ok: true }>(`/api/projects/${encodeURIComponent(projectId)}/invitations/${encodeURIComponent(invitationId)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  })
}

export interface MembershipSettingsInput {
  joiningPolicy?: JoiningPolicy
  contributionGuidelines?: string
  communityLinks?: Array<{ type: string; label: string; url: string }>
  onboardingItems?: Array<{ id: string; label: string }>
}

export function useMembershipSettingsMutation(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: MembershipSettingsInput) =>
      apiRequest<{ joiningPolicy: JoiningPolicy }>(
        `/api/projects/${encodeURIComponent(projectId)}/membership-settings`, { method: 'PATCH', body: input },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.membershipSettings(projectId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.membershipOverview(projectId) })
      void queryClient.invalidateQueries({ queryKey: ['projects', 'detail'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll })
    },
  })
}
