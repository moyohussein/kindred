import { describe, it, expect } from 'vitest'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PageQuerySchema,
  buildPageInfo,
  pageFromRequest,
  readPageQuery,
} from '../src/worker/lib/pagination'

describe('readPageQuery', () => {
  it('defaults to the first page', () => {
    expect(readPageQuery(new URLSearchParams())).toEqual({
      limit: DEFAULT_PAGE_SIZE,
      offset: 0,
    })
  })

  it('reads limit and offset from the query string', () => {
    expect(readPageQuery(new URLSearchParams('limit=7&offset=14'))).toEqual({
      limit: 7,
      offset: 14,
    })
  })

  it('falls back to the defaults rather than erroring on bad input', () => {
    expect(readPageQuery(new URLSearchParams('limit=0'))).toEqual({
      limit: DEFAULT_PAGE_SIZE,
      offset: 0,
    })
    expect(readPageQuery(new URLSearchParams('limit=-3'))).toEqual({
      limit: DEFAULT_PAGE_SIZE,
      offset: 0,
    })
    expect(readPageQuery(new URLSearchParams('offset=-1'))).toEqual({
      limit: DEFAULT_PAGE_SIZE,
      offset: 0,
    })
    expect(readPageQuery(new URLSearchParams('limit=abc&offset=xyz'))).toEqual({
      limit: DEFAULT_PAGE_SIZE,
      offset: 0,
    })
  })

  it('refuses a limit above the maximum', () => {
    expect(readPageQuery(new URLSearchParams(`limit=${MAX_PAGE_SIZE}`))).toEqual({
      limit: MAX_PAGE_SIZE,
      offset: 0,
    })
    expect(readPageQuery(new URLSearchParams(`limit=${MAX_PAGE_SIZE + 1}`))).toEqual({
      limit: DEFAULT_PAGE_SIZE,
      offset: 0,
    })
  })

  it('accepts a plain object through the schema', () => {
    expect(PageQuerySchema.parse({})).toEqual({ limit: DEFAULT_PAGE_SIZE, offset: 0 })
  })

  it('reads from a full request URL', () => {
    expect(pageFromRequest('http://localhost/api/matches?limit=5&offset=10')).toEqual({
      limit: 5,
      offset: 10,
    })
  })
})

describe('buildPageInfo', () => {
  it('reports the next offset while rows remain', () => {
    expect(buildPageInfo(20, 0, 45)).toEqual({
      limit: 20,
      offset: 0,
      total: 45,
      nextOffset: 20,
    })
    expect(buildPageInfo(20, 20, 45)).toEqual({
      limit: 20,
      offset: 20,
      total: 45,
      nextOffset: 40,
    })
  })

  it('stops on the last page', () => {
    expect(buildPageInfo(20, 40, 45).nextOffset).toBeNull()
    expect(buildPageInfo(20, 45, 45).nextOffset).toBeNull()
  })

  it('stops when the last page exactly fills the page size', () => {
    expect(buildPageInfo(20, 0, 20).nextOffset).toBeNull()
    expect(buildPageInfo(20, 20, 40).nextOffset).toBeNull()
  })

  it('handles an empty result', () => {
    expect(buildPageInfo(20, 0, 0)).toEqual({
      limit: 20,
      offset: 0,
      total: 0,
      nextOffset: null,
    })
  })

  it('supports an unknown total with an explicit has-more flag', () => {
    expect(buildPageInfo(20, 0, null, true)).toEqual({
      limit: 20,
      offset: 0,
      total: null,
      nextOffset: 20,
    })
    expect(buildPageInfo(20, 0, null)).toEqual({
      limit: 20,
      offset: 0,
      total: null,
      nextOffset: null,
    })
  })
})
