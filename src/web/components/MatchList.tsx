import { Link } from 'react-router-dom'
import type { ContributionStatus, Match } from '../../shared/types'
import { MatchCard } from './MatchCard'

export type BlurbStatus = 'loading' | 'done' | 'error'

interface MatchListProps {
  matches: Match[]
  blurbStatuses: Record<string, BlurbStatus>
  trackedStatuses: Record<string, ContributionStatus>
  /** 'stacked' gives every card the full content width, one per row. */
  layout?: 'grid' | 'stacked'
  onRemove: (issueId: string) => void
  onStart?: ((issueId: string) => void) | undefined
  onRetry?: ((issueId: string) => void) | undefined
}

export function MatchList({
  matches,
  blurbStatuses,
  trackedStatuses,
  layout = 'grid',
  onRemove,
  onStart,
  onRetry,
}: MatchListProps) {
  if (matches.length === 0) {
    return (
      <div className="empty-saved">
        <span className="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-3.8L6 21V4.8Z" />
          </svg>
        </span>
        <h2>No saved issues yet.</h2>
        <p>Browse the recommendations and keep the issues you want to contribute to.</p>
        <Link to="/swipe" className="empty-state-action no-underline">Explore recommendations</Link>
      </div>
    )
  }

  return (
    <div className={`saved-list${layout === 'stacked' ? ' saved-list-stacked' : ''}`}>
      {matches.map((match) => (
        <MatchCard
          key={match.issue.id}
          match={match}
          blurbStatus={blurbStatuses[match.issue.id] ?? (match.blurb ? 'done' : 'error')}
          trackedStatus={trackedStatuses[match.issue.id] ?? null}
          onRemove={() => onRemove(match.issue.id)}
          onStart={onStart !== undefined ? () => onStart(match.issue.id) : undefined}
          onRetry={onRetry !== undefined ? () => onRetry(match.issue.id) : undefined}
        />
      ))}
    </div>
  )
}
