import { describe, expect, it } from 'vitest'
import {
  labelFacet,
  matchesProjectIssue,
  paginateIssues,
  projectFilterConditions,
  readProjectFilter,
  readProjectIssueFilter,
} from '../src/worker/lib/project-query'

describe('readProjectFilter', () => {
  it('accepts an empty query string', () => {
    expect(readProjectFilter(new URLSearchParams())).toEqual({ ok: true, filter: {} })
  })

  it('reads q, category and language', () => {
    const result = readProjectFilter(new URLSearchParams('q=kindred&category=web&language=Rust'))
    expect(result).toEqual({ ok: true, filter: { q: 'kindred', category: 'web', language: 'Rust' } })
  })

  it('rejects an unknown category instead of ignoring it', () => {
    expect(readProjectFilter(new URLSearchParams('category=not-a-category'))).toEqual({
      ok: false,
      error: 'invalid_category',
    })
  })

  it('rejects an over-long search term', () => {
    const result = readProjectFilter(new URLSearchParams(`q=${'a'.repeat(81)}`))
    expect(result.ok).toBe(false)
  })
})

describe('projectFilterConditions', () => {
  it('adds no conditions for an empty filter', () => {
    expect(projectFilterConditions({})).toEqual({ conditions: [], params: [] })
  })

  it('searches name, tagline, description and repo name', () => {
    const { conditions, params } = projectFilterConditions({ q: 'Kindred' })
    expect(conditions).toHaveLength(1)
    expect(conditions[0]).toContain('lower(p.name) LIKE ?')
    expect(conditions[0]).toContain('lower(p.repo_full_name) LIKE ?')
    expect(params).toEqual(['%kindred%', '%kindred%', '%kindred%', '%kindred%'])
  })

  it('escapes LIKE wildcards so a literal search stays literal', () => {
    const { params } = projectFilterConditions({ q: '100%_x' })
    expect(params[0]).toBe('%100\\%\\_x%')
  })

  it('matches a language in either the primary language or the skills', () => {
    const { conditions, params } = projectFilterConditions({ language: 'Rust' })
    expect(conditions[0]).toContain('p.primary_language = ?')
    expect(conditions[0]).toContain('json_each(p.skills_json)')
    expect(params).toEqual(['Rust', 'Rust'])
  })

  it('respects the table alias it is given', () => {
    const { conditions } = projectFilterConditions({ q: 'x', category: 'web' }, 'kindred_projects')
    expect(conditions.join(' ')).toContain('kindred_projects.name')
    expect(conditions.join(' ')).toContain('kindred_projects.category = ?')
    expect(conditions.join(' ')).not.toContain('p.')
  })
})

const issue = (number: number, title: string, labels: string[] = []) => ({
  number,
  title,
  labels,
})

describe('matchesProjectIssue', () => {
  const row = issue(12, 'Add a docs page', ['good first issue', 'documentation'])

  it('matches everything when the filter is empty', () => {
    expect(matchesProjectIssue(row, {})).toBe(true)
  })

  it('matches the title case-insensitively', () => {
    expect(matchesProjectIssue(row, { q: 'DOCS' })).toBe(true)
    expect(matchesProjectIssue(row, { q: 'docs' })).toBe(true)
  })

  it('matches a label', () => {
    expect(matchesProjectIssue(row, { q: 'first issue' })).toBe(true)
  })

  it('finds an issue by number, with or without the hash', () => {
    expect(matchesProjectIssue(row, { q: '#12' })).toBe(true)
    expect(matchesProjectIssue(row, { q: '12' })).toBe(true)
    expect(matchesProjectIssue(row, { q: '#13' })).toBe(false)
  })

  it('rejects rows that do not contain the search term', () => {
    expect(matchesProjectIssue(row, { q: 'kubernetes' })).toBe(false)
  })

  it('requires an exact label for the label filter', () => {
    expect(matchesProjectIssue(row, { label: 'documentation' })).toBe(true)
    expect(matchesProjectIssue(row, { label: 'doc' })).toBe(false)
  })

  it('combines search and label filters', () => {
    expect(matchesProjectIssue(row, { q: 'docs', label: 'documentation' })).toBe(true)
    expect(matchesProjectIssue(row, { q: 'docs', label: 'bug' })).toBe(false)
  })
})

describe('paginateIssues', () => {
  const rows = Array.from({ length: 7 }, (_, index) => issue(index + 1, `Issue ${index + 1}`))

  it('returns the requested window', () => {
    expect(paginateIssues(rows, 3, 0).map((row) => row.number)).toEqual([1, 2, 3])
    expect(paginateIssues(rows, 3, 3).map((row) => row.number)).toEqual([4, 5, 6])
  })

  it('returns the short last page', () => {
    expect(paginateIssues(rows, 3, 6).map((row) => row.number)).toEqual([7])
  })

  it('returns nothing past the end', () => {
    expect(paginateIssues(rows, 3, 99)).toEqual([])
  })
})

describe('labelFacet', () => {
  it('counts labels and sorts by frequency', () => {
    const rows = [
      issue(1, 'a', ['docs', 'bug']),
      issue(2, 'b', ['docs']),
      issue(3, 'c', ['docs', 'bug', 'help wanted']),
    ]
    expect(labelFacet(rows)).toEqual([
      { name: 'docs', count: 3 },
      { name: 'bug', count: 2 },
      { name: 'help wanted', count: 1 },
    ])
  })

  it('caps the picker at twelve labels', () => {
    const rows = [issue(1, 'a', Array.from({ length: 20 }, (_, index) => `label-${String(index).padStart(2, '0')}`))]
    expect(labelFacet(rows)).toHaveLength(12)
  })

  it('returns nothing when no issue has labels', () => {
    expect(labelFacet([issue(1, 'a')])).toEqual([])
  })
})

describe('readProjectIssueFilter', () => {
  it('reads q and label', () => {
    expect(readProjectIssueFilter(new URLSearchParams('q=docs&label=bug'))).toEqual({ q: 'docs', label: 'bug' })
  })

  it('falls back to an empty filter on junk', () => {
    expect(readProjectIssueFilter(new URLSearchParams(`q=${'a'.repeat(200)}`))).toEqual({})
  })
})
