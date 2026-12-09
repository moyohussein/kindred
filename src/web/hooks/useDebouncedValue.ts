import { useEffect, useState } from 'react'

/**
 * Delay a fast-changing value (a search box) so the API is asked once the user
 * pauses, not on every keystroke. Filtering itself happens in the worker.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])

  return debounced
}
