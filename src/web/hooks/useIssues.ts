import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSwipeMutation, useUndoMutation } from '../api/mutations'
import { flattenPages, restoreIssueToFeed, useIssuesQuery } from '../api/queries'
import { ApiError } from '../api/client'
import type { IssueCard } from '../../shared/types'

interface UseIssuesOptions {
  /**
   * Languages the feed is narrowed to, resolved by the worker: the profile's
   * top languages for "All", or the single language picked in the filter.
   */
  languages?: string[]
  onMatchCreated?: (issueId: string) => void
}

interface UseIssuesResult {
  queue: IssueCard[]
  isLoading: boolean
  error: string | null
  /** Seconds until Kindred retries by itself, when GitHub is rate limiting. */
  rateLimitSeconds: number | null
  loadError: boolean
  recordSwipe: (issue: IssueCard, direction: 'right' | 'left') => void
  undoLast: () => void
  reload: () => void
  canUndo: boolean
}

const SAVE_ERROR = 'We could not save your decision. Your issue has been restored.'
const UNDO_ERROR = 'We could not undo that decision. Try again.'

/**
 * The Discover feed: one server-filtered, paginated query (React Query owns the
 * pages and the cache) plus swipe and undo mutations that update that cache
 * immediately, so a decision never waits on the network.
 */
export function useIssues({ languages = ['TypeScript'], onMatchCreated }: UseIssuesOptions = {}): UseIssuesResult {
  const queryClient = useQueryClient()
  const issuesQuery = useIssuesQuery(languages)
  const swipeMutation = useSwipeMutation()
  const undoMutation = useUndoMutation()

  const [lastSwiped, setLastSwiped] = useState<IssueCard | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const languagesKey = languages.join(',')

  const queue = flattenPages(issuesQuery.data, (page) => page.issues)

  // Changing the filter starts a new feed, so the undo history for the old one
  // no longer applies.
  useEffect(() => {
    setLastSwiped(null)
    setActionError(null)
  }, [languagesKey])

  // Keep a few cards ready so a swipe is never followed by a spinner.
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isError } = issuesQuery
  useEffect(() => {
    if (!isError && hasNextPage && !isFetchingNextPage && queue.length < 5) {
      void fetchNextPage()
    }
  }, [fetchNextPage, hasNextPage, isError, isFetchingNextPage, queue.length])

  const recordSwipe = useCallback((issue: IssueCard, direction: 'right' | 'left') => {
    setActionError(null)
    setLastSwiped(issue)
    swipeMutation.mutate(
      { issue, direction },
      {
        onSuccess: (result) => {
          if (result.matchCreated) onMatchCreated?.(issue.id)
        },
        onError: () => {
          setLastSwiped(null)
          setActionError(SAVE_ERROR)
        },
      },
    )
  }, [onMatchCreated, swipeMutation])

  const undoLast = useCallback(() => {
    const restored = lastSwiped
    if (!restored) return

    setActionError(null)
    undoMutation.mutate(undefined, {
      onSuccess: (result) => {
        if (result.issueId !== restored.id) return
        restoreIssueToFeed(queryClient, restored)
        setLastSwiped(null)
      },
      onError: () => setActionError(UNDO_ERROR),
    })
  }, [lastSwiped, queryClient, undoMutation])

  const reload = useCallback(() => {
    setActionError(null)
    void issuesQuery.refetch()
  }, [issuesQuery])

  const queryError = issuesQuery.error
  const rateLimitSeconds =
    queryError instanceof ApiError && queryError.status === 429 ? queryError.retryAfter : null
  const loadError = issuesQuery.isError

  return {
    queue,
    isLoading: issuesQuery.isPending,
    error: actionError ?? (queryError instanceof Error ? queryError.message : null),
    rateLimitSeconds,
    loadError,
    recordSwipe,
    undoLast,
    reload,
    canUndo: lastSwiped !== null && !undoMutation.isPending,
  }
}
