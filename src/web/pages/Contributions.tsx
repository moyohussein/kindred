import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Input } from '@ui-sdk/react/input'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { AppLayout } from '../components/AppLayout'
import { Badge } from '../components/Badge'
import { STATUS_LABELS, STATUS_ORDER } from '../lib/contributionStatus'
import { flattenPages, useContributionsQuery } from '../api/queries'
import { useContributionStatusMutation } from '../api/mutations'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import type { ContributionStatus } from '../../shared/types'

const FILTER_OPTIONS: Array<{ value: 'all' | ContributionStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'exploring', label: 'Exploring' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'pr_submitted', label: 'PR submitted' },
  { value: 'merged', label: 'Merged' },
  { value: 'not_pursuing', label: 'Not pursuing' },
]

function formatDay(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'recently'
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date)
}

export function Contributions() {
  const [updateError, setUpdateError] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | ContributionStatus>('all')

  // Search and status filtering run in the worker, so the groups describe the
  // whole tracker and not just the rows loaded so far.
  const debouncedQuery = useDebouncedValue(query, 300)
  const contributionsQuery = useContributionsQuery({ q: debouncedQuery, status: filter })
  const statusMutation = useContributionStatusMutation()

  const contributions = flattenPages(contributionsQuery.data, (page) => page.contributions)
  const total = contributionsQuery.data?.pages[0]?.page?.total ?? contributions.length
  const hasFilter = debouncedQuery.trim().length > 0 || filter !== 'all'

  const setStatus = useCallback(
    (issueId: string, status: ContributionStatus) => {
      setUpdateError(false)
      statusMutation.mutate(
        { issueId, status },
        { onError: () => setUpdateError(true) },
      )
    },
    [statusMutation],
  )

  const groups = useMemo(
    () =>
      STATUS_ORDER.map((status) => ({
        status,
        items: contributions.filter((item) => item.status === status),
      })).filter((group) => group.items.length > 0),
    [contributions],
  )

  return (
    <AppLayout section="My contributions">
      {updateError && (
        <div role="alert" className="alert-banner">
          That change could not be saved. Your contribution list has been left as it was.
        </div>
      )}

      <section className="saved-intro">
        <div>
          <p className="overline">YOUR WORK</p>
          <h1>My contributions</h1>
          <p>Every issue you are pursuing, from first exploration to a merged pull request.</p>
        </div>
        <div className="saved-stat">
          <strong>{String(total).padStart(2, '0')}</strong>
          <span>{total === 1 ? 'contribution tracked' : 'contributions tracked'}</span>
        </div>
      </section>

      {contributionsQuery.isPending ? (
        <div className="loading-state" role="status">
          <span className="loading-mark" aria-hidden="true" />
          <p>Loading your contributions…</p>
        </div>
      ) : contributionsQuery.isError && contributions.length === 0 ? (
        <div className="empty-state" role="alert">
          <span className="empty-icon" aria-hidden="true">!</span>
          <h2>Your contributions could not load.</h2>
          <p>Check your connection and try again.</p>
          <Button className="empty-state-action" onClick={() => void contributionsQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : total === 0 && !hasFilter ? (
        <div className="empty-saved">
          <span className="empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 6h16M4 12h10M4 18h7" />
            </svg>
          </span>
          <h2>Nothing tracked yet.</h2>
          <p>Start exploring a saved issue and it will appear here.</p>
          <Link to="/matches" className="empty-state-action no-underline">Go to saved issues</Link>
        </div>
      ) : (
        <>
          <div className="tracker-toolbar">
            <div className="tracker-search">
              <Input
                type="search"
                aria-label="Search contributions"
                placeholder="Search by issue, repository or language…"
                value={query}
                onValueChange={setQuery}
              />
            </div>
            <SegmentedControl
              aria-label="Filter by status"
              value={filter}
              onValueChange={(next) => setFilter((next as 'all' | ContributionStatus) ?? 'all')}
            >
              <SegmentedControlIndicator />
              {FILTER_OPTIONS.map((option) => (
                <SegmentedControlItem
                  key={option.value}
                  value={option.value}
                  className="tracker-filter"
                >
                  {option.label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </div>

          {groups.length === 0 ? (
            <div className="empty-saved">
              <span className="empty-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="10.8" cy="10.8" r="6.8" />
                  <path d="m16 16 4.5 4.5" />
                </svg>
              </span>
              <h2>No contributions match that filter.</h2>
              <p>
                {query.trim().length > 0
                  ? `Nothing matched “${query.trim()}”. Try a different search or filter.`
                  : 'Try another status filter to see the rest of your work.'}
              </p>
              <Button
                className="empty-state-action"
                onClick={() => { setQuery(''); setFilter('all') }}
              >
                Clear filters
              </Button>
            </div>
          ) : (
            groups.map((group) => (
              <section className="contribution-group" key={group.status} aria-labelledby={`group-${group.status}`}>
                <header className="contribution-group-head">
                  <h2 id={`group-${group.status}`}>{STATUS_LABELS[group.status]}</h2>
                  <span className="contribution-group-count">{group.items.length}</span>
                </header>

                <ul className="tracker-list">
                  {group.items.map((item) => {
                    const total = item.stepsTotal ?? 0
                    const done = item.stepsDone ?? 0
                    const percent = total === 0 ? 0 : Math.round((done / total) * 100)
                    return (
                      <li className="tracker-row" key={item.issue.id}>
                        <div className="tracker-row-main">
                          <Link
                            to={`/contributions/${encodeURIComponent(item.issue.id)}`}
                            className="tracker-title"
                          >
                            {item.issue.title}
                          </Link>
                          <p className="tracker-meta">
                            <span>{item.issue.repoFullName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.issue.language}</span>
                            <span aria-hidden="true">·</span>
                            <span>Updated {formatDay(item.updatedAt)}</span>
                            {item.pullRequestUrl !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <a
                                  className="tracker-pr"
                                  href={item.pullRequestUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  Pull request ↗
                                </a>
                              </>
                            )}
                          </p>
                          <div className="tracker-tags">
                            {item.issue.badges.map((badge) => <Badge key={badge} type={badge} />)}
                          </div>
                        </div>

                        <div className="tracker-progress">
                          <span className="tracker-progress-text">
                            {total === 0 ? 'No steps' : `${done}/${total} steps`}
                          </span>
                          <span
                            className="tracker-progress-track"
                            role="progressbar"
                            aria-valuenow={percent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`Checklist progress for ${item.issue.title}`}
                          >
                            <span style={{ width: `${percent}%` }} />
                          </span>
                        </div>

                        <div className="tracker-actions">
                          <Select
                            items={STATUS_ORDER.slice().reverse().map((status) => ({
                              value: status,
                              label: STATUS_LABELS[status],
                            }))}
                            value={item.status}
                            onValueChange={(next) => {
                              if (typeof next === 'string') void setStatus(item.issue.id, next as ContributionStatus)
                            }}
                          >
                            <SelectTrigger
                              className="status-select tracker-status"
                              aria-label={`Status for ${item.issue.title}`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent />
                          </Select>
                          <Link
                            to={`/contributions/${encodeURIComponent(item.issue.id)}`}
                            className="small-action primary"
                          >
                            Open
                          </Link>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))
          )}

          {contributionsQuery.hasNextPage && (
            <div className="load-more">
              <Button
                className="load-more-button"
                disabled={contributionsQuery.isFetchingNextPage}
                onClick={() => void contributionsQuery.fetchNextPage()}
              >
                {contributionsQuery.isFetchingNextPage
                  ? 'Loading…'
                  : `Load more (${contributions.length} of ${total})`}
              </Button>
            </div>
          )}
        </>
      )}
    </AppLayout>
  )
}
