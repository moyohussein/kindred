import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './client'

/**
 * Shared cache for every API read. Defaults lean towards "the user's data is
 * stable" — writes invalidate what they touch — and never retry a client error,
 * which would only repeat a failure the user already sees.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
          return false
        }
        return failureCount < 2
      },
    },
    mutations: {
      retry: false,
    },
  },
})
