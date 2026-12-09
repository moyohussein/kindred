import { describe, it, expect, vi, afterEach } from 'vitest'
import { publicApi } from '../src/worker/routes/public-api'
import { readPublicIssuesQuery, splitLanguages, toProfile } from '../src/worker/lib/public-query'

// ─── query parsing ───────────────────────────────────────────────────────────

describe('readPublicIssuesQuery', () => {
  it('defaults the page and label and ranks against the searched language', () => {
    const result = readPublicIssuesQuery(new URLSearchParams('lang=Rust'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value).toEqual({
      langs: ['Rust'],
      page: 1,
      label: 'good-first-issue',
      profileNames: ['Rust'],
      profileProvided: false,
    })
  })

  it('accepts an explicit profile and marks it as provided', () => {
    const result = readPublicIssuesQuery(new URLSearchParams('lang=Rust&profile=TypeScript,Python'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.profileNames).toEqual(['TypeScript', 'Python'])
    expect(result.value.profileProvided).toBe(true)
  })

  it('reads label and page', () => {
    const result = readPublicIssuesQuery(new URLSearchParams('lang=Go&label=help-wanted&page=3'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.label).toBe('help-wanted')
    expect(result.value.page).toBe(3)
  })

  it('rejects a missing or empty language list', () => {
    expect(readPublicIssuesQuery(new URLSearchParams()).ok).toBe(false)
    expect(readPublicIssuesQuery(new URLSearchParams('lang=')).ok).toBe(false)
  })

  it('rejects more than three languages', () => {
    expect(readPublicIssuesQuery(new URLSearchParams('lang=A,B,C,D')).ok).toBe(false)
    expect(readPublicIssuesQuery(new URLSearchParams('lang=A,B,C')).ok).toBe(true)
  })

  it('rejects pages outside 1–5', () => {
    expect(readPublicIssuesQuery(new URLSearchParams('lang=Go&page=0')).ok).toBe(false)
    expect(readPublicIssuesQuery(new URLSearchParams('lang=Go&page=6')).ok).toBe(false)
    expect(readPublicIssuesQuery(new URLSearchParams('lang=Go&page=5')).ok).toBe(true)
  })

  it('rejects an unknown label', () => {
    expect(readPublicIssuesQuery(new URLSearchParams('lang=Go&label=fixed')).ok).toBe(false)
  })
})

describe('language helpers', () => {
  it('splits, trims and caps at three', () => {
    expect(splitLanguages(' Rust , Go , Python , C ')).toEqual(['Rust', 'Go', 'Python'])
  })

  it('turns names into a scoring profile in order', () => {
    expect(toProfile(['Rust', 'Go'])).toEqual([
      { name: 'Rust', weight: 0 },
      { name: 'Go', weight: 0 },
    ])
  })
})

// ─── route behaviour ─────────────────────────────────────────────────────────

function fakeKv(): KVNamespace {
  const store = new Map<string, string>()
  return {
    // Mirrors KVNamespace.get(key, 'json'), which is what kvGet uses.
    get: async (key: string, type?: string) => {
      const value = store.get(key)
      if (value === undefined) return null
      return type === 'json' ? JSON.parse(value) : value
    },
    put: async (key: string, value: string) => {
      store.set(key, value)
    },
    delete: async (key: string) => {
      store.delete(key)
    },
  } as unknown as KVNamespace
}

function rawIssue(overrides: Record<string, unknown> = {}) {
  return {
    node_id: 'node_1',
    number: 1,
    title: 'Add octal and hex formatting',
    html_url: 'https://github.com/acme/repo/issues/1',
    repository_url: 'https://api.github.com/repos/acme/repo',
    body: 'x'.repeat(150),
    labels: [{ name: 'good first issue' }],
    comments: 0,
    assignees: [],
    created_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    updated_at: new Date(Date.now() - 3_600_000).toISOString(),
    locked: false,
    ...overrides,
  }
}

function stubGitHub(items: unknown[]) {
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify({ total_count: items.length, items }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const BINDINGS = () => ({ CACHE: fakeKv(), GITHUB_TOKEN: '' })

describe('GET /public/issues', () => {
  it('returns cards with a breakdown, no language term by default', async () => {
    stubGitHub([rawIssue(), rawIssue({ node_id: 'node_2', number: 2, comments: 4 })])
    const response = await publicApi.request('/issues?lang=Rust', {}, BINDINGS())
    expect(response.status).toBe(200)

    const body = (await response.json()) as {
      issues: Array<{ score: number; scoreBreakdown: { signals: Array<{ key: string; max: number }> } }>
      query: { profile: string[] | null; rankedWithLanguageFit: boolean }
      nextPage: number | null
    }

    expect(body.issues).toHaveLength(2)
    // Language rule is dropped without a profile, so 20+20+10+10 = 60.
    expect(body.issues[0]?.score).toBe(60)
    const language = body.issues[0]?.scoreBreakdown.signals.find((s) => s.key === 'language')
    expect(language?.max).toBe(0)
    expect(body.query.profile).toBeNull()
    expect(body.query.rankedWithLanguageFit).toBe(false)
    // Fewest comments first among equal scores.
    expect(body.nextPage).toBeNull()
  })

  it('participates the language rule when a profile is supplied', async () => {
    stubGitHub([rawIssue()])
    const response = await publicApi.request('/issues?lang=Rust&profile=Rust,Go', {}, BINDINGS())
    const body = (await response.json()) as {
      issues: Array<{ score: number }>
      query: { rankedWithLanguageFit: boolean }
    }
    expect(body.issues[0]?.score).toBe(100)
    expect(body.query.rankedWithLanguageFit).toBe(true)
  })

  it('orders ties by fewest comments', async () => {
    stubGitHub([
      rawIssue({ node_id: 'a', number: 1, comments: 5 }),
      rawIssue({ node_id: 'b', number: 2, comments: 1 }),
      rawIssue({ node_id: 'c', number: 3, comments: 0 }),
    ])
    const response = await publicApi.request('/issues?lang=Rust', {}, BINDINGS())
    const body = (await response.json()) as { issues: Array<{ commentCount: number }> }
    expect(body.issues.map((i) => i.commentCount)).toEqual([0, 1, 5])
  })

  it('serves the second call from the KV cache', async () => {
    const fetchMock = stubGitHub([rawIssue()])
    const bindings = BINDINGS()
    const first = await publicApi.request('/issues?lang=Rust', {}, bindings)
    const second = await publicApi.request('/issues?lang=Rust', {}, bindings)
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // The cached page must still normalize into a full card.
    const body = (await second.json()) as { issues: Array<{ title: string }> }
    expect(body.issues[0]?.title).toBe('Add octal and hex formatting')
  })

  it('asks GitHub for the requested label so paging is stable', async () => {
    const fetchMock = stubGitHub([rawIssue()])
    await publicApi.request('/issues?lang=Rust&label=help-wanted&page=2', {}, BINDINGS())
    const calls = fetchMock.mock.calls as unknown as Array<[string]>
    const url = String(calls[0]?.[0])
    expect(decodeURIComponent(url)).toContain('label:"help wanted"')
    expect(url).toContain('page=2')
  })

  it('rejects bad input with 400', async () => {
    const response = await publicApi.request('/issues?lang=Rust&page=9', {}, BINDINGS())
    expect(response.status).toBe(400)
  })

  it('maps a GitHub 403 rate limit to 429 with retryAfter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('{}', {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '0' },
        }),
      ),
    )
    const response = await publicApi.request('/issues?lang=Rust', {}, BINDINGS())
    expect(response.status).toBe(429)
    const body = (await response.json()) as { error: string; retryAfter: number }
    expect(body.error).toBe('rate_limited')
    expect(typeof body.retryAfter).toBe('number')
  })

  it('sets CORS and cache headers', async () => {
    stubGitHub([rawIssue()])
    const response = await publicApi.request('/issues?lang=Rust', {}, BINDINGS())
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(response.headers.get('Cache-Control')).toContain('max-age=60')
  })
})
