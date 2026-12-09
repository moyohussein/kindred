import { Fragment, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Avatar, AvatarFallback, AvatarImage } from '@ui-sdk/react/avatar'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from '@ui-sdk/react/menu'
import { useAuth } from '../hooks/useAuth'
import { useMatchesCountQuery } from '../api/queries'
import { useSignOutMutation } from '../api/mutations'
import { NAV_SECTIONS, SignOutIcon, isNavItemActive } from './navigation'

const SIGN_OUT = 'sign-out'

export function Header() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  // One cached count feeds the sidebar badge; the swipe and remove mutations
  // invalidate it, so there is no event bus to keep in sync.
  const { data: savedCount = 0 } = useMatchesCountQuery(user !== null)
  const signOutMutation = useSignOutMutation()
  const navSections = user
    ? NAV_SECTIONS
    : [{ id: 'public', title: 'Explore', items: NAV_SECTIONS.flatMap((section) => section.items).filter((item) => item.to === '/projects') }]
  const [signOutError, setSignOutError] = useState(false)

  async function handleSignOut() {
    setSignOutError(false)
    try {
      await signOutMutation.mutateAsync()
    } catch {
      setSignOutError(true)
      return
    }
    navigate('/')
    window.location.reload()
  }

  function handleMenuAction(value: string) {
    if (value === SIGN_OUT) {
      void handleSignOut()
      return
    }
    navigate(value)
  }

  return (
    <>
      <aside className="sidebar" aria-label="Main navigation">
        <NavLink to={user ? '/swipe' : '/projects'} className="brand" aria-label="Kindred home">
          <span className="brand-mark" aria-hidden="true">k.</span>
          <span className="brand-name">kindred<span>.</span></span>
        </NavLink>

        {navSections.map((section, index) => (
          <Fragment key={section.id}>
            {index === NAV_SECTIONS.length - 1 && <div className="sidebar-spacer" />}
            <p className={`nav-caption${index === 1 ? ' nav-caption-second' : ''}`}>
              {section.title}
            </p>
            <nav
              className={`primary-nav${index === NAV_SECTIONS.length - 1 ? ' sidebar-account' : ''}`}
              aria-label={section.title}
            >
              {section.items.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="nav-item"
                  aria-current={isNavItemActive(item.to, pathname) ? 'page' : undefined}
                  aria-label={
                    item.to === '/matches'
                      ? `${item.ariaLabel}, ${savedCount} saved`
                      : item.ariaLabel
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.to === '/matches' && savedCount > 0 && (
                    <span className="nav-count">{savedCount}</span>
                  )}
                </Link>
              ))}
            </nav>
          </Fragment>
        ))}

        {user && (
          <div className="sidebar-signout">
            <Button
              onClick={() => void handleSignOut()}
              className="sidebar-signout-button"
              pendingAnnouncement="Signing out"
            >
              <SignOutIcon />
              <span>Sign out</span>
            </Button>
            {signOutError && (
              <span role="alert" className="sign-out-error">Could not sign out. Please try again.</span>
            )}
          </div>
        )}
      </aside>

      <div className="mobile-topbar">
        <NavLink to={user ? '/swipe' : '/projects'} className="brand" aria-label="Kindred home">
          <span className="brand-mark" aria-hidden="true">k.</span>
          <span className="brand-name">kindred<span>.</span></span>
        </NavLink>
        <div className="mobile-topbar-actions">
          {user && (
            <Avatar>
              <AvatarImage src={user.avatarUrl} alt={user.login} />
              <AvatarFallback><span aria-hidden="true">{user.login.slice(0, 2).toUpperCase()}</span></AvatarFallback>
            </Avatar>
          )}
          <Menu onAction={handleMenuAction}>
            <MenuTrigger className="mobile-menu-button" aria-label="Open navigation menu">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </MenuTrigger>
            <MenuContent className="mobile-menu-panel">
              {navSections.map((section, index) => (
                <MenuGroup key={section.id}>
                  {index > 0 && <MenuSeparator />}
                  <MenuGroupLabel>{section.title}</MenuGroupLabel>
                  {section.items.map((item) => (
                    <MenuItem
                      key={item.to}
                      value={item.to}
                      aria-current={isNavItemActive(item.to, pathname) ? 'page' : undefined}
                    >
                      <MenuItemIcon>{item.icon}</MenuItemIcon>
                      {item.label}
                      {item.to === '/matches' && savedCount > 0 && (
                        <span className="nav-count">{savedCount}</span>
                      )}
                    </MenuItem>
                  ))}
                </MenuGroup>
              ))}
              {user && (
                <>
                  <MenuSeparator />
                  <MenuItem value={SIGN_OUT}>
                    <MenuItemIcon>
                      <SignOutIcon />
                    </MenuItemIcon>
                    Sign out
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
        </div>
      </div>
    </>
  )
}
