import { describe, it, expect } from 'vitest'
import { issueSnapshotFilter, readListFilter } from '../src/worker/lib/list-filter'

describe('issueSnapshotFilter', () => {
  it('adds no conditions without a filter', () => {
    expect(issueSnapshotFilter('issue_json', {})).toEqual({ conditions: [], params: [] })
  })

  it('filters by language with json_extract', () => {
    const filter = issueSnapshotFilter('issue_json', { language: 'TypeScript' })
    expect(filter.conditions).toEqual([`json_extract(issue_json, '$.language') = ?`])
    expect(filter.params).toEqual(['TypeScript'])
  })

  it('filters search text case-insensitively across the snapshot', () => {
    const filter = issueSnapshotFilter('issue_json', { q: 'Caching Guide' })
    expect(filter.conditions).toEqual([`lower(issue_json) LIKE ? ESCAPE '\\'`])
    expect(filter.params).toEqual(['%caching guide%'])
  })

  it('escapes LIKE wildcards so a search stays literal', () => {
    expect(issueSnapshotFilter('c.issue_json', { q: '50%' }).params).toEqual(['%50\\%%'])
    expect(issueSnapshotFilter('c.issue_json', { q: 'a_b' }).params).toEqual(['%a\\_b%'])
    expect(issueSnapshotFilter('c.issue_json', { q: 'back\\slash' }).params).toEqual([
      '%back\\\\slash%',
    ])
  })

  it('combines both filters, language first', () => {
    const filter = issueSnapshotFilter('issue_json', { q: 'plan', language: 'Go' })
    expect(filter.conditions).toHaveLength(2)
    expect(filter.params).toEqual(['Go', '%plan%'])
  })

  it('ignores an empty language or search string', () => {
    expect(issueSnapshotFilter('issue_json', { language: '', q: '' })).toEqual({
      conditions: [],
      params: [],
    })
  })

  it('keeps the caller-supplied column expression untouched', () => {
    expect(issueSnapshotFilter('c.issue_json', { language: 'Go' }).conditions[0]).toContain(
      'json_extract(c.issue_json',
    )
  })
})

describe('readListFilter', () => {
  it('reads q and language', () => {
    expect(readListFilter(new URLSearchParams('q=plan&language=Go'))).toEqual({
      q: 'plan',
      language: 'Go',
    })
  })

  it('returns an empty filter when nothing is set', () => {
    expect(readListFilter(new URLSearchParams())).toEqual({})
  })

  it('trims surrounding whitespace', () => {
    expect(readListFilter(new URLSearchParams('q=+plan+&language=+Go+'))).toEqual({
      q: 'plan',
      language: 'Go',
    })
  })

  it('drops values that are too long instead of failing the request', () => {
    expect(readListFilter(new URLSearchParams(`q=${'x'.repeat(200)}`))).toEqual({})
    expect(readListFilter(new URLSearchParams(`language=${'y'.repeat(80)}`))).toEqual({})
  })
})
