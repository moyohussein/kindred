import type { ReactNode } from 'react'
import { Header } from './Header'
import { useAuth } from '../hooks/useAuth'

interface AppLayoutProps {
  section: 'Discover' | 'Saved issues'
  children: ReactNode
}

export function AppLayout({ section, children }: AppLayoutProps) {
  const { user } = useAuth()

  return (
    <div className="app-shell">
      <Header />
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Workspace</span><b>/</b><strong>{section}</strong>
          </div>
          <div className="topbar-right">
            {section === 'Discover' && (
              <div className="keyboard-help" aria-label="Keyboard shortcuts">
                <kbd>←</kbd><kbd>→</kbd><span>decide</span><kbd>Z</kbd><span>undo</span>
              </div>
            )}
            {user && (
              <div className="top-profile">
                <img className="avatar" src={user.avatarUrl} alt="" />
                <span>{user.login}</span>
              </div>
            )}
          </div>
        </header>
        <main className="page-wrap">{children}</main>
      </div>
    </div>
  )
}
