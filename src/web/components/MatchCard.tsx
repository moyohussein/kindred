import { Link } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { STATUS_LABELS } from '../lib/contributionStatus'
import type { ContributionStatus, Match } from '../../shared/types'
import { Badge } from './Badge'

interface MatchCardProps {
  match: Match
  blurbStatus: 'loading' | 'done' | 'error'
  /** Set when this issue is already tracked as a contribution. */
  trackedStatus?: ContributionStatus | null | undefined
  onRemove: () => void
  onStart?: (() => void) | undefined
  onRetry?: (() => void) | undefined
}

function formatSavedDate(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Saved issue'
  return `Saved ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date)}`
}

export function MatchCard({ match, blurbStatus, trackedStatus, onRemove, onStart, onRetry }: MatchCardProps) {
  const blurb = match.blurb
  const steps = match.steps ?? []

  return (
    <article className="match-card">
      <Button
        onClick={onRemove}
        aria-label={`Remove ${match.issue.repoFullName} from saved issues`}
        className="remove-match"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </Button>

      <div className="match-card-top">
        <span>{match.issue.repoFullName}</span>
        <span aria-hidden="true">·</span>
        <span>{formatSavedDate(match.savedAt)}</span>
        <span className="match-score" title="Profile fit score">{match.issue.score}</span>
      </div>

      <div className="match-card-main">
        <h2>{match.issue.title}</h2>

        <div className="match-badges">
          <span className="tag tag-language">{match.issue.language}</span>
          {match.issue.badges.map((badge) => <Badge key={badge} type={badge} />)}
        </div>

        {/* Only states the user can act on are shown here; a ready plan is the
            normal case, so it does not get a line of its own. */}
        {trackedStatus !== undefined && trackedStatus !== null ? (
          <p className="match-plan-status is-tracked">
            In your workspace · {STATUS_LABELS[trackedStatus]}
          </p>
        ) : blurbStatus === 'loading' ? (
          <p className="match-plan-status is-loading" aria-live="polite">
            Generating a contribution plan…
          </p>
        ) : blurb === null ? (
          <p className="match-plan-status is-error" aria-live="polite">
            No plan yet
          </p>
        ) : null}

        {blurb === null && blurbStatus === 'error' && onRetry !== undefined && (
          <Button onClick={onRetry} className="small-action plan-retry">
            Try generating again
          </Button>
        )}
      </div>

      <div className="match-actions">
        {trackedStatus !== undefined && trackedStatus !== null ? (
          <Link
            to={`/contributions/${encodeURIComponent(match.issue.id)}`}
            className="small-action primary"
          >
            Open workspace
          </Link>
        ) : (
          onStart !== undefined && (
            <Button onClick={onStart} className="small-action primary">
              Start exploring
            </Button>
          )
        )}
        <a href={match.issue.url} target="_blank" rel="noopener noreferrer" className="small-action">
          View on GitHub <span aria-hidden="true">↗</span>
        </a>
      </div>
    </article>
  )
}
