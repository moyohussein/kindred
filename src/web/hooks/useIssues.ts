import { useState, useEffect, useRef, useCallback } from 'react'
import type { IssueCard, IssuesResponse } from '../../shared/types'

interface UseIssuesOptions {
  languages?: string[]
  onMatchCreated?: (issueId: string) => void
}

interface UseIssuesResult {
  queue: IssueCard[]
  isLoading: boolean
  error: string | null
  loadError: boolean
  recordSwipe: (issue: IssueCard, direction: 'right' | 'left') => void
  undoLast: () => void
  reload: () => void
  canUndo: boolean
}

interface SwipeResponse {
  ok: boolean
  matchCreated: boolean
}

export function useIssues({
  languages = ['TypeScript'],
  onMatchCreated,
}: UseIssuesOptions = {}): UseIssuesResult {
  const [queue, setQueue] = useState<IssueCard[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [isLoading, setIsLoading] = useState(true)
  const [isFetching, setIsFetching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const fetchingRef = useRef(false)
  const swipedIds = useRef<Set<string>>(new Set())
  const lastSwiped = useRef<IssueCard | null>(null)
  const languagesKey = languages.join(',')

  const fetchPage = useCallback(async (pageNumber: number) => {
    if (fetchingRef.current) return
    fetchingRef.current = true
    setIsFetching(true)

    try {
      const langParam = languagesKey.split(',').map((language) => encodeURIComponent(language)).join(',')
      const response = await fetch(`/api/issues?lang=${langParam}&page=${pageNumber}`)
      if (!response.ok) throw new Error(`Failed to fetch issues: ${response.status}`)

      const data = await response.json() as IssuesResponse
      const fresh = data.issues.filter((issue) => !swipedIds.current.has(issue.id))
      setQueue((previous) => {
        const existing = new Set(previous.map((issue) => issue.id))
        return [...previous, ...fresh.filter((issue) => !existing.has(issue.id))]
      })
      setHasMore(data.nextPage !== null)
      if (data.nextPage !== null) setPage(data.nextPage)
      setError(null)
      setLoadError(false)
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : 'Failed to load issues')
      setLoadError(true)
    } finally {
      fetchingRef.current = false
      setIsFetching(false)
      setIsLoading(false)
    }
  }, [languagesKey])

  useEffect(() => {
    setQueue([])
    setPage(1)
    setHasMore(true)
    setIsLoading(true)
    setError(null)
    setLoadError(false)
    void fetchPage(1)
  }, [fetchPage])

  useEffect(() => {
    if (!isLoading && !loadError && queue.length < 5 && hasMore && !isFetching) {
      void fetchPage(page)
    }
  }, [fetchPage, hasMore, isFetching, isLoading, loadError, page, queue.length])

  const recordSwipe = useCallback((issue: IssueCard, direction: 'right' | 'left') => {
    setQueue((previous) => previous.filter((item) => item.id !== issue.id))
    swipedIds.current.add(issue.id)
    lastSwiped.current = issue
    setCanUndo(true)
    setError(null)

    void (async () => {
      try {
        const response = await fetch('/api/swipes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ issue, direction }),
        })
        if (!response.ok) throw new Error(`Swipe failed: ${response.status}`)

        const data: unknown = await response.json()
        if (
          typeof data !== 'object' ||
          data === null ||
          typeof (data as SwipeResponse).ok !== 'boolean' ||
          typeof (data as SwipeResponse).matchCreated !== 'boolean'
        ) {
          throw new Error('Invalid swipe response')
        }
        const result = data as SwipeResponse
        if (result.matchCreated) {
          onMatchCreated?.(issue.id)
          window.dispatchEvent(new Event('kindred:matches-updated'))
        }
      } catch (swipeError) {
        swipedIds.current.delete(issue.id)
        if (lastSwiped.current?.id === issue.id) {
          lastSwiped.current = null
          setCanUndo(false)
        }
        setQueue((previous) => [issue, ...previous])
        setError(swipeError instanceof Error ? swipeError.message : 'Failed to record swipe')
        setLoadError(false)
      }
    })()
  }, [onMatchCreated])

  const undoLast = useCallback(() => {
    const restored = lastSwiped.current
    if (!restored) return

    void (async () => {
      try {
        const response = await fetch('/api/swipes/last', { method: 'DELETE' })
        if (!response.ok) throw new Error(`Undo failed: ${response.status}`)
        const data = await response.json() as { ok: boolean; issueId: string | null }
        if (data.ok && data.issueId === restored.id) {
          swipedIds.current.delete(restored.id)
          setQueue((previous) => [restored, ...previous])
          lastSwiped.current = null
          setCanUndo(false)
          window.dispatchEvent(new Event('kindred:matches-updated'))
        }
      } catch (undoError) {
        setError(undoError instanceof Error ? undoError.message : 'Failed to undo swipe')
        setLoadError(false)
      }
    })()
  }, [])

  const reload = useCallback(() => {
    if (fetchingRef.current) return
    setQueue([])
    setPage(1)
    setHasMore(true)
    setIsLoading(true)
    setError(null)
    setLoadError(false)
    void fetchPage(1)
  }, [fetchPage])

  return { queue, isLoading: isLoading || (queue.length === 0 && isFetching), error, loadError, recordSwipe, undoLast, reload, canUndo }
}
