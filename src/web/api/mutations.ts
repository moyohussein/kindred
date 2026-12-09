import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { apiRequest } from './client'
import { isContribution, isContributionDetail } from './guards'
import { queryKeys } from './keys'
import {
  dropIssueFromFeed,
  patchContributionInList,
  patchMatchBlurb,
  removeMatchFromCache,
  removeSkippedFromCache,
  restoreIssueToFeed,
} from './queries'
import type {
  Contribution,
  ContributionDetail,
  ContributionStatus,
  ContributionStep,
  IssueCard,
} from '../../shared/types'

type SwipeDirection = 'right' | 'left'

interface SwipeResult {
  ok: boolean
  matchCreated: boolean
}

interface UndoResult {
  ok: boolean
  issueId: string | null
}

interface BlurbResult {
  blurb: string
  steps: string[]
}

// ---------------------------------------------------------------- Discover

/**
 * Save or pass a card. The card leaves the feed immediately and comes back if
 * the write fails, so a decision never waits on the network.
 */
export function useSwipeMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (variables: { issue: IssueCard; direction: SwipeDirection }) =>
      apiRequest<SwipeResult>('/api/swipes', { method: 'POST', body: variables }),
    onMutate: (variables) => {
      dropIssueFromFeed(queryClient, variables.issue.id)
    },
    onError: (_error, variables) => {
      restoreIssueToFeed(queryClient, variables.issue)
    },
    onSuccess: (result) => {
      if (result.matchCreated) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.matchesAll })
        void queryClient.invalidateQueries({ queryKey: queryKeys.matchesCount })
      }
    },
  })
}

export function useUndoMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => apiRequest<UndoResult>('/api/swipes/last', { method: 'DELETE' }),
    onSuccess: (result, _variables, context) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.matchesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.matchesCount })
      void queryClient.invalidateQueries({ queryKey: queryKeys.skippedAll })
      return { restored: result.issueId, context }
    },
  })
}

/** Ask for the AI plan text of a saved issue, once per issue. */
export function useBlurbMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (issueId: string) =>
      apiRequest<BlurbResult>(`/api/matches/${encodeURIComponent(issueId)}/blurb`, {
        method: 'POST',
      }),
    onSuccess: (result, issueId) => {
      patchMatchBlurb(queryClient, issueId, result.blurb, result.steps)
    },
  })
}

// ---------------------------------------------------------------- Saved

export function useDeleteMatchMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (issueId: string) =>
      apiRequest<{ ok: boolean }>(`/api/matches/${encodeURIComponent(issueId)}`, {
        method: 'DELETE',
      }),
    onMutate: (issueId) => {
      removeMatchFromCache(queryClient, issueId)
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.matchesAll })
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.matchesCount })
    },
  })
}

// ---------------------------------------------------------------- Skipped

export function useRestoreSkippedMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (issueId: string) =>
      apiRequest<{ ok: boolean }>(`/api/swipes/${encodeURIComponent(issueId)}`, {
        method: 'DELETE',
      }),
    onMutate: (issueId) => {
      removeSkippedFromCache(queryClient, issueId)
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.skippedAll })
    },
    onSuccess: () => {
      // The issue can be recommended again, so the feed is stale.
      void queryClient.invalidateQueries({ queryKey: queryKeys.issuesAll })
    },
  })
}

// ---------------------------------------------------------------- Contributions

export function useStartContributionMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (issueId: string) =>
      apiRequest<{ contribution: Contribution }>('/api/contributions', {
        method: 'POST',
        body: { issueId, status: 'exploring' satisfies ContributionStatus },
      }),
    onSuccess: (result) => {
      patchContributionInList(queryClient, result.contribution.issue.id, result.contribution)
      void queryClient.invalidateQueries({ queryKey: queryKeys.contributionsAll })
    },
  })
}

/** Move a contribution between status columns on the tracker list. */
export function useContributionStatusMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (variables: { issueId: string; status: ContributionStatus }) =>
      apiRequest<{ contribution: Contribution }>(
        `/api/contributions/${encodeURIComponent(variables.issueId)}`,
        { method: 'PATCH', body: { status: variables.status } },
      ),
    onMutate: (variables) => {
      patchContributionInList(queryClient, variables.issueId, { status: variables.status })
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.contributionsAll })
    },
  })
}

