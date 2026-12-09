import { z } from 'zod'

/** Longest search string accepted from a list endpoint. */
const MAX_SEARCH = 80

export const ListFilterSchema = z.object({
  /** Free text matched against the stored issue snapshot. */
  q: z.string().trim().max(MAX_SEARCH).optional(),
  /** Exact language name, as stored in the issue snapshot. */
  language: z.string().trim().max(50).optional(),
})

export type ListFilter = z.infer<typeof ListFilterSchema>

/** Escape the LIKE wildcards so a search for "50%" stays a literal search. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}

export interface SqlFilter {
  /** AND-ed conditions, without the leading AND. */
  conditions: string[]
  params: string[]
}

/**
 * Search and language filters over a JSON issue snapshot column. Filtering
 * happens in SQL so it applies to the whole table, not just the page that
 * happens to be loaded.
 */
export function issueSnapshotFilter(column: string, filter: ListFilter): SqlFilter {
  const conditions: string[] = []
  const params: string[] = []

  if (filter.language !== undefined && filter.language.length > 0) {
    conditions.push(`json_extract(${column}, '$.language') = ?`)
    params.push(filter.language)
  }

  if (filter.q !== undefined && filter.q.length > 0) {
    conditions.push(`lower(${column}) LIKE ? ESCAPE '\\'`)
    params.push(`%${escapeLike(filter.q.toLowerCase())}%`)
  }

  return { conditions, params }
}

export function readListFilter(searchParams: URLSearchParams): ListFilter {
  const parsed = ListFilterSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    language: searchParams.get('language') ?? undefined,
  })
  if (!parsed.success) return {}
  return parsed.data
}
