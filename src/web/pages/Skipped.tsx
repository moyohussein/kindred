import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { AppLayout } from '../components/AppLayout'
import { Badge } from '../components/Badge'
import { flattenPages, useSkippedQuery } from '../api/queries'
import { useRestoreSkippedMutation } from '../api/mutations'

function formatDay(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'recently'
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date)
}

export function Skipped() {
  const [restoreError, setRestoreError] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const skippedQuery = useSkippedQuery()
  const restoreMutation = useRestoreSkippedMutation()

  const skipped = flattenPages(skippedQuery.data, (page) => page.skipped)
  const total = skippedQuery.data?.pages[0]?.page?.total ?? skipped.length

  const restore = useCallback(
    (issueId: string, title: string) => {
      setRestoreError(false)
      restoreMutation.mutate(issueId, {
        onSuccess: () => setAnnouncement(`${title} will appear in Discover again.`),
        onError: () => setRestoreError(true),
      })
    },
    [restoreMutation],
  )

  return (
    <AppLayout section="Skipped">
      <div aria-live="polite" className="sr-only">{announcement}</div>

      {restoreError && (
        <div role="alert" className="alert-banner">
          That issue could not be restored. It has been put back in your skipped list.
        </div>
      )}

      <section className="saved-intro">
        <div>
          <p className="overline">HISTORY</p>
          <h1>Skipped issues</h1>
          <p>Everything you passed on. Restore an issue to see it in Discover again.</p>
        </div>
        <div className="saved-stat">
          <strong>{String(total).padStart(2, '0')}</strong>
          <span>{total === 1 ? 'issue skipped' : 'issues skipped'}</span>
        </div>
      </section>

      {skippedQuery.isPending ? (
        <div className="loading-state" role="status">
          <span className="loading-mark" aria-hidden="true" />
          <p>Loading your skipped issues…</p>
        </div>
      ) : skippedQuery.isError && skipped.length === 0 ? (
        <div className="empty-state" role="alert">
          <span className="empty-icon" aria-hidden="true">!</span>
          <h2>Your skipped issues could not load.</h2>
          <p>Check your connection and try again.</p>
          <Button className="empty-state-action" onClick={() => void skippedQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : skipped.length === 0 ? (
        <div className="empty-saved">
          <span className="empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </span>
          <h2>Nothing skipped yet.</h2>
          <p>Issues you pass on in Discover are kept here so you can find them again.</p>
          <Link to="/swipe" className="empty-state-action no-underline">Go to Discover</Link>
        </div>
      ) : (
        <>
          <div className="saved-list">
            {skipped.map(({ issue, skippedAt }) => (
              <article className="match-card" key={issue.id}>
                <div className="match-card-top">
                  <span>{issue.repoFullName}</span>
                  <span aria-hidden="true">·</span>
                  <span>Passed {formatDay(skippedAt)}</span>
                </div>

                <h2>{issue.title}</h2>

                <div className="match-badges">
                  <span className="tag tag-language">{issue.language}</span>
                  {issue.badges.map((badge) => <Badge key={badge} type={badge} />)}
                </div>

                <div className="match-actions">
                  <Button
                    className="small-action primary"
                    onClick={() => restore(issue.id, issue.title)}
                  >
                    Restore to Discover
                  </Button>
                  <a
                    href={issue.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="small-action"
                  >
                    View on GitHub <span aria-hidden="true">↗</span>
                  </a>
                </div>
              </article>
            ))}
          </div>

          {skippedQuery.hasNextPage && (
            <div className="load-more">
              <Button
                className="load-more-button"
                disabled={skippedQuery.isFetchingNextPage}
                onClick={() => void skippedQuery.fetchNextPage()}
              >
                {skippedQuery.isFetchingNextPage
                  ? 'Loading…'
                  : `Load more (${skipped.length} of ${total})`}
              </Button>
            </div>
          )}
        </>
      )}
    </AppLayout>
  )
}
