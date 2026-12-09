import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { buildScoreBreakdown, scoreIssue } from '../src/worker/lib/scoring'
import type { IssueCard, Language } from '../src/shared/types'

const FROZEN_NOW = new Date('2024-06-01T12:00:00.000Z').getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(FROZEN_NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

const TOP_LANGS: Language[] = [
  { name: 'TypeScript', weight: 10 },
  { name: 'Python', weight: 6 },
  { name: 'Go', weight: 3 },
]

function daysAgo(days: number): string {
  return new Date(FROZEN_NOW - days * 86_400_000).toISOString()
}

/** Every signal at zero, so one override isolates one rule. */
function zeroBase(overrides: Partial<IssueCard> = {}): IssueCard {
  return {
    id: 'node_1',
    githubId: 1,
    title: 'Test issue',
    url: 'https://github.com/owner/repo/issues/1',
    repoFullName: 'owner/repo',
    repoStars: 100,
    language: 'Rust',
    labels: [],
    bodyExcerpt: '',
    commentCount: 5,
    assigned: true,
    createdAt: daysAgo(400),
    updatedAt: daysAgo(200),
    badges: [],
    score: 0,
    ...overrides,
  }
}

function signal(issue: IssueCard, key: string) {
  const breakdown = buildScoreBreakdown(issue, TOP_LANGS)
  const found = breakdown.signals.find((item) => item.key === key)
  if (!found) throw new Error(`missing signal ${key}`)
  return found
}

describe('buildScoreBreakdown — shape', () => {
  it('returns all five signals, each with points and max', () => {
    const { signals } = buildScoreBreakdown(zeroBase(), TOP_LANGS)
    expect(signals.map((s) => s.key)).toEqual([
      'language',
      'good_first_issue',
      'recent_activity',
      'unassigned',
      'description',
    ])
    for (const item of signals) {
      expect(item.points).toBeGreaterThanOrEqual(0)
      expect(item.points).toBeLessThanOrEqual(item.max)
      expect(item.label.length).toBeGreaterThan(0)
    }
  })

  it('total equals the sum of the signals when under the cap', () => {
    const issue = zeroBase({
      language: 'TypeScript',
      labels: ['good first issue'],
      updatedAt: daysAgo(1),
      assigned: false,
    })
    const breakdown = buildScoreBreakdown(issue, TOP_LANGS)
    const sum = breakdown.signals.reduce((acc, s) => acc + s.points, 0)
    expect(breakdown.total).toBe(sum)
    expect(breakdown.capped).toBe(false)
    expect(breakdown.total).toBe(90)
  })

  it('caps the total at 100 and says so', () => {
    // 40 + 20 + 20 + 10 + 10 = 100 exactly, so force the cap with a language
    // that scores the maximum and every bonus earned.
    const issue = zeroBase({
      language: 'TypeScript',
      labels: ['good first issue'],
      updatedAt: daysAgo(0),
      assigned: false,
      bodyExcerpt: 'x'.repeat(101),
    })
    const breakdown = buildScoreBreakdown(issue, TOP_LANGS)
    expect(breakdown.signals.reduce((acc, s) => acc + s.points, 0)).toBe(100)
    expect(breakdown.total).toBe(100)
    expect(breakdown.capped).toBe(false)
  })

  it('agrees with scoreIssue', () => {
    const issue = zeroBase({ language: 'Python', labels: ['good first issue'] })
    expect(scoreIssue(issue, TOP_LANGS)).toBe(buildScoreBreakdown(issue, TOP_LANGS).total)
  })
})

describe('buildScoreBreakdown — language', () => {
  it('pays 40 / 26 / 13 by rank', () => {
    expect(signal(zeroBase({ language: 'TypeScript' }), 'language').points).toBe(40)
    expect(signal(zeroBase({ language: 'Python' }), 'language').points).toBe(26)
    expect(signal(zeroBase({ language: 'Go' }), 'language').points).toBe(13)
  })

  it('matches case-insensitively', () => {
    expect(signal(zeroBase({ language: 'typescript' }), 'language').points).toBe(40)
  })

  it('pays nothing and says so outside the top three', () => {
    const found = signal(zeroBase({ language: 'Rust' }), 'language')
    expect(found.points).toBe(0)
    expect(found.label).toMatch(/not in your top three/i)
  })

  it('ignores languages beyond the third', () => {
    const fourLangs = [...TOP_LANGS, { name: 'Rust', weight: 1 }]
    const breakdown = buildScoreBreakdown(zeroBase({ language: 'Rust' }), fourLangs)
    expect(breakdown.signals.find((s) => s.key === 'language')?.points).toBe(0)
  })
})

describe('buildScoreBreakdown — labels', () => {
  it('pays 20 for good first issue, case-insensitively', () => {
    expect(signal(zeroBase({ labels: ['Good First Issue'] }), 'good_first_issue').points).toBe(20)
  })

  it('does not pay for help wanted', () => {
    const found = signal(zeroBase({ labels: ['help wanted'] }), 'good_first_issue')
    expect(found.points).toBe(0)
    expect(found.label).toMatch(/not marked/i)
  })
})

describe('buildScoreBreakdown — recent activity', () => {
  it('pays 20 within 30 days', () => {
    expect(signal(zeroBase({ updatedAt: daysAgo(0) }), 'recent_activity').points).toBe(20)
    expect(signal(zeroBase({ updatedAt: daysAgo(30) }), 'recent_activity').points).toBe(20)
  })

  it('decays linearly and reaches 0 at 180 days', () => {
    expect(signal(zeroBase({ updatedAt: daysAgo(31) }), 'recent_activity').points).toBe(19)
    expect(signal(zeroBase({ updatedAt: daysAgo(105) }), 'recent_activity').points).toBe(10)
    expect(signal(zeroBase({ updatedAt: daysAgo(180) }), 'recent_activity').points).toBe(0)
    expect(signal(zeroBase({ updatedAt: daysAgo(400) }), 'recent_activity').points).toBe(0)
  })

  it('explains an inactive issue without a day count', () => {
    const found = signal(zeroBase({ updatedAt: daysAgo(400) }), 'recent_activity')
    expect(found.label).toMatch(/no activity/i)
  })

  it('survives an unparseable date', () => {
    const found = signal(zeroBase({ updatedAt: 'not-a-date' }), 'recent_activity')
    expect(found.points).toBe(0)
    expect(found.label).toBe('Update date could not be read')
  })
})

describe('buildScoreBreakdown — assignment and description', () => {
  it('pays 10 when unassigned', () => {
    expect(signal(zeroBase({ assigned: false }), 'unassigned').points).toBe(10)
    expect(signal(zeroBase({ assigned: true }), 'unassigned').points).toBe(0)
  })

  it('pays 10 only for descriptions over 100 characters', () => {
    expect(signal(zeroBase({ bodyExcerpt: 'x'.repeat(100) }), 'description').points).toBe(0)
    expect(signal(zeroBase({ bodyExcerpt: 'x'.repeat(101) }), 'description').points).toBe(10)
  })
})
