import { useEffect, useRef, useState } from 'react'
import type { Match } from '../../shared/types'
import { Badge } from './Badge'

interface MatchCardProps {
  match: Match
  blurbStatus: 'loading' | 'done' | 'error'
  onRemove: () => void
  onRetry?: (() => void) | undefined
}

function formatSavedDate(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Saved issue'
  return `Saved ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date)}`
}

export function MatchCard({ match, blurbStatus, onRemove, onRetry }: MatchCardProps) {
  const [copied, setCopied] = useState(false)
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const blurb = match.blurb
  const steps = match.steps ?? []

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) clearTimeout(copyTimeoutRef.current)
    }
  }, [])

  const handleCopy = async (): Promise<void> => {
    if (blurb === null) return
    const planText = `${blurb}\n\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}`
    try {
      await navigator.clipboard.writeText(planText)
      setCopied(true)
      if (copyTimeoutRef.current !== null) clearTimeout(copyTimeoutRef.current)
      copyTimeoutRef.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <article className="match-card">
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${match.issue.repoFullName} from saved issues`}
        className="remove-match"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>

      <div className="match-card-top">
        <span>{match.issue.repoFullName}</span>
        <span aria-hidden="true">·</span>
        <span>{formatSavedDate(match.savedAt)}</span>
      </div>

      <h2>{match.issue.title}</h2>

      <div className="match-badges">
        <span className="tag tag-language">{match.issue.language}</span>
        {match.issue.badges.map((badge) => <Badge key={badge} type={badge} />)}
      </div>

      <div className="match-plan">
        <div className="match-plan-label">Contribution plan</div>
        {blurbStatus === 'loading' ? (
          <div className="plan-loading" role="status" aria-label="Generating contribution plan" aria-live="polite">
            <span className="skeleton-line" />
            <span className="skeleton-line" />
            <span className="skeleton-line" />
          </div>
        ) : blurb !== null ? (
          <>
            {blurbStatus === 'error' && <p className="plan-status">A saved starter plan is shown. The latest plan refresh did not complete.</p>}
            <p className="match-plan-copy">{blurb}</p>
            {steps.length > 0 && (
              <ol className="match-steps">
                {steps.map((step, index) => <li key={`${match.issue.id}-${step}`}>{step}</li>)}
              </ol>
            )}
          </>
        ) : (
          <>
            <p className="plan-status error">A contribution plan is not available yet.</p>
            {onRetry !== undefined && (
              <button type="button" onClick={onRetry} className="small-action primary">
                Try generating again
              </button>
            )}
          </>
        )}
      </div>

      <div className="match-actions">
        <button type="button" onClick={() => void handleCopy()} disabled={blurb === null} className="small-action primary">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
          </svg>
          {copied ? 'Copied' : 'Copy plan'}
        </button>
        <a href={match.issue.url} target="_blank" rel="noopener noreferrer" className="small-action">
          View on GitHub <span aria-hidden="true">↗</span>
        </a>
      </div>
    </article>
  )
}
