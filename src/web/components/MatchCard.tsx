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

type PlanPhase = 'tracked' | 'loading' | 'missing' | 'missing-retry' | 'ready'

interface PlanStatus {
  message: string
  tone: 'is-tracked' | 'is-loading' | 'is-error'
  canRetry: boolean
}

/**
 * One decision about what the plan area shows. These used to be separate
 * conditions in the markup, which made it easy for two of them to be true at
 * the same time.
 */
function resolvePlanPhase(
  trackedStatus: ContributionStatus | null | undefined,
  blurbStatus: MatchCardProps['blurbStatus'],
  hasBlurb: boolean,
  canRetry: boolean,
): PlanPhase {
  if (trackedStatus !== undefined && trackedStatus !== null) return 'tracked'
  if (blurbStatus === 'loading') return 'loading'
  if (hasBlurb) return 'ready'
  return canRetry ? 'missing-retry' : 'missing'
}

const PLAN_INACTIVE = { canRetry: false } as const

function planStatusFor(phase: PlanPhase): PlanStatus | null {
  switch (phase) {
    case 'tracked':
      return { message: 'In your workspace', tone: 'is-tracked', ...PLAN_INACTIVE }
    case 'loading':
      return { message: 'Generating a contribution plan\u2026', tone: 'is-loading', ...PLAN_INACTIVE }
    case 'missing':
      return { message: 'No plan yet', tone: 'is-error', ...PLAN_INACTIVE }
    case 'missing-retry':
      return { message: 'No plan yet', tone: 'is-error', canRetry: true }
    case 'ready':
      return null
  }
}

function formatSavedDate(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Saved issue'
  return `Saved ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date)}`
}

export function MatchCard({ match, blurbStatus, trackedStatus, onRemove, onStart, onRetry }: MatchCardProps) {
  const blurb = match.blurb
  const steps = match.steps ?? []
  const phase = resolvePlanPhase(trackedStatus, blurbStatus, blurb !== null, onRetry !== undefined)
  const planStatus = planStatusFor(phase)
  const statusMessage = phase === 'tracked' && trackedStatus !== undefined && trackedStatus !== null
    ? `In your workspace \u00b7 ${STATUS_LABELS[trackedStatus]}`
    : planStatus?.message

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
        {planStatus !== null && (
          <p
            className={`match-plan-status ${planStatus.tone}`}
            aria-live={phase === 'tracked' ? undefined : 'polite'}
          >
            {statusMessage}
          </p>
        )}

        {planStatus?.canRetry === true && onRetry !== undefined && (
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
