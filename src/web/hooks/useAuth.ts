import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import type { ProfileResponse } from '../../shared/types'

interface AuthContextValue {
  user: ProfileResponse | null;
  isLoading: boolean;
  refetch: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  isLoading: true,
  refetch: () => undefined,
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ProfileResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  async function fetchProfile() {
    setIsLoading(true)
    try {
      const res = await fetch('/api/profile')
      if (res.ok) {
        const data = (await res.json()) as ProfileResponse
        setUser(data)
      } else {
        setUser(null)
      }
    } catch {
      setUser(null)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    void fetchProfile()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return React.createElement(
    AuthContext.Provider,
    { value: { user, isLoading, refetch: fetchProfile } },
    children,
  )
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
