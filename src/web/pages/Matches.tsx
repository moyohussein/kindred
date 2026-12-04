import { useCallback, useEffect, useMemo, useState } from 'react'
import { AppLayout } from '../components/AppLayout'
import { MatchList, type BlurbStatus } from '../components/MatchList'
import { useBlurbStatus } from '../context/BlurbStatusContext'
import type { Match } from '../../shared/types'

interface MatchesResponse {
  matches: Match[]
}

interface ErrorResponse {
  error: string
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof (value as ErrorResponse).error === 'string'
  )
}

export function Matches() {
  const { blurbStatuses, blurbData, startBlurb } = useBlurbStatus()
  const [matches, setMatches] = useState<Match[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [removeError, setRemoveError] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const res = await fetch('/api/matches')
        if (!res.ok) throw new Error(`matches request failed with status ${res.status}`)
        const data: unknown = await res.json()
        if (
          typeof data !== 'object' ||
          data === null ||
          !Array.isArray((data as MatchesResponse).matches)
        ) {
          throw new Error('invalid matches response')
        }
        const list = (data as MatchesResponse).matches as Match[]
        if (cancelled) return
        setMatches(list)
        setFetchError(false)
      } catch {
        if (cancelled) return
        setFetchError(true)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  // Trigger blurb generation for server-loaded matches that have no blurb yet
  // and no status in the shared context (statuses started by a right swipe on
  // the Swipe page must not be re-POSTed here).
  useEffect(() => {
    for (const match of matches) {
      if (match.blurb === null && blurbStatuses[match.issue.id] === undefined) {
        startBlurb(match.issue.id)
      }
    }
  }, [matches, blurbStatuses, startBlurb])

  // When blurbs generated via the shared context arrive, merge them into the
  // local matches state so the cards render them. Also runs when `matches`
  // loads, so a blurb that resolved BEFORE navigating to this page is merged
  // on mount rather than leaving the card in a stuck state.
  useEffect(() => {
    const needsMerge = matches.some(
      (m) => m.blurb === null && blurbData[m.issue.id] !== undefined,
    )
    if (!needsMerge) return
    setMatches((prev) =>
      prev.map((m) => {
        const data = blurbData[m.issue.id]
        if (m.blurb === null && data !== undefined) {
          return { ...m, blurb: data.blurb, steps: data.steps }
        }
        return m
      }),
    )
  }, [matches, blurbData])

  const effectiveStatuses = useMemo(() => {
    const map: Record<string, BlurbStatus> = {}
    for (const match of matches) {
      const contextStatus = blurbStatuses[match.issue.id]
      if (contextStatus !== undefined) {
        map[match.issue.id] = contextStatus
      } else {
        map[match.issue.id] = match.blurb !== null ? 'done' : 'loading'
      }
    }
    return map
  }, [matches, blurbStatuses])

  const handleRetryBlurb = useCallback(
    (issueId: string) => {
      // startBlurb resets the status to 'loading' and re-POSTs; the route
      // returns the saved template blurb (or regenerates one), so the card
      // recovers without a manual refresh.
      startBlurb(issueId)
    },
    [startBlurb],
  )

  const handleRemove = useCallback(
    (issueId: string) => {
      setRemoveError(false)
      const removed = matches.find((m) => m.issue.id === issueId)
      setMatches((prev) => prev.filter((m) => m.issue.id !== issueId))

      fetch(`/api/matches/${encodeURIComponent(issueId)}`, { method: 'DELETE' })
        .then(async (res) => {
          if (!res.ok) {
            let reason = `delete failed with status ${res.status}`
            try {
              const data: unknown = await res.json()
              if (isErrorResponse(data)) reason = data.error
            } catch {
              // no body — keep the status-based reason
            }
            throw new Error(reason)
          }
        })
        .then(() => {
          window.dispatchEvent(new Event('kindred:matches-updated'))
        })
        .catch(() => {
          if (removed !== undefined) {
            setMatches((prev) => [removed, ...prev])
          }
          setRemoveError(true)
        })
    },
    [matches],
  )

  return (
    <AppLayout section="Saved issues">
      {removeError && (
        <div role="alert" className="alert-banner">Could not remove this issue. It has been restored to your list.</div>
      )}

      <section className="saved-intro">
        <div>
          <p className="overline">YOUR SHORTLIST</p>
          <h1>Saved issues</h1>
          <p>Keep track of the open-source work you want to take further. Each issue includes a practical contribution plan.</p>
        </div>
        <div className="saved-stat">
          <strong>{String(matches.length).padStart(2, '0')}</strong>
          <span>{matches.length === 1 ? 'issue saved' : 'issues saved'}</span>
        </div>
      </section>

      {isLoading ? (
        <div className="loading-state" role="status">
          <span className="loading-mark" aria-hidden="true" />
          <p>Loading your saved issues…</p>
        </div>
      ) : fetchError ? (
        <div className="empty-state" role="alert">
          <span className="empty-icon" aria-hidden="true">!</span>
          <h2>Your saved issues could not load.</h2>
          <p>Check your connection and try again.</p>
          <button type="button" className="empty-state-action" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      ) : (
        <MatchList
          matches={matches}
          blurbStatuses={effectiveStatuses}
          onRemove={handleRemove}
          onRetry={handleRetryBlurb}
        />
      )}
    </AppLayout>
  )
}
