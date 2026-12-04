import type { IssueCard, Language, Badge } from '../../shared/types'

const LANG_SCORES = [40, 26, 13] as const

export function scoreIssue(issue: IssueCard, userLangs: Language[]): number {
  let score = 0

  // Language match: 40 for #1, 26 for #2, 13 for #3
  const langIdx = userLangs
    .slice(0, 3)
    .findIndex((l) => l.name.toLowerCase() === issue.language.toLowerCase())
  if (langIdx !== -1) score += LANG_SCORES[langIdx] ?? 0

  // Good first issue label (case-insensitive)
  if (issue.labels.some((l) => l.toLowerCase() === 'good first issue')) score += 20

  // Recent activity: full 20 pts within 30 days, linear decay to 0 at 180 days
  const daysSince = (Date.now() - new Date(issue.updatedAt).getTime()) / 86_400_000
  if (daysSince <= 30) {
    score += 20
  } else if (daysSince < 180) {
    score += Math.floor((20 * (180 - daysSince)) / 150)
  }

  // Unassigned
  if (!issue.assigned) score += 10

  // Body longer than 100 chars after markdown stripping
  if (issue.bodyExcerpt.length > 100) score += 10

  return Math.min(score, 100)
}

export function getBadges(issue: IssueCard): Badge[] {
  const badges: Badge[] = []
  const now = Date.now()
  const updatedMs = new Date(issue.updatedAt).getTime()
  const createdMs = new Date(issue.createdAt).getTime()

  // Ghost: no activity for strictly more than 90 days
  if ((now - updatedMs) / 86_400_000 > 90) badges.push('ghost')

  // Cursed: zero comments AND unassigned
  if (issue.commentCount === 0 && !issue.assigned) badges.push('cursed')

  // Fresh: opened within the last 14 days (strict)
  if ((now - createdMs) / 86_400_000 < 14) badges.push('fresh')

  return badges
}