function patchDetail(
  queryClient: QueryClient,
  issueId: string,
  update: (detail: ContributionDetail) => ContributionDetail,
) {
  queryClient.setQueryData<ContributionDetail>(
    queryKeys.contribution(issueId),
    (current) => (current ? update(current) : current),
  )
}

/** Status, notes and pull-request link all use the same PATCH endpoint. */
export function useContributionPatchMutation(issueId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiRequest<{ contribution: Contribution }>(
        `/api/contributions/${encodeURIComponent(issueId)}`,
        { method: 'PATCH', body },
      ),
    onSuccess: (result) => {
      if (isContribution(result.contribution)) {
        patchDetail(queryClient, issueId, (detail) => ({
          ...detail,
          contribution: result.contribution,
        }))
        patchContributionInList(queryClient, issueId, result.contribution)
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.contributionsAll })
    },
  })
}

export function useAddStepMutation(issueId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (title: string) =>
      apiRequest<{ step: ContributionStep }>(
        `/api/contributions/${encodeURIComponent(issueId)}/steps`,
        { method: 'POST', body: { title } },
      ),
    onSuccess: (result) => {
      patchDetail(queryClient, issueId, (detail) => ({
        ...detail,
        steps: [...detail.steps, result.step],
      }))
    },
  })
}

export function useUpdateStepMutation(issueId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (variables: { stepId: string; completed?: boolean; title?: string }) =>
      apiRequest<{ step: ContributionStep }>(
        `/api/contributions/${encodeURIComponent(issueId)}/steps/${encodeURIComponent(variables.stepId)}`,
        {
          method: 'PATCH',
          body: {
            ...(variables.completed === undefined ? {} : { completed: variables.completed }),
            ...(variables.title === undefined ? {} : { title: variables.title }),
          },
        },
      ),
    onSuccess: (result) => {
      patchDetail(queryClient, issueId, (detail) => ({
        ...detail,
        steps: detail.steps.map((step) => (step.id === result.step.id ? result.step : step)),
      }))
    },
  })
}

export function useDeleteStepMutation(issueId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (stepId: string) =>
      apiRequest<{ ok: boolean }>(
        `/api/contributions/${encodeURIComponent(issueId)}/steps/${encodeURIComponent(stepId)}`,
        { method: 'DELETE' },
      ),
    onSuccess: (_result, stepId) => {
      patchDetail(queryClient, issueId, (detail) => ({
        ...detail,
        steps: detail.steps.filter((step) => step.id !== stepId),
      }))
    },
  })
}

export function useReorderStepsMutation(issueId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (stepIds: string[]) =>
      apiRequest<{ steps: ContributionStep[] }>(
        `/api/contributions/${encodeURIComponent(issueId)}/steps/reorder`,
        { method: 'POST', body: { stepIds } },
      ),
    onSuccess: (result) => {
      patchDetail(queryClient, issueId, (detail) => ({ ...detail, steps: result.steps }))
    },
    onError: () => {
      // The stored order is the truth; pull it back so the list cannot drift.
      void queryClient.invalidateQueries({ queryKey: queryKeys.contribution(issueId) })
    },
  })
}

export function useRegeneratePlanMutation(issueId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (confirm: boolean) =>
      apiRequest<ContributionDetail>(
        `/api/contributions/${encodeURIComponent(issueId)}/plan/regenerate`,
        { method: 'POST', body: { confirm } },
      ),
    onSuccess: (payload) => {
      // Only a real workspace document may replace the cache entry; anything
      // else is ignored and the refetch below restores the truth.
      if (isContributionDetail(payload)) {
        queryClient.setQueryData(queryKeys.contribution(issueId), payload)
      }
      // The regenerate response carries the new plan but not the activity log,
      // so re-read the document to pick the event up.
      void queryClient.invalidateQueries({ queryKey: queryKeys.contribution(issueId) })
    },
  })
}

export function useSignOutMutation() {
  return useMutation({
    mutationFn: () => apiRequest<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  })
}
