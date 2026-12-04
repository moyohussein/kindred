import { useMemo, useRef, useEffect, useState } from 'react'
import { AppLayout } from '../components/AppLayout'
import { SwipeDeck, type SwipeDeckHandle } from '../components/SwipeDeck'
import { EmptyState } from '../components/EmptyState'
import { useIssues } from '../hooks/useIssues'
import { useAuth } from '../hooks/useAuth'
import { useBlurbStatus } from '../context/BlurbStatusContext'
import type { IssueCard } from '../../shared/types'

function daysSince(value: string): number | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000))
}

export function Swipe() {
  const deckRef = useRef<SwipeDeckHandle | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [language, setLanguage] = useState('All')
  const { user } = useAuth()
  const { startBlurb } = useBlurbStatus()

  const languages = useMemo(() => {
    const names = user?.languages.slice(0, 3).map((item) => item.name) ?? []
    return names.length > 0 ? names : ['TypeScript']
  }, [user])

  const languageOptions = useMemo(() => ['All', ...languages], [languages])
  const { queue, isLoading, error, loadError, recordSwipe, undoLast, reload, canUndo } = useIssues({
    languages,
    onMatchCreated: startBlurb,
  })

  const visibleQueue = useMemo(
    () => language === 'All' ? queue : queue.filter((issue) => issue.language === language),
    [language, queue],
  )
  const activeIssue = visibleQueue[0]
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const matchReasons = useMemo(() => {
    if (!activeIssue) return []
    const reasons: string[] = []
    if (languages.some((item) => item.toLowerCase() === activeIssue.language.toLowerCase())) {
      reasons.push(`${activeIssue.language} appears in your top GitHub languages.`)
    }
    if (activeIssue.labels.some((label) => label.toLowerCase() === 'good first issue')) {
      reasons.push('The project marked this as a good first issue.')
    } else if (activeIssue.labels.some((label) => label.toLowerCase() === 'help wanted')) {
      reasons.push('The project has asked for help with this issue.')
    }
    if (!activeIssue.assigned) reasons.push('No contributor is assigned yet.')
    const updated = daysSince(activeIssue.updatedAt)
    if (updated !== null && updated <= 30) reasons.push('The issue has seen activity in the last 30 days.')
    return reasons.slice(0, 4)
  }, [activeIssue, languages])

  function handleSwipe(issue: IssueCard, direction: 'right' | 'left') {
    recordSwipe(issue, direction)
    setAnnouncement(direction === 'right' ? `Saved ${issue.title}` : `Skipped ${issue.title}`)
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) {
        return
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        deckRef.current?.triggerSwipe('right')
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        deckRef.current?.triggerSwipe('left')
      }
      if (event.key === 'z' || event.key === 'Z') undoLast()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [undoLast])

  const topLanguage = user?.languages[0]?.name ?? 'your skills'
  const maxWeight = Math.max(1, ...((user?.languages ?? []).slice(0, 3).map((item) => item.weight)))

  return (
    <AppLayout section="Discover">
      <div aria-live="polite" className="sr-only">{announcement}</div>

      <section className="page-intro">
        <div>
          <p className="overline">YOUR NEXT CONTRIBUTION</p>
          <h1>Open-source work that <em>fits your skills.</em></h1>
          <p className="intro-copy">
            Review issues matched to the languages in your GitHub profile. Save the ones worth exploring and skip the rest.
          </p>
        </div>
        <div className="feed-total" aria-label={`${visibleQueue.length} issues remaining in this view`}>
          <strong>{String(visibleQueue.length).padStart(2, '0')}</strong>
          <span>issues in your<br />current feed</span>
        </div>
      </section>

      <div className="filter-row">
        <div className="filter-group" role="group" aria-label="Filter issues by language">
          <span className="filter-label">LANGUAGE</span>
          {languageOptions.map((option) => (
            <button
              type="button"
              className="filter-chip"
              key={option}
              aria-pressed={language === option}
              onClick={() => setLanguage(option)}
            >
              {option}
            </button>
          ))}
        </div>
        <div className="sort-note">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m12 3 2.5 5.5 6 .8-4.4 4.2 1.1 6-5.2-2.8-5.2 2.8 1.1-6-4.4-4.2 6-.8L12 3Z" />
          </svg>
          Ranked by profile fit
        </div>
      </div>

      {error !== null && !loadError && (
        <div role="alert" className="alert-banner">We could not save your decision. Your issue has been restored.</div>
      )}

      {isLoading ? (
        <div className="loading-state" role="status">
          <span className="loading-mark" aria-hidden="true" />
          <p>Finding issues that fit your profile…</p>
        </div>
      ) : error !== null && loadError && queue.length === 0 ? (
        <div className="empty-state" role="alert">
          <span className="empty-icon" aria-hidden="true">!</span>
          <h2>We could not load your recommendations.</h2>
          <p>There was a problem reaching GitHub. Try loading the feed again.</p>
          <button type="button" className="empty-state-action" onClick={reload}>Try again</button>
        </div>
      ) : visibleQueue.length === 0 ? (
        <EmptyState
          activeLanguage={language}
          languages={languageOptions}
          onLanguageChange={setLanguage}
        />
      ) : (
        <div className="discovery-layout">
          <aside className="rail-stack profile-rail" aria-label="Profile summary">
            <section className="rail-card">
              <div className="rail-card-heading">
                <span>Your profile</span>
                <span className="rail-symbol" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.7-3.5 3.1-5.3 7-5.3s6.3 1.8 7 5.3" /></svg>
                </span>
              </div>
              <p className="rail-highlight">Top language</p>
              <p className="rail-strong">{topLanguage}</p>
              <p className="rail-description">Your public repository activity helps rank issues by familiarity.</p>
              {(user?.languages ?? []).slice(0, 3).map((item) => (
                <div key={item.name}>
                  <div className="skill-row"><span>{item.name}</span><strong>{Math.round((item.weight / maxWeight) * 100)}%</strong></div>
                  <div className="skill-track"><span style={{ width: `${Math.max(5, (item.weight / maxWeight) * 100)}%` }} /></div>
                </div>
              ))}
              {(!user?.languages || user.languages.length === 0) && (
                <p className="profile-empty-copy">Language details are not available for this profile yet.</p>
              )}
              <p className="rail-description">Bars show each language relative to your top repository language.</p>
            </section>
            <section className="tip-card">
              <span className="overline">A GOOD REVIEW HABIT</span>
              <p>Read the issue thread before you commit to a solution. Maintainer context matters.</p>
              <small>Start with the issue description and recent comments.</small>
            </section>
          </aside>

          <section className="deck-column" aria-label="Issue recommendations">
            <div className="deck-topline">
              <span className="deck-count">RECOMMENDATIONS</span>
              <span className="progress-text">{visibleQueue.length} remaining</span>
            </div>
            <SwipeDeck
              ref={deckRef}
              cards={visibleQueue}
              onSwipe={handleSwipe}
              prefersReducedMotion={prefersReducedMotion}
            />
            <div className="swipe-actions">
              <button
                type="button"
                className="action-button skip"
                onClick={() => deckRef.current?.triggerSwipe('left')}
                aria-label="Pass on this issue"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
                Pass
              </button>
              <button
                type="button"
                className="action-button undo"
                onClick={undoLast}
                disabled={!canUndo}
                aria-label="Undo last decision"
                title="Undo last decision (Z)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 14 4 9l5-5M4 9h9a7 7 0 1 1-6.5 9.6" />
                </svg>
              </button>
              <button
                type="button"
                className="action-button save"
                onClick={() => deckRef.current?.triggerSwipe('right')}
                aria-label="Save this issue"
              >
                Save issue
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-3.8L6 21V4.8Z" />
                </svg>
              </button>
            </div>
            <p className="swipe-footnote"><span>Drag the card</span> or use the arrow keys to make a decision.</p>
          </section>

          <aside className="rail-stack insight-rail" aria-label="Issue insights">
            <section className="rail-card">
              <div className="rail-card-heading">
                <span>Match strength</span>
                <span className="rail-symbol" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 18V9m8 9V5m8 13v-6" /></svg>
                </span>
              </div>
              <div className="fit-score-large">{activeIssue?.score ?? '—'}<span>/ 100 fit</span></div>
              <p className="rail-description">The score reflects language fit, issue labels, recent activity, assignment status, and description detail.</p>
              <ul className="match-signal-list">
                {matchReasons.map((reason) => (
                  <li key={reason}><span className="check-mark">✓</span><span>{reason}</span></li>
                ))}
                {matchReasons.length === 0 && <li><span className="check-mark">✓</span><span>Review the issue details to assess the project fit.</span></li>}
              </ul>
            </section>
            <section className="first-step">
              <span className="overline">BEFORE YOU START</span>
              <p>Check the project’s contribution guide and recent discussion before opening a pull request.</p>
            </section>
          </aside>
        </div>
      )}
    </AppLayout>
  )
}
