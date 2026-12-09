import { searchIssues, type GitHubRawIssue, type IssueLabel } from './github'
import { kvGet, kvSet, issueCacheKey } from './cache'

/** A raw GitHub issue together with the language it was searched for. */
export type TaggedRaw = GitHubRawIssue & { _lang: string }

/** GitHub search pages hold 20 issues. */
export const ISSUES_PER_PAGE = 20

interface LoadIssuePageOptions {
  cache: KVNamespace
  langs: string[]
  page: number
  /** GitHub token; empty string searches unauthenticated. */
  token: string
  /** Pin the label so paging is stable (public API). Omit for the app's mix. */
  label?: IssueLabel | undefined
}

/**
 * One page of GitHub issues for 1–3 languages, de-duplicated and cached for
 * five minutes. Shared by the signed-in feed and the public API so both cost
 * the same GitHub quota and see the same cached page.
 *
 * Throws RateLimitError / Error from the GitHub client; callers map them to
 * HTTP statuses.
 */
export async function loadIssuePage(
  options: LoadIssuePageOptions,
): Promise<{ items: TaggedRaw[]; hasMore: boolean }> {
  const langs = options.langs.slice(0, 3)
  const cacheKey = issueCacheKey(langs, options.page)
  const cached = await kvGet<TaggedRaw[]>(options.cache, cacheKey)
  if (cached) {
    return { items: cached, hasMore: cached.length >= ISSUES_PER_PAGE }
  }

  const items: TaggedRaw[] = []
  const seen = new Set<string>()
  let hasMore = false

  for (const lang of langs) {
    const result = await searchIssues(lang, options.page, options.token, options.label)
    for (const item of result.items) {
      if (seen.has(item.node_id)) continue
      seen.add(item.node_id)
      items.push({ ...item, _lang: lang })
    }
    if (result.hasMore) hasMore = true
  }

  await kvSet(options.cache, cacheKey, items, 300)
  return { items, hasMore }
}
