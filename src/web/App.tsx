import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './hooks/useAuth'
import { BlurbStatusProvider } from './context/BlurbStatusContext'
import { Landing } from './pages/Landing'
import { Swipe } from './pages/Swipe'
import { Matches } from './pages/Matches'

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

function AppRoutes() {
  const { user, isLoading } = useAuth()
  if (isLoading) return <LoadingScreen />

  return (
    <Routes>
      <Route path="/" element={user ? <Navigate to="/swipe" replace /> : <Landing />} />
      <Route path="/swipe" element={<ProtectedRoute><Swipe /></ProtectedRoute>} />
      <Route path="/matches" element={<ProtectedRoute><Matches /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <BlurbStatusProvider>
          <AppRoutes />
        </BlurbStatusProvider>
      </BrowserRouter>
    </AuthProvider>
  )
}
