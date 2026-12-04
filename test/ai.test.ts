import { describe, it, expect, vi, afterEach } from 'vitest'
import { generateBlurb, templateBlurb, AI_MODEL } from '../src/worker/lib/ai'
import type { IssueCard, Language } from '../src/shared/types'

// ─── helpers ─────────────────────────────────────────────────────────────────

function makeIssue(overrides: Partial<IssueCard> = {}): IssueCard {
  const now = new Date().toISOString()
  return {
    id: 'node_1',
    githubId: 1,
    title: 'Fix memory leak in connection pool',
    url: 'https://github.com/owner/repo/issues/1',
    repoFullName: 'owner/repo',
    repoStars: 100,
    language: 'TypeScript',
    labels: ['good first issue'],
    bodyExcerpt: 'The pool grows unbounded under load. Steps to reproduce included.',
    commentCount: 5,
    assigned: false,
    createdAt: now,
    updatedAt: now,
    badges: [],
    score: 80,
    ...overrides,
  }
}

function makeAI(result: unknown): Ai {
  return { run: vi.fn().mockResolvedValue(result) } as unknown as Ai
}

const TOP_LANGS: Language[] = [
  { name: 'TypeScript', weight: 10 },
  { name: 'Python', weight: 8 },
  { name: 'JavaScript', weight: 6 },
]

function words(n: number): string {
  return Array.from({ length: n }, (_, i) => `word${i}`).join(' ')
}

afterEach(() => {
  vi.useRealTimers()
})

// ─── generateBlurb ───────────────────────────────────────────────────────────

describe('generateBlurb', () => {
  it('returns parsed blurb and steps from { response } JSON', async () => {
    const ai = makeAI({
      response: JSON.stringify({
        blurb: 'This issue is a great fit for you.',
        steps: ['Read the issue', 'Clone the repo', 'Run the tests'],
      }),
    })

    const result = await generateBlurb(makeIssue(), TOP_LANGS, ai)

    expect(result.blurb).toBe('This issue is a great fit for you.')
    expect(result.steps).toEqual(['Read the issue', 'Clone the repo', 'Run the tests'])
    expect(ai.run).toHaveBeenCalledWith(AI_MODEL, expect.anything())
  })

  it('parses JSON wrapped in markdown code fences', async () => {
    const ai = makeAI({
      response:
        '```json\n{"blurb": "Fenced but fine.", "steps": ["a", "b", "c"]}\n```',
    })

    const result = await generateBlurb(makeIssue(), TOP_LANGS, ai)

    expect(result.blurb).toBe('Fenced but fine.')
    expect(result.steps).toEqual(['a', 'b', 'c'])
  })

  it('falls back to template on invalid JSON without throwing', async () => {
    const ai = makeAI({ response: 'not json at all' })

    const result = await generateBlurb(makeIssue(), TOP_LANGS, ai)

    expect(result.blurb).toContain('aligns with your skills')
    expect(result.steps).toHaveLength(3)
  })

  it('falls back to template when steps has only 2 items (zod min 3)', async () => {
    const ai = makeAI({
      response: JSON.stringify({
        blurb: 'Valid blurb but too few steps.',
        steps: ['step one', 'step two'],
      }),
    })

    const result = await generateBlurb(makeIssue(), TOP_LANGS, ai)

    expect(result.blurb).toContain('aligns with your skills')
    expect(result.steps).toHaveLength(3)
  })

  it('falls back to template when ai.run rejects', async () => {
    const ai = {
      run: vi.fn().mockRejectedValue(new Error('workers ai down')),
    } as unknown as Ai

    const result = await generateBlurb(makeIssue(), TOP_LANGS, ai)

    expect(result.blurb).toContain('aligns with your skills')
    expect(result.steps).toHaveLength(3)
  })

  it('falls back to template when the AI call times out (8s)', async () => {
    vi.useFakeTimers()
    const ai = {
      run: vi.fn().mockImplementation(() => new Promise(() => {})),
    } as unknown as Ai

    const pending = generateBlurb(makeIssue(), TOP_LANGS, ai)
    vi.advanceTimersByTime(8000)
    const result = await pending

    expect(result.blurb).toContain('aligns with your skills')
    expect(result.steps).toHaveLength(3)
  })

  it('truncates an 80-word blurb to 60 words + ellipsis', async () => {
    const ai = makeAI({
      response: JSON.stringify({
        blurb: words(80),
        steps: ['a', 'b', 'c'],
      }),
    })

    const result = await generateBlurb(makeIssue(), TOP_LANGS, ai)

    expect(result.blurb.split(' ').length).toBe(60)
    expect(result.blurb.endsWith('…')).toBe(true)
  })

  it('returns 4 and 5 steps as-is', async () => {
    for (const count of [4, 5]) {
      const steps = Array.from({ length: count }, (_, i) => `step ${i + 1}`)
      const ai = makeAI({
        response: JSON.stringify({ blurb: 'Blurb.', steps }),
      })

      const result = await generateBlurb(makeIssue(), TOP_LANGS, ai)

      expect(result.steps).toEqual(steps)
      expect(result.steps).toHaveLength(count)
    }
  })
})

// ─── templateBlurb ───────────────────────────────────────────────────────────

describe('templateBlurb', () => {
  it('produces a non-empty blurb and exactly 3 steps for empty labels', () => {
    const result = templateBlurb(makeIssue({ labels: [] }), TOP_LANGS)
    expect(result.blurb.length).toBeGreaterThan(0)
    expect(result.steps).toHaveLength(3)
  })

  it('produces a non-empty blurb and exactly 3 steps for no language', () => {
    const result = templateBlurb(makeIssue({ language: '' }), TOP_LANGS)
    expect(result.blurb.length).toBeGreaterThan(0)
    expect(result.steps).toHaveLength(3)
  })

  it('produces a non-empty blurb and exactly 3 steps when assigned is true', () => {
    const result = templateBlurb(makeIssue({ assigned: true }), TOP_LANGS)
    expect(result.blurb.length).toBeGreaterThan(0)
    expect(result.steps).toHaveLength(3)
  })

  it('produces a non-empty blurb and exactly 3 steps with no user languages', () => {
    const result = templateBlurb(makeIssue({ language: '' }), [])
    expect(result.blurb.length).toBeGreaterThan(0)
    expect(result.steps).toHaveLength(3)
  })

  it('falls back to first user language when issue has none', () => {
    const result = templateBlurb(makeIssue({ language: '' }), TOP_LANGS)
    expect(result.blurb).toContain('TypeScript')
  })
})

// ─── AI_MODEL ────────────────────────────────────────────────────────────────

describe('AI_MODEL', () => {
  it('points at the llama-4 scout instruct model', () => {
    expect(AI_MODEL).toBe('@cf/meta/llama-4-scout-17b-16e-instruct')
  })
})
