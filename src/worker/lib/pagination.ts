import { z } from 'zod'
import type { PageInfo } from '../../shared/types'

/** Largest page any list endpoint will return in one response. */
export const MAX_PAGE_SIZE = 50
export const DEFAULT_PAGE_SIZE = 20

/**
 * `?limit=&offset=` for the list endpoints. Both are optional, so existing
 * callers that pass nothing keep getting the first page.
 */
export const PageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).default(0),
})

export type PageQuery = z.infer<typeof PageQuerySchema>

/** Parse the query string, falling back to the defaults on bad input. */
export function readPageQuery(searchParams: URLSearchParams): PageQuery {
  const parsed = PageQuerySchema.safeParse({
    limit: searchParams.get('limit') ?? undefined,
    offset: searchParams.get('offset') ?? undefined,
  })
  return parsed.success ? parsed.data : { limit: DEFAULT_PAGE_SIZE, offset: 0 }
}

export function buildPageInfo(
  limit: number,
  offset: number,
  total: number | null,
  hasMore = total !== null && offset + limit < total,
): PageInfo {
  return {
    limit,
    offset,
    total,
    nextOffset: hasMore ? offset + limit : null,
  }
}

/** Parse `?limit` / `?offset` straight from a Hono request. */
export function pageFromRequest(url: string): PageQuery {
  return readPageQuery(new URL(url).searchParams)
}
