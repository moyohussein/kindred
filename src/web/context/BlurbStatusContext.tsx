import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { BlurbStatus } from '../components/MatchList'

interface BlurbData {
  blurb: string
  steps: string[]
}

interface BlurbResponse extends BlurbData {}

interface BlurbStatusContextValue {
  blurbStatuses: Record<string, BlurbStatus>
  blurbData: Record<string, BlurbData>
  startBlurb: (issueId: string) => void
}

const BlurbStatusContext = createContext<BlurbStatusContextValue | null>(null)

function isBlurbResponse(value: unknown): value is BlurbResponse {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.blurb === 'string' &&
    Array.isArray(candidate.steps) &&
    candidate.steps.every((s) => typeof s === 'string')
  )
}

export function BlurbStatusProvider({ children }: { children: ReactNode }) {
  const [blurbStatuses, setBlurbStatuses] = useState<Record<string, BlurbStatus>>({})
  const [blurbData, setBlurbData] = useState<Record<string, BlurbData>>({})

  // Issues that already have a blurb request in flight or completed. Guards
  // against a double POST when the Matches page's trigger effect and the
  // Swipe page's onMatchCreated race (fast navigation between pages). An
  // id is removed again on failure so a retry can re-fire the POST.
  const startedRef = useRef<Set<string>>(new Set())

  const startBlurb = useCallback((issueId: string) => {
    if (startedRef.current.has(issueId)) return
    startedRef.current.add(issueId)

    setBlurbStatuses((prev) => ({ ...prev, [issueId]: 'loading' }))

    void (async () => {
      try {
        const res = await fetch(
          `/api/matches/${encodeURIComponent(issueId)}/blurb`,
          { method: 'POST' },
        )
        if (!res.ok) throw new Error(`blurb request failed with status ${res.status}`)
        const data: unknown = await res.json()
        if (!isBlurbResponse(data)) throw new Error('invalid blurb response')
        setBlurbData((prev) => ({ ...prev, [issueId]: { blurb: data.blurb, steps: data.steps } }))
        setBlurbStatuses((prev) => ({ ...prev, [issueId]: 'done' }))
      } catch {
        // Allow a retry: the server usually saved a template blurb, and the
        // re-POST returns it (or regenerates), so recovery needs no refresh.
        startedRef.current.delete(issueId)
        setBlurbStatuses((prev) => ({ ...prev, [issueId]: 'error' }))
      }
    })()
  }, [])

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
