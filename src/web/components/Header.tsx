import { useCallback, useEffect, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import type { Match } from '../../shared/types'

interface MatchesResponse {
  matches: Match[]
}

function isMatchesResponse(value: unknown): value is MatchesResponse {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return Array.isArray(candidate.matches)
}

export function Header() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [matchIds, setMatchIds] = useState<ReadonlySet<string>>(new Set())
  const [signOutError, setSignOutError] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  const loadMatches = useCallback(async () => {
    try {
      const res = await fetch('/api/matches')
      if (!res.ok) throw new Error(`matches request failed with status ${res.status}`)
      const data: unknown = await res.json()
      if (!isMatchesResponse(data)) throw new Error('invalid matches response')
      setMatchIds(new Set(data.matches.map((match) => match.issue.id)))
    } catch {
      // The navigation remains usable when the saved-count request fails.
    }
  }, [])

  useEffect(() => {
    if (!user) return
    void loadMatches()
    window.addEventListener('kindred:matches-updated', loadMatches)
    return () => window.removeEventListener('kindred:matches-updated', loadMatches)
  }, [loadMatches, user])

  useEffect(() => {
    if (!mobileOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [mobileOpen])

  const languages = user?.languages.slice(0, 3) ?? []

  async function handleSignOut() {
    setSignOutError(false)
    try {
      const res = await fetch('/auth/logout', { method: 'POST' })
      if (!res.ok) throw new Error(`logout failed with status ${res.status}`)
    } catch {
      setSignOutError(true)
      return
    }
    navigate('/')
    window.location.reload()
  }

  function closeMobileNav() {
    setMobileOpen(false)
  }

  return (
    <>
      <aside
        id="main-navigation"
        className={`sidebar${mobileOpen ? ' sidebar-open' : ''}`}
        aria-label="Main navigation"
      >
        <NavLink to="/swipe" className="brand" aria-label="Kindred home" onClick={closeMobileNav}>
          <span className="brand-mark" aria-hidden="true">k.</span>
          <span className="brand-name">kindred<span>.</span></span>
        </NavLink>

        <p className="nav-caption">Workspace</p>
        <nav className="primary-nav" aria-label="Workspace">
          <NavLink
            to="/swipe"
            className="nav-item"
            aria-label="Discover open-source issues"
            onClick={closeMobileNav}
          >
            <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="10.8" cy="10.8" r="6.8" />
              <path d="m16 16 4.5 4.5M8 10.8h5.6M10.8 8v5.6" />
            </svg>
            <span>Discover</span>
          </NavLink>
          <NavLink
            to="/matches"
            className="nav-item"
            aria-label={`Saved issues, ${matchIds.size} saved`}
            onClick={closeMobileNav}
          >
            <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-3.8L6 21V4.8Z" />
            </svg>
            <span>Saved issues</span>
            {matchIds.size > 0 && <span className="nav-count">{matchIds.size}</span>}
          </NavLink>
        </nav>

        <div className="sidebar-spacer" />

        {user && (
          <section className="profile-panel" aria-label="Connected GitHub profile">
            <div className="profile-panel-top">
              <span className="overline">Your profile</span>
              <span className="connected-label"><span className="connected-dot" />Connected</span>
            </div>
            <div className="profile-line">
              <img className="avatar" src={user.avatarUrl} alt="" />
              <div className="min-w-0">
                <div className="profile-name">{user.login}</div>
                <div className="profile-handle">GitHub account</div>
              </div>
            </div>
            {languages.length > 0 && (
              <>
                <p className="profile-stats">Top languages from your public repositories</p>
                <div className="skill-chips" aria-label="Top languages">
                  {languages.map((language) => (
                    <span className="skill-chip" key={language.name}>{language.name}</span>
                  ))}
                </div>
              </>
            )}
            <button type="button" onClick={() => void handleSignOut()} className="sign-out">
              <span>Sign out</span>
              <span aria-hidden="true">↗</span>
            </button>
            {signOutError && (
              <span role="alert" className="sign-out-error">Could not sign out. Please try again.</span>
            )}
          </section>
        )}

        <div className="sidebar-footer">
          <svg className="github-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.54v-1.9c-3.1.68-3.76-1.32-3.76-1.32-.5-1.3-1.24-1.65-1.24-1.65-1.01-.69.08-.68.08-.68 1.12.08 1.7 1.15 1.7 1.15 1 1.7 2.63 1.21 3.27.92.1-.72.39-1.21.71-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.06 1.15a10.63 10.63 0 0 1 5.57 0c2.12-1.45 3.06-1.15 3.06-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.61 5.23-5.1 5.51.4.35.76 1.02.76 2.06v3.06c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
          </svg>
          Built for open source
        </div>
      </aside>

      {mobileOpen && (
        <button
          type="button"
          className="mobile-backdrop"
          aria-label="Close navigation"
          onClick={closeMobileNav}
        />
      )}

      <div className="mobile-topbar">
        <NavLink to="/swipe" className="brand" aria-label="Kindred home">
          <span className="brand-mark" aria-hidden="true">k.</span>
          <span className="brand-name">kindred<span>.</span></span>
        </NavLink>
        <button
          type="button"
          className="mobile-menu-button"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          aria-controls="main-navigation"
          onClick={() => setMobileOpen((open) => !open)}
        >
          {mobileOpen ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          )}
        </button>
      </div>
    </>
  )
}
