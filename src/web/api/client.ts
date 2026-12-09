/** A failed API call, carrying enough detail for the UI to react to it. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** Seconds until a rate-limited request may be retried. */
  readonly retryAfter: number | null

  constructor(message: string, status: number, code: string, retryAfter: number | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
}

function messageForStatus(status: number, code: string): string {
  if (status === 401) return 'You are signed out. Sign in again to continue.'
  if (status === 404) return 'That item no longer exists.'
  if (status === 429) return 'GitHub is limiting requests right now.'
  if (status >= 500) return 'The server could not answer. Try again in a moment.'
  return code === 'unknown' ? `Request failed with status ${status}.` : code
}

/**
 * One place for JSON requests to the worker, so every caller gets a typed
 * result, an ApiError with a readable message, and no double-parsing.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options
  const init: RequestInit = { method }
  if (signal !== undefined) init.signal = signal
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }

  const response = await fetch(path, init)
  const raw = await response.text()
  let parsed: unknown = null
  if (raw.length > 0) {
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = null
    }
  }

  if (!response.ok) {
    const payload = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as {
      error?: unknown
      retryAfter?: unknown
    }
    const code = typeof payload.error === 'string' ? payload.error : 'unknown'
    const retryAfter =
      typeof payload.retryAfter === 'number' && payload.retryAfter > 0
        ? Math.ceil(payload.retryAfter)
        : null
    throw new ApiError(messageForStatus(response.status, code), response.status, code, retryAfter)
  }

  return parsed as T
}

/** Build `?a=1&b=2` from a record, skipping empty values. */
export function queryString(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const rendered = search.toString()
  return rendered.length > 0 ? `?${rendered}` : ''
}
