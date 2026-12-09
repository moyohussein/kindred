import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBlurbMutation } from '../api/mutations'
import { patchMatchBlurb } from '../api/queries'
import type { BlurbStatus } from '../components/MatchList'

interface BlurbData {
  blurb: string
  steps: string[]
}

interface BlurbStatusContextValue {
  blurbStatuses: Record<string, BlurbStatus>
  blurbData: Record<string, BlurbData>
  startBlurb: (issueId: string) => void
}

const BlurbStatusContext = createContext<BlurbStatusContextValue | null>(null)

/**
 * Tracks the per-issue AI plan requests. The write itself is a React Query
 * mutation (so failures can be retried by asking again), and the result is
 * written into the cached saved list so cards render it without a refetch.
 */
export function BlurbStatusProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [blurbStatuses, setBlurbStatuses] = useState<Record<string, BlurbStatus>>({})
  const [blurbData, setBlurbData] = useState<Record<string, BlurbData>>({})
  const blurbMutation = useBlurbMutation()

  // Issues that already have a blurb request in flight or completed. Guards
  // against a double POST when the Matches page's trigger effect and the
  // Swipe page's onMatchCreated race (fast navigation between pages). An
  // id is removed again on failure so a retry can re-fire the POST.
  const startedRef = useRef<Set<string>>(new Set())

  const startBlurb = useCallback(
    (issueId: string) => {
      if (startedRef.current.has(issueId)) return
      startedRef.current.add(issueId)
      setBlurbStatuses((prev) => ({ ...prev, [issueId]: 'loading' }))

      blurbMutation.mutate(issueId, {
        onSuccess: (data) => {
          setBlurbData((prev) => ({ ...prev, [issueId]: { blurb: data.blurb, steps: data.steps } }))
          setBlurbStatuses((prev) => ({ ...prev, [issueId]: 'done' }))
          patchMatchBlurb(queryClient, issueId, data.blurb, data.steps)
        },
        onError: () => {
          // Allow a retry: the server usually saved a template blurb, and the
          // re-POST returns it (or regenerates), so recovery needs no refresh.
          startedRef.current.delete(issueId)
          setBlurbStatuses((prev) => ({ ...prev, [issueId]: 'error' }))
        },
      })
    },
    [blurbMutation, queryClient],
  )

  const value = useMemo(
    () => ({ blurbStatuses, blurbData, startBlurb }),
    [blurbStatuses, blurbData, startBlurb],
  )

  return <BlurbStatusContext.Provider value={value}>{children}</BlurbStatusContext.Provider>
}

export function useBlurbStatus(): BlurbStatusContextValue {
  const ctx = useContext(BlurbStatusContext)
  if (ctx === null) {
    throw new Error('useBlurbStatus must be used within a BlurbStatusProvider')
  }
  return ctx
}
