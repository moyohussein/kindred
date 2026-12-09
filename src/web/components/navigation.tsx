import type { ReactNode } from 'react'

export interface NavItem {
  to: string
  label: string
  ariaLabel: string
  icon: ReactNode
}

export interface NavSection {
  id: string
  title: string
  items: NavItem[]
}

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

function DiscoverIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.8" />
      <path d="m16 16 4.5 4.5M8 10.8h5.6M10.8 8v5.6" />
    </svg>
  )
}

function SavedIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
      <path d="M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-3.8L6 21V4.8Z" />
    </svg>
  )
}

function ProjectsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
      <path d="M3.5 7.5h6l2 2h9v9.2a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8V7.5Z" />
      <path d="M3.5 7.5V5.3a1.8 1.8 0 0 1 1.8-1.8h4.2l2 2h7.2a1.8 1.8 0 0 1 1.8 1.8v2.2" />
    </svg>
  )
}

function MyProjectsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
      <path d="M12 3.6 20.4 8 12 12.4 3.6 8 12 3.6Z" />
      <path d="m4.2 12.2 7.8 4.2 7.8-4.2" />
      <path d="m4.2 16.4 7.8 4.2 7.8-4.2" />
    </svg>
  )
}

function ContributionsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
      <path d="M4 6h16M4 12h10M4 18h7" />
      <path d="m15 16 2.4 2.4L21 14.8" />
    </svg>
  )
}

function SkippedIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  )
}

function ProfileIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
      <circle cx="12" cy="8.5" r="3.6" />
      <path d="M5 20c.7-3.6 3.2-5.4 7-5.4s6.3 1.8 7 5.4" />
    </svg>
  )
}

export function SignOutIcon() {
  return (
    <svg viewBox="0 0 24 24" {...stroke} aria-hidden="true">
      <path d="M15 17l5-5-5-5M20 12H9M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6" />
    </svg>
  )
}

/**
 * Which navigation item owns the current URL. `/projects` is a prefix of
 * `/projects/mine`, so a plain prefix match would light up two items at once:
 * the directory owns its own page and each project detail page, while the
 * maintainer workspace owns `/projects/mine` and the registration flow.
 */
export function isNavItemActive(to: string, pathname: string): boolean {
  if (to === '/projects') {
    return pathname === '/projects'
      || (pathname.startsWith('/projects/')
        && !pathname.startsWith('/projects/mine')
        && !pathname.startsWith('/projects/new'))
  }
  if (to === '/projects/mine') {
    return pathname === '/projects/mine' || pathname === '/projects/new'
  }
  return pathname === to || pathname.startsWith(`${to}/`)
}

/** One source of truth for the navigation, rendered as a sidebar and as a menu. */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'workspace',
    title: 'Workspace',
    items: [
      {
        to: '/swipe',
        label: 'Discover',
        ariaLabel: 'Discover open-source issues',
        icon: <DiscoverIcon />,
      },
      {
        to: '/matches',
        label: 'Saved issues',
        ariaLabel: 'Saved issues',
        icon: <SavedIcon />,
      },
      {
        to: '/projects',
        label: 'Explore projects',
        ariaLabel: 'Explore open-source projects',
        icon: <ProjectsIcon />,
      },
      {
        to: '/projects/mine',
        label: 'My projects',
        ariaLabel: 'Projects you maintain',
        icon: <MyProjectsIcon />,
      },
      {
        to: '/contributions',
        label: 'My contributions',
        ariaLabel: 'My contributions',
        icon: <ContributionsIcon />,
      },
    ],
  },
  {
    id: 'history',
    title: 'History',
    items: [
      { to: '/skipped', label: 'Skipped', ariaLabel: 'Skipped issues', icon: <SkippedIcon /> },
    ],
  },
  {
    id: 'account',
    title: 'Account',
    items: [{ to: '/profile', label: 'Profile', ariaLabel: 'Your profile', icon: <ProfileIcon /> }],
  },
]
