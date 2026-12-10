import { z } from 'zod'
import type { ListFilter } from './list-filter'

/** Every category a Kindred project can be filed under. */
export const PROJECT_CATEGORIES = [
  'developer-tools', 'web', 'mobile', 'ai-data', 'infrastructure', 'education', 'community', 'other',
] as const

export type ProjectCategoryName = (typeof PROJECT_CATEGORIES)[number]

export function isProjectCategory(value: string): value is ProjectCategoryName {
  return (PROJECT_CATEGORIES as readonly string[]).includes(value)
}

const MAX_SEARCH = 80

/**
 * `?q=&category=&language=` for the project lists. Everything is optional, so a
 * bare request keeps returning the newest projects.
 */
export const ProjectFilterSchema = z.object({
  q: z.string().trim().max(MAX_SEARCH).optional(),
  category: z.string().trim().max(40).optional(),
  language: z.string().trim().max(50).optional(),
})

export type ProjectFilter = z.infer<typeof ProjectFilterSchema>

/** Escape LIKE wildcards so a search for "50%" stays literal. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}

export interface SqlConditions {
  conditions: string[]
  params: (string | number)[]
}

/**
 * Search and filters for `kindred_projects`, applied in SQL so they cover the
 * whole table rather than the page that happens to be loaded. `alias` is the
 * table alias used by the caller (`p` in both project routes).
 */
export function projectFilterConditions(filter: ProjectFilter, alias = 'p'): SqlConditions {
  const conditions: string[] = []
  const params: (string | number)[] = []

  const search = filter.q?.trim() ?? ''
  if (search.length > 0) {
    conditions.push(
      `(lower(${alias}.name) LIKE ? ESCAPE '\\'
        OR lower(${alias}.tagline) LIKE ? ESCAPE '\\'
        OR lower(${alias}.description) LIKE ? ESCAPE '\\'
        OR lower(${alias}.repo_full_name) LIKE ? ESCAPE '\\')`,
    )
    const term = `%${escapeLike(search.toLowerCase())}%`
    params.push(term, term, term, term)
  }

  const category = filter.category?.trim() ?? ''
  if (category.length > 0) {
    conditions.push(`${alias}.category = ?`)
    params.push(category)
  }

  const language = filter.language?.trim() ?? ''
  if (language.length > 0) {
    conditions.push(
      `(${alias}.primary_language = ?
        OR EXISTS (SELECT 1 FROM json_each(${alias}.skills_json) WHERE lower(value) = lower(?)))`,
    )
    params.push(language, language)
  }

  return { conditions, params }
}

export type ReadProjectFilter =
  | { ok: true; filter: ProjectFilter }
  | { ok: false; error: string }

/** Parses the query string; an unknown category is a 400, not a silent ignore. */
export function readProjectFilter(searchParams: URLSearchParams): ReadProjectFilter {
  const parsed = ProjectFilterSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    category: searchParams.get('category') ?? undefined,
    language: searchParams.get('language') ?? undefined,
  })
  if (!parsed.success) return { ok: false, error: 'invalid_filter' }

  const category = parsed.data.category ?? ''
  if (category.length > 0 && !isProjectCategory(category)) {
    return { ok: false, error: 'invalid_category' }
  }

  return { ok: true, filter: parsed.data }
}

/** Project lists reuse the issue list filter shape for their query keys. */
export function toListFilter(filter: ProjectFilter): ListFilter {
  return {
    q: filter.q?.trim() ? filter.q.trim() : undefined,
    language: filter.language?.trim() ? filter.language.trim() : undefined,
  }
}

/** `?label=` on the project issue list, e.g. "good first issue". */
export const ProjectIssueFilterSchema = z.object({
  q: z.string().trim().max(MAX_SEARCH).optional(),
  label: z.string().trim().max(60).optional(),
})

export type ProjectIssueFilter = z.infer<typeof ProjectIssueFilterSchema>

export function readProjectIssueFilter(searchParams: URLSearchParams): ProjectIssueFilter {
  const parsed = ProjectIssueFilterSchema.safeParse({
    q: searchParams.get('q') ?? undefined,
    label: searchParams.get('label') ?? undefined,
  })
  return parsed.success ? parsed.data : {}
}

interface FilterableIssue {
  number: number
  title: string
  labels: string[]
}

/**
 * GitHub returns the repository's open issues in one call, so the search and
 * label filter run here instead of in the browser. Matching is case-insensitive
 * and a bare `#12` finds issue 12.
 */
export function matchesProjectIssue<T extends FilterableIssue>(issue: T, filter: ProjectIssueFilter): boolean {
  const search = filter.q?.trim().toLowerCase() ?? ''
  if (search.length > 0) {
    const numberSearch = search.replace(/^#/, '')
    const byNumber = /^\d+$/.test(numberSearch) && String(issue.number) === numberSearch
    const haystack = `${issue.title} ${issue.labels.join(' ')}`.toLowerCase()
    if (!byNumber && !haystack.includes(search)) return false
  }

  const label = filter.label?.trim().toLowerCase() ?? ''
  if (label.length > 0 && !issue.labels.some((item) => item.toLowerCase() === label)) {
    return false
  }

  return true
}

/** Slices an already-filtered issue list into the requested page. */
export function paginateIssues<T>(issues: T[], limit: number, offset: number): T[] {
  return issues.slice(offset, offset + limit)
}

/** Distinct labels across a set of issues, for the filter picker. */
export function labelFacet(issues: FilterableIssue[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>()
  for (const issue of issues) {
    for (const label of issue.labels) {
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 12)
}
