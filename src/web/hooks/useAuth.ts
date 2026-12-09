import React, { createContext, useContext, type ReactNode } from 'react'
import { useProfileQuery } from '../api/queries'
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

/**
 * The signed-in profile. It lives in the React Query cache, so the sidebar,
 * the Discover feed and the profile page all read one request instead of three.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending, refetch } = useProfileQuery()

  const value: AuthContextValue = {
    // A failed profile request means "not signed in", not "broken page".
    user: data ?? null,
    isLoading: isPending,
    refetch: () => {
      void refetch()
    },
  }

  return React.createElement(AuthContext.Provider, { value }, children)
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
