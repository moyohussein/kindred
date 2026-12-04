import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getTopLanguages } from '../src/worker/lib/github'
import type { Language } from '../src/shared/types'

const makeKV = (data: Language[] | null) =>
  ({
    get: vi.fn().mockResolvedValue(data),
    put: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn(),
  }) as unknown as KVNamespace

describe('getTopLanguages', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('returns top languages sorted by weight', async () => {
    const kv = makeKV(null)

    const mockRepos = [
      { language: 'TypeScript', pushed_at: new Date().toISOString() }, // recent x2
      { language: 'TypeScript', pushed_at: new Date().toISOString() }, // recent x2 = 4 total
      { language: 'Python', pushed_at: new Date().toISOString() }, // recent x2
      { language: 'JavaScript', pushed_at: '2020-01-01T00:00:00Z' }, // old x1
      { language: null, pushed_at: new Date().toISOString() }, // skip
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () => Promise.resolve(mockRepos),
      }),
    )

    const result = await getTopLanguages('123', 'token', kv)
    expect(result[0]!.name).toBe('TypeScript')
    expect(result[0]!.weight).toBe(4)
    expect(result[1]!.name).toBe('Python')
    expect(result.length).toBeGreaterThanOrEqual(3)
  })

  it('returns defaults when user has 0 repos', async () => {
    const kv = makeKV(null)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () => Promise.resolve([]),
      }),
    )

    const result = await getTopLanguages('123', 'token', kv)
    expect(result.map((l) => l.name)).toEqual(['TypeScript', 'Python', 'JavaScript'])
  })

  it('returns cached data without fetching repos', async () => {
    const cached: Language[] = [
      { name: 'Rust', weight: 10 },
      { name: 'Go', weight: 8 },
      { name: 'TypeScript', weight: 6 },
    ]
    const kv = makeKV(cached)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const result = await getTopLanguages('123', 'token', kv)
    expect(result).toEqual(cached)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

import { stripMarkdown, normalizeIssue } from '../src/worker/lib/github'
import type { GitHubRawIssue } from '../src/worker/lib/github'

// ─── stripMarkdown ────────────────────────────────────────────────────────────

describe('stripMarkdown', () => {
  it('removes fenced code blocks', () => {
    // multi-newlines collapse to a single space, then trim
    expect(stripMarkdown('before\n```js\nconst x = 1\n```\nafter')).toBe('before after')
  })

  it('removes inline code', () => {
    expect(stripMarkdown('use `const` here')).toBe('use  here')
  })

  it('removes headings', () => {
    expect(stripMarkdown('## Title\ntext')).toBe('Title\ntext')
    expect(stripMarkdown('### Deep\nmore')).toBe('Deep\nmore')
  })

  it('removes bold and italic', () => {
    expect(stripMarkdown('**bold** and _italic_')).toBe('bold and italic')
  })

  it('converts links to text', () => {
    expect(stripMarkdown('[click here](https://example.com)')).toBe('click here')
  })

  it('removes images', () => {
    // leading space is trimmed by the final .trim()
    expect(stripMarkdown('![alt](https://img.png) text')).toBe('text')
  })

  it('removes HTML tags', () => {
    // trailing space trimmed
    expect(stripMarkdown('<b>bold</b> <br/>')).toBe('bold')
  })

  it('truncates to 400 chars', () => {
    const long = 'a'.repeat(500)
    expect(stripMarkdown(long)).toHaveLength(400)
  })
})

// ─── normalizeIssue ───────────────────────────────────────────────────────────

function makeRawIssue(overrides: Partial<GitHubRawIssue> = {}): GitHubRawIssue {
  return {
    node_id: 'MDU6SXNzdWUx',
    number: 42,
    title: 'Fix the bug',
    html_url: 'https://github.com/owner/repo/issues/42',
    repository_url: 'https://api.github.com/repos/owner/repo',
    body: 'Some **markdown** body with `code`.',
    labels: [{ name: 'good first issue' }, { name: 'bug' }],
    comments: 3,
    assignees: [],
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-06-01T00:00:00Z',
    pull_request: undefined,
    locked: false,
    ...overrides,
  }
}

describe('normalizeIssue', () => {
  it('maps all fields correctly', () => {
    const raw = makeRawIssue()
    const card = normalizeIssue(raw, 'TypeScript')

    expect(card.id).toBe('MDU6SXNzdWUx')
    expect(card.githubId).toBe(42)
    expect(card.title).toBe('Fix the bug')
    expect(card.url).toBe('https://github.com/owner/repo/issues/42')
    expect(card.repoFullName).toBe('owner/repo')
    expect(card.language).toBe('TypeScript')
    expect(card.labels).toEqual(['good first issue', 'bug'])
    expect(card.commentCount).toBe(3)
    expect(card.assigned).toBe(false)
    expect(card.createdAt).toBe('2024-01-01T00:00:00Z')
    expect(card.updatedAt).toBe('2024-06-01T00:00:00Z')
    expect(card.badges).toEqual([])
    expect(card.score).toBe(0)
  })

  it('strips markdown from body excerpt', () => {
    const raw = makeRawIssue({ body: '**bold** and `code`' })
    const card = normalizeIssue(raw, 'Go')
    expect(card.bodyExcerpt).toBe('bold and')
  })

  it('produces empty bodyExcerpt when body is null', () => {
    const raw = makeRawIssue({ body: null })
    const card = normalizeIssue(raw, 'Go')
    expect(card.bodyExcerpt).toBe('')
  })

  it('marks assigned true when assignees array is non-empty', () => {
    const raw = makeRawIssue({ assignees: [{ login: 'user1' }] })
    const card = normalizeIssue(raw, 'Python')
    expect(card.assigned).toBe(true)
  })
})
