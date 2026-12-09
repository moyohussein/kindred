import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { scoreIssue, getBadges } from '../src/worker/lib/scoring'
import type { IssueCard, Language } from '../src/shared/types'

// ─── deterministic clock ─────────────────────────────────────────────────────
// All day-arithmetic tests run against a frozen system time so the fixture
// timestamps (daysAgo) and the code under test (Date.now()) agree exactly.
// Without this, a few ms of elapsed time can push daysSince from 90 to 90.00x
// and change the expected score (12 → 11) — a timing race, not a logic bug.

const FROZEN_NOW = new Date('2024-06-01T12:00:00.000Z').getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(FROZEN_NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

// ─── helpers ─────────────────────────────────────────────────────────────────

function makeIssue(overrides: Partial<IssueCard> = {}): IssueCard {
  const now = new Date().toISOString()
  return {
    id: 'node_1',
    githubId: 1,
    title: 'Test issue',
    url: 'https://github.com/owner/repo/issues/1',
    repoFullName: 'owner/repo',
    repoStars: 100,
    language: 'TypeScript',
    labels: [],
    bodyExcerpt: '',
    commentCount: 5,
    assigned: false,
    createdAt: now,
    updatedAt: now,
    badges: [],
    score: 0,
    ...overrides,
  }
}

function daysAgo(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toISOString()
}

const TOP_LANGS: Language[] = [
  { name: 'TypeScript', weight: 10 },
  { name: 'Python', weight: 8 },
  { name: 'JavaScript', weight: 6 },
]

// Issue with zero score from all categories except the one being tested
function zeroBase(overrides: Partial<IssueCard> = {}): IssueCard {
  return makeIssue({
    language: 'Rust',       // no match
    labels: [],             // no good-first-issue
    updatedAt: daysAgo(200), // activity = 0 pts
    assigned: true,         // assigned = 0 pts
    bodyExcerpt: '',        // body = 0 pts
    ...overrides,
  })
}

// ─── scoreIssue: language match ───────────────────────────────────────────────

describe('scoreIssue — language match', () => {
  it('#1 language gives 40 pts', () => {
    expect(scoreIssue(zeroBase({ language: 'TypeScript' }), TOP_LANGS)).toBe(40)
  })

  it('#2 language gives 26 pts', () => {
    expect(scoreIssue(zeroBase({ language: 'Python' }), TOP_LANGS)).toBe(26)
  })

  it('#3 language gives 13 pts', () => {
    expect(scoreIssue(zeroBase({ language: 'JavaScript' }), TOP_LANGS)).toBe(13)
  })

  it('no match gives 0 pts', () => {
    expect(scoreIssue(zeroBase({ language: 'Rust' }), TOP_LANGS)).toBe(0)
  })

  it('match is case-insensitive', () => {
    expect(scoreIssue(zeroBase({ language: 'typescript' }), TOP_LANGS)).toBe(40)
    expect(scoreIssue(zeroBase({ language: 'PYTHON' }), TOP_LANGS)).toBe(26)
  })
})

// ─── scoreIssue: good first issue label ──────────────────────────────────────

describe('scoreIssue — good first issue label', () => {
  it('label present gives 20 pts', () => {
    expect(scoreIssue(zeroBase({ labels: ['good first issue'] }), TOP_LANGS)).toBe(20)
  })

  it('label check is case-insensitive', () => {
    expect(scoreIssue(zeroBase({ labels: ['Good First Issue'] }), TOP_LANGS)).toBe(20)
    expect(scoreIssue(zeroBase({ labels: ['GOOD FIRST ISSUE'] }), TOP_LANGS)).toBe(20)
  })

  it('help wanted label alone gives 0 pts', () => {
    expect(scoreIssue(zeroBase({ labels: ['help wanted'] }), TOP_LANGS)).toBe(0)
  })

  it('no labels gives 0 pts', () => {
    expect(scoreIssue(zeroBase({ labels: [] }), TOP_LANGS)).toBe(0)
  })
})

// ─── scoreIssue: recent activity ─────────────────────────────────────────────

describe('scoreIssue — recent activity', () => {
  it('0 days = 20 pts', () => {
    expect(scoreIssue(zeroBase({ updatedAt: daysAgo(0) }), TOP_LANGS)).toBe(20)
  })

  it('exactly 30 days = 20 pts (boundary: <= 30 → full points)', () => {
    expect(scoreIssue(zeroBase({ updatedAt: daysAgo(30) }), TOP_LANGS)).toBe(20)
  })

  it('31 days = floor(20*(180-31)/150) = floor(19.86) = 19 pts', () => {
    expect(scoreIssue(zeroBase({ updatedAt: daysAgo(31) }), TOP_LANGS)).toBe(19)
  })

  it('exactly 90 days = floor(20*(180-90)/150) = floor(12.0) = 12 pts', () => {
    expect(scoreIssue(zeroBase({ updatedAt: daysAgo(90) }), TOP_LANGS)).toBe(12)
  })

  it('179 days = floor(20*(180-179)/150) = floor(0.133) = 0 pts', () => {
    expect(scoreIssue(zeroBase({ updatedAt: daysAgo(179) }), TOP_LANGS)).toBe(0)
  })

  it('exactly 180 days = 0 pts (boundary: daysSince < 180 is false)', () => {
    expect(scoreIssue(zeroBase({ updatedAt: daysAgo(180) }), TOP_LANGS)).toBe(0)
  })

  it('181 days = 0 pts', () => {
    expect(scoreIssue(zeroBase({ updatedAt: daysAgo(181) }), TOP_LANGS)).toBe(0)
  })
})

// ─── scoreIssue: unassigned ───────────────────────────────────────────────────

describe('scoreIssue — unassigned', () => {
  it('unassigned = 10 pts', () => {
    expect(scoreIssue(zeroBase({ assigned: false }), TOP_LANGS)).toBe(10)
  })

  it('assigned = 0 pts', () => {
    expect(scoreIssue(zeroBase({ assigned: true }), TOP_LANGS)).toBe(0)
  })
})

// ─── scoreIssue: clear body ───────────────────────────────────────────────────

describe('scoreIssue — clear body', () => {
  it('body > 100 chars = 10 pts', () => {
    expect(scoreIssue(zeroBase({ bodyExcerpt: 'x'.repeat(101) }), TOP_LANGS)).toBe(10)
  })

  it('body exactly 100 chars = 0 pts (not strictly greater)', () => {
    expect(scoreIssue(zeroBase({ bodyExcerpt: 'x'.repeat(100) }), TOP_LANGS)).toBe(0)
  })

  it('empty body = 0 pts', () => {
    expect(scoreIssue(zeroBase({ bodyExcerpt: '' }), TOP_LANGS)).toBe(0)
  })
})

// ─── scoreIssue: total and cap ────────────────────────────────────────────────

describe('scoreIssue — total cap', () => {
  it('maximum score (all categories hit) = 100', () => {
    const perfect = makeIssue({
      language: 'TypeScript',         // +40
      labels: ['good first issue'],   // +20
      updatedAt: daysAgo(0),          // +20
      assigned: false,                // +10
      bodyExcerpt: 'x'.repeat(200),   // +10
    })
    expect(scoreIssue(perfect, TOP_LANGS)).toBe(100)
  })

  it('no categories hit = 0', () => {
    expect(scoreIssue(zeroBase(), TOP_LANGS)).toBe(0)
  })
})

// ─── getBadges: quiet ─────────────────────────────────────────────────────────

describe('getBadges — quiet', () => {
  it('91 days old = quiet', () => {
    expect(getBadges(makeIssue({ updatedAt: daysAgo(91) }))).toContain('quiet')
  })

  it('89 days old = no quiet', () => {
    expect(getBadges(makeIssue({ updatedAt: daysAgo(89) }))).not.toContain('quiet')
  })

  it('exactly 90 days = no quiet (boundary: strictly > 90)', () => {
    // daysAgo(90) produces a timestamp exactly 90 days back; floating-point division
    // will give ~90.000… which is NOT strictly > 90, so no quiet.
    expect(getBadges(makeIssue({ updatedAt: daysAgo(90) }))).not.toContain('quiet')
  })
})

// ─── getBadges: unassigned ────────────────────────────────────────────────────────

describe('getBadges — unassigned', () => {
  it('zero comments + unassigned = unassigned', () => {
    expect(getBadges(makeIssue({ commentCount: 0, assigned: false }))).toContain('unassigned')
  })

  it('has comments + unassigned = not unassigned', () => {
    expect(getBadges(makeIssue({ commentCount: 1, assigned: false }))).not.toContain('unassigned')
  })

  it('zero comments + assigned = not unassigned', () => {
    expect(getBadges(makeIssue({ commentCount: 0, assigned: true }))).not.toContain('unassigned')
  })
})

// ─── getBadges: fresh ─────────────────────────────────────────────────────────

describe('getBadges — fresh', () => {
  it('created 13 days ago = fresh', () => {
    expect(getBadges(makeIssue({ createdAt: daysAgo(13) }))).toContain('fresh')
  })

  it('created 15 days ago = not fresh', () => {
    expect(getBadges(makeIssue({ createdAt: daysAgo(15) }))).not.toContain('fresh')
  })

  it('created today = fresh', () => {
    expect(getBadges(makeIssue({ createdAt: daysAgo(0) }))).toContain('fresh')
  })
})

// ─── getBadges: multiple ──────────────────────────────────────────────────────

describe('getBadges — multiple badges', () => {
  it('all three badges can appear simultaneously', () => {
    const issue = makeIssue({
      updatedAt: daysAgo(100),  // quiet
      commentCount: 0,          // unassigned (assigned=false by default)
      assigned: false,
      createdAt: daysAgo(5),    // fresh
    })
    const badges = getBadges(issue)
    expect(badges).toContain('quiet')
    expect(badges).toContain('unassigned')
    expect(badges).toContain('fresh')
  })

  it('no badges when none apply', () => {
    const issue = makeIssue({
      updatedAt: daysAgo(50),   // not quiet
      commentCount: 3,          // not unassigned
      assigned: true,
      createdAt: daysAgo(20),   // not fresh
    })
    expect(getBadges(issue)).toHaveLength(0)
  })
})
