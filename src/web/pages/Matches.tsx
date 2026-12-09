import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Input } from '@ui-sdk/react/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { AppLayout } from '../components/AppLayout'
import { MatchList, type BlurbStatus } from '../components/MatchList'
import { useBlurbStatus } from '../context/BlurbStatusContext'
import { useMatchesQuery, useContributionsQuery, flattenPages } from '../api/queries'
import { useDeleteMatchMutation, useStartContributionMutation } from '../api/mutations'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import type { ContributionStatus } from '../../shared/types'

export function Matches() {
  const { blurbStatuses, startBlurb } = useBlurbStatus()
  const navigate = useNavigate()
  const [removeError, setRemoveError] = useState(false)
  const [startError, setStartError] = useState(false)
  const [query, setQuery] = useState('')
  const [languageFilter, setLanguageFilter] = useState('all')

  // The worker owns search and language filtering, so they apply to the whole
  // shortlist rather than to the page that happens to be loaded.
  const debouncedQuery = useDebouncedValue(query, 300)
  const matchesQuery = useMatchesQuery({
    q: debouncedQuery,
    language: languageFilter,
  })
  const contributionsQuery = useContributionsQuery()
  const deleteMatch = useDeleteMatchMutation()
  const startContribution = useStartContributionMutation()

  const matches = flattenPages(matchesQuery.data, (page) => page.matches)
  const firstPage = matchesQuery.data?.pages[0]
  const totalSaved = firstPage?.page?.total ?? matches.length
  const languages = firstPage?.facets?.languages ?? []
  const hasFilter = debouncedQuery.trim().length > 0 || languageFilter !== 'all'

  const tracked = useMemo(() => {
    const map: Record<string, ContributionStatus> = {}
    for (const item of flattenPages(contributionsQuery.data, (page) => page.contributions)) {
      map[item.issue.id] = item.status
    }
    return map
  }, [contributionsQuery.data])

  // Trigger plan generation for saved issues that have no blurb yet and no
  // status in the shared context (a swipe-started blurb must not be re-POSTed).
  useEffect(() => {
    for (const match of matches) {
      if (match.blurb === null && blurbStatuses[match.issue.id] === undefined) {
        startBlurb(match.issue.id)
      }
    }
  }, [matches, blurbStatuses, startBlurb])

  const effectiveStatuses = useMemo(() => {
    const map: Record<string, BlurbStatus> = {}
    for (const match of matches) {
      const contextStatus = blurbStatuses[match.issue.id]
      map[match.issue.id] = contextStatus ?? (match.blurb !== null ? 'done' : 'loading')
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
      deleteMatch.mutate(issueId, {
        onError: () => setRemoveError(true),
      })
    },
    [deleteMatch],
  )

  const handleStart = useCallback(
    (issueId: string) => {
      setStartError(false)
      void startContribution
        .mutateAsync(issueId)
        .then(() => navigate(`/contributions/${encodeURIComponent(issueId)}`))
        .catch(() => setStartError(true))
    },
    [navigate, startContribution],
  )

  const loadFailed = matchesQuery.isError && matches.length === 0
  const isLoading = matchesQuery.isPending

  return (
    <AppLayout section="Saved issues">
      {removeError && (
        <div role="alert" className="alert-banner">Could not remove this issue. It has been restored to your list.</div>
      )}
      {startError && (
        <div role="alert" className="alert-banner">Could not start this contribution. Please try again.</div>
      )}

      <section className="saved-intro">
        <div>
          <p className="overline">YOUR SHORTLIST</p>
          <h1>Saved issues</h1>
          <p>Issues you kept to come back to. Start exploring one to open its plan and checklist in your workspace.</p>
        </div>
        <div className="saved-stat">
          <strong>{String(totalSaved).padStart(2, '0')}</strong>
          <span>{totalSaved === 1 ? 'issue saved' : 'issues saved'}</span>
        </div>
      </section>

      {isLoading ? (
        <div className="loading-state" role="status">
          <span className="loading-mark" aria-hidden="true" />
          <p>Loading your saved issues…</p>
        </div>
      ) : loadFailed ? (
        <div className="empty-state" role="alert">
          <span className="empty-icon" aria-hidden="true">!</span>
          <h2>Your saved issues could not load.</h2>
          <p>Check your connection and try again.</p>
          <Button className="empty-state-action" onClick={() => void matchesQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : totalSaved === 0 && !hasFilter ? (
        <MatchList
          matches={matches}
          blurbStatuses={effectiveStatuses}
          trackedStatuses={tracked}
          onRemove={handleRemove}
          onStart={handleStart}
          onRetry={handleRetryBlurb}
        />
      ) : (
        <>
          <section className="first-steps" aria-labelledby="first-steps-heading">
            <div className="first-steps-intro">
              <h2 id="first-steps-heading">The first three moves</h2>
              <p>They work for almost any issue. Your workspace keeps a per-issue checklist once you start.</p>
            </div>
            <ol className="first-steps-list">
              <li>
                <span className="first-steps-number" aria-hidden="true">1</span>
                <span>Read the issue and its discussion, including any linked pull request.</span>
              </li>
              <li>
                <span className="first-steps-number" aria-hidden="true">2</span>
                <span>Fork the repository and run its test suite locally before changing anything.</span>
              </li>
              <li>
                <span className="first-steps-number" aria-hidden="true">3</span>
                <span>Find the test or component closest to the change, and follow its pattern.</span>
              </li>
            </ol>
          </section>

          <div className="tracker-toolbar">
            <div className="tracker-search">
              <Input
                type="search"
                aria-label="Search saved issues"
                placeholder="Search by issue, repository or language…"
                value={query}
                onValueChange={setQuery}
              />
            </div>
            {languages.length > 1 && (
              <Select
                items={[
                  { value: 'all', label: 'All languages' },
                  ...languages.map((item) => ({
                    value: item.name,
                    label: `${item.name} (${item.count})`,
                  })),
                ]}
                value={languageFilter}
                onValueChange={(next) => setLanguageFilter(typeof next === 'string' ? next : 'all')}
              >
                <SelectTrigger className="status-select saved-language-filter" aria-label="Filter by language">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent />
              </Select>
            )}
          </div>

          {matches.length === 0 ? (
            <div className="empty-saved">
              <span className="empty-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="10.8" cy="10.8" r="6.8" />
                  <path d="m16 16 4.5 4.5" />
                </svg>
              </span>
              <h2>No saved issues match that filter.</h2>
              <p>
                {query.trim().length > 0
                  ? `Nothing matched “${query.trim()}”. Try a different search or language.`
                  : 'Try a different language to see the rest of your shortlist.'}
              </p>
              <Button
                className="empty-state-action"
                onClick={() => { setQuery(''); setLanguageFilter('all') }}
              >
                Clear filters
              </Button>
            </div>
          ) : (
            <MatchList
              matches={matches}
              blurbStatuses={effectiveStatuses}
              trackedStatuses={tracked}
              layout="stacked"
              onRemove={handleRemove}
              onStart={handleStart}
              onRetry={handleRetryBlurb}
            />
          )}

          {matchesQuery.hasNextPage && (
            <div className="load-more">
              <Button
                className="load-more-button"
                disabled={matchesQuery.isFetchingNextPage}
                onClick={() => void matchesQuery.fetchNextPage()}
              >
                {matchesQuery.isFetchingNextPage
                  ? 'Loading…'
                  : `Load more (${matches.length} of ${totalSaved})`}
              </Button>
            </div>
          )}
        </>
      )}
    </AppLayout>
  )
}
