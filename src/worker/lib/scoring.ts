import type {
  IssueCard,
  Language,
  Badge,
  ScoreBreakdown,
  ScoreSignal,
} from '../../shared/types'

const LANG_SCORES = [40, 26, 13] as const
const LANG_RANKS = ['first', 'second', 'third'] as const

/** Points for the top three profile languages, 40 / 26 / 13. */
function languageSignal(issue: IssueCard, userLangs: Language[]): ScoreSignal {
  const langIdx = userLangs
    .slice(0, 3)
    .findIndex((l) => l.name.toLowerCase() === issue.language.toLowerCase())

  if (langIdx === -1) {
    return {
      key: 'language',
      label: `${issue.language} is not in your top three languages`,
      points: 0,
      max: LANG_SCORES[0],
    }
  }

  return {
    key: 'language',
    label: `${issue.language} is your ${LANG_RANKS[langIdx] ?? 'top'} language`,
    points: LANG_SCORES[langIdx] ?? 0,
    max: LANG_SCORES[0],
  }
}

/** 20 points when the project marked the issue as a good first issue. */
function labelSignal(issue: IssueCard): ScoreSignal {
  const isGoodFirst = issue.labels.some((l) => l.toLowerCase() === 'good first issue')
  return {
    key: 'good_first_issue',
    label: isGoodFirst
      ? 'Marked as a good first issue'
      : 'Not marked as a good first issue',
    points: isGoodFirst ? 20 : 0,
    max: 20,
  }
}

/** 20 points within 30 days, decaying linearly to 0 at 180 days. */
function activitySignal(issue: IssueCard): ScoreSignal {
  const daysSince = (Date.now() - new Date(issue.updatedAt).getTime()) / 86_400_000

  // A date we cannot read is not the same as stale activity; say so instead of
  // claiming the issue has been idle.
  if (!Number.isFinite(daysSince)) {
    return {
      key: 'recent_activity',
      label: 'Update date could not be read',
      points: 0,
      max: 20,
    }
  }

  const whole = Math.max(0, Math.floor(daysSince))
  let points = 0
  if (daysSince <= 30) {
    points = 20
  } else if (daysSince < 180) {
    points = Math.floor((20 * (180 - daysSince)) / 150)
  }

  return {
    key: 'recent_activity',
    label:
      points > 0
        ? `Updated ${whole} ${whole === 1 ? 'day' : 'days'} ago`
        : 'No activity in the last six months',
    points,
    max: 20,
  }
}

/** 10 points when nobody owns the issue yet. */
function assignmentSignal(issue: IssueCard): ScoreSignal {
  return {
    key: 'unassigned',
    label: issue.assigned ? 'A contributor is already assigned' : 'No contributor is assigned',
    points: issue.assigned ? 0 : 10,
    max: 10,
  }
}

/** 10 points when the description is substantial enough to start from. */
function descriptionSignal(issue: IssueCard): ScoreSignal {
  const detailed = issue.bodyExcerpt.length > 100
  return {
    key: 'description',
    label: detailed ? 'Description has enough detail' : 'Short description',
    points: detailed ? 10 : 0,
    max: 10,
  }
}

/**
 * Profile fit, as rules rather than a black box: language match, the good
 * first issue label, recent activity, assignment and description detail.
 * `total` is the sum capped at 100 and is what `IssueCard.score` reports.
 */
export interface ScoreOptions {
  /**
   * Drop the language term. Used when nobody supplied a profile (the public
   * API), where every result would otherwise take the full 40 for language and
   * the ranking would collapse into a list of 100s.
   */
  ignoreLanguage?: boolean
}

/**
 * Profile fit, as rules rather than a black box: language match, the good
 * first issue label, recent activity, assignment and description detail.
 * `total` is the sum capped at 100 and is what `IssueCard.score` reports.
 */
export function buildScoreBreakdown(
  issue: IssueCard,
  userLangs: Language[],
  options: ScoreOptions = {},
): ScoreBreakdown {
  const language: ScoreSignal = options.ignoreLanguage
    ? { key: 'language', label: 'Language not weighed (no profile supplied)', points: 0, max: 0 }
    : languageSignal(issue, userLangs)

  const signals: ScoreSignal[] = [
    language,
    labelSignal(issue),
    activitySignal(issue),
    assignmentSignal(issue),
    descriptionSignal(issue),
  ]

  const raw = signals.reduce((sum, signal) => sum + signal.points, 0)
  return {
    total: Math.min(raw, 100),
    capped: raw > 100,
    signals,
  }
}

export function scoreIssue(
  issue: IssueCard,
  userLangs: Language[],
  options: ScoreOptions = {},
): number {
  return buildScoreBreakdown(issue, userLangs, options).total
}

export function getBadges(issue: IssueCard): Badge[] {
  const badges: Badge[] = []
  const now = Date.now()
  const updatedMs = new Date(issue.updatedAt).getTime()
  const createdMs = new Date(issue.createdAt).getTime()

  // Ghost: no activity for strictly more than 90 days
  if ((now - updatedMs) / 86_400_000 > 90) badges.push('quiet')

  // Cursed: zero comments AND unassigned
  if (issue.commentCount === 0 && !issue.assigned) badges.push('unassigned')

  // Fresh: opened within the last 14 days (strict)
  if ((now - createdMs) / 86_400_000 < 14) badges.push('fresh')

  return badges
}
