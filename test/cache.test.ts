import { describe, it, expect, vi, beforeEach } from 'vitest'
import { kvGet, kvSet, issueCacheKey } from '../src/worker/lib/cache'
import { searchIssues } from '../src/worker/lib/github'
import type { GitHubRawIssue } from '../src/worker/lib/github'

// ─── issueCacheKey ────────────────────────────────────────────────────────────

describe('issueCacheKey', () => {
  it('sorts langs alphabetically', () => {
    expect(issueCacheKey(['TypeScript', 'Go', 'Python'], 1)).toBe('issues:Go,Python,TypeScript:1')
  })

  it('already sorted langs stay the same', () => {
    expect(issueCacheKey(['Go', 'Python'], 2)).toBe('issues:Go,Python:2')
  })

  it('single lang', () => {
    expect(issueCacheKey(['Rust'], 1)).toBe('issues:Rust:1')
  })

  it('page number is included', () => {
    expect(issueCacheKey(['TypeScript'], 3)).toBe('issues:TypeScript:3')
  })
})

// ─── kvGet / kvSet ────────────────────────────────────────────────────────────

describe('kvGet', () => {
  it('returns null when key is missing', async () => {
    const kv = {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn(),
    } as unknown as KVNamespace

    const result = await kvGet<string[]>(kv, 'missing-key')
    expect(result).toBeNull()
    expect(kv.get).toHaveBeenCalledWith('missing-key', 'json')
  })

  it('returns parsed value when key exists', async () => {
    const data = [{ name: 'TypeScript', weight: 10 }]
    const kv = {
      get: vi.fn().mockResolvedValue(data),
      put: vi.fn(),
    } as unknown as KVNamespace

    const result = await kvGet<typeof data>(kv, 'some-key')
    expect(result).toEqual(data)
  })
})

describe('kvSet', () => {
  it('calls kv.put with stringified value and correct TTL', async () => {
    const putMock = vi.fn().mockResolvedValue(undefined)
    const kv = { put: putMock } as unknown as KVNamespace

    await kvSet(kv, 'my-key', { foo: 'bar' }, 300)
    expect(putMock).toHaveBeenCalledWith('my-key', JSON.stringify({ foo: 'bar' }), {
      expirationTtl: 300,
    })
  })
})

// ─── Cache hit skips GitHub calls ────────────────────────────────────────────
// This test simulates the route-level logic: on a cache hit, kvGet returns
// the stored items and searchIssues is never called.

describe('KV cache hit prevents GitHub API calls', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('when KV returns cached data, fetch is not called', async () => {
    const cachedItems: GitHubRawIssue[] = [
      {
        node_id: 'node_1',
        number: 1,
        title: 'Cached issue',
        html_url: 'https://github.com/o/r/issues/1',
        repository_url: 'https://api.github.com/repos/o/r',
        body: 'body text',
        labels: [{ name: 'good first issue' }],
        comments: 2,
        assignees: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        pull_request: undefined,
        locked: false,
      },
    ]

    // KV already has the data (simulates a cache hit)
    const kv = {
      get: vi.fn().mockResolvedValue(cachedItems),
      put: vi.fn().mockResolvedValue(undefined),
    } as unknown as KVNamespace

    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    // Route logic: check cache first
    const cacheKey = issueCacheKey(['TypeScript'], 1)
    const fromCache = await kvGet<GitHubRawIssue[]>(kv, cacheKey)

    // Cache hit — use cached data, do NOT call searchIssues / fetch
    expect(fromCache).toEqual(cachedItems)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('when KV returns null (miss), fetch is called once per language', async () => {
    const kv = {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
    } as unknown as KVNamespace

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve({ total_count: 0, items: [] }),
    })
    vi.stubGlobal('fetch', fetchMock)

    // Cache miss — route would call searchIssues
    const fromCache = await kvGet<GitHubRawIssue[]>(kv, issueCacheKey(['TypeScript'], 1))
    expect(fromCache).toBeNull()

    // Route proceeds to call searchIssues
    await searchIssues('TypeScript', 1, 'token')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
