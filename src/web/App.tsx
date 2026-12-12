import React, { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { LazyMotion } from 'framer-motion'
import { AuthProvider, useAuth } from './hooks/useAuth'
import { BlurbStatusProvider } from './context/BlurbStatusContext'
import { Landing } from './pages/Landing'
import { Swipe } from './pages/Swipe'
import { Matches } from './pages/Matches'
import { Contributions } from './pages/Contributions'
import { ContributionWorkspace } from './pages/ContributionWorkspace'
import { Skipped } from './pages/Skipped'
import { Profile } from './pages/Profile'
import { MyProjects } from './pages/MyProjects'
import { ProjectRegistration } from './pages/ProjectRegistration'
import { ProjectDetail } from './pages/ProjectDetail'
import { ProjectWorkspace } from './pages/ProjectWorkspace'
import { ProjectMembers } from './pages/ProjectMembers'
import { ProjectsDirectory } from './pages/ProjectsDirectory'

function LoadingScreen() {
  return (
    <div className="loading-state min-h-screen justify-center" role="status">
      <span className="loading-mark" aria-hidden="true" />
      <p>Loading your workspace…</p>
    </div>
  )
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth()
  if (isLoading) return <LoadingScreen />
  if (!user) return <Navigate to="/" replace />
  return <>{children}</>
}

function ProtectedProjectRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth()
  const location = useLocation()

  useEffect(() => {
    if (isLoading || user) return
    const next = `${location.pathname}${location.search}`
    window.location.replace(`/auth/login?next=${encodeURIComponent(next)}`)
  }, [isLoading, location.pathname, location.search, user])

  if (isLoading || !user) return <LoadingScreen />
  return <>{children}</>
}

function AppRoutes() {
  const { user, isLoading } = useAuth()
  if (isLoading) return <LoadingScreen />

  return (
    <Routes>
      <Route path="/" element={user ? <Navigate to="/swipe" replace /> : <Landing />} />
      <Route path="/swipe" element={<ProtectedRoute><Swipe /></ProtectedRoute>} />
      <Route path="/matches" element={<ProtectedRoute><Matches /></ProtectedRoute>} />
      <Route path="/contributions" element={<ProtectedRoute><Contributions /></ProtectedRoute>} />
      <Route path="/contributions/:issueId" element={<ProtectedRoute><ContributionWorkspace /></ProtectedRoute>} />
      <Route path="/skipped" element={<ProtectedRoute><Skipped /></ProtectedRoute>} />
      <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
      <Route path="/projects/mine" element={<ProtectedProjectRoute><MyProjects /></ProtectedProjectRoute>} />
      <Route path="/projects/new" element={<ProtectedProjectRoute><ProjectRegistration /></ProtectedProjectRoute>} />
      <Route path="/projects/directory" element={<ProtectedRoute><ProjectsDirectory /></ProtectedRoute>} />
      <Route path="/projects/:slug/workspace" element={<ProtectedProjectRoute><ProjectWorkspace /></ProtectedProjectRoute>} />
      <Route path="/projects/:slug/members" element={<ProtectedProjectRoute><ProjectMembers /></ProtectedProjectRoute>} />
      <Route path="/projects/:slug" element={<ProjectDetail />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

// The motion features (drag, layout, gestures) are a separate chunk, fetched
// once the shell renders. `strict` keeps everything on the light `m.*` parts.
const loadMotionFeatures = () => import('./motion-features').then((module) => module.default)

export default function App() {
  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <AuthProvider>
        <BrowserRouter>
          <BlurbStatusProvider>
            <AppRoutes />
          </BlurbStatusProvider>
        </BrowserRouter>
      </AuthProvider>
    </LazyMotion>
  )
}
