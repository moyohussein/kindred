import { useEffect, useState } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

/**
 * Tracks the OS "reduce motion" setting for as long as the page is open.
 * Reading `matchMedia(...).matches` once at mount would ignore a preference the
 * user changes in another window while the deck is on screen.
 */
export function usePrefersReducedMotion(): boolean {
  const [prefersReduced, setPrefersReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(QUERY).matches
      : false,
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(QUERY)
    const onChange = (event: MediaQueryListEvent) => setPrefersReduced(event.matches)
    list.addEventListener('change', onChange)
    setPrefersReduced(list.matches)
    return () => list.removeEventListener('change', onChange)
  }, [])

  return prefersReduced
}
