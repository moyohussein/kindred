import { useMemo, useRef, useEffect, useState } from 'react'
import { Button } from '@ui-sdk/react/button'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import { AppLayout } from '../components/AppLayout'
import { SwipeDeck, type SwipeDeckHandle } from '../components/SwipeDeck'
import { EmptyState } from '../components/EmptyState'
import { useIssues } from '../hooks/useIssues'
import { useAuth } from '../hooks/useAuth'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import { useBlurbStatus } from '../context/BlurbStatusContext'
import type { IssueCard } from '../../shared/types'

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

  // The worker does the filtering: "All" asks for the profile's top languages,
  // a chip asks for exactly that one, so the feed is never narrowed on the client.
  const activeLanguages = useMemo(
    () => (language === 'All' ? languages : [language]),
    [language, languages],
  )

  const { queue, isLoading, error, rateLimitSeconds, loadError, recordSwipe, undoLast, reload, canUndo } = useIssues({
    languages: activeLanguages,
    onMatchCreated: startBlurb,
  })

  const activeIssue = queue[0]
  const prefersReducedMotion = usePrefersReducedMotion()

  // The worker returns the rules behind the score, so the rail explains the
  // same arithmetic instead of re-deriving it here.
  const fitSignals = activeIssue?.scoreBreakdown?.signals ?? []

  function handleSwipe(issue: IssueCard, direction: 'right' | 'left') {
    recordSwipe(issue, direction)
    setAnnouncement(direction === 'right' ? `Saved ${issue.title}` : `Skipped ${issue.title}`)
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      ) {
        return
      }
      // Space activates the focused control by itself; acting here too would
      // decide two cards at once. Arrow keys and Z need no such guard.
      const onControl =
        target instanceof Element && target.closest('button, a, [role="button"]') !== null
      if (event.key === 'ArrowRight' || (event.key === ' ' && !onControl)) {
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
  const upNext = queue[1]

  return (
    <AppLayout section="Discover">
      <div aria-live="polite" className="sr-only">{announcement}</div>

      <section className="page-intro deck-intro">
        <div>
          <p className="overline">YOUR NEXT CONTRIBUTION</p>
          <h1>Work that <em>fits your skills.</em></h1>
          <p className="intro-copy">
            Issues matched to the languages in your GitHub profile. Save what is worth exploring.
          </p>
        </div>
        <div className="feed-total" aria-label={`${queue.length} issues remaining in this view`}>
          <strong>{String(queue.length).padStart(2, '0')}</strong>
          <span>left in<br />this view</span>
        </div>
      </section>

      <div className="filter-row">
        <div className="filter-group">
          <span className="filter-label" aria-hidden="true">LANGUAGE</span>
          <SegmentedControl
            aria-label="Filter issues by language"
            value={language}
            onValueChange={(next) => setLanguage(next ?? 'All')}
          >
            <SegmentedControlIndicator />
            {languageOptions.map((option) => (
              <SegmentedControlItem className="filter-chip" key={option} value={option}>
                {option}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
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
          <h2>
            {rateLimitSeconds !== null
              ? 'GitHub is limiting requests right now.'
              : 'We could not load your recommendations.'}
          </h2>
          <p>
            {rateLimitSeconds !== null
              ? `Kindred asked for a lot of issues in a short time. It will retry by itself in ${rateLimitSeconds}s.`
              : error}
          </p>
          <Button className="empty-state-action" onClick={reload}>Try again now</Button>
        </div>
      ) : queue.length === 0 ? (
        <EmptyState
          activeLanguage={language}
          languages={languageOptions}
          onLanguageChange={setLanguage}
        />
      ) : (
        <div className="discovery-layout">
          <section className="deck-column" aria-label="Issue recommendations">
            <div className="deck-topline">
              <span className="deck-count">RECOMMENDATIONS</span>
              {upNext ? (
                <span className="deck-next" title={upNext.title}>
                  NEXT UP <strong>{upNext.title}</strong>
                </span>
              ) : (
                <span className="deck-next is-last">LAST CARD IN THIS VIEW</span>
              )}
              <span className="progress-text">{queue.length} remaining</span>
            </div>

            <SwipeDeck
              ref={deckRef}
              cards={queue}
              onSwipe={handleSwipe}
              prefersReducedMotion={prefersReducedMotion}
            />

            <div className="deck-controls">
              <div className="swipe-actions">
                <Button
                  className="action-button skip"
                  onClick={() => deckRef.current?.triggerSwipe('left')}
                  aria-label="Pass on this issue"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m6 6 12 12M18 6 6 18" />
                  </svg>
                  Pass
                </Button>
                <Button
                  className="action-button undo"
                  onClick={undoLast}
                  disabled={!canUndo}
                  aria-label="Undo last decision"
                  title="Undo last decision (Z)"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 14 4 9l5-5M4 9h9a7 7 0 1 1-6.5 9.6" />
                  </svg>
                  <span className="action-label">Undo</span>
                </Button>
                <Button
                  className="action-button save"
                  onClick={() => deckRef.current?.triggerSwipe('right')}
                  aria-label="Save this issue"
                >
                  Save issue
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-3.8L6 21V4.8Z" />
                  </svg>
                </Button>
              </div>
              <p className="swipe-footnote">
                Drag or flick the card · <kbd>←</kbd> pass · <kbd>→</kbd> save · <kbd>Z</kbd> undo
              </p>
            </div>
          </section>

          <aside className="context-rail" aria-label="Why this issue was matched">
            <section className="rail-card">
              <div className="rail-card-heading">
                <span>Why this fits</span>
                <span className="rail-symbol" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 18V9m8 9V5m8 13v-6" /></svg>
                </span>
              </div>
              <div className="fit-hero">
                <span className="fit-hero-score">
                  {activeIssue?.score ?? '—'}<span>fit</span>
                </span>
                <span className="fit-hero-track" aria-hidden="true">
                  <span style={{ width: `${activeIssue?.score ?? 0}%` }} />
                </span>
              </div>
              {fitSignals.length === 0 ? (
                <>
                  <p className="rail-description">
                    The score weighs language fit, issue labels, recent activity, assignment status and description detail.
                  </p>
                  <ul className="match-signal-list">
                    <li><span className="check-mark">✓</span><span>Review the issue details to assess the project fit.</span></li>
                  </ul>
                </>
              ) : (
                <ul className="fit-signals">
                  {fitSignals.map((signal) => (
                    <li
                      key={signal.key}
                      className={signal.points > 0 ? 'is-earned' : undefined}
                    >
                      <span className="fit-signal-label">{signal.label}</span>
                      <span className="fit-signal-points">
                        {signal.points > 0 ? `+${signal.points}` : '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="fit-note">
                Profile fit is a fixed rule set out of 100. It is not a difficulty rating or a guess at merge odds.
              </p>
            </section>

            <section className="rail-card">
              <div className="rail-card-heading">
                <span>Your profile</span>
                <span className="rail-symbol" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.7-3.5 3.1-5.3 7-5.3s6.3 1.8 7 5.3" /></svg>
                </span>
              </div>
              <p className="rail-highlight">Top language</p>
              <p className="rail-strong">{topLanguage}</p>
              {(user?.languages ?? []).slice(0, 3).map((item) => (
                <div key={item.name}>
                  <div className="skill-row"><span>{item.name}</span><strong>{Math.round((item.weight / maxWeight) * 100)}%</strong></div>
                  <div className="skill-track"><span style={{ width: `${Math.max(5, (item.weight / maxWeight) * 100)}%` }} /></div>
                </div>
              ))}
              {(!user?.languages || user.languages.length === 0) && (
                <p className="profile-empty-copy">Language details are not available for this profile yet.</p>
              )}
            </section>

            <p className="rail-note">
              Read the issue thread and the project’s contribution guide before you start.
            </p>
          </aside>
        </div>
      )}
    </AppLayout>
  )
}
