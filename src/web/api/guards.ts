import type { Contribution, ContributionDetail } from '../../shared/types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isContribution(value: unknown): value is Contribution {
  if (!isRecord(value)) return false
  return isRecord(value.issue) && typeof value.status === 'string'
}

/**
 * The workspace trusts `detail` for rendering, so a response that is not the
 * document shape is rejected here instead of crashing a page later.
 */
export function isContributionDetail(value: unknown): value is ContributionDetail {
  if (!isRecord(value)) return false
  return (
    isContribution(value.contribution) &&
    Array.isArray(value.steps) &&
    Array.isArray(value.events)
  )
}
