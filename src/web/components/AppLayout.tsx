import type { ReactNode } from 'react'
import { Header } from './Header'
import { SiteFooter } from './SiteFooter'

interface AppLayoutProps {
  section: 'Discover' | 'Saved issues' | 'My contributions' | 'Skipped' | 'Profile' | 'Explore projects' | 'My projects' | 'Register project' | 'Project details' | 'Project workspace' | 'Project members'
  children: ReactNode
}

export function AppLayout({ section, children }: AppLayoutProps) {
  return (
    <div className="app-shell">
      <Header />
      <div className="main-shell">
        <header className="topbar">
          <p className="topbar-title">{section}</p>
          <div className="topbar-right">
            {section === 'Discover' && (
              <div className="keyboard-help" aria-label="Keyboard shortcuts">
                <span className="shortcut">
                  <kbd>←</kbd><kbd>→</kbd><kbd>Space</kbd><span>Decide</span>
                </span>
                <span className="shortcut-divider" aria-hidden="true" />
                <span className="shortcut">
                  <kbd>Z</kbd><span>Undo</span>
                </span>
              </div>
            )}
          </div>
        </header>
        <main className="page-wrap">{children}</main>
        <SiteFooter variant="app" />
      </div>
    </div>
  )
}
